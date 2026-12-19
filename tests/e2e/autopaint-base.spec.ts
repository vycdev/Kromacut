import { expect, test, type Page } from '@playwright/test';
import {
    build3DModel,
    downloadModelFile,
    parse3mfMeshXml,
    read3mfModelXml,
} from './helpers/model3d';
import { uploadStripesPng } from './helpers/testImages';
import {
    collectPageErrors,
    FOUR_COLOR_PROFILE_PATH,
    importFilamentProfile,
    initAppStorage,
    openAutoPaintTab,
} from './helpers/workspace';
import { STORAGE_KEYS } from '../../src/lib/storageKeys';

const AUTOPAINT_KEY = STORAGE_KEYS.autoPaint;
const LIGHT = /#c8c1aa/i;

const baseSelect = (page: Page) => page.getByTestId('autopaint-base-select');

async function chooseBase(page: Page, option: string | RegExp) {
    await baseSelect(page).click();
    await page.getByRole('option', { name: option }).click();
}

/** Lowest Z of the 3MF mesh objects printed in each base material color (RRGGBB). */
function lowestZByColor(xml: string): Map<string, number> {
    const colors = [...xml.matchAll(/<base\b[^>]*displaycolor="#([0-9A-Fa-f]{6})/g)].map((match) =>
        match[1].toUpperCase()
    );
    const lowest = new Map<string, number>();
    for (const match of xml.matchAll(
        /<object\b[^>]*\bpindex="(\d+)"[^>]*>\s*<mesh>([\s\S]*?)<\/mesh>/g
    )) {
        const { positions } = parse3mfMeshXml(match[2]);
        let z = Infinity;
        for (let i = 2; i < positions.length; i += 3) z = Math.min(z, positions[i]);
        const color = colors[Number(match[1])];
        lowest.set(color, Math.min(lowest.get(color) ?? Infinity, z));
    }
    return lowest;
}

const savedBase = (page: Page) =>
    page.evaluate((key) => {
        const raw = localStorage.getItem(key);
        return raw
            ? (JSON.parse(raw) as { baseFilamentId?: string | null }).baseFilamentId
            : undefined;
    }, AUTOPAINT_KEY);

test('@smoke a base layer filament prints under the Auto-paint stack and is saved', async ({
    page,
}) => {
    const errors = collectPageErrors(page);
    await initAppStorage(page, {
        onceKey: 'autopaint-base-test',
        storage: {
            'kromacut.language.v1': 'en',
            'kromacut:3d-print-settings': {
                pixelSize: 0.4,
                layerHeight: 0.08,
                slicerFirstLayerHeight: 0.16,
                smoothMeshingStrength: 'none',
            },
        },
        e2eHook: true,
    });
    await page.goto('/app');
    await uploadStripesPng(page, 'base.png', 48, 16, ['#101010', '#6a6a50', '#8b7658', '#c8c1aa']);
    await openAutoPaintTab(page);
    await importFilamentProfile(page, FOUR_COLOR_PROFILE_PATH);

    // The Base section sits right above the Filler section, on None.
    const section = page.getByTestId('autopaint-base-section');
    await expect(section).toContainText('Base');
    await expect(section.getByText('Base layer', { exact: true })).toBeVisible();
    await expect(baseSelect(page)).toHaveText('None');
    const baseBox = (await section.boundingBox())!;
    const fillerBox = (await page.getByTestId('autopaint-filler-section').boundingBox())!;
    expect(baseBox.y).toBeLessThan(fillerBox.y);

    await build3DModel(page);
    await expect(page.getByTestId('print-instructions-base')).toHaveCount(0);
    const before = lowestZByColor(
        await read3mfModelXml((await downloadModelFile(page, '3mf')).bytes)
    );
    // Without a base, the light filament never prints on the plate.
    expect(before.get('C8C1AA')).toBeGreaterThan(0);

    // Choosing a base re-plans Auto-paint over it and marks the model outdated.
    await chooseBase(page, LIGHT);
    await expect(baseSelect(page)).toContainText(LIGHT);
    await expect(page.getByTestId('model-outdated-chip')).toBeVisible();
    await expect.poll(() => savedBase(page)).toBe('y202l1e');

    await build3DModel(page);
    await expect(page.getByTestId('model-outdated-chip')).toHaveCount(0);
    const instructions = page.getByTestId('print-instructions-base');
    await expect(instructions).toContainText('Base layer');
    await expect(instructions).toContainText(LIGHT);
    await expect(instructions).toContainText('0.16 mm base layer under the whole model');
    const after = lowestZByColor(
        await read3mfModelXml((await downloadModelFile(page, '3mf')).bytes)
    );
    // The base is the first printed layer, in its own physical filament.
    expect(after.get('C8C1AA')).toBe(0);

    // The choice survives a reload; a deleted filament falls back to None.
    await page.reload();
    await openAutoPaintTab(page);
    await expect(baseSelect(page)).toContainText(LIGHT);
    await page.evaluate((key) => {
        const saved = JSON.parse(localStorage.getItem(key)!);
        localStorage.setItem(key, JSON.stringify({ ...saved, baseFilamentId: 'deleted' }));
    }, AUTOPAINT_KEY);
    await page.reload();
    await openAutoPaintTab(page);
    await expect(baseSelect(page)).toHaveText('None');
    expect(errors).toEqual([]);
});
