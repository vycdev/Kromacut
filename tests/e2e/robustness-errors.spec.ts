import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { chooseManualPaint } from './helpers/paintMode';
import { openWithSample } from './helpers/sampleImage';
import { uploadRectsPng } from './helpers/testImages';
import { collectPageErrors, testAssetPath } from './helpers/workspace';

// What a visitor sees when an image, a file or the device lets them down: each case says what
// happened and what to do next, and leaves the app usable.

/** Collects the text of every alert() the page shows, dismissing it. */
function collectAlerts(page: Page): string[] {
    const alerts: string[] = [];
    page.on('dialog', (dialog) => {
        alerts.push(dialog.message());
        void dialog.dismiss();
    });
    return alerts;
}

/**
 * Makes the worker whose script URL contains `name` fail every request that has the `field` as a
 * worker that ran out of memory does: an error event with V8's allocation failure.
 */
async function failWorkerWithOutOfMemory(page: Page, name: string, field: string) {
    await page.addInitScript(
        ({ name, field }) => {
            const NativeWorker = window.Worker;
            window.Worker = class extends NativeWorker {
                private readonly failing: boolean;
                constructor(url: string | URL, options?: WorkerOptions) {
                    super(url, options);
                    this.failing = String(url).includes(name);
                }
                postMessage(
                    message: unknown,
                    transfer?: Transferable[] | StructuredSerializeOptions
                ) {
                    if (
                        this.failing &&
                        message &&
                        typeof message === 'object' &&
                        field in message
                    ) {
                        setTimeout(() => {
                            const event = new ErrorEvent('error', {
                                message: 'Uncaught RangeError: Array buffer allocation failed',
                                cancelable: true,
                            });
                            this.onerror?.(event);
                        }, 50);
                        return;
                    }
                    super.postMessage(message, transfer as Transferable[]);
                }
            };
        },
        { name, field }
    );
}

test('@smoke Kromacut files and unsupported formats dropped as images say where they belong', async ({
    page,
}) => {
    const errors = collectPageErrors(page);
    await page.addInitScript(() => localStorage.clear());
    await openWithSample(page);
    const input = page.getByTestId('image-file-input');
    const error = page.getByTestId('image-import-error');

    await input.setInputFiles({
        name: 'poster.kproj',
        mimeType: 'application/zip',
        buffer: Buffer.from('PK\u0003\u0004 not really a zip'),
    });
    await expect(error).toContainText('“poster.kproj” is a Kromacut project. Use Open project');

    await input.setInputFiles({
        name: 'pla.kfil',
        mimeType: 'application/json',
        buffer: Buffer.from('{}'),
    });
    await expect(error).toContainText('“pla.kfil” is a filament profile. Use Import profile');

    await input.setInputFiles({
        name: 'swatches.kpal',
        mimeType: '',
        buffer: Buffer.from('{}'),
    });
    await expect(error).toContainText('“swatches.kpal” is a color palette. Use Import palette');

    // Chromium cannot decode HEIC (an iPhone photo); the message names the format.
    await input.setInputFiles(testAssetPath('image-formats/quadrants.heic'));
    await expect(error).toContainText(
        "“quadrants.heic” is a HEIC file, which this browser can't open. Save it as PNG or JPEG"
    );
    await expect(page.getByText('Image: 1024×1024', { exact: true })).toBeVisible();
    expect(errors).toEqual([]);
});

test('@smoke a file dropped outside the drop zone does not replace the app', async ({ page }) => {
    await page.addInitScript(() => localStorage.clear());
    await openWithSample(page);
    const header = page.locator('header').first();
    // The browser would open the file in place of the app unless the drop is cancelled.
    const prevented = await header.evaluate((element) => {
        const event = new DragEvent('drop', {
            bubbles: true,
            cancelable: true,
            dataTransfer: (() => {
                const transfer = new DataTransfer();
                transfer.items.add(new File(['x'], 'stray.png', { type: 'image/png' }));
                return transfer;
            })(),
        });
        element.dispatchEvent(event);
        return event.defaultPrevented;
    });
    expect(prevented).toBe(true);
    await expect(page.getByText('Image: 1024×1024', { exact: true })).toBeVisible();
});

test('@smoke a damaged or newer project file says what went wrong and keeps the session', async ({
    page,
}) => {
    await page.addInitScript(() => localStorage.clear());
    await openWithSample(page);
    const projectInput = page.getByTestId('project-file-input');

    await projectInput.setInputFiles({
        name: 'photo.kproj',
        mimeType: '',
        buffer: readFileSync(testAssetPath('rocco__source.png')),
    });
    await expect(page.getByRole('alert').filter({ hasText: 'Kromacut project' })).toHaveText(
        "This file isn't a Kromacut project, or it is damaged. Your current session was kept."
    );
    await expect(page.getByText('Image: 1024×1024', { exact: true })).toBeVisible();
});

test('@smoke a fully transparent image says there is nothing to print', async ({ page }) => {
    await page.addInitScript(() => localStorage.clear());
    await page.goto('/app');
    await uploadRectsPng(page, 'empty.png', 32, 32, []);
    await expect(page.getByText('Image: 32×32', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: '3D', exact: true }).click();
    const notice = page.getByTestId('no-visible-pixels');
    await expect(notice).toContainText('Nothing to print');
    await expect(notice).toContainText(
        'This image is fully transparent. Open an image with visible pixels.'
    );
});

test('@smoke a 3D build that runs out of memory says so instead of crashing on the page', async ({
    page,
}) => {
    await failWorkerWithOutOfMemory(page, 'meshBuild.worker', 'bounds');
    await page.addInitScript(() => localStorage.clear());
    const errors = collectPageErrors(page);
    await page.goto('/app');
    await uploadRectsPng(page, 'blocks.png', 24, 16, [
        [0, 0, 12, 16, '#ff0000'],
        [12, 0, 12, 16, '#0000ff'],
    ]);
    await page.getByRole('button', { name: '3D', exact: true }).click();
    await chooseManualPaint(page);
    await page.getByTestId('build-3d-model').click();
    const failure = page.getByTestId('model-build-error');
    await expect(failure).toContainText('3D model could not be built');
    await expect(failure).toContainText(
        'Not enough memory. Close other tabs, or use a smaller image or fewer colors.'
    );
    await expect(failure).not.toContainText('RangeError');
    expect(errors).toEqual([]);
});

test('@smoke a failed color reduction is reported and leaves the image as it was', async ({
    page,
}) => {
    await failWorkerWithOutOfMemory(page, 'quantize.worker', 'settings');
    await page.addInitScript(() => localStorage.clear());
    const alerts = collectAlerts(page);
    await openWithSample(page);
    await page.getByTestId('quantize-apply').click();
    await expect
        .poll(() => alerts)
        .toEqual([
            'Color reduction failed. Try again, or use a smaller image.\nNot enough memory. Close other tabs, or use a smaller image or fewer colors.',
        ]);
    await expect(page.getByTestId('quantize-apply')).toBeEnabled();
    await expect(page.getByText('Image: 1024×1024', { exact: true })).toBeVisible();
});

test('@smoke a browser without WebGL explains why the 3D preview is missing', async ({ page }) => {
    await page.addInitScript(() => {
        localStorage.clear();
        const getContext = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (
            this: HTMLCanvasElement,
            type: string,
            ...rest: unknown[]
        ) {
            if (type.startsWith('webgl')) return null;
            return (getContext as (...args: unknown[]) => unknown).call(this, type, ...rest);
        } as typeof getContext;
    });
    await openWithSample(page);
    await page.getByRole('button', { name: '3D', exact: true }).click();
    const failure = page.getByTestId('preview-failure');
    await expect(failure).toContainText('3D preview unavailable');
    await expect(failure).toContainText(
        "This browser couldn't start WebGL. Turn on hardware acceleration, or try another browser."
    );
    // Build has no scene to build into; it must not leave the starting overlay up.
    await chooseManualPaint(page);
    await page.getByTestId('build-3d-model').click();
    await expect(page.getByRole('progressbar')).toHaveCount(0);
    await expect(page.getByTestId('build-3d-model')).toBeEnabled();
});

test('@smoke an app chunk that fails to load shows Reload instead of a blank page', async ({
    page,
}) => {
    // A deploy while a tab is open can remove the chunk the tab still asks for.
    await page.route(/\/assets\/App-[^/]+\.js$/, (route) => route.abort());
    await page.goto('/app');
    const crash = page.getByTestId('app-error');
    await expect(crash).toContainText('Something went wrong');
    await expect(crash).toContainText('Reload to continue.');
    await page.unroute(/\/assets\/App-[^/]+\.js$/);
    await crash.getByRole('button', { name: 'Reload' }).click();
    await expect(page.getByTestId('start-try-sample')).toBeVisible();
});
