import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { decodeProject } from '../../src/lib/projectFile';
import { openWithSample, SAMPLE_IMAGE_PATH } from './helpers/sampleImage';
import { dropFile, makeRectsPngFile } from './helpers/testImages';
import {
    currentSize,
    resizeApply,
    undoButton,
    chooseProjectAction,
    resizeToHalf,
    scaleToHalf,
    imageToolsApply,
    swatchTitles,
} from './helpers/workspace';

interface HeldEncoding {
    holdNextEncoding: boolean;
    releaseEncoding?: () => void;
}
const previewCanvas = (page: Page) => page.getByTestId('image-dropzone').locator('canvas').first();
const previewPixels = (page: Page) =>
    previewCanvas(page).evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
const contrastSlider = (page: Page) => page.getByRole('slider', { name: 'Contrast', exact: true });

const image = (page: Page, size: number) =>
    makeRectsPngFile(page, `${size}.png`, size, size, [
        [0, 0, size, size, '#000000'],
        [size / 2, 0, size / 2, size, '#ffffff'],
    ]);

const dispatchCtrlKey = (page: Page, key: string, code: string) =>
    page.evaluate(
        ({ key, code }) =>
            window.dispatchEvent(
                new KeyboardEvent('keydown', {
                    key,
                    code,
                    ctrlKey: true,
                    bubbles: true,
                    cancelable: true,
                })
            ),
        { key, code }
    );
async function holdNextEncoding(page: Page) {
    await page.evaluate(() => {
        (window as unknown as HeldEncoding).holdNextEncoding = true;
    });
}
/** The next image to load waits for `releaseEncoding`. */
async function holdNextImage(page: Page) {
    await page.evaluate(() => {
        const decode = window.createImageBitmap;
        window.createImageBitmap = (async (...args: Parameters<typeof createImageBitmap>) => {
            window.createImageBitmap = decode;
            await new Promise<void>((resolve) => {
                (window as unknown as HeldEncoding).releaseEncoding = resolve;
            });
            return decode(...args);
        }) as typeof createImageBitmap;
    });
}
async function waitForEncoding(page: Page) {
    await expect
        .poll(() => page.evaluate(() => !!(window as unknown as HeldEncoding).releaseEncoding))
        .toBe(true);
}
async function releaseEncoding(page: Page) {
    await page.evaluate(() => (window as unknown as HeldEncoding).releaseEncoding?.());
}
/** Drags across the image at `height`, a share of the canvas. */
async function drawStroke(page: Page, height: number) {
    const box = (await previewCanvas(page).boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * height);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * height, { steps: 8 });
    await page.mouse.up();
}
/** Draws a brush stroke across the image and holds the encode that saves it. */
async function strokeStillSaving(page: Page) {
    const brush = page.getByTestId('touchup-tool-brush');
    if ((await brush.getAttribute('aria-pressed')) !== 'true') await brush.click();
    await holdNextEncoding(page);
    await drawStroke(page, 0.5);
    await waitForEncoding(page);
}
/** Makes React render its deferred updates some frames late, as on a busy machine. */
async function renderLate(page: Page) {
    await page.evaluate(() => {
        const post = MessagePort.prototype.postMessage;
        MessagePort.prototype.postMessage = function (...args: unknown[]) {
            setTimeout(() => post.apply(this, args as Parameters<typeof post>), 60);
        };
    });
}
/** The undo history of the project file Save project downloads. */
async function savedHistory(page: Page, whileSaving?: () => Promise<void>) {
    const download = page.waitForEvent('download');
    await chooseProjectAction(page, 'Save project');
    await whileSaving?.();
    const bytes = await readFile((await (await download).path())!);
    return (await decodeProject(new Blob([new Uint8Array(bytes)]))).history!;
}
async function blur(page: Page) {
    await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
}
// Reloads and loads the 1024x1024 sample with `navigator.platform` reporting `platform`.
async function reloadAs(page: Page, platform: string) {
    await page.addInitScript(
        (value) => Object.defineProperty(Navigator.prototype, 'platform', { get: () => value }),
        platform
    );
    await page.reload();
    // Whatever the reload restored, continue on the 1024×1024 sample.
    await page.getByTestId('image-file-input').setInputFiles(SAMPLE_IMAGE_PATH);
    await expect(currentSize(page)).toContainText('1024 × 1024');
    await expect(imageToolsApply(page)).toBeEnabled();
}

test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
        localStorage.clear();
        const state = window as unknown as HeldEncoding;
        const toBlob = HTMLCanvasElement.prototype.toBlob;
        HTMLCanvasElement.prototype.toBlob = function (...args: Parameters<typeof toBlob>) {
            if (!state.holdNextEncoding) return toBlob.apply(this, args);
            state.holdNextEncoding = false;
            state.releaseEncoding = () => {
                delete state.releaseEncoding;
                toBlob.apply(this, args);
            };
        };
    });
    await openWithSample(page);
    await expect(currentSize(page)).toContainText('1024 × 1024');
    // A new image starts a new project, so each test begins with an empty history.
    await page.getByTestId('image-file-input').setInputFiles(await image(page, 64));
    await expect(currentSize(page)).toContainText('64 × 64');
    await expect(imageToolsApply(page)).toBeEnabled();
    await expect(undoButton(page)).toBeDisabled();
});

for (const modifier of ['Control', 'Meta']) {
    test(`@smoke ${modifier}+Z uses 2D history and respects fields, drafts, crop and 3D`, async ({
        page,
    }) => {
        await resizeToHalf(page);
        await expect(currentSize(page)).toContainText('32 × 32');
        await blur(page);
        await page.keyboard.press(`${modifier}+z`);
        await expect(currentSize(page)).toContainText('64 × 64');
        await page.keyboard.press(`${modifier}+Shift+z`);
        await expect(currentSize(page)).toContainText('32 × 32');

        // All editable targets retain their native editing shortcuts.
        for (const kind of ['text', 'number', 'textarea', 'select', 'contenteditable']) {
            await page.evaluate((kind) => {
                const el = document.createElement(
                    kind === 'textarea' || kind === 'select'
                        ? kind
                        : kind === 'contenteditable'
                          ? 'div'
                          : 'input'
                );
                el.id = 'shortcut-focus';
                if (el instanceof HTMLInputElement) el.type = kind;
                if (kind === 'contenteditable') el.contentEditable = 'true';
                document.body.append(el);
                el.focus();
            }, kind);
            await page.keyboard.press(`${modifier}+z`);
            await expect(currentSize(page)).toContainText('32 × 32');
            await page.locator('#shortcut-focus').evaluate((el) => el.remove());
        }
        await page.getByTitle('Create new palette', { exact: true }).click();
        const dialog = page.getByRole('alertdialog');
        await expect(dialog).toBeVisible();
        await dialog.getByRole('textbox').first().fill('Unsaved palette');
        // Focus a button: modal protection must not depend on a focused text input.
        await dialog.getByRole('button', { name: 'Cancel', exact: true }).focus();
        await page.keyboard.press(`${modifier}+z`);
        await expect(currentSize(page)).toContainText('32 × 32');
        await expect(dialog).toBeVisible();
        await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();

        await page.getByRole('button', { name: 'Crop', exact: true }).click();
        await blur(page);
        await page.keyboard.press(`${modifier}+z`);
        await expect(currentSize(page)).toContainText('32 × 32');
        await page.getByRole('button', { name: 'Cancel crop', exact: true }).click();
        await page.getByRole('button', { name: '3D model', exact: true }).click();
        await blur(page);
        await page.keyboard.press(`${modifier}+z`);
        await page.getByRole('button', { name: '2D image', exact: true }).click();
        await expect(currentSize(page)).toContainText('32 × 32');
        await blur(page);
        await page.keyboard.press(`${modifier}+z`);
        await expect(currentSize(page)).toContainText('64 × 64');
    });
}

test('@smoke Ctrl+Y redoes in 2D, respects fields and follows the physical Y key', async ({
    page,
}) => {
    // Pin a Windows platform so the test does not depend on the host OS.
    await reloadAs(page, 'Win32');
    const redo = page.locator('button[aria-label="Redo"]');
    await resizeToHalf(page);
    await expect(currentSize(page)).toContainText('512 × 512');
    await blur(page);
    await page.keyboard.press('Control+z');
    await expect(currentSize(page)).toContainText('1024 × 1024');
    await expect(redo).toBeEnabled();

    // A text field keeps its own redo shortcut. History updates within the key event,
    // unlike the decoded image size, so read the Redo button once after each press.
    await page.evaluate(() => {
        const input = document.createElement('input');
        input.id = 'shortcut-focus';
        document.body.append(input);
        input.focus();
    });
    await page.keyboard.press('Control+y');
    expect(await redo.isEnabled()).toBe(true);
    await page.locator('#shortcut-focus').evaluate((el) => el.remove());

    // Only plain Ctrl+Y is redo: Meta+Y and Ctrl+Shift+Y are not.
    await blur(page);
    await page.keyboard.press('Meta+y');
    expect(await redo.isEnabled()).toBe(true);
    await page.keyboard.press('Control+Shift+y');
    expect(await redo.isEnabled()).toBe(true);
    await expect(currentSize(page)).toContainText('1024 × 1024');

    await page.keyboard.press('Control+y');
    await expect(currentSize(page)).toContainText('512 × 512');
    await expect(redo).toBeDisabled();

    // A Ukrainian layout reports `н` for the physical Y key.
    await page.keyboard.press('Control+z');
    await expect(currentSize(page)).toContainText('1024 × 1024');
    await dispatchCtrlKey(page, 'н', 'KeyY');
    await expect(currentSize(page)).toContainText('512 × 512');
    await expect(redo).toBeDisabled();
});

test('@smoke Ctrl+Y does not redo on macOS', async ({ page }) => {
    await reloadAs(page, 'MacIntel');
    const redo = page.locator('button[aria-label="Redo"]');
    await resizeToHalf(page);
    await expect(currentSize(page)).toContainText('512 × 512');
    await blur(page);
    await page.keyboard.press('Meta+z');
    await expect(currentSize(page)).toContainText('1024 × 1024');
    await page.keyboard.press('Control+y');
    expect(await redo.isEnabled()).toBe(true);
    await page.keyboard.press('Meta+y');
    expect(await redo.isEnabled()).toBe(true);
    await expect(currentSize(page)).toContainText('1024 × 1024');
    await page.keyboard.press('Meta+Shift+z');
    await expect(currentSize(page)).toContainText('512 × 512');
});

for (const operation of ['quantize', 'dedither']) {
    test(`@smoke ${operation} refuses imports, competing edits and history shortcuts`, async ({
        page,
    }) => {
        const input = page.getByTestId('image-file-input');
        const rejectedFile = await image(page, 48);
        await scaleToHalf(page);
        await expect(resizeApply(page)).toBeEnabled();
        await holdNextEncoding(page);
        await page.getByTestId(`${operation}-apply`).click();
        await waitForEncoding(page);
        await expect(input).toBeDisabled();
        await expect(resizeApply(page)).toBeDisabled();
        await expect(page.getByTestId('threshold-open')).toBeDisabled();
        await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
        await expect(
            page.getByRole('button', { name: 'Remove image', exact: true })
        ).toBeDisabled();
        // Programmatic change events must be guarded too, even when disabled UI is bypassed.
        await input.setInputFiles(rejectedFile);
        await dropFile(page, page.getByTestId('image-dropzone'), {
            ...rejectedFile,
            name: 'dropped.png',
        });
        await blur(page);
        await page.keyboard.press('Control+z');
        await page.keyboard.press('Meta+Shift+z');
        await expect(currentSize(page)).toContainText('64 × 64');
        await releaseEncoding(page);
        await expect(input).toBeEnabled();
        await expect(page.getByTestId('threshold-open')).toBeEnabled();
        await expect(page.getByTestId(`${operation}-apply`)).toBeEnabled();
        // The processing result is the only step: the refused files added none.
        await page.getByRole('button', { name: 'Undo', exact: true }).click();
        await expect(currentSize(page)).toContainText('64 × 64');
        await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
    });
}

test('@smoke late resize is discarded after import', async ({ page }) => {
    const file = await image(page, 48);
    await holdNextEncoding(page);
    await resizeToHalf(page);
    await waitForEncoding(page);
    await page.getByTestId('image-file-input').setInputFiles(file);
    await expect(currentSize(page)).toContainText('48 × 48');
    // A stale resize that slipped past its guard would decode and encode again,
    // so re-arm the hold before releasing the first encode.
    await page.evaluate(() => {
        const state = window as unknown as HeldEncoding;
        const release = state.releaseEncoding;
        state.holdNextEncoding = true;
        release?.();
    });
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => !!(window as unknown as HeldEncoding).releaseEncoding)).toBe(
        false
    );
    await page.evaluate(() => {
        (window as unknown as HeldEncoding).holdNextEncoding = false;
    });
    await expect(imageToolsApply(page)).toBeEnabled();
    await expect(currentSize(page)).toContainText('48 × 48');
    // The import started a fresh history; a late resize would have added a step.
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
});

const slowEdits: Record<string, (page: Page) => Promise<void>> = {
    resize: resizeToHalf,
    crop: async (page) => {
        await page.getByRole('button', { name: 'Crop', exact: true }).click();
        await holdNextEncoding(page);
        await page.getByRole('button', { name: 'Apply crop', exact: true }).click();
    },
    rotateLeft: async (page) => {
        await page.getByRole('button', { name: 'Rotate or flip' }).click();
        await page.getByRole('button', { name: 'Rotate left' }).click();
    },
};
for (const [type, edit] of Object.entries(slowEdits)) {
    for (const next of ['quantize', 'dedither']) {
        test(`@smoke ${next} clicked while a ${type} is saved keeps both edits`, async ({
            page,
        }) => {
            await holdNextEncoding(page);
            await edit(page);
            await waitForEncoding(page);
            const clicked = page.getByTestId(`${next}-apply`).click();
            // Long enough for the click to start the edit, if it could.
            await page.waitForTimeout(300);
            await releaseEncoding(page);
            await clicked;
            await expect(undoButton(page)).toHaveAttribute(
                'title',
                next === 'quantize' ? 'Undo Reduce colors' : 'Undo Dedither'
            );

            const history = await savedHistory(page);
            expect(history.past).toMatchObject([{ kind: 'image' }, { kind: 'op', op: { type } }]);
            expect(history.current).toMatchObject({ kind: 'op', op: { type: next } });
        });
    }
}

test('@smoke Undo pressed while a resize is saved takes back neither it nor the step before', async ({
    page,
}) => {
    await slowEdits.rotateLeft(page);
    await expect(undoButton(page)).toHaveAttribute('title', 'Undo Rotate left');
    await holdNextEncoding(page);
    await resizeToHalf(page);
    await waitForEncoding(page);
    await blur(page);
    await dispatchCtrlKey(page, 'z', 'KeyZ');
    await releaseEncoding(page);
    await expect(currentSize(page)).toContainText('32 × 32');
    await undoButton(page).click();
    await expect(currentSize(page)).toContainText('64 × 64');
    // The turn.
    await expect(undoButton(page)).toBeEnabled();
});

test('@smoke Crop opened while a turn is saved crops the turned image', async ({ page }) => {
    await holdNextEncoding(page);
    await slowEdits.rotateLeft(page);
    await waitForEncoding(page);
    await page.getByRole('button', { name: 'Crop', exact: true }).click();
    await page.waitForTimeout(300);
    await releaseEncoding(page);
    await page.getByRole('button', { name: 'Apply crop', exact: true }).click();
    await expect(undoButton(page)).toHaveAttribute('title', 'Undo Crop');
    const history = await savedHistory(page);
    expect(history.past).toMatchObject([
        { kind: 'image' },
        { kind: 'op', op: { type: 'rotateLeft' } },
    ]);
});

for (const reenter of [false, true]) {
    test(`@smoke Cancel Crop discards a crop still saving${reenter ? ' after crop is reopened' : ''}`, async ({
        page,
    }) => {
        const undo = undoButton(page);
        const redo = page.locator('button[aria-label="Redo"]');
        await page.getByRole('button', { name: 'Crop', exact: true }).click();
        await holdNextEncoding(page);
        await page.getByRole('button', { name: 'Apply crop', exact: true }).click();
        await waitForEncoding(page);
        await page.getByRole('button', { name: 'Cancel crop', exact: true }).click();
        // An older save must not land in a later crop session either.
        if (reenter) await page.getByRole('button', { name: 'Crop', exact: true }).click();
        await releaseEncoding(page);
        await page.waitForTimeout(300);
        await expect(page.getByRole('button', { name: 'Cancel crop', exact: true })).toHaveCount(
            reenter ? 1 : 0
        );
        await expect(currentSize(page)).toContainText('64 × 64');
        await expect(redo).toBeDisabled();
        if (reenter) await page.getByRole('button', { name: 'Cancel crop', exact: true }).click();
        // History is still empty after the import: the crop added no step.
        await expect(undo).toBeDisabled();
        await expect(currentSize(page)).toContainText('64 × 64');
    });
}

for (const strokeSaving of [false, true]) {
    test(`@smoke an import started before processing cannot land ${strokeSaving ? 'while it waits for a stroke' : 'after processing completes'}`, async ({
        page,
    }) => {
        await page.evaluate(() => {
            const w = window as unknown as {
                releaseImport?: () => void;
                staleBitmapClosed: boolean;
            };
            w.staleBitmapClosed = false;
            const create = window.createImageBitmap.bind(window);
            window.createImageBitmap = (async (...args: Parameters<typeof createImageBitmap>) => {
                const bitmap = await create(...args);
                if (args[0] instanceof File && args[0].name === '48.png') {
                    const close = bitmap.close.bind(bitmap);
                    bitmap.close = () => {
                        w.staleBitmapClosed = true;
                        close();
                    };
                    await new Promise<void>((resolve) => {
                        w.releaseImport = resolve;
                    });
                }
                return bitmap;
            }) as typeof window.createImageBitmap;
        });
        await page.getByTestId('image-file-input').setInputFiles(await image(page, 48));
        await expect
            .poll(() =>
                page.evaluate(
                    () => !!(window as unknown as { releaseImport?: () => void }).releaseImport
                )
            )
            .toBe(true);
        if (strokeSaving) await strokeStillSaving(page);
        else await holdNextEncoding(page);
        await page.getByTestId('quantize-apply').click();
        const finish = async () => {
            await waitForEncoding(page);
            await releaseEncoding(page);
            await expect(page.getByTestId('quantize-apply')).toBeEnabled();
            await expect(undoButton(page)).toBeEnabled();
        };
        if (!strokeSaving) await finish();
        await page.evaluate(() =>
            (window as unknown as { releaseImport: () => void }).releaseImport()
        );
        await expect
            .poll(() =>
                page.evaluate(
                    () => (window as unknown as { staleBitmapClosed: boolean }).staleBitmapClosed
                )
            )
            .toBe(true);
        await expect(currentSize(page)).toContainText('64 × 64');
        if (strokeSaving) {
            await finish();
            await undoButton(page).click();
        }
        // Only the quantize, and the stroke, are in history; the import neither landed nor reset it.
        await page.getByRole('button', { name: 'Undo', exact: true }).click();
        await expect(currentSize(page)).toContainText('64 × 64');
        await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
    });
}

for (const operation of ['quantize', 'dedither']) {
    test(`@smoke a text draft survives ${operation} without output and still commits to history`, async ({
        page,
    }) => {
        const preview = previewCanvas(page);
        const pixels = () => previewPixels(page);
        const before = await pixels();
        await page.getByTestId('touchup-tool-text').click();
        const box = (await preview.boundingBox())!;
        await preview.click({ position: { x: box.width / 2, y: box.height / 2 } });
        const text = page.getByRole('textbox', { name: 'Text to place on the image', exact: true });
        await text.fill('TT');
        await page.evaluate(() => {
            const w = window as unknown as { failProcessingEncode: boolean };
            w.failProcessingEncode = true;
            const toBlob = HTMLCanvasElement.prototype.toBlob;
            HTMLCanvasElement.prototype.toBlob = function (callback, type, quality) {
                if (w.failProcessingEncode) {
                    queueMicrotask(() => callback(null));
                    return;
                }
                toBlob.call(this, callback, type, quality);
            };
        });
        await page.getByTestId(`${operation}-apply`).click();
        await expect(page.getByTestId(`${operation}-apply`)).toBeEnabled();
        await expect(text).toBeVisible();
        await expect(text).toHaveValue('TT');
        await expect.poll(pixels).toBe(before);
        await page.evaluate(() => {
            (window as unknown as { failProcessingEncode: boolean }).failProcessingEncode = false;
        });
        await page.getByTestId('touchup-text-apply').click();
        await expect(text).toHaveCount(0);
        // Swatch recomputation follows the history commit, not just the live rasterization.
        await expect(
            page.getByTitle('#000000  alpha:255  count:2048', { exact: true })
        ).toHaveCount(0);
        await expect.poll(async () => (await pixels()) !== before).toBe(true);
        await page.getByRole('button', { name: 'Undo', exact: true }).click();
        await expect.poll(pixels).toBe(before);
        // The text is the only step: the failed processing added none.
        await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
    });
}

interface ProcessingEncodes {
    failProcessingEncode: boolean;
    failPatched?: boolean;
    /** For each image read, the rows that differ from the clean fixture. */
    processingInputs: number[][];
}
const processingInputs = (page: Page) =>
    page.evaluate(() => (window as unknown as ProcessingEncodes).processingInputs);

async function failProcessingEncodes(page: Page, fail: boolean) {
    await page.evaluate((fail) => {
        const w = window as unknown as ProcessingEncodes;
        w.failProcessingEncode = fail;
        if (w.failPatched) return;
        w.failPatched = true;
        w.processingInputs = [];

        // Detect the clean 64x64 black/white fixture before quantize or
        // dedither edits it. Both rendering paths are exercised elsewhere.
        const recordInput = (canvas: HTMLCanvasElement) => {
            if (canvas.width !== 64 || canvas.height !== 64) return;
            const data = canvas.getContext('2d')!.getImageData(0, 0, 64, 64).data;
            const rows = new Set<number>();
            data.forEach((value, i) => {
                const pixel = Math.floor(i / 4);
                const clean = i % 4 === 3 || pixel % 64 >= 32 ? 255 : 0;
                if (value !== clean) rows.add(Math.floor(pixel / 64));
            });
            w.processingInputs.push([...rows]);
        };
        const toBlob = HTMLCanvasElement.prototype.toBlob;
        HTMLCanvasElement.prototype.toBlob = function (callback, type, quality) {
            if (w.failProcessingEncode) {
                recordInput(this);
                queueMicrotask(() => callback(null));
                return;
            }
            toBlob.call(this, callback, type, quality);
        };
        const NativeWorker = Worker;
        window.Worker = class extends NativeWorker {
            constructor(url: URL | string, options?: WorkerOptions) {
                super(url, options);
                if (!String(url).includes('imageEditing.worker')) return;
                this.addEventListener('message', (event) => {
                    const { id, kind, image } = event.data;
                    if (!w.failProcessingEncode || kind !== 'result' || !(image instanceof Blob))
                        return;
                    event.stopImmediatePropagation();
                    void createImageBitmap(image).then((bitmap) => {
                        try {
                            const canvas = document.createElement('canvas');
                            canvas.width = bitmap.width;
                            canvas.height = bitmap.height;
                            canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
                            recordInput(canvas);
                        } finally {
                            bitmap.close();
                            this.dispatchEvent(
                                new MessageEvent('message', {
                                    data: { id, kind: 'error', message: 'Test encode failure' },
                                })
                            );
                        }
                    });
                });
            }
        };
    }, fail);
}

for (const operation of ['quantize', 'dedither']) {
    test(`@smoke ${operation} waits for a brush stroke that is still being saved`, async ({
        page,
    }) => {
        const pixels = () => previewPixels(page);
        const before = await pixels();
        await page.getByTestId('touchup-tool-brush').click();
        // An earlier step, so there is something to undo during the wait.
        await drawStroke(page, 0.2);
        await expect(undoButton(page)).toBeEnabled();
        const first = await pixels();
        await strokeStillSaving(page);
        await expect.poll(pixels).not.toBe(first);
        const stroked = await pixels();

        await failProcessingEncodes(page, true);
        await page.getByTestId(`${operation}-apply`).click();
        // Until the stroke is in history nothing reads the image, and nothing else changes it.
        await expect(undoButton(page)).toBeDisabled();
        await expect(page.getByRole('button', { name: 'Remove image' })).toBeDisabled();
        await page.keyboard.press('Control+z');
        // A dab, because a drag moves the view while the brush is paused.
        const box = (await previewCanvas(page).boundingBox())!;
        await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.8);
        expect(await pixels()).toBe(stroked);
        expect(await processingInputs(page)).toEqual([]);
        await releaseEncoding(page);
        // The held stroke crosses the middle, the earlier one does not.
        await expect.poll(() => processingInputs(page)).toEqual([expect.arrayContaining([32])]);
        await expect(page.getByTestId(`${operation}-apply`)).toBeEnabled();
        await failProcessingEncodes(page, false);

        // Processing produced nothing, and the stroke it read is an Undo step of its own.
        await expect.poll(pixels).toBe(stroked);
        await undoButton(page).click();
        await expect.poll(pixels).toBe(first);
        await undoButton(page).click();
        await expect.poll(pixels).toBe(before);
        await expect(undoButton(page)).toBeDisabled();
    });

    test(`@smoke ${operation} after a stroke still being saved is saved as its own step`, async ({
        page,
    }) => {
        const tab3d = page.getByRole('button', { name: '3D model', exact: true });
        await renderLate(page);
        await strokeStillSaving(page);
        await page.getByTestId(`${operation}-apply`).click();
        // Leaving 2D waits too, so it drops neither the stroke nor the edit.
        await tab3d.click();
        await expect(tab3d).toHaveAttribute('aria-pressed', 'false');
        await releaseEncoding(page);
        await expect(tab3d).toHaveAttribute('aria-pressed', 'true');
        await page.getByRole('button', { name: '2D image', exact: true }).click();
        await expect(page.getByTestId(`${operation}-apply`)).toBeEnabled();
        await expect(undoButton(page)).toBeEnabled();

        const history = await savedHistory(page);
        expect(history.past.map((step) => step.kind)).toEqual(['image', 'patch']);
        expect(history.current).toMatchObject({ kind: 'op', op: { type: operation } });
    });

    test(`@smoke ${operation} right after a stroke is saved, before it renders, still runs`, async ({
        page,
    }) => {
        await renderLate(page);
        await strokeStillSaving(page);
        await page.getByTestId(`${operation}-apply`).evaluate((button: HTMLButtonElement) => {
            const create = URL.createObjectURL;
            // The saved stroke's image gets its URL as it enters the history.
            URL.createObjectURL = (source) => {
                URL.createObjectURL = create;
                setTimeout(() => button.click(), 10);
                return create.call(URL, source);
            };
        });
        await releaseEncoding(page);
        const label = operation === 'dedither' ? 'Dedither' : 'Reduce colors';
        await expect(undoButton(page)).toHaveAttribute('title', `Undo ${label}`);

        const history = await savedHistory(page);
        expect(history.past.map((step) => step.kind)).toEqual(['image', 'patch']);
    });

    test(`@smoke opening 3D right after ${operation} starts does not drop it`, async ({ page }) => {
        const tab3d = page.getByRole('button', { name: '3D model', exact: true });
        const other = await tab3d.elementHandle();
        await page
            .getByTestId(`${operation}-apply`)
            .evaluate(async (button: HTMLButtonElement, tab3d) => {
                button.click();
                for (let i = 0; i < 20; i++) await Promise.resolve();
                (tab3d as HTMLElement).click();
            }, other);
        await expect(tab3d).toHaveAttribute('aria-pressed', 'true');
        await page.getByRole('button', { name: '2D image', exact: true }).click();
        const label = operation === 'dedither' ? 'Dedither' : 'Reduce colors';
        await expect(undoButton(page)).toHaveAttribute('title', `Undo ${label}`);
    });

    test(`@smoke a touch-up right after ${operation} starts does not get into it`, async ({
        page,
    }) => {
        const before = await previewPixels(page);
        await page.getByTestId('touchup-tool-fill').click();
        const box = (await previewCanvas(page).boundingBox())!;
        await failProcessingEncodes(page, true);
        await renderLate(page);
        // The press lands once the edit has its lock, but before it reads the image.
        await page.getByTestId(`${operation}-apply`).evaluate(
            async (button: HTMLButtonElement, [clientX, clientY]) => {
                button.click();
                for (let i = 0; i < 20; i++) await Promise.resolve();
                document
                    .elementFromPoint(clientX, clientY)!
                    .dispatchEvent(
                        new PointerEvent('pointerdown', { bubbles: true, clientX, clientY })
                    );
            },
            [box.x + box.width * 0.75, box.y + box.height * 0.5]
        );
        await expect.poll(() => processingInputs(page)).toEqual([[]]);
        await expect(page.getByTestId(`${operation}-apply`)).toBeEnabled();
        expect(await previewPixels(page)).toBe(before);
        await expect(undoButton(page)).toBeDisabled();
    });

    test(`@smoke a brush stroke in progress stops when ${operation} starts`, async ({ page }) => {
        const preview = previewCanvas(page);
        const pixels = () => previewPixels(page);
        const before = await pixels();
        await page.getByTestId('touchup-tool-brush').click();
        const box = (await preview.boundingBox())!;
        await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.3);
        await page.mouse.down();
        await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.3, { steps: 8 });
        await expect.poll(pixels).not.toBe(before);

        // Start processing while the pointer is still down. The stroke must be gone before the
        // processing state renders.
        await failProcessingEncodes(page, true);
        await renderLate(page);
        await page
            .getByTestId(`${operation}-apply`)
            .evaluate((button: HTMLButtonElement) => button.click());
        await expect.poll(() => processingInputs(page)).toEqual([[]]);
        await expect(page.getByTestId(`${operation}-apply`)).toBeEnabled();
        await failProcessingEncodes(page, false);
        await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.7, { steps: 8 });
        await page.mouse.up();

        await expect.poll(pixels).toBe(before);
        await page.getByTestId('touchup-tool-brush').click();
        // Neither the stroke nor the processing added a step to the fresh history.
        await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
        await expect.poll(pixels).toBe(before);
    });
}

test('@smoke Ctrl+Z ignores an open select list and follows the physical Z key', async ({
    page,
}) => {
    await resizeToHalf(page);
    await expect(currentSize(page)).toContainText('32 × 32');
    await page.getByRole('combobox').first().click();
    await expect(page.getByRole('listbox')).toBeVisible();
    // The open select hides the rest of the page from the accessibility tree.
    const redo = page.locator('button[aria-label="Redo"]');
    await page.keyboard.press('Control+z');
    // History updates within the key event, unlike the decoded image size, so read it
    // once instead of letting an auto-waiting assertion pass before an undo lands.
    expect(await redo.isDisabled()).toBe(true);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('listbox')).toHaveCount(0);
    await expect(currentSize(page)).toContainText('32 × 32');
    await expect(redo).toBeDisabled();

    // A Ukrainian layout reports `я` for the physical Z key.
    await blur(page);
    await dispatchCtrlKey(page, 'я', 'KeyZ');
    await expect(currentSize(page)).toContainText('64 × 64');
    await expect(redo).toBeEnabled();
});

const everyRow = Array.from({ length: 64 }, (_, row) => row);

test('@smoke a keyboard adjustment commits before dedither takes the edit lock', async ({
    page,
}) => {
    const before = await previewPixels(page);
    await contrastSlider(page).focus();
    // Minimum contrast turns the black and white fixture grey.
    await page.keyboard.press('Home');
    // Clicking Dedither blurs the slider first; its commit must not wait a frame.
    await failProcessingEncodes(page, true);
    await page.getByTestId('dedither-apply').click();
    await expect(page.getByTestId('dedither-apply')).toBeEnabled();
    await failProcessingEncodes(page, false);
    // Processing read the adjusted image, and the preview shows the slider's value.
    expect(await processingInputs(page)).toEqual([everyRow]);
    await expect.poll(() => previewPixels(page)).not.toBe(before);
});

test('@smoke a drag commit still pending a frame lands before dedither takes the edit lock', async ({
    page,
}) => {
    const before = await previewPixels(page);
    await contrastSlider(page).focus();
    await page.keyboard.press('Home');
    await failProcessingEncodes(page, true);
    // Release the drag, then move focus and click within the same frame, before the
    // slider's deferred commit runs.
    await page.getByTestId('dedither-apply').evaluate((button: HTMLButtonElement) => {
        window.dispatchEvent(new PointerEvent('pointerup'));
        button.focus();
        button.click();
    });
    await expect(page.getByTestId('dedither-apply')).toBeEnabled();
    await failProcessingEncodes(page, false);
    expect(await processingInputs(page)).toEqual([everyRow]);
    await expect.poll(() => previewPixels(page)).not.toBe(before);
});

test('@smoke a slider value React has not rendered yet still commits on blur', async ({ page }) => {
    const before = await previewPixels(page);
    const slider = contrastSlider(page);
    await slider.focus();
    await failProcessingEncodes(page, true);
    // Change the value, move focus and click in one task, before React renders the change.
    await slider.evaluate((thumb: HTMLElement) => {
        thumb.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true })
        );
        const button = document.querySelector<HTMLButtonElement>('[data-testid="dedither-apply"]')!;
        button.focus();
        button.click();
    });
    await expect(page.getByTestId('dedither-apply')).toBeEnabled();
    await failProcessingEncodes(page, false);
    expect(await processingInputs(page)).toEqual([everyRow]);
    await expect.poll(() => previewPixels(page)).not.toBe(before);
});

test('@smoke a stroke drawn while a resize is saved does not take its place', async ({ page }) => {
    await page.getByTestId('touchup-tool-brush').click();
    await holdNextEncoding(page);
    await resizeToHalf(page);
    await waitForEncoding(page);
    await drawStroke(page, 0.5);
    await releaseEncoding(page);
    await expect(currentSize(page)).toContainText('32 × 32');
    await expect(page.getByTestId('dedither-apply')).toBeEnabled();

    const history = await savedHistory(page);
    expect(history.past).toMatchObject([{ kind: 'image' }]);
    expect(history.current).toMatchObject({ kind: 'op', op: { type: 'resize' } });
});

test('@smoke a history step picked before an edit does not take the image from it', async ({
    page,
}) => {
    await resizeToHalf(page);
    await expect(currentSize(page)).toContainText('32 × 32');
    await expect(imageToolsApply(page)).toBeEnabled();
    await strokeStillSaving(page);
    await page.getByTestId('history-menu').click();
    const steps = page.getByRole('dialog', { name: 'History' }).getByRole('button');
    await steps.first().click();
    await page.getByTestId('dedither-apply').click();
    await releaseEncoding(page);
    await expect(page.getByTestId('dedither-apply')).toBeEnabled();

    const history = await savedHistory(page);
    expect(history.past.map((step) => step.kind)).toEqual(['image', 'op', 'patch']);
    expect(history.current).toMatchObject({ kind: 'op', op: { type: 'dedither' } });
    expect(history.future).toEqual([]);
});

test('@smoke dedither waits for the image of a stroke to decode', async ({ page }) => {
    await page.getByTestId('touchup-tool-brush').click();
    await holdNextImage(page);
    await drawStroke(page, 0.5);
    await waitForEncoding(page);
    await expect(undoButton(page)).toBeEnabled();
    await page.getByTestId('dedither-apply').click();
    await releaseEncoding(page);
    await expect(undoButton(page)).toHaveAttribute('title', 'Undo Dedither');
});

test('@smoke a text still waiting for its font does not replace a newer draft', async ({
    page,
}) => {
    await page.evaluate(() => {
        const { fonts } = document;
        fonts.check = () => false;
        fonts.load = () =>
            new Promise((resolve) => {
                (window as unknown as { fontLoaded: () => void }).fontLoaded = () => resolve([]);
            });
    });
    const text = page.getByRole('textbox', { name: 'Text to place on the image', exact: true });
    await page.getByTestId('touchup-tool-text').click();
    const box = (await previewCanvas(page).boundingBox())!;
    await page.mouse.click(box.x + box.width * 0.2, box.y + box.height * 0.2);
    await text.fill('A');
    await page.getByTestId('touchup-text-apply').click();
    await page.mouse.click(box.x + box.width * 0.4, box.y + box.height * 0.6);
    await text.fill('B');
    await failProcessingEncodes(page, true);
    // The font arrives while the edit has its lock.
    await page.getByTestId('dedither-apply').evaluate(async (button: HTMLButtonElement) => {
        button.click();
        for (let i = 0; i < 20; i++) await Promise.resolve();
        (window as unknown as { fontLoaded: () => void }).fontLoaded();
    });
    await expect.poll(() => processingInputs(page)).toEqual([[]]);
    await expect(page.getByTestId('dedither-apply')).toBeEnabled();
    await expect(text).toHaveValue('B');
});

test('@smoke an edit waits for a mark behind a stroke that is still saving', async ({ page }) => {
    await renderLate(page);
    await strokeStillSaving(page);
    await page.getByTestId('touchup-tool-mark').click();
    await drawStroke(page, 0.8);
    await page.getByTestId('dedither-apply').click();
    await releaseEncoding(page);
    await expect(undoButton(page)).toHaveAttribute('title', 'Undo Dedither');

    const history = await savedHistory(page);
    expect(history.past).toMatchObject([
        { kind: 'image' },
        { kind: 'patch' },
        { kind: 'patch', mark: true },
    ]);
    expect(history.current).toMatchObject({ kind: 'op', op: { type: 'dedither' } });
});

test('@smoke an edit does not wait forever for a mark behind a stroke that cannot be decoded', async ({
    page,
}) => {
    await strokeStillSaving(page);
    await page.getByTestId('touchup-tool-mark').click();
    await drawStroke(page, 0.8);
    await page.getByTestId('dedither-apply').click();
    await page.evaluate(() => {
        // The next image to load cannot be decoded, and comes out empty in an <img>.
        const decode = window.createImageBitmap;
        window.createImageBitmap = () => {
            window.createImageBitmap = decode;
            return Promise.reject(new Error('Decoding failed'));
        };
        const width = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'naturalWidth')!;
        Object.defineProperty(HTMLImageElement.prototype, 'naturalWidth', {
            configurable: true,
            get() {
                Object.defineProperty(HTMLImageElement.prototype, 'naturalWidth', width);
                return 0;
            },
        });
    });
    await releaseEncoding(page);
    await expect(page.getByTestId('dedither-apply')).toBeEnabled();
    await expect(undoButton(page)).toBeEnabled();
});

test('@smoke a resize clicked while a stroke is still saving is saved as a resize step', async ({
    page,
}) => {
    await strokeStillSaving(page);

    // Resize waits for the stroke to land, then records its step from the stroke's image.
    await resizeToHalf(page);
    await releaseEncoding(page);
    await expect(currentSize(page)).toContainText('32 × 32');

    const history = await savedHistory(page);
    expect(history.past.map((step) => step.kind)).toEqual(['image', 'patch']);
    expect(history.current).toMatchObject({ kind: 'op', op: { type: 'resize' } });
});

test('@smoke an edit started while a save waits for a stroke is saved with it', async ({
    page,
}) => {
    await strokeStillSaving(page);
    const history = await savedHistory(page, async () => {
        await page.getByTestId('quantize-apply').click();
        await releaseEncoding(page);
    });
    expect(history.past.map((step) => step.kind)).toEqual(['image', 'patch']);
    expect(history.current).toMatchObject({ kind: 'op', op: { type: 'quantize' } });
});

// Quantize also encodes the image it reads; Dedither reads it through the image worker.
for (const [operation, inputEncodes] of [
    ['quantize', 1],
    ['dedither', 0],
] as const) {
    test(`@smoke ${operation} says so when its result cannot be encoded and changes nothing`, async ({
        page,
    }) => {
        const shades = Array.from({ length: 8 }, (_, i) => `#${`${i * 2}0`.repeat(3)}`.slice(0, 7));
        const file = await makeRectsPngFile(
            page,
            'shades.png',
            32,
            32,
            shades.map((color, i) => [i * 4, 0, 4, 32, color] as const)
        );
        await page.getByTestId('image-file-input').setInputFiles(file);
        await expect(currentSize(page)).toContainText('32 × 32');
        await expect.poll(() => swatchTitles(page)).toHaveLength(8);
        const swatches = await swatchTitles(page);
        const before = await previewPixels(page);
        await page.locator('#final-colors').fill('2');
        await page.locator('#final-colors').press('Tab');
        const alerts: string[] = [];
        page.on('dialog', (dialog) => {
            alerts.push(dialog.message());
            void dialog.accept();
        });

        // The browser gives no PNG when it runs out of memory.
        await page.evaluate((inputEncodes) => {
            let left = inputEncodes;
            const toBlob = HTMLCanvasElement.prototype.toBlob;
            HTMLCanvasElement.prototype.toBlob = function (callback, type, quality) {
                if (left-- > 0) toBlob.call(this, callback, type, quality);
                else queueMicrotask(() => callback(null));
            };
        }, inputEncodes);
        await page.getByTestId(`${operation}-apply`).click();
        await expect.poll(() => alerts).toEqual([expect.stringMatching(/failed\. Try again/)]);
        await expect(page.getByTestId(`${operation}-apply`)).toBeEnabled();
        await expect.poll(() => swatchTitles(page)).toEqual(swatches);
        expect(await previewPixels(page)).toBe(before);
        await expect(undoButton(page)).toBeDisabled();
    });
}
