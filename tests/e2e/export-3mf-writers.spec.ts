import { expect, test, type Page } from '@playwright/test';
import { build3DModel, downloadModelFile, read3mfModelXml } from './helpers/model3d';
import { chooseManualPaint } from './helpers/paintMode';
import { uploadRectsPng, type CanvasRect } from './helpers/testImages';
import { initAppStorage } from './helpers/workspace';

/** Builds a model large enough for its 3MF to be written in several workers. */
async function buildLargeModel(page: Page) {
    await initAppStorage(page, { e2eHook: true });
    await page.goto('/app');
    // Single pixels make a large model out of a small image.
    const colors = ['#101010', '#606060', '#a0a0a0', '#f0f0f0'];
    const size = 256;
    const rects: CanvasRect[] = Array.from({ length: size * size }, (_, i) => [
        i % size,
        Math.floor(i / size),
        1,
        1,
        colors[((i * i * 7) % 1013) % 4],
    ]);
    await uploadRectsPng(page, 'pixels.png', size, size, rects);
    await page.getByRole('button', { name: '3D model', exact: true }).click();
    await chooseManualPaint(page);
    const { triangleCount } = await build3DModel(page);
    expect(triangleCount).toBeGreaterThan(250_000);
}

const modelXml = async (page: Page) => {
    const { bytes } = await downloadModelFile(page, '3mf');
    return (await read3mfModelXml(bytes)).replace(/ p:UUID="[^"]*"/g, '');
};

// Also run in Firefox and WebKit by `npm run test:e2e:firefox`: the mesh worker starts the others,
// and not every browser has always allowed that.
test('@smoke a large 3MF is written by several workers, or by one when they cannot load', async ({
    page,
    browserName,
}) => {
    // Playwright does not see requests of a worker's worker in Firefox; the model is still checked.
    const seesWriters = browserName !== 'firefox';
    const warnings: string[] = [];
    page.on('console', (message) => {
        if (message.type() === 'warning') warnings.push(message.text());
    });
    let writers = 0;
    page.on('request', (request) => {
        if (request.url().includes('objectWriter')) writers++;
    });
    await buildLargeModel(page);
    const shared = await modelXml(page);
    // The first one is the mesh worker's, to have the script ready.
    expect(writers > 1).toBe(seesWriters);

    // A rebuilt model is written again, also once an unchanged one is saved from its last file.
    await build3DModel(page);
    let blocked = 0;
    await page.route(/objectWriter/, (route) => {
        blocked++;
        return route.abort();
    });
    const single = await modelXml(page);
    expect(blocked > 0).toBe(seesWriters);
    expect(shared === single, 'same model').toBe(true);
    expect(warnings.filter((text) => text.includes('3MF export'))).toEqual([]);
});
