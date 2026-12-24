import { expect, test, type Page } from '@playwright/test';
import JSZip from 'jszip';
import { STORAGE_KEYS } from '../../src/lib/storageKeys';
import { build3DModel, downloadModelFile } from './helpers/model3d';
import { uploadRectsPng, uploadStripesPng } from './helpers/testImages';
import {
    collectPageErrors,
    FOUR_COLOR_PROFILE_PATH,
    importFilamentProfile,
    initAppStorage,
    openAutoPaintTab,
} from './helpers/workspace';

const swapsSelect = (page: Page) => page.getByTestId('print-filament-swaps');
const pausesLine = (page: Page) => page.getByTestId('print-instructions-pauses');

async function chooseSwaps(page: Page, option: string) {
    await swapsSelect(page).click();
    await page.getByRole('option', { name: option }).click();
}

/** Layer tops a downloaded 3MF pauses at. */
async function pauseHeights(page: Page): Promise<number[]> {
    const zip = await JSZip.loadAsync((await downloadModelFile(page, '3mf')).bytes);
    const xml = await zip.file('Metadata/custom_gcode_per_layer.xml')?.async('string');
    return [...(xml ?? '').matchAll(/top_z="([\d.]+)"/g)].map((match) => Number(match[1]));
}

test('@smoke swapping filament by hand puts the planned pauses in the 3MF without a rebuild', async ({
    page,
}) => {
    const errors = collectPageErrors(page);
    await initAppStorage(page, {
        onceKey: 'filament-swaps-test',
        storage: {
            'kromacut.language.v1': 'en',
            [STORAGE_KEYS.printSettings]: {
                pixelSize: 0.4,
                layerHeight: 0.08,
                slicerFirstLayerHeight: 0.2,
                smoothMeshingStrength: 'none',
            },
        },
        e2eHook: true,
    });
    await page.goto('/app');
    await uploadStripesPng(page, 'swaps.png', 48, 16, ['#101010', '#6a6a50', '#8b7658', '#c8c1aa']);
    await openAutoPaintTab(page);
    await importFilamentProfile(page, FOUR_COLOR_PROFILE_PATH);

    // Settings saved before the choice existed swap filament automatically.
    await expect(swapsSelect(page)).toHaveText('Automatic');
    await build3DModel(page);
    await expect(pausesLine(page)).toHaveCount(0);
    expect(await pauseHeights(page)).toEqual([]);

    await chooseSwaps(page, 'By hand');
    await expect(page.getByTestId('model-outdated-chip')).toHaveCount(0);
    await expect(pausesLine(page)).toHaveText(/^The 3MF pauses at each swap\./);
    const steps = await page.getByText(/at layer \d+/).allTextContents();
    const layers = steps.map((step) => Number(step.match(/at layer (\d+)/)![1]));
    expect(layers.length).toBeGreaterThan(1);
    const tops = [...new Set(layers)].map((layer) => Number((0.2 + (layer - 1) * 0.08).toFixed(5)));
    expect(await pauseHeights(page)).toEqual(tops);

    // Flat Paint needs several filaments on a layer; the choice returns after it.
    const flatPaint = page.getByTestId('autopaint-flat-paint');
    await flatPaint.click();
    await expect(swapsSelect(page)).toBeDisabled();
    await expect(swapsSelect(page)).toHaveText('Automatic');
    await expect(pausesLine(page)).toHaveCount(0);
    await flatPaint.click();
    await expect(swapsSelect(page)).toHaveText('By hand');

    await page.reload();
    await openAutoPaintTab(page);
    await expect(swapsSelect(page)).toHaveText('By hand');
    expect(errors).toEqual([]);
});

test('@smoke a logo with soft transparent edges prints each color once', async ({ page }) => {
    const errors = collectPageErrors(page);
    await initAppStorage(page, { storage: { 'kromacut.language.v1': 'en' }, e2eHook: true });
    await page.goto('/app');
    await uploadRectsPng(page, 'logo.png', 40, 20, [
        [1, 1, 18, 18, '#000000'],
        [0, 1, 1, 18, 'rgba(0, 0, 0, 0.25)'],
        [1, 0, 18, 1, 'rgba(0, 0, 0, 0.75)'],
        [20, 1, 18, 18, '#ff0000'],
        [38, 1, 1, 18, 'rgba(255, 0, 0, 0.5)'],
    ]);
    await page.getByRole('button', { name: '3D model', exact: true }).click();
    await page.getByRole('tab', { name: 'Manual', exact: true }).click();
    await expect(page.getByText('2 colors', { exact: true })).toBeVisible();
    await build3DModel(page);
    await expect(page.getByText(/at layer \d+/)).toHaveText([/^at layer 2/]);

    const zip = await JSZip.loadAsync((await downloadModelFile(page, '3mf')).bytes);
    const model = await zip.file('3D/3dmodel.model')!.async('string');
    expect([...model.matchAll(/ z="([\d.]+)"/g)].map((match) => Number(match[1]))).toContain(0.32);
    expect(model.match(/name="Layer \d+/g)).toEqual(['name="Layer 1', 'name="Layer 2']);
    expect(errors).toEqual([]);
});

test('@smoke soft edges of any color print as part of their shape', async ({ page }) => {
    const errors = collectPageErrors(page);
    await initAppStorage(page, { storage: { 'kromacut.language.v1': 'en' }, e2eHook: true });
    await page.goto('/app');
    // The canvas keeps these edge pixels as slightly different reds.
    await uploadRectsPng(page, 'badge.png', 24, 24, [
        [3, 3, 18, 18, '#e03543'],
        [0, 3, 1, 18, 'rgba(224, 53, 67, 0.1)'],
        [1, 3, 1, 18, 'rgba(224, 53, 67, 0.35)'],
        [2, 3, 1, 18, 'rgba(224, 53, 67, 0.7)'],
        [21, 3, 1, 18, 'rgba(224, 53, 67, 0.5)'],
        [22, 3, 1, 18, 'rgba(224, 53, 67, 0.2)'],
    ]);
    const layerNames = async () => {
        const zip = await JSZip.loadAsync((await downloadModelFile(page, '3mf')).bytes);
        const model = await zip.file('3D/3dmodel.model')!.async('string');
        return model.match(/name="Layer \d+/g);
    };
    await page.getByRole('button', { name: '3D model', exact: true }).click();
    await page.getByRole('tab', { name: 'Manual', exact: true }).click();
    await build3DModel(page);
    expect(await layerNames()).toEqual(['name="Layer 1']);

    // Without color matching, brightness sets the height: one color prints one layer.
    await openAutoPaintTab(page);
    await importFilamentProfile(page, FOUR_COLOR_PROFILE_PATH);
    await page.getByTestId('autopaint-enhanced-color-match').click();
    await expect(page.getByTestId('autopaint-enhanced-color-match')).not.toBeChecked();
    await build3DModel(page);
    expect(await layerNames()).toEqual(['name="Layer 1']);
    expect(errors).toEqual([]);
});
