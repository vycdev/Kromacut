import { expect, test } from '@playwright/test';
import { build3DModel, downloadModelFile } from './helpers/model3d';
import { chooseManualPaint } from './helpers/paintMode';
import { uploadRectsPng, type CanvasRect } from './helpers/testImages';
import { currentSize, initAppStorage, resizeToHalf, testAssetPath } from './helpers/workspace';

test('@smoke long work in a hidden tab does not wait for timers', async ({ page }) => {
    // Browsers run a hidden tab's timers once a second or less. Here a pause that takes one from a
    // hidden page never ends.
    await page.addInitScript(() => {
        let hidden = false;
        Object.defineProperty(document, 'hidden', { get: () => hidden });
        const startTimer = window.setTimeout;
        window.setTimeout = ((handler: TimerHandler, ms = 0, ...args: unknown[]) =>
            hidden && ms === 0 ? 0 : startTimer(handler, ms, ...args)) as typeof startTimer;
        Object.assign(window, {
            hideTab: () => {
                hidden = true;
                document.dispatchEvent(new Event('visibilitychange'));
            },
        });
    });
    await page.goto('/app');
    await page.getByTestId('image-file-input').setInputFiles(testAssetPath('3888x2916p.jpg'));
    await expect(currentSize(page)).toHaveText('3888 × 2916 px');
    await expect(page.getByTestId('quantize-apply')).toBeEnabled();
    await page.evaluate(() => (window as unknown as { hideTab: () => void }).hideTab());
    await resizeToHalf(page);
    await expect(currentSize(page)).toHaveText('1944 × 1458 px');
});

test('@smoke the mesh worker writes a 3MF without timers', async ({ page }) => {
    // A worker cannot tell that its tab is hidden, and its timers are held back there too.
    let patched = 0;
    await page.route('**/meshBuild.worker-*.js', async (route) => {
        const response = await route.fetch();
        patched += 1;
        await route.fulfill({
            response,
            body: `{
                const startTimer = self.setTimeout;
                self.setTimeout = (handler, ms = 0, ...args) => {
                    if (ms === 0) throw new Error('a pause took a timer');
                    return startTimer(handler, ms, ...args);
                };
            }\n${await response.text()}`,
        });
    });
    await initAppStorage(page, { e2eHook: true });
    await page.goto('/app');
    // Single pixels make a model large enough for the export to pause out of a small image.
    const colors = ['#101010', '#808080', '#f0f0f0'];
    const size = 128;
    const rects: CanvasRect[] = Array.from({ length: size * size }, (_, i) => [
        i % size,
        Math.floor(i / size),
        1,
        1,
        colors[((i * i * 7) % 1013) % 3],
    ]);
    await uploadRectsPng(page, 'pixels.png', size, size, rects);
    await page.getByRole('button', { name: '3D model', exact: true }).click();
    await chooseManualPaint(page);
    const { triangleCount } = await build3DModel(page);
    expect(triangleCount).toBeGreaterThan(50_000);
    const { bytes } = await downloadModelFile(page, '3mf');
    expect(bytes.length).toBeGreaterThan(0);
    expect(patched).toBe(1);
});
