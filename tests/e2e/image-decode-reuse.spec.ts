import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { waitForClicksAfterDrag } from './helpers/dragEnd';
import { chooseManualPaint } from './helpers/paintMode';
import { uploadRectsPng } from './helpers/testImages';
import {
    collectPageErrors,
    currentSize,
    nudgeAdjustment,
    redoButton,
    undoButton,
    resizeToHalf,
} from './helpers/workspace';

// A Display P3 PNG exported from a color-managed canvas. Its four pixels use
// P3 (0.8, 0.25, 0.6) with alpha 1, 0.75, 0.5, and 0.25. A fixed tagged fixture
// also exercises WebKit platforms that cannot create Display P3 canvases.
const profiledPixels = readFileSync(
    new URL('../assets/translucent-display-p3.png', import.meta.url)
);

type DecodeState = {
    loads: Record<string, number>;
    draws: Record<string, number>;
    urlCloses: Record<string, number>;
    bitmaps: number;
    closes: number;
    encodes: number;
    holdNextEncode: boolean;
    throwNextEncode: boolean;
    failImageLoads: boolean;
    syncEncodes: boolean;
    heldEncodes: BlobCallback[];
    completed: string[];
    hold: boolean;
    held: Array<() => void>;
};

async function instrument(page: Page, fallback = false) {
    await page.addInitScript((fallback) => {
        localStorage.clear();
        const state: DecodeState = {
            loads: {},
            draws: {},
            urlCloses: {},
            bitmaps: 0,
            closes: 0,
            encodes: 0,
            holdNextEncode: false,
            throwNextEncode: false,
            failImageLoads: false,
            syncEncodes: false,
            heldEncodes: [],
            completed: [],
            hold: false,
            held: [],
        };
        (window as unknown as { imageDecodes: DecodeState }).imageDecodes = state;
        const fileUrls = new WeakMap<Blob, string>();
        const validatedUrls = new Set<string>();
        const bitmapUrls = new WeakMap<ImageBitmap, string>();
        const toBlob = HTMLCanvasElement.prototype.toBlob;
        HTMLCanvasElement.prototype.toBlob = function (...args: Parameters<typeof toBlob>) {
            state.encodes++;
            if (state.syncEncodes) {
                const base64 = this.toDataURL('image/png').split(',')[1];
                const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
                args[0](new Blob([bytes], { type: 'image/png' }));
                return;
            }
            if (state.throwNextEncode) {
                state.throwNextEncode = false;
                throw new DOMException('Encoding failed', 'InvalidStateError');
            }
            if (state.holdNextEncode) {
                state.holdNextEncode = false;
                state.heldEncodes.push(args[0]);
                return;
            }
            return toBlob.apply(this, args);
        };
        const createUrl = URL.createObjectURL.bind(URL);
        URL.createObjectURL = (blob) => {
            const url = createUrl(blob);
            state.loads[url] = 0;
            state.draws[url] = 0;
            state.urlCloses[url] = 0;
            if (blob instanceof Blob) fileUrls.set(blob, url);
            return url;
        };
        const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src')!;
        Object.defineProperty(HTMLImageElement.prototype, 'src', {
            ...src,
            set(value: string) {
                if (value in state.loads) state.loads[value]++;
                if (state.failImageLoads && value.startsWith('blob:')) {
                    queueMicrotask(() => this.onerror?.call(this, new Event('error')));
                    return;
                }
                this.addEventListener('load', () => state.completed.push(value), { once: true });
                if (state.hold && value.startsWith('blob:')) {
                    const onload = this.onload;
                    this.onload = (event: Event) => {
                        state.held.push(() => onload?.call(this, event));
                    };
                }
                src.set!.call(this, value);
            },
        });
        const draw = CanvasRenderingContext2D.prototype.drawImage;
        CanvasRenderingContext2D.prototype.drawImage = function (
            this: CanvasRenderingContext2D,
            ...args: Parameters<typeof draw>
        ) {
            const image = args[0];
            if (image instanceof HTMLImageElement && image.src in state.draws) {
                state.draws[image.src]++;
            } else if (bitmapUrls.has(image as ImageBitmap)) {
                state.draws[bitmapUrls.get(image as ImageBitmap)!]++;
            }
            return draw.apply(this, args);
        } as typeof draw;
        if (fallback) {
            Object.defineProperty(window, 'createImageBitmap', { value: undefined });
        } else {
            const bitmap = window.createImageBitmap.bind(window);
            window.createImageBitmap = (async (...args: Parameters<typeof createImageBitmap>) => {
                const url = args[0] instanceof Blob ? fileUrls.get(args[0]) : undefined;
                // Edits are plain Blobs that only history decodes.
                const edited = !(args[0] instanceof File);
                const historyUrl = url && (edited || validatedUrls.has(url)) ? url : undefined;
                // File import checks and history re-decodes have separate owners.
                if (!historyUrl && args[0] instanceof File) {
                    state.bitmaps++;
                    if (url) validatedUrls.add(url);
                }
                if (historyUrl) state.loads[historyUrl]++;
                if (historyUrl && state.failImageLoads) throw new Error('Image load failed');
                const held = historyUrl && state.hold;
                const image = await bitmap(...args);
                if (historyUrl) {
                    bitmapUrls.set(image, historyUrl);
                    state.completed.push(historyUrl);
                }
                const close = image.close.bind(image);
                image.close = () => {
                    if (historyUrl) state.urlCloses[historyUrl]++;
                    else state.closes++;
                    close();
                };
                if (held) await new Promise<void>((resolve) => state.held.push(resolve));
                return image;
            }) as typeof createImageBitmap;
        }
    }, fallback);
}

const decodes = (page: Page) =>
    page.evaluate(() => {
        const state = (window as unknown as { imageDecodes: DecodeState }).imageDecodes;
        return {
            loads: Object.values(state.loads),
            draws: Object.values(state.draws),
            bitmaps: state.bitmaps,
            closes: state.closes,
        };
    });

const setDecodeState = (
    page: Page,
    patch: Partial<
        Pick<
            DecodeState,
            'hold' | 'holdNextEncode' | 'throwNextEncode' | 'failImageLoads' | 'syncEncodes'
        >
    >
) =>
    page.evaluate((next) => {
        Object.assign((window as unknown as { imageDecodes: DecodeState }).imageDecodes, next);
    }, patch);

const heldDecodeCount = (page: Page) =>
    page.evaluate(
        () => (window as unknown as { imageDecodes: DecodeState }).imageDecodes.held.length
    );

const releaseHeldDecodes = (page: Page) =>
    page.evaluate(() => {
        const state = (window as unknown as { imageDecodes: DecodeState }).imageDecodes;
        state.hold = false;
        state.held.splice(0).forEach((finish) => finish());
    });

const urlCloses = (page: Page) =>
    page.evaluate(() =>
        Object.values((window as unknown as { imageDecodes: DecodeState }).imageDecodes.urlCloses)
    );

const previewCanvas = (page: Page) => page.getByTestId('image-dropzone').locator('canvas').first();

const previewPixel = (page: Page, fraction = 0.5) =>
    previewCanvas(page).evaluate(
        (canvas: HTMLCanvasElement, fraction) =>
            Array.from(
                canvas
                    .getContext('2d')!
                    .getImageData(
                        Math.floor(canvas.width * fraction),
                        Math.floor(canvas.height / 2),
                        1,
                        1
                    ).data
            ),
        fraction
    );

async function importRedImage(page: Page) {
    await uploadRectsPng(page, 'red.png', 64, 48, [[0, 0, 64, 48, '#c04020']]);
    await expect(currentSize(page)).toContainText('64 × 48');
    await expect(page.getByTestId('quantize-apply')).toBeEnabled();
}

for (const bits of [8, 16]) {
    for (const fallback of [false, true]) {
        test(`@smoke opaque ${bits}-bit Display P3 imports preserve pixels and chosen layer order through history (${fallback ? 'img fallback' : 'bitmap'})`, async ({
            page,
        }) => {
            await instrument(page, fallback);
            await page.goto('/app');
            // RGB PNGs take a different browser color-conversion path from
            // RGBA PNGs. Each fixture has a blue half and a black half.
            const buffer = readFileSync(
                new URL(`../assets/opaque-display-p3-${bits}.png`, import.meta.url)
            );
            const paint = () =>
                page.evaluate(
                    () =>
                        new Promise<void>((resolve) =>
                            requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
                        )
                );
            const rows = () =>
                page
                    .locator('[aria-label^="Color swatch: "]')
                    .evaluateAll((elements) =>
                        elements.map((element) => element.getAttribute('title'))
                    );
            const pixel = () =>
                page
                    .getByTestId('image-dropzone')
                    .locator('canvas')
                    .first()
                    .evaluate((canvas: HTMLCanvasElement) => {
                        const side = Math.min(canvas.width, canvas.height);
                        return Array.from(
                            canvas
                                .getContext('2d')!
                                .getImageData(
                                    Math.floor((canvas.width - side) / 2 + side / 4),
                                    Math.floor(canvas.height / 2),
                                    1,
                                    1
                                ).data
                        );
                    });
            const importFile = async (count: number) => {
                await page
                    .getByTestId('image-file-input')
                    .setInputFiles({ name: `opaque-${count}.png`, mimeType: 'image/png', buffer });
                await expect(currentSize(page)).toContainText('32 × 32');
                await expect
                    .poll(() => decodes(page))
                    .toMatchObject({
                        loads: Array(count).fill(fallback ? 1 : 0),
                        bitmaps: fallback ? 0 : count,
                        closes: fallback ? 0 : count,
                    });
                await expect(page.getByTestId('quantize-apply')).toBeEnabled();
                await paint();
            };
            await importFile(1);
            const before = await pixel();
            const blueHex = '#' + Buffer.from(before.slice(0, 3)).toString('hex');
            await page.getByRole('button', { name: '3D model', exact: true }).click();
            await page.getByRole('tab', { name: 'Manual', exact: true }).click();
            const handle = page
                .getByLabel(`Color swatch: ${blueHex}`, { exact: true })
                .locator('..')
                .getByRole('button')
                .first();
            await handle.scrollIntoViewIfNeeded();
            const source = (await handle.boundingBox())!;
            const target = (await page
                .getByLabel('Color swatch: #000000', { exact: true })
                .locator('..')
                .getByRole('button')
                .first()
                .boundingBox())!;
            await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
            await page.mouse.down();
            await paint();
            await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, {
                steps: 10,
            });
            await paint();
            await page.mouse.up();
            await expect.poll(rows).toEqual([blueHex, '#000000']);
            await waitForClicksAfterDrag(page);
            await page.getByRole('button', { name: '2D image', exact: true }).click();
            // A new image starts a fresh history, so a bake gives Undo an
            // imported file to return to. The baked PNG is the second URL, drawn once.
            await nudgeAdjustment(page);
            await page.getByRole('button', { name: 'Apply adjustments', exact: true }).click();
            await expect.poll(() => decodes(page)).toMatchObject({ draws: [fallback ? 1 : 0, 1] });
            await expect(page.getByTestId('quantize-apply')).toBeEnabled();
            // The bake brightened the blue half, so Redo must return exactly the baked pixels.
            await paint();
            await expect.poll(pixel).not.toEqual(before);
            await expect.poll(async () => (await rows()).includes(blueHex)).toBe(false);
            const baked = await pixel();
            const bakedRows = await rows();
            await page.getByRole('button', { name: 'Undo', exact: true }).click();
            // Undo decodes the imported file again and draws it once.
            await expect.poll(() => decodes(page)).toMatchObject({ draws: [fallback ? 2 : 1, 1] });
            await paint();
            await expect(page.getByTestId('quantize-apply')).toBeEnabled();
            expect.soft(await pixel()).toEqual(before);
            // The bake changed the blue, which ends the order chosen for the old colors.
            expect((await rows()).sort()).toEqual(['#000000', blueHex].sort());
            await expect(
                page.getByTitle(`${blueHex}  alpha:255  count:512`, { exact: true })
            ).toBeAttached();
            await page.getByRole('button', { name: 'Redo', exact: true }).click();
            await expect.poll(() => decodes(page)).toMatchObject({ draws: [fallback ? 2 : 1, 2] });
            await paint();
            await expect(page.getByTestId('quantize-apply')).toBeEnabled();
            expect(await pixel()).toEqual(baked);
            expect(await rows()).toEqual(bakedRows);
            // Every history decode made a bitmap, and each was closed.
            expect(await urlCloses(page)).toEqual(fallback ? [0, 0] : [1, 2]);
        });
    }
}

for (const fallback of [false, true]) {
    test(`@smoke translucent Display P3 imports keep their pixels through history (${fallback ? 'img fallback' : 'bitmap'})`, async ({
        page,
    }) => {
        await instrument(page, fallback);
        await page.goto('/app');
        // Match the <img> path used for history reloads, independently of the
        // import's bitmap settings. Data URLs do not affect our URL counters.
        const expected = await page.evaluate(async (base64) => {
            const image = new Image();
            await new Promise<void>((resolve, reject) => {
                image.onload = () => resolve();
                image.onerror = () => reject(new Error('Profiled fixture could not load'));
                image.src = `data:image/png;base64,${base64}`;
            });
            const canvas = document.createElement('canvas');
            canvas.width = 4;
            canvas.height = 1;
            const context = canvas.getContext('2d', { willReadFrequently: true })!;
            context.drawImage(image, 0, 0);
            return Array.from(context.getImageData(0, 0, 4, 1).data);
        }, profiledPixels.toString('base64'));
        const preview = page.getByTestId('image-dropzone').locator('canvas').first();
        const pixels = () =>
            preview.evaluate((canvas: HTMLCanvasElement) => {
                const context = canvas.getContext('2d')!;
                return [0.125, 0.375, 0.625, 0.875].flatMap((fraction) =>
                    Array.from(
                        context.getImageData(
                            Math.floor(canvas.width * fraction),
                            Math.floor(canvas.height / 2),
                            1,
                            1
                        ).data
                    )
                );
            });
        const expectImage = async () => {
            await expect.poll(pixels).toEqual(expected);
            for (let offset = 0; offset < expected.length; offset += 4) {
                const hex = Buffer.from(expected.slice(offset, offset + 3)).toString('hex');
                await expect(
                    page.getByTitle(`#${hex}  alpha:${expected[offset + 3]}  count:1`, {
                        exact: true,
                    })
                ).toBeAttached();
            }
        };
        const importLoads = fallback ? 1 : 0;
        const imports = fallback ? 0 : 1;
        await page.getByTestId('image-file-input').setInputFiles({
            name: 'profiled.png',
            mimeType: 'image/png',
            buffer: profiledPixels,
        });
        await expect(currentSize(page)).toContainText('4 × 1');
        await expect(page.getByTestId('quantize-apply')).toBeEnabled();
        await expectImage();
        await expect
            .poll(() => decodes(page))
            .toEqual({
                loads: [importLoads],
                draws: [importLoads],
                bitmaps: imports,
                closes: imports,
            });
        // A new image starts a fresh history, so a bake gives Undo an
        // imported file to return to. The baked PNG is the second URL, loaded once.
        await nudgeAdjustment(page);
        await page.getByRole('button', { name: 'Apply adjustments', exact: true }).click();
        await expect
            .poll(() => decodes(page))
            .toMatchObject({ loads: [importLoads, 1], draws: [importLoads, 1] });
        await expect(page.getByTestId('quantize-apply')).toBeEnabled();
        // The bake brightened the image, so Redo must return exactly the baked pixels.
        await expect.poll(pixels).not.toEqual(expected);
        const baked = await pixels();
        await page.getByRole('button', { name: 'Undo', exact: true }).click();
        await expectImage();
        await expect
            .poll(() => decodes(page))
            .toMatchObject({
                loads: [importLoads + 1, 1],
                draws: [importLoads + 1, 1],
            });
        await page.getByRole('button', { name: 'Redo', exact: true }).click();
        await expect.poll(pixels).toEqual(baked);
        await expect
            .poll(() => decodes(page))
            .toEqual({
                loads: [importLoads + 1, 2],
                draws: [importLoads + 1, 2],
                bitmaps: imports,
                closes: imports,
            });
    });
}

for (const fallback of [false, true]) {
    test(`@smoke shared pixels cover adjustments, baking, touch-up, resize, and history (${fallback ? 'img fallback' : 'bitmap'})`, async ({
        page,
    }) => {
        await instrument(page, fallback);
        const errors = collectPageErrors(page);
        await page.goto('/app');
        await importRedImage(page);
        const firstLoads = fallback ? 1 : 0;
        const firstDecodes = fallback ? 0 : 1;
        await expect
            .poll(() => decodes(page))
            .toEqual({
                loads: [firstLoads],
                draws: [firstLoads],
                bitmaps: firstDecodes,
                closes: firstDecodes,
            });

        const preview = previewCanvas(page);
        const center = () => previewPixel(page);
        await expect.poll(center).toEqual([192, 64, 32, 255]);
        const slider = page.getByRole('slider').first();
        await slider.focus();
        await slider.press('ArrowRight');
        await slider.press('Tab'); // adjustment controls commit on blur or pointer-up
        // Live adjustments change the preview without changing committed pixels.
        await expect.poll(center).not.toEqual([192, 64, 32, 255]);
        expect((await decodes(page)).loads).toEqual([firstLoads]);
        const adjusted = await center();
        await page.getByRole('button', { name: 'Apply adjustments', exact: true }).click();
        await expect
            .poll(() => decodes(page))
            .toMatchObject({
                loads: [firstLoads, 1],
                draws: [firstLoads, 1],
            });
        await expect(
            page.getByRole('button', { name: 'Reset all adjustments', exact: true })
        ).toBeDisabled();
        await expect.poll(center).toEqual(adjusted);

        // A touch-up mutates the preview's copy, not the immutable source used
        // by swatches and exports while the PNG commit is loading.
        await page.getByTestId('touchup-tool-fill').click();
        await preview.click();
        await expect.poll(center).toEqual([0, 0, 0, 255]);
        await expect
            .poll(() => decodes(page))
            .toMatchObject({
                loads: [firstLoads, 1, 1],
                draws: [firstLoads, 1, 1],
            });
        await page.getByRole('button', { name: 'Undo', exact: true }).click();
        await expect.poll(center).toEqual(adjusted);
        await expect.poll(() => decodes(page)).toMatchObject({ loads: [firstLoads, 2, 1] });
        await page.getByRole('button', { name: 'Redo', exact: true }).click();
        await expect.poll(center).toEqual([0, 0, 0, 255]);
        await expect.poll(() => decodes(page)).toMatchObject({ loads: [firstLoads, 2, 2] });
        await page.getByTestId('touchup-tool-fill').click();

        // Resize still has its own exported-source decode; each temporary or
        // committed URL loads once, instead of once per consumer.
        await resizeToHalf(page);
        await expect(currentSize(page)).toContainText('32 × 24');
        expect((await decodes(page)).loads).toEqual([firstLoads, 2, 2, 1, 1]);
        await undoButton(page).click();
        await expect(currentSize(page)).toContainText('64 × 48');
        await expect.poll(() => decodes(page)).toMatchObject({ loads: [firstLoads, 2, 3, 1, 1] });
        expect((await decodes(page)).closes).toBe(firstDecodes);
        expect(errors).toEqual([]);
    });
}

test('@smoke an obsolete imported-file history decode closes its bitmap after removal', async ({
    page,
}) => {
    await instrument(page);
    await page.goto('/app');
    await importRedImage(page);
    // A new image starts a fresh history, so a bake gives Undo an imported
    // file to return to. The baked PNG is the second URL.
    await nudgeAdjustment(page);
    await page.getByRole('button', { name: 'Apply adjustments', exact: true }).click();
    await expect.poll(() => decodes(page)).toMatchObject({ loads: [0, 1], draws: [0, 1] });
    await expect(undoButton(page)).toBeEnabled();
    await setDecodeState(page, { hold: true });
    await undoButton(page).click();
    await expect.poll(() => heldDecodeCount(page)).toBe(1);
    await expect.poll(() => decodes(page)).toMatchObject({ loads: [1, 1], draws: [0, 1] });
    await page.getByRole('button', { name: 'Remove image', exact: true }).click();
    await releaseHeldDecodes(page);
    await expect.poll(() => urlCloses(page)).toEqual([1, 1]);
    expect((await decodes(page)).draws).toEqual([0, 1]);
    await expect(currentSize(page)).toContainText('No image');
    // The future entry still owns its encoded source after the current one is removed.
    await redoButton(page).click();
    await expect.poll(() => decodes(page)).toMatchObject({ loads: [1, 2], draws: [0, 2] });
    await expect(currentSize(page)).toContainText('64 × 48');
    expect(await urlCloses(page)).toEqual([1, 2]);
});

test('@smoke an obsolete edit decode cannot repopulate a cleared image', async ({ page }) => {
    await instrument(page);
    await page.goto('/app');
    await importRedImage(page);
    await setDecodeState(page, { hold: true });
    await nudgeAdjustment(page);
    await page.getByRole('button', { name: 'Apply adjustments', exact: true }).click();
    await expect.poll(() => decodes(page)).toMatchObject({ loads: [0, 1], draws: [0, 0] });
    await expect.poll(() => heldDecodeCount(page)).toBe(1);
    await expect(currentSize(page)).toContainText('64 × 48');
    await expect(page.getByText('Updating…', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Remove image', exact: true }).click();
    await releaseHeldDecodes(page);
    await expect(currentSize(page)).toContainText('No image');
    await expect(page.getByTestId('quantize-apply')).toBeDisabled();
    await expect(page.getByText('Updating…', { exact: true })).toHaveCount(0);
    // Wait for the held decode to finish, then check it cannot publish its pixels.
    await expect
        .poll(() =>
            page.evaluate(() => {
                const state = (window as unknown as { imageDecodes: DecodeState }).imageDecodes;
                return state.completed.filter((url) => url in state.loads).length;
            })
        )
        .toBe(1);
    expect((await decodes(page)).draws).toEqual([0, 0]);
    await expect(currentSize(page)).toContainText('No image');
});

test('@smoke baking during a pending undo cannot commit the previous image pixels', async ({
    page,
}) => {
    await instrument(page);
    await page.goto('/app');
    await importRedImage(page);
    await page.getByTestId('touchup-tool-fill').click();
    await previewCanvas(page).click();
    await expect.poll(() => decodes(page)).toMatchObject({ loads: [0, 1], draws: [0, 1] });
    const encodes = () =>
        page.evaluate(
            () => (window as unknown as { imageDecodes: DecodeState }).imageDecodes.encodes
        );
    const before = await encodes();
    await setDecodeState(page, { hold: true });
    await undoButton(page).click();
    await expect.poll(() => heldDecodeCount(page)).toBe(1);
    await nudgeAdjustment(page);
    await page.getByRole('button', { name: 'Apply adjustments', exact: true }).click();
    expect(await encodes()).toBe(before);
    await page.getByRole('button', { name: '3D model', exact: true }).click();
    // Manual has no filament requirement, so only the pending image keeps Build disabled.
    await chooseManualPaint(page);
    await expect(page.getByTestId('build-3d-model')).toBeDisabled();
    await page.getByRole('button', { name: '2D image', exact: true }).click();
    await releaseHeldDecodes(page);
    await expect(currentSize(page)).toContainText('64 × 48');
    // The refused bake leaves Exposure live; without it the undone pixels show unchanged.
    await page.getByRole('button', { name: 'Reset all adjustments', exact: true }).click();
    await expect.poll(() => previewPixel(page)).toEqual([192, 64, 32, 255]);
    await expect(redoButton(page)).toBeEnabled();
});

for (const operation of ['bake', 'crop'] as const) {
    test(`@smoke a live touch-up can ${operation} while its shared snapshot is still loading`, async ({
        page,
    }) => {
        await instrument(page);
        await page.goto('/app');
        await importRedImage(page);
        await setDecodeState(page, { hold: true });
        await page.getByTestId('touchup-tool-fill').click();
        await previewCanvas(page).click();
        await expect.poll(() => heldDecodeCount(page)).toBe(1);
        if (operation === 'bake') {
            await nudgeAdjustment(page);
            await page.getByRole('button', { name: 'Apply adjustments', exact: true }).click();
        } else {
            await page.getByRole('button', { name: 'Crop', exact: true }).click();
            await page.getByRole('button', { name: 'Apply crop', exact: true }).click();
        }
        await expect.poll(() => heldDecodeCount(page)).toBe(2);
        await releaseHeldDecodes(page);
        await expect
            .poll(() => decodes(page))
            .toMatchObject({ loads: [0, 1, 1], draws: [0, 0, 1] });
        await expect.poll(() => previewPixel(page)).toEqual([0, 0, 0, 255]);
    });
}

test('@smoke a failed touch-up save restores the last successful stroke and cancels queued edits', async ({
    page,
}) => {
    await instrument(page);
    await page.goto('/app');
    await importRedImage(page);
    await setDecodeState(page, { hold: true });
    const preview = previewCanvas(page);
    const pixel = (fraction: number) => previewPixel(page, fraction);
    await page.getByTestId('touchup-tool-fill').click();
    await preview.click();
    await expect.poll(() => heldDecodeCount(page)).toBe(1);
    await page.getByTestId('touchup-tool-eraser').click();
    await setDecodeState(page, { holdNextEncode: true });
    await preview.click();
    await expect
        .poll(() =>
            page.evaluate(
                () =>
                    (window as unknown as { imageDecodes: DecodeState }).imageDecodes.heldEncodes
                        .length
            )
        )
        .toBe(1);
    await expect.poll(() => pixel(0.5)).toEqual([0, 0, 0, 0]);
    const box = (await preview.boundingBox())!;
    // This later stroke waits behind the failed save and must be rolled back too.
    await preview.click({ position: { x: box.width / 4, y: box.height / 2 } });
    await expect.poll(() => pixel(0.25)).toEqual([0, 0, 0, 0]);
    await page.evaluate(() => {
        (window as unknown as { imageDecodes: DecodeState }).imageDecodes.heldEncodes.shift()!(
            null
        );
    });
    await expect.poll(() => pixel(0.5)).toEqual([0, 0, 0, 255]);
    await expect.poll(() => pixel(0.25)).toEqual([0, 0, 0, 255]);
    expect(
        await page.evaluate(
            () => (window as unknown as { imageDecodes: DecodeState }).imageDecodes.encodes
        )
    ).toBe(2);
    expect((await decodes(page)).loads).toEqual([0, 1]);
    await releaseHeldDecodes(page);
    await expect.poll(() => pixel(0.5)).toEqual([0, 0, 0, 255]);
    await undoButton(page).click();
    await expect.poll(() => pixel(0.5)).toEqual([192, 64, 32, 255]);
    await redoButton(page).click();
    await expect.poll(() => pixel(0.5)).toEqual([0, 0, 0, 255]);
});

test('@smoke a thrown touch-up encode does not stop later strokes from saving', async ({
    page,
}) => {
    await instrument(page);
    const errors = collectPageErrors(page);
    await page.goto('/app');
    await importRedImage(page);
    await page.getByTestId('touchup-tool-fill').click();
    const preview = previewCanvas(page);
    await preview.click();
    await expect.poll(() => decodes(page)).toMatchObject({ loads: [0, 1], draws: [0, 1] });
    await page.getByTestId('touchup-tool-eraser').click();
    await setDecodeState(page, { throwNextEncode: true });
    await preview.click();
    await expect
        .poll(() =>
            page.evaluate(
                () => (window as unknown as { imageDecodes: DecodeState }).imageDecodes.encodes
            )
        )
        .toBe(2);
    await preview.click();
    await expect.poll(() => decodes(page)).toMatchObject({ loads: [0, 1, 1], draws: [0, 1, 1] });
    expect(errors).toEqual([]);
});

test('@smoke a failed shared snapshot ends loading and permits history recovery', async ({
    page,
}) => {
    await instrument(page);
    await page.goto('/app');
    await importRedImage(page);
    await setDecodeState(page, { failImageLoads: true });
    await nudgeAdjustment(page);
    await page.getByRole('button', { name: 'Apply adjustments', exact: true }).click();
    // An <img> gets a try after createImageBitmap refused.
    await expect.poll(() => decodes(page)).toMatchObject({ loads: [0, 2], draws: [0, 0] });
    await expect(page.getByText('Updating…', { exact: true })).toHaveCount(0);
    await expect(currentSize(page)).toContainText('No image');
    await setDecodeState(page, { failImageLoads: false });
    await undoButton(page).click();
    await expect(currentSize(page)).toContainText('64 × 48');
});

test('@smoke undo reloads a touch-up commit skipped by a batched render', async ({ page }) => {
    await instrument(page);
    await page.goto('/app');
    await uploadRectsPng(page, 'two-regions.png', 64, 48, [
        [0, 0, 32, 48, '#c04020'],
        [32, 0, 32, 48, '#2040c0'],
    ]);
    await expect(currentSize(page)).toContainText('64 × 48');
    await page.getByTestId('touchup-tool-fill').click();
    const preview = previewCanvas(page);
    await preview.evaluate((canvas: HTMLCanvasElement) => {
        (window as unknown as { imageDecodes: DecodeState }).imageDecodes.syncEncodes = true;
        const box = canvas.getBoundingClientRect();
        for (const fraction of [0.25, 0.75]) {
            canvas.dispatchEvent(
                new PointerEvent('pointerdown', {
                    bubbles: true,
                    cancelable: true,
                    button: 0,
                    buttons: 1,
                    pointerId: 1,
                    pointerType: 'mouse',
                    isPrimary: true,
                    clientX: box.left + box.width * fraction,
                    clientY: box.top + box.height / 2,
                })
            );
        }
    });
    await expect.poll(() => decodes(page)).toMatchObject({ loads: [0, 0, 1], draws: [0, 0, 1] });
    await undoButton(page).click();
    await expect.poll(() => decodes(page)).toMatchObject({ loads: [0, 1, 1], draws: [0, 1, 1] });
    await expect.poll(() => previewPixel(page, 0.75)).toEqual([32, 64, 192, 255]);
});

test('@smoke quick undo and redo on a large image end on the right pixels and colors', async ({
    page,
}) => {
    const errors = collectPageErrors(page);
    await page.goto('/app');
    const [width, height] = [1200, 1100];
    await uploadRectsPng(page, 'large.png', width, height, [
        [0, 0, width / 2, height, '#c04020'],
        [width / 2, 0, width / 2, height, '#2040c0'],
    ]);
    await expect(currentSize(page)).toContainText(`${width} × ${height}`);
    // Each title has the color and its pixels.
    const swatches = () =>
        page
            .locator('[data-swatch-key]')
            .evaluateAll((elements) => elements.map((element) => element.getAttribute('title')));
    const areListed = async (...colors: string[]) => {
        await expect
            .poll(async () => (await swatches()).map((title) => title?.slice(0, 7)).sort())
            .toEqual(colors.sort());
        return swatches();
    };
    const original = await areListed('#2040c0', '#c04020');
    expect(original.every((title) => /660[.,]?000/.test(title ?? ''))).toBe(true);

    const preview = previewCanvas(page);
    const box = (await preview.boundingBox())!;
    await page.getByTestId('touchup-tool-fill').click();
    await preview.click({ position: { x: box.width * 0.25, y: box.height / 2 } });
    await areListed('#000000', '#2040c0');
    await page.getByTestId('touchup-tool-eraser').click();
    await preview.click({ position: { x: box.width * 0.75, y: box.height / 2 } });
    await expect.poll(async () => (await swatches()).length).toBe(3);
    const erased = await swatches();

    // Faster than an image decodes: only the last one asked for may show.
    const press = (keys: ('undo' | 'redo')[]) =>
        page.evaluate(async (keys) => {
            for (const key of keys) {
                const label = key === 'undo' ? 'Undo' : 'Redo';
                document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!.click();
                await new Promise((resolve) => setTimeout(resolve, 5));
            }
        }, keys);
    await press(['undo', 'undo', 'redo', 'undo']);
    await expect.poll(swatches).toEqual(original);
    await expect.poll(() => previewPixel(page, 0.25)).toEqual([192, 64, 32, 255]);
    await press(['redo', 'redo', 'undo', 'redo']);
    await expect.poll(swatches).toEqual(erased);
    await expect.poll(() => previewPixel(page, 0.25)).toEqual([0, 0, 0, 255]);

    expect(errors).toEqual([]);
});

test('@smoke a canvas PNG has the same pixels from createImageBitmap as from an <img>', async ({
    page,
}) => {
    await page.goto('/app');
    const result = await page.evaluate(async () => {
        const canvasOf = (image: CanvasImageSource | null) => {
            const canvas = document.createElement('canvas');
            canvas.width = 256;
            canvas.height = 1024;
            const context = canvas.getContext('2d', { willReadFrequently: true })!;
            context.imageSmoothingEnabled = false;
            if (image) context.drawImage(image, 0, 0);
            return { canvas, context };
        };
        // Every pair of a channel value and an alpha, for each channel.
        const pixels = new ImageData(256, 1024);
        for (let i = 0; i < 256 * 1024; i++) {
            const [value, alpha, turn] = [i & 255, (i >> 8) & 255, i >> 16];
            const other = Math.imul(i, 0x9e3779b1) >>> 24;
            const color = [other, 255 - value, other ^ 85];
            color[turn % 3] = value;
            pixels.data.set([...color, turn === 3 ? 255 : alpha], i * 4);
        }
        const source = canvasOf(null);
        source.context.putImageData(pixels, 0, 0);
        const blob = await new Promise<Blob>((resolve) =>
            source.canvas.toBlob((png) => resolve(png!), 'image/png')
        );
        const image = new Image();
        image.src = URL.createObjectURL(blob);
        await image.decode();
        const bitmap = await createImageBitmap(blob);
        const [fromImage, fromBitmap] = [image, bitmap].map(
            (decoded) => canvasOf(decoded).context.getImageData(0, 0, 256, 1024).data
        );
        const start = new Uint8Array(await blob.slice(0, 41).arrayBuffer());
        return {
            different: fromImage.filter((value, i) => value !== fromBitmap[i]).length,
            // The form that `isPlainPng` lets through.
            afterHeader: String.fromCharCode(...start.subarray(37)),
        };
    });
    expect(result).toEqual({ different: 0, afterHeader: 'IDAT' });
});
