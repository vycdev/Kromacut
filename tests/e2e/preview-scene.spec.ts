import { expect, test, type Page } from '@playwright/test';
import { build3DModel, lastBuildRecord } from './helpers/model3d';
import { chooseManualPaint } from './helpers/paintMode';
import { renderRectsPng, uploadRectsPng } from './helpers/testImages';
import { initAppStorage } from './helpers/workspace';

/** Opens 3D with a picture: two blocks, or a busy one whose build takes many steps. */
async function open3D(page: Page, busy = false, storage: Record<string, string> = {}) {
    await initAppStorage(page, {
        storage: { 'kromacut.language.v1': 'en', ...storage },
        e2eHook: true,
    });
    await page.goto('/app');
    if (busy) {
        const buffer = await renderRectsPng(page, 320, 320, [
            [0, 0, 320, 320, '#ffffff'],
            ...Array.from({ length: 30_000 }, (_, i) => {
                // Scattered specks, the same in every run.
                const speck = Math.imul(i, 2654435761) >>> 8;
                return [speck % 320, (speck >> 9) % 320, 1, 1, '#202020'] as const;
            }),
        ]);
        await page
            .getByTestId('image-file-input')
            .setInputFiles({ name: 'busy.png', mimeType: 'image/png', buffer });
    } else {
        await uploadRectsPng(page, 'scene.png', 60, 40, [
            [0, 0, 36, 40, '#202020'],
            [36, 0, 24, 40, '#d8d8d8'],
        ]);
    }
    await expect(page.getByTestId('canvas-zoom')).toBeVisible();
    await page.getByRole('button', { name: '3D model', exact: true }).click();
    await chooseManualPaint(page);
}

const sceneCanvas = (page: Page) => page.locator('canvas[data-engine^="three.js"]');

/** Drawing buffer pixels per CSS pixel. */
const sharpness = (page: Page) =>
    sceneCanvas(page).evaluate((canvas: HTMLCanvasElement) => canvas.width / canvas.clientWidth);

test('@smoke the 3D preview stays sharp when the window moves to a denser screen', async ({
    page,
}) => {
    await open3D(page);
    await build3DModel(page, { timeout: 60_000 });
    expect(await sharpness(page)).toBeCloseTo(1, 1);
    const screen = await page.context().newCDPSession(page);
    for (const deviceScaleFactor of [2, 1]) {
        await screen.send('Emulation.setDeviceMetricsOverride', {
            width: 1440,
            height: 1000,
            deviceScaleFactor,
            mobile: false,
        });
        await expect.poll(() => sharpness(page)).toBeCloseTo(deviceScaleFactor, 1);
    }
});

for (const worker of [true, false]) {
    test(`@smoke a wireframe build ${worker ? '' : 'without the mesh worker '}finishes in a hidden tab`, async ({
        page,
    }) => {
        await page.addInitScript((worker) => {
            // The tab hides, and so gets no more animation frames, once the build starts.
            const hooks = window as unknown as { __KROMACUT_E2E?: { lastBuild?: unknown } };
            const hidden = () => !!hooks.__KROMACUT_E2E?.lastBuild;
            const requestFrame = window.requestAnimationFrame.bind(window);
            window.requestAnimationFrame = (callback) =>
                requestFrame((time) => {
                    if (!hidden()) callback(time);
                });
            Object.defineProperty(document, 'hidden', { get: hidden });
            if (worker) return;
            const RealWorker = window.Worker;
            window.Worker = class extends RealWorker {
                constructor(url: string | URL, options?: WorkerOptions) {
                    if (String(url).includes('meshBuild')) throw new Error('blocked');
                    super(url, options);
                }
            };
        }, worker);
        await open3D(page, true, { 'kromacut:3d-preview-mode': 'wireframe' });
        await build3DModel(page, { timeout: 60_000 });
        expect((await lastBuildRecord(page))?.status).toBe('complete');
    });
}

test('@smoke a lost graphics context explains itself, and the model comes back with it', async ({
    page,
}) => {
    await open3D(page);
    await build3DModel(page, { timeout: 60_000 });
    const sizeLines = page.getByTestId('model-size-labels');
    await expect(sizeLines).toBeVisible();
    const extension = await sceneCanvas(page).evaluateHandle(
        (canvas: HTMLCanvasElement) =>
            canvas.getContext('webgl2')!.getExtension('WEBGL_lose_context')!
    );
    await extension.evaluate((context) => context.loseContext());
    const notice = page.getByTestId('preview-failure');
    await expect(notice).toContainText('3D preview unavailable');
    // The model's labels do not cover it, and no size lines float around a missing model.
    expect(
        await notice.evaluate((element) => {
            document
                .querySelectorAll<HTMLElement>('[data-covers-model]')
                .forEach((label) => (label.style.pointerEvents = 'auto'));
            const { left, top } = element.getBoundingClientRect();
            return element.contains(document.elementFromPoint(left + 12, top + 6));
        })
    ).toBe(true);
    await expect(sizeLines).toHaveCount(0);

    await extension.evaluate((context) => context.restoreContext());
    await expect(notice).toHaveCount(0);
    await expect(sizeLines).toBeVisible();
});
