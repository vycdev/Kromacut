import { expect, test, type Locator, type Page } from '@playwright/test';
import { uploadRectsPng } from './helpers/testImages';
import { canvasSize } from './helpers/workspace';

type RenderProbe = {
    workers: number;
    previews: number;
    exports: number;
    cancelled: number;
    pauseNext: boolean;
    failNext: boolean;
};

async function loadImage(page: Page) {
    await page.goto('/app');
    await uploadRectsPng(page, 'tiled-edits.png', 387, 269, [[0, 0, 387, 269, '#C04020']]);
    await expect(canvasSize(page, '387 × 269 px')).toBeVisible();
}

test('@smoke adjustment preview reuses one worker, cancels old requests, and can retry', async ({
    page,
}) => {
    await page.addInitScript(() => {
        const probe: RenderProbe = {
            workers: 0,
            previews: 0,
            exports: 0,
            cancelled: 0,
            pauseNext: true,
            failNext: true,
        };
        (window as unknown as { renderProbe: RenderProbe }).renderProbe = probe;
        const NativeWorker = Worker;
        window.Worker = class extends NativeWorker {
            constructor(url: URL | string, options?: WorkerOptions) {
                super(url, options);
                if (!String(url).includes('imageEditing.worker')) return;
                probe.workers++;
                const post = this.postMessage.bind(this);
                this.postMessage = (
                    data,
                    options?: Transferable[] | StructuredSerializeOptions
                ) => {
                    if (data.kind === 'cancel') probe.cancelled++;
                    if (data.kind === 'render' && data.output === 'png') probe.exports++;
                    if (data.kind === 'render' && data.output === 'preview') {
                        probe.previews++;
                        if (probe.pauseNext) {
                            probe.pauseNext = false;
                            data.snapshot.bitmap.close();
                            return;
                        }
                        if (probe.failNext) {
                            probe.failNext = false;
                            data.snapshot.bitmap.close();
                            queueMicrotask(() =>
                                this.dispatchEvent(
                                    new MessageEvent('message', {
                                        data: {
                                            id: data.id,
                                            kind: 'error',
                                            message: 'Test render error',
                                        },
                                    })
                                )
                            );
                            return;
                        }
                    }
                    if (Array.isArray(options)) post(data, options);
                    else post(data, options);
                };
            }
        };
    });
    await loadImage(page);
    const probe = () =>
        page.evaluate(() => (window as unknown as { renderProbe: RenderProbe }).renderProbe);
    const slider = page.getByRole('slider').first();
    const adjust = async () => {
        await slider.focus();
        await slider.press('ArrowRight');
        await slider.press('Tab');
    };
    await adjust();
    await expect.poll(probe).toMatchObject({ previews: 1 });
    await adjust();
    await expect(page.getByRole('alert')).toContainText('Could not render the adjustment preview.');
    await expect.poll(probe).toMatchObject({ cancelled: 1, previews: 2 });
    await page.getByRole('button', { name: 'Retry preview', exact: true }).click();
    const canvas = page.getByTestId('image-dropzone').locator('canvas').first();
    await expect
        .poll(() =>
            canvas.evaluate(
                (element: HTMLCanvasElement) =>
                    element
                        .getContext('2d')!
                        .getImageData(element.width >> 1, element.height >> 1, 1, 1).data[0]
            )
        )
        .toBeGreaterThan(192);
    await expect(page.getByRole('alert')).toHaveCount(0);
    await page.getByRole('button', { name: 'Apply adjustments', exact: true }).click();
    await expect(
        page.getByRole('button', { name: 'Reset all adjustments', exact: true })
    ).toBeDisabled();
    await expect.poll(probe).toMatchObject({ workers: 1, previews: 3, exports: 1 });
});

type PngHold = { hold: boolean; held: number; release: () => void };

/** Holds the image worker's PNG results until the test releases them. */
async function holdWorkerPngResults(page: Page) {
    await page.addInitScript(() => {
        const queue: Array<() => void> = [];
        const state: PngHold = {
            hold: true,
            held: 0,
            release: () => {
                state.hold = false;
                queue.splice(0).forEach((deliver) => deliver());
            },
        };
        (window as unknown as { pngHold: PngHold }).pngHold = state;
        const NativeWorker = Worker;
        window.Worker = class extends NativeWorker {
            constructor(url: URL | string, options?: WorkerOptions) {
                super(url, options);
                if (!String(url).includes('imageEditing.worker')) return;
                let handler: ((event: MessageEvent) => void) | null = null;
                this.addEventListener('message', (event: MessageEvent) => {
                    const deliver = () => handler?.call(this, event);
                    if (state.hold && event.data?.image instanceof Blob) {
                        state.held++;
                        queue.push(deliver);
                    } else deliver();
                });
                Object.defineProperty(this, 'onmessage', {
                    configurable: true,
                    get: () => handler,
                    set: (fn: ((event: MessageEvent) => void) | null) => {
                        handler = fn;
                    },
                });
            }
        };
    });
    return {
        held: () => page.evaluate(() => (window as unknown as { pngHold: PngHold }).pngHold.held),
        release: () =>
            page.evaluate(() => (window as unknown as { pngHold: PngHold }).pngHold.release()),
    };
}

test('@smoke a pending Apply holds the adjustment sliders until its render lands', async ({
    page,
}) => {
    const png = await holdWorkerPngResults(page);
    await loadImage(page);
    const slider = page.getByRole('slider').first();
    await slider.focus();
    await slider.press('ArrowRight');
    await slider.press('Tab');
    await page.getByRole('button', { name: 'Apply adjustments', exact: true }).click();
    await expect.poll(png.held).toBe(1);
    // A slider moved now would be baked over and then reset with the panel.
    await expect(slider).toHaveAttribute('data-disabled', '');
    await png.release();
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeEnabled();
    await expect(
        page.getByRole('button', { name: 'Reset all adjustments', exact: true })
    ).toBeDisabled();
    await expect(slider).not.toHaveAttribute('data-disabled', '');
});

test('@smoke Dedither still lands when 3D opens while its input is being prepared', async ({
    page,
}) => {
    const png = await holdWorkerPngResults(page);
    await page.goto('/app');
    // A dithered photo, so Dedither has pixels to change.
    await page.getByTestId('image-file-input').setInputFiles('tests/assets/rocco__source.png');
    await expect(canvasSize(page, '1000 × 835 px')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
    await page.getByTestId('dedither-apply').click();
    // The input export is waiting in the worker; leaving 2D unmounts the preview.
    await expect.poll(png.held).toBe(1);
    await page.getByRole('button', { name: '3D model', exact: true }).click();
    await png.release();
    await page.getByRole('button', { name: '2D image', exact: true }).click();
    await expect(page.getByTestId('dedither-apply')).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeEnabled();
});

test('@smoke touch-ups wait while Apply renders, and the panel keeps its values across 3D', async ({
    page,
}) => {
    const png = await holdWorkerPngResults(page);
    await loadImage(page);
    const slider = page.getByRole('slider').first();
    await slider.focus();
    await slider.press('ArrowRight');
    await slider.press('Tab');
    const value = await slider.getAttribute('aria-valuenow');
    // The panel remounts after a trip to 3D; it shows the values still in effect.
    await page.getByRole('button', { name: '3D model', exact: true }).click();
    await page.getByRole('button', { name: '2D image', exact: true }).click();
    await expect(page.getByRole('slider').first()).toHaveAttribute('aria-valuenow', value!);

    await page.getByTestId('touchup-tool-fill').click();
    await page.getByRole('button', { name: 'Apply adjustments', exact: true }).click();
    await expect.poll(png.held).toBe(1);
    // A fill now would land first and leave Apply with a stale image.
    await page.getByTestId('image-dropzone').locator('canvas').first().click();
    // Give an accepted fill time to encode and save before Apply's render lands.
    await page.waitForTimeout(500);
    await png.release();
    await expect(
        page.getByRole('button', { name: 'Reset all adjustments', exact: true })
    ).toBeDisabled();
    await expect(page.getByRole('alert')).toHaveCount(0);
});

async function holdTouchUpPngResults(page: Page) {
    await page.addInitScript(() => {
        const queue: Array<() => void> = [];
        const state: PngHold = {
            hold: false,
            held: 0,
            release: () => {
                state.hold = false;
                queue.splice(0).forEach((deliver) => deliver());
            },
        };
        (window as unknown as { toBlobHold: PngHold }).toBlobHold = state;
        const toBlob = HTMLCanvasElement.prototype.toBlob;
        HTMLCanvasElement.prototype.toBlob = function (...args: Parameters<typeof toBlob>) {
            if (!state.hold) return toBlob.apply(this, args);
            state.held++;
            queue.push(() => toBlob.apply(this, args));
        };
    });
    return {
        start: () =>
            page.evaluate(() => {
                (window as unknown as { toBlobHold: PngHold }).toBlobHold.hold = true;
            }),
        held: () =>
            page.evaluate(() => (window as unknown as { toBlobHold: PngHold }).toBlobHold.held),
        release: () =>
            page.evaluate(() =>
                (window as unknown as { toBlobHold: PngHold }).toBlobHold.release()
            ),
    };
}

const centerPixel = (canvas: Locator) =>
    canvas.evaluate((element: HTMLCanvasElement) =>
        Array.from(
            element.getContext('2d')!.getImageData(element.width >> 1, element.height >> 1, 1, 1)
                .data
        )
    );

test('@smoke a touch-up still saving when Apply is clicked lands first as its own step', async ({
    page,
}) => {
    const png = await holdTouchUpPngResults(page);
    await loadImage(page);
    const slider = page.getByRole('slider').first();
    await slider.focus();
    await slider.press('ArrowRight');
    await slider.press('Tab');

    const canvas = page.getByTestId('image-dropzone').locator('canvas').first();
    await page.getByTestId('touchup-tool-fill').click();
    await png.start();
    await canvas.click();
    await expect.poll(png.held).toBe(1);
    await page.getByRole('button', { name: 'Apply adjustments', exact: true }).click();
    await png.release();
    await expect(
        page.getByRole('button', { name: 'Reset all adjustments', exact: true })
    ).toBeDisabled();
    await expect.poll(() => centerPixel(canvas)).toEqual([0, 0, 0, 255]);
    // Undo removes Apply only; the fill is its own step underneath.
    const undo = page.getByRole('button', { name: 'Undo', exact: true });
    await undo.click();
    await expect.poll(() => centerPixel(canvas)).toEqual([0, 0, 0, 255]);
    await undo.click();
    await expect.poll(() => centerPixel(canvas)).not.toEqual([0, 0, 0, 255]);
});

test('@smoke threshold Apply waits for a pending touch-up to land as its own undo step', async ({
    page,
}) => {
    const png = await holdTouchUpPngResults(page);
    await loadImage(page);
    const canvas = page.getByTestId('image-dropzone').locator('canvas').first();
    const initial = [192, 64, 32, 255];
    const filled = [0, 0, 0, 255];
    await expect.poll(() => centerPixel(canvas)).toEqual(initial);
    await page.getByTestId('touchup-tool-fill').click();
    await png.start();
    await canvas.click();
    await expect.poll(png.held).toBe(1);
    await expect.poll(() => centerPixel(canvas)).toEqual(filled);

    await page.getByRole('button', { name: 'Edit thresholds', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Color thresholds' });
    const apply = dialog.getByRole('button', { name: 'Apply thresholds', exact: true });
    await expect(dialog).toBeVisible();
    // An unsettled capture needs one frame plus a canvas copy. Give it several frames to
    // (wrongly) enable Apply while the touch-up encode is still held.
    await page.evaluate(
        () =>
            new Promise<void>((resolve) => {
                let frames = 10;
                const tick = () => (--frames ? requestAnimationFrame(tick) : resolve());
                requestAnimationFrame(tick);
            })
    );
    await expect(apply).toBeDisabled();
    expect(await png.held()).toBe(1);
    await png.release();
    await expect(apply).toBeEnabled();

    await dialog.getByLabel('Color 2', { exact: true }).fill('#ffffff');
    await dialog.getByLabel('Color 1', { exact: true }).fill('#404040');
    await apply.click();
    await expect(dialog).toHaveCount(0);
    await expect.poll(() => centerPixel(canvas)).toEqual([64, 64, 64, 255]);
    const undo = page.getByRole('button', { name: 'Undo', exact: true });
    await undo.click();
    await expect.poll(() => centerPixel(canvas)).toEqual(filled);
    await undo.click();
    await expect.poll(() => centerPixel(canvas)).toEqual(initial);
});
