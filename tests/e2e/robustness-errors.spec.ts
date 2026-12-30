import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { chooseManualPaint } from './helpers/paintMode';
import { openWithSample } from './helpers/sampleImage';
import { uploadRectsPng } from './helpers/testImages';
import { canvasSize, collectPageErrors, setPrintSetting, testAssetPath } from './helpers/workspace';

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
    await expect(canvasSize(page, '1024 × 1024 px')).toBeVisible();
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
    await expect(canvasSize(page, '1024 × 1024 px')).toBeVisible();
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
    await expect(canvasSize(page, '1024 × 1024 px')).toBeVisible();
});

test('@smoke a fully transparent image says there is nothing to print', async ({ page }) => {
    await page.addInitScript(() => localStorage.clear());
    await page.goto('/app');
    await uploadRectsPng(page, 'empty.png', 32, 32, []);
    await expect(canvasSize(page, '32 × 32 px')).toBeVisible();
    await page.getByRole('button', { name: '3D model', exact: true }).click();
    const notice = page.getByTestId('no-visible-pixels');
    await expect(notice).toContainText('Nothing to print');
    await expect(notice).toContainText(
        'This image is fully transparent. Open an image with visible pixels.'
    );
    // The floating toolbar with the 2D/3D switch must not cover it, on any screen width.
    const toolbar = page.getByTestId('preview-toolbar');
    for (const width of [1440, 800, 390]) {
        await page.setViewportSize({ width, height: 900 });
        await expect
            .poll(async () => {
                const [bar, box] = [await toolbar.boundingBox(), await notice.boundingBox()];
                return bar && box ? box.y - (bar.y + bar.height) : -1;
            })
            .toBeGreaterThan(0);
    }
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
    await page.getByRole('button', { name: '3D model', exact: true }).click();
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
    await expect(canvasSize(page, '1024 × 1024 px')).toBeVisible();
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
    await page.getByRole('button', { name: '3D model', exact: true }).click();
    const failure = page.getByTestId('preview-failure');
    await expect(failure).toBeVisible();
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
    // Safari remembers the failure until something else asks for the chunk again.
    const again = page.waitForRequest(
        (request) => request.resourceType() === 'fetch' && /\/App-[^/]+\.js$/.test(request.url())
    );
    await crash.getByRole('button', { name: 'Reload' }).click();
    await again;
    await expect(page.getByTestId('start-try-sample')).toBeVisible();
});

const THREE_D_CHUNK = /\/assets\/threeDWorkspace-[^/]+\.js/;

test('@smoke the start screen does not wait for the code of the 3D tab', async ({ page }) => {
    const errors = collectPageErrors(page);
    let arrive = () => {};
    const arrived = new Promise<void>((resolve) => (arrive = resolve));
    await page.route(THREE_D_CHUNK, async (route) => {
        await arrived;
        await route.continue();
    });
    const scripts: Promise<string>[] = [];
    page.on('response', (response) => {
        if (/\.js$/.test(response.url())) scripts.push(response.text());
    });
    await openWithSample(page);
    // Three.js is most of what the 3D tab adds. One import from the 2D side brings it back.
    for (const script of await Promise.all(scripts)) expect(script).not.toContain('WebGLRenderer');

    // Asked for too early, and left again before it opened.
    const tab = (name: string) => page.getByRole('button', { name, exact: true });
    await tab('3D model').click();
    await expect(page.getByText('Preparing 3D controls…').first()).toBeVisible();
    await tab('2D image').click();
    await expect(canvasSize(page, '1024 × 1024 px')).toBeVisible();
    await tab('3D model').click();
    arrive();
    await expect(page.getByTestId('build-3d-model')).toBeVisible();
    await expect(page.getByText('Preparing 3D controls…')).toHaveCount(0);
    expect(errors).toEqual([]);
});

test('@smoke the 3D tab asks again for code that did not arrive', async ({ page }) => {
    await page.route(THREE_D_CHUNK, (route) => route.abort());
    const failed = page.waitForEvent('requestfailed', {
        predicate: (request) => THREE_D_CHUNK.test(request.url()),
    });
    await openWithSample(page);
    await failed;
    await page.unroute(THREE_D_CHUNK);
    await page.getByRole('button', { name: '3D model', exact: true }).click();
    await chooseManualPaint(page);
    await page.getByTestId('build-3d-model').click();
    await expect(page.getByRole('button', { name: 'Download 3MF' })).toBeEnabled();
});

test('@smoke a 3D tab whose code cannot be downloaded keeps the picture and offers Try again', async ({
    page,
}) => {
    await page.route(THREE_D_CHUNK, (route) => route.abort());
    await openWithSample(page);
    const tab = (name: string) => page.getByRole('button', { name, exact: true });
    const failure = page.getByRole('alert').filter({ hasText: "Couldn't load the 3D controls." });
    await tab('3D model').click();
    await expect(failure).toBeVisible();
    await expect(page.getByRole('progressbar')).toHaveCount(0);

    await tab('2D image').click();
    await expect(canvasSize(page, '1024 × 1024 px')).toBeVisible();
    await tab('3D model').click();
    await expect(failure).toBeVisible();
    await failure.getByRole('button', { name: 'Try again' }).click();
    await expect(failure).toBeVisible();

    await page.unroute(THREE_D_CHUNK);
    await failure.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByTestId('build-3d-model')).toBeVisible();
    await expect(failure).toHaveCount(0);
});

test('@smoke settings that browser storage cannot keep say so once, and save again when it can', async ({
    page,
}) => {
    await page.addInitScript(() => {
        localStorage.clear();
        const setItem = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key: string, value: string) {
            if (Reflect.get(window, 'storageWorks') !== true)
                throw new DOMException('Quota exceeded', 'QuotaExceededError');
            setItem.call(this, key, value);
        };
    });
    const storedLayerHeight = () =>
        page.evaluate(
            () => JSON.parse(localStorage.getItem('kromacut:3d-print-settings') ?? '{}').layerHeight
        );
    const note = page.getByTestId('settings-not-saved-note');
    await page.goto('/app');
    await page.getByRole('button', { name: '3D model', exact: true }).click();
    await expect(page.getByTestId('print-layer-height')).toBeVisible();
    // Nothing is lost yet.
    await expect(note).toBeHidden();

    await setPrintSetting(page, 'print-layer-height', '0.08');
    await expect(note).toHaveText('Settings not saved. Browser storage is full or blocked.');
    await note.getByRole('button', { name: 'Close' }).click();
    await setPrintSetting(page, 'print-layer-height', '0.1');
    await expect(note).toBeHidden();

    await page.evaluate(() => Object.assign(window, { storageWorks: true }));
    await setPrintSetting(page, 'print-layer-height', '0.16');
    await expect.poll(storedLayerHeight).toBe(0.16);
    // The Auto-paint settings that failed to save before go along with the next change.
    expect(await page.evaluate(() => localStorage.getItem('kromacut.autopaint.v1'))).not.toBeNull();
    await expect(note).toBeHidden();
    await page.evaluate(() => Object.assign(window, { storageWorks: false }));
    await setPrintSetting(page, 'print-layer-height', '0.2');
    await expect(note).toBeVisible();
    expect(await storedLayerHeight()).toBe(0.16);
    // Back to what the page loaded with, which is not stored either.
    await setPrintSetting(page, 'print-layer-height', '0.12');
    await expect(note).toBeVisible();
    // Back to what is stored: nothing is unsaved.
    await setPrintSetting(page, 'print-layer-height', '0.16');
    await expect(note).toBeHidden();
});
