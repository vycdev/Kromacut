import { expect, test, type Page } from '@playwright/test';
import { build3DModel, downloadModelFile, read3mfModelXml } from './helpers/model3d';
import { uploadStripesPng } from './helpers/testImages';
import {
    collectPageErrors,
    FOUR_COLOR_PROFILE_PATH,
    importFilamentProfile,
    initAppStorage,
    openAutoPaintTab,
} from './helpers/workspace';

const AUTOPAINT_KEY = 'kromacut.autopaint.v1';
const LIGHT = /#c8c1aa/i;

const fillerSelect = (page: Page) => page.getByTestId('autopaint-filler-select');
const fillerResult = (page: Page) => page.getByTestId('autopaint-filler-result');

async function chooseFiller(page: Page, option: string | RegExp) {
    await fillerSelect(page).click();
    await page.getByRole('option', { name: option }).click();
}

const savedFiller = (page: Page) =>
    page.evaluate((key) => {
        const raw = localStorage.getItem(key);
        return raw ? (JSON.parse(raw) as { fillerFilamentId?: string | null }).fillerFilamentId : undefined;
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
    await uploadStripesPng(page, 'filler.png', 48, 16, ['#101010', '#6a6a50', '#8b7658', '#c8c1aa']);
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

    // Changing the filler only marks the model outdated.
    await chooseFiller(page, LIGHT);
    await expect(fillerSelect(page)).toContainText(LIGHT);
    await expect(page.getByTestId('model-outdated-chip')).toBeVisible();
    await expect(fillerResult(page)).toHaveText('Build the model to see what the filler hides.');
    await expect.poll(() => savedFiller(page)).toBe('y202l1e');

    await build3DModel(page);
    await expect(page.getByTestId('model-outdated-chip')).toHaveCount(0);
    await expect(fillerResult(page)).toHaveText(/^\d+% of the slab( · [+−]\d+ tool changes?)?$/);
    const instructions = page.getByTestId('print-instructions-filler');
    await expect(instructions).toContainText('Filler');
    await expect(instructions).toContainText(/c8c1aa/i);
    await expect(instructions).toContainText(/It fills \d+% and is never visible\./);

    // The 3MF keeps one object per filament; the light filament also shows on
    // the surface, so the filler shares its object.
    const xml = await read3mfModelXml((await downloadModelFile(page, '3mf')).bytes);
    const names = [...xml.matchAll(/<object\b[^>]*\bname="([^"]*)"/g)].map((match) => match[1]);
    expect(new Set(names).size).toBe(names.length);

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
