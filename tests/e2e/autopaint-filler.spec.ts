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

const fillerSelect = (page: Page) => page.getByTestId('autopaint-filler-select');
const fillerResult = (page: Page) => page.getByTestId('autopaint-filler-result');

async function chooseFiller(page: Page, option: string | RegExp) {
    await fillerSelect(page).click();
    await page.getByRole('option', { name: option }).click();
}

/** Printed volume per base material color (RRGGBB) of a 3MF's mesh objects. */
function volumeByColor(xml: string): Map<string, number> {
    const colors = [...xml.matchAll(/<base\b[^>]*displaycolor="#([0-9A-Fa-f]{6})/g)].map((match) =>
        match[1].toUpperCase()
    );
    const volumes = new Map<string, number>();
    for (const match of xml.matchAll(
        /<object\b[^>]*\bpindex="(\d+)"[^>]*>\s*<mesh>([\s\S]*?)<\/mesh>/g
    )) {
        const { positions, indices } = parse3mfMeshXml(match[2]);
        let volume = 0;
        for (let i = 0; i < indices.length; i += 3) {
            const [a, b, c] = [indices[i], indices[i + 1], indices[i + 2]].map((v) => v * 3);
            volume +=
                (positions[a] *
                    (positions[b + 1] * positions[c + 2] - positions[b + 2] * positions[c + 1]) -
                    positions[a + 1] *
                        (positions[b] * positions[c + 2] - positions[b + 2] * positions[c]) +
                    positions[a + 2] *
                        (positions[b] * positions[c + 1] - positions[b + 1] * positions[c])) /
                6;
        }
        const color = colors[Number(match[1])];
        volumes.set(color, (volumes.get(color) ?? 0) + volume);
    }
    return volumes;
}

const savedFiller = (page: Page) =>
    page.evaluate((key) => {
        const raw = localStorage.getItem(key);
        return raw
            ? (JSON.parse(raw) as { fillerFilamentId?: string | null }).fillerFilamentId
            : undefined;
    }, AUTOPAINT_KEY);

test('@smoke a hidden-material filler marks the model outdated, prints hidden layers and is saved', async ({
    page,
}) => {
    const errors = collectPageErrors(page);
    await initAppStorage(page, {
        onceKey: 'autopaint-filler-test',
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
    await uploadStripesPng(page, 'filler.png', 48, 16, [
        '#101010',
        '#6a6a50',
        '#8b7658',
        '#c8c1aa',
    ]);
    await openAutoPaintTab(page);
    await importFilamentProfile(page, FOUR_COLOR_PROFILE_PATH);
    await page.getByTestId('autopaint-flat-paint').click();

    // The Filler section sits between Print method and Optimizer, on Auto.
    const section = page.getByTestId('autopaint-filler-section');
    await expect(section).toContainText('Filler');
    await expect(section.getByText('Hidden material', { exact: true })).toBeVisible();
    await expect(fillerSelect(page)).toHaveText('Auto');
    await expect(fillerResult(page)).toHaveCount(0);
    await build3DModel(page);
    await expect(page.getByTestId('print-instructions-filler')).toHaveCount(0);
    const autoVolumes = volumeByColor(
        await read3mfModelXml((await downloadModelFile(page, '3mf')).bytes)
    );
    expect(autoVolumes.get('C8C1AA')).toBeGreaterThan(0);

    // Changing the filler only marks the model outdated.
    await chooseFiller(page, LIGHT);
    await expect(fillerSelect(page)).toContainText(LIGHT);
    await expect(page.getByTestId('model-outdated-chip')).toBeVisible();
    await expect(fillerResult(page)).toHaveText('Build the model to see what the filler hides.');
    await expect.poll(() => savedFiller(page)).toBe('y202l1e');

    await build3DModel(page);
    await expect(page.getByTestId('model-outdated-chip')).toHaveCount(0);
    await expect(fillerResult(page)).toHaveText(/^\d+% of the model( · [+−]\d+ tool changes?)?$/);
    const instructions = page.getByTestId('print-instructions-filler');
    await expect(instructions).toContainText('Filler');
    await expect(instructions).toContainText(/c8c1aa/i);
    await expect(instructions).toContainText(/It fills \d+% and is never visible\./);

    // The 3MF keeps one object per filament; the light filament also shows on
    // the surface, so the filler shares its object, which now prints the
    // hidden material the other filaments printed before.
    await expect(instructions).toContainText(/also prints the hidden filler, in the same object/);
    const xml = await read3mfModelXml((await downloadModelFile(page, '3mf')).bytes);
    const names = [...xml.matchAll(/<object\b[^>]*\bname="([^"]*)"/g)].map((match) => match[1]);
    expect(new Set(names).size).toBe(names.length);
    const fillerVolumes = volumeByColor(xml);
    const light = fillerVolumes.get('C8C1AA') ?? 0;
    const before = autoVolumes.get('C8C1AA')!;
    expect(light).toBeGreaterThan(before * 1.001);
    // The filler moves material between filaments; the model stays the same size.
    const total = (volumes: Map<string, number>) =>
        [...volumes.values()].reduce((sum, volume) => sum + volume, 0);
    expect(Math.abs(total(fillerVolumes) - total(autoVolumes))).toBeLessThan(
        total(autoVolumes) * 1e-3
    );

    // The choice survives a reload; a deleted filament falls back to Auto.
    await page.reload();
    await openAutoPaintTab(page);
    await expect(fillerSelect(page)).toContainText(LIGHT);
    await page.evaluate((key) => {
        const saved = JSON.parse(localStorage.getItem(key)!);
        localStorage.setItem(key, JSON.stringify({ ...saved, fillerFilamentId: 'deleted' }));
    }, AUTOPAINT_KEY);
    await page.reload();
    await openAutoPaintTab(page);
    await expect(fillerSelect(page)).toHaveText('Auto');
    await expect(fillerResult(page)).toHaveCount(0);
    expect(errors).toEqual([]);
});
