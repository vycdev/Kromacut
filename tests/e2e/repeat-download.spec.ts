/** Saving an unchanged model again reuses its file; anything that changes the file writes a new one. */
import { expect, test, type Page } from '@playwright/test';
import { STORAGE_KEYS } from '../../src/lib/storageKeys';
import { installDesktopSaveMock, fakeDesktopBeforeLoad } from './helpers/fakeDesktop';
import { build3DModel, downloadModelFile, read3mfProjectSettings } from './helpers/model3d';
import { chooseManualPaint } from './helpers/paintMode';
import { uploadStripesPng } from './helpers/testImages';
import { collectPageErrors, initAppStorage } from './helpers/workspace';

type CountingWindow = Window & {
    /** The format of every export the mesh worker was asked for. */
    workerExports: string[];
    /** Builds sent while this is set never start, so they can be canceled at leisure. */
    holdBuilds?: boolean;
    slicerFiles: number[][];
};

const workerExports = (page: Page) =>
    page.evaluate(() => (window as unknown as CountingWindow).workerExports);

/** Opens the app with a small model built, counting the exports its worker writes. */
async function openWithModel(page: Page) {
    await page.addInitScript(() => {
        const host = window as unknown as CountingWindow;
        host.workerExports = [];
        const send = Worker.prototype.postMessage;
        Worker.prototype.postMessage = function (this: Worker, ...args: unknown[]) {
            const message = args[0] as { type?: string; format?: string; parts?: unknown } | null;
            if (host.holdBuilds && message?.type === 'build') return;
            if (message?.type === 'export' && message.parts) {
                host.workerExports.push(message.format!);
            }
            (send as (...args: unknown[]) => void).apply(this, args);
        } as typeof send;
    });
    await initAppStorage(page, {
        storage: {
            [STORAGE_KEYS.printSettings]: {
                pixelSize: 0.4,
                layerHeight: 0.12,
                slicerFirstLayerHeight: 0.2,
                smoothMeshingStrength: 'none',
            },
        },
        e2eHook: true,
    });
    await page.goto('/app');
    await uploadStripesPng(page, 'again.png', 24, 8, ['#000000', '#808080', '#ffffff']);
    await page.getByRole('button', { name: '3D model', exact: true }).click();
    await chooseManualPaint(page);
    await build3DModel(page);
}

async function clickMenuItem(page: Page, item: string) {
    const menu = page.getByTestId('download-3d-model');
    await expect(menu).toBeEnabled();
    if (!(await page.getByTestId(item).isVisible())) await menu.click();
    await page.getByTestId(item).click();
}

test('@smoke downloading an unchanged model again saves the same file until it is rebuilt', async ({
    page,
}) => {
    const errors = collectPageErrors(page);
    await openWithModel(page);
    const download = async (format: 'stl' | '3mf') => {
        await expect(page.getByTestId('download-3d-model')).toBeEnabled();
        return (await downloadModelFile(page, format)).bytes;
    };

    const first = await download('3mf');
    expect((await download('3mf')).equals(first)).toBe(true);
    expect(await workerExports(page)).toEqual(['3mf']);

    // Two quick clicks still save one file.
    const downloads: string[] = [];
    page.on('download', (file) => downloads.push(file.suggestedFilename()));
    await expect(page.getByTestId('download-3d-model')).toBeEnabled();
    await page.getByTestId('download-3mf').dblclick();
    await expect.poll(() => downloads.length).toBe(1);
    await expect(page.getByTestId('download-3d-model')).toBeEnabled();
    expect(downloads).toHaveLength(1);

    const stl = await download('stl');
    expect((await download('stl')).equals(stl)).toBe(true);
    expect(await workerExports(page)).toEqual(['3mf', 'stl']);

    // The slicer settings are part of the 3MF, and changing how filament is swapped needs no
    // rebuild.
    await page.getByTestId('print-filament-swaps').click();
    await page.getByRole('option', { name: 'By hand' }).click();
    const byHand = await read3mfProjectSettings(await download('3mf'));
    expect(byHand.filament_colour).toHaveLength(1);
    await page.getByTestId('print-filament-swaps').click();
    await page.getByRole('option', { name: 'Automatic' }).click();
    const automatic = await read3mfProjectSettings(await download('3mf'));
    expect(automatic).toEqual(await read3mfProjectSettings(first));
    expect(await workerExports(page)).toEqual(['3mf', 'stl', '3mf', '3mf']);

    // A canceled build brings the same model back, with its file; a new model has none.
    const holdBuilds = (held: boolean) =>
        page.evaluate((held) => Object.assign(window, { holdBuilds: held }), held);
    await page.keyboard.press('Escape');
    await page.getByLabel('Pixel size').fill('0.3');
    await holdBuilds(true);
    await page.getByTestId('build-3d-model').click();
    await page.getByTestId('progress-cancel').click();
    expect(await read3mfProjectSettings(await download('3mf'))).toEqual(automatic);
    expect(await workerExports(page)).toHaveLength(4);

    await holdBuilds(false);
    await page.keyboard.press('Escape');
    await build3DModel(page);
    const rebuiltStl = await download('stl');
    expect(rebuiltStl.byteLength).toBe(stl.byteLength);
    expect(rebuiltStl.equals(stl)).toBe(false);
    expect(await workerExports(page)).toHaveLength(5);
    expect(errors).toEqual([]);
});

test('@smoke desktop saves the file again after a canceled or failed save, and opens it', async ({
    page,
}) => {
    const dialogs: string[] = [];
    page.on('dialog', (dialog) => {
        dialogs.push(dialog.message());
        void dialog.accept();
    });
    const desktopSave = await installDesktopSaveMock(page, {
        selectedPath: '/mock/model.3mf',
        beforeLoad: true,
    });
    await fakeDesktopBeforeLoad(page, (desktop) => {
        const host = window as unknown as CountingWindow;
        host.slicerFiles = [];
        desktop.handle('open_model_in_slicer', (model: Uint8Array) => {
            host.slicerFiles.push(Array.from(model));
            return '/cache/slicer-handoff/model.3mf';
        });
        desktop.handle('list_slicer_apps', () => []);
    });
    await openWithModel(page);

    await clickMenuItem(page, 'download-3mf');
    await expect.poll(async () => (await desktopSave.state()).calls.length).toBe(1);
    await expect(page.getByTestId('download-3d-model')).toBeEnabled();
    expect((await desktopSave.state()).chunks).toEqual([]);

    await desktopSave.reset('failure');
    await clickMenuItem(page, 'download-3mf');
    await expect.poll(() => dialogs.length).toBe(1);

    await expect(page.getByTestId('download-3d-model')).toBeEnabled();
    await desktopSave.reset('success');
    await clickMenuItem(page, 'download-3mf');
    await expect
        .poll(async () => (await desktopSave.state()).calls.at(-1)?.command)
        .toBe('plugin:dialog|message');
    const saved = (await desktopSave.state()).chunks.flat();
    expect(saved.length).toBeGreaterThan(1000);

    await clickMenuItem(page, 'open-3mf-in-slicer');
    await page.getByTestId('slicer-open').click();
    const slicerFiles = () =>
        page.evaluate(() => (window as unknown as CountingWindow).slicerFiles);
    await expect.poll(async () => (await slicerFiles()).length).toBe(1);
    expect(Buffer.from((await slicerFiles())[0]).equals(Buffer.from(saved))).toBe(true);
    expect(await workerExports(page)).toEqual(['3mf']);
});
