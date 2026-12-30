import { expect, test, type Page } from '@playwright/test';
import { uploadRectsPng, type CanvasRect } from './helpers/testImages';
import {
    canvasSize,
    fittedImage,
    initAppStorage,
    redoButton,
    undoButton,
} from './helpers/workspace';

const SIZE = [80, 60] as const;
const GRAY = [64, 64, 64, 255];

interface CanvasUse {
    /** Its first `getContext` asked to stay off the graphics card. */
    readable: boolean;
    reads: number;
}

interface Probe {
    /** Every PNG the app encoded from a canvas. */
    saves: Blob[];
    /** Image-sized canvas work since the last reset. */
    work: { reads: number; wholeWrites: number; shown: CanvasUse[] };
    /** Readbacks of canvases on the graphics card come back a little off, as on some of them. */
    lossy: boolean;
    /** Empties every canvas without an event, as a crash of the graphics process can. */
    crash: () => void;
    /** Empties the canvas of the next encode just before it. */
    crashNextEncode: boolean;
}
type ProbeWindow = typeof window & { probe: Probe };

test.beforeEach(async ({ page }) => {
    await initAppStorage(page, {
        onceKey: 'touch-up-pixels-test',
        storage: { 'kromacut.language.v1': 'en' },
    });
    await page.addInitScript((size: string) => {
        const uses = new Map<HTMLCanvasElement, CanvasUse>();
        const { getContext, toBlob } = HTMLCanvasElement.prototype;
        const context = CanvasRenderingContext2D.prototype;
        const { getImageData, putImageData, drawImage } = context;
        const clear = (canvas: HTMLCanvasElement) => {
            const ctx = getContext.call(canvas, '2d') as CanvasRenderingContext2D | null;
            if (!ctx) return;
            ctx.save();
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            ctx.restore();
        };
        const probe: Probe = {
            saves: [],
            work: { reads: 0, wholeWrites: 0, shown: [] },
            lossy: false,
            crash: () => {
                for (const canvas of uses.keys()) clear(canvas);
            },
            crashNextEncode: false,
        };
        (window as ProbeWindow).probe = probe;
        const sizeOf = ({ width, height }: HTMLCanvasElement) => `${width}x${height}`;
        HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args) {
            if (args[0] === '2d' && !uses.has(this)) {
                const options = args[1] as CanvasRenderingContext2DSettings | undefined;
                uses.set(this, { readable: !!options?.willReadFrequently, reads: 0 });
            }
            return getContext.apply(this, args as Parameters<typeof getContext>);
        } as typeof getContext;
        HTMLCanvasElement.prototype.toBlob = function (callback, ...args) {
            if (sizeOf(this) !== size) return toBlob.call(this, callback, ...args);
            if (probe.crashNextEncode) {
                probe.crashNextEncode = false;
                clear(this);
            }
            toBlob.call(
                this,
                (blob) => {
                    if (blob) probe.saves.push(blob);
                    callback(blob);
                },
                ...args
            );
        };
        context.getImageData = function (...args) {
            const image = getImageData.apply(this, args);
            const use = uses.get(this.canvas);
            if (use) use.reads++;
            if (sizeOf(this.canvas) === size) probe.work.reads++;
            if (probe.lossy && !use?.readable) {
                const { data } = image;
                for (let i = 0; i < data.length; i += 4)
                    if (data[i + 3] > 0 && data[i + 3] < 255) data[i] += 2;
            }
            return image;
        };
        context.putImageData = function (this: CanvasRenderingContext2D, ...args: unknown[]) {
            if (sizeOf(this.canvas) === size && args.length === 3) probe.work.wholeWrites++;
            putImageData.apply(this, args as Parameters<typeof putImageData>);
        } as typeof putImageData;
        context.drawImage = function (this: CanvasRenderingContext2D, ...args: unknown[]) {
            const [source] = args;
            if (sizeOf(this.canvas) === size) probe.work.wholeWrites++;
            else if (source instanceof HTMLCanvasElement && sizeOf(source) === size) {
                const use = uses.get(source);
                if (use && this.canvas.isConnected) probe.work.shown.push(use);
            }
            drawImage.apply(this, args as Parameters<typeof drawImage>);
        } as typeof drawImage;
    }, SIZE.join('x'));
    await page.goto('/app');
});

async function openImage(page: Page, rects: CanvasRect[]) {
    await uploadRectsPng(page, 'strokes.png', ...SIZE, rects);
    await expect(canvasSize(page)).toHaveText('80 × 60 px');
    const { scale, left, top } = await fittedImage(page, ...SIZE);
    const box = (await page.getByTestId('canvas-preview').boundingBox())!;
    return (x: number, y: number) =>
        [box.x + left + (x + 0.5) * scale, box.y + top + (y + 0.5) * scale] as const;
}

/** RGBA at some pixels of the picture saved last. */
const savedPixels = (page: Page, points: number[][]) =>
    page.evaluate(async (points) => {
        const blob = (window as ProbeWindow).probe.saves.at(-1);
        if (!blob) return null;
        const bitmap = await createImageBitmap(blob, { premultiplyAlpha: 'none' });
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
        ctx.drawImage(bitmap, 0, 0);
        return points.map(([x, y]) => [...ctx.getImageData(x, y, 1, 1).data]);
    }, points);
const saves = (page: Page) => page.evaluate(() => (window as ProbeWindow).probe.saves.length);
const crash = (page: Page) => page.evaluate(() => (window as ProbeWindow).probe.crash());

test('@smoke a crash of the graphics process never leaves a stroke on an empty picture', async ({
    page,
}) => {
    const at = await openImage(page, [[0, 0, 80, 60, '#404040']]);
    await page.getByTestId('touchup-tool-brush').click();
    const row = (stroke: number) => stroke * 10 - 5;
    const press = async (stroke: number) => {
        await page.mouse.move(...at(10, row(stroke)));
        await page.mouse.down();
        await page.mouse.move(...at(40, row(stroke)), { steps: 4 });
    };
    // A picture emptied while it is encoded is encoded again, so only the last save counts.
    const expectSaved = async (strokes: number) => {
        const rows = [1, 2, 3, 4, 5].map((stroke) => [20, row(stroke)]);
        await expect
            .poll(() => savedPixels(page, [[70, 50], ...rows]), `${strokes} strokes`)
            .toEqual([GRAY, ...rows.map((_, index) => (index < strokes ? [0, 0, 0, 255] : GRAY))]);
    };

    // Before the first stroke only the opened file has the picture. That press brings it back.
    await crash(page);
    await expect(async () => {
        await press(1);
        await page.mouse.up();
        await expect(undoButton(page)).toHaveAttribute('title', 'Undo Brush stroke', {
            timeout: 1000,
        });
    }).toPass();
    await expectSaved(1);

    // While drawing.
    await press(2);
    await crash(page);
    await page.mouse.move(...at(50, row(2)), { steps: 4 });
    await page.mouse.up();
    await expectSaved(2);

    // While it is encoded: the empty encode is made again.
    await page.evaluate(() => {
        (window as ProbeWindow).probe.crashNextEncode = true;
    });
    await press(3);
    await page.mouse.up();
    await expectSaved(3);

    // Right after a stroke, before the next one, which then builds on it.
    await press(4);
    await page.mouse.up();
    await crash(page);
    await press(5);
    await page.mouse.up();
    await expectSaved(5);

    // The steps are intact.
    await expect(undoButton(page)).toBeEnabled();
    await undoButton(page).click();
    await expect(redoButton(page)).toHaveAttribute('title', 'Redo Brush stroke');
    await redoButton(page).click();
    await expect(redoButton(page)).toBeDisabled();
});

test('@smoke many strokes leave the half-transparent pixels around them alone', async ({
    page,
}) => {
    const at = await openImage(page, [
        [0, 0, 80, 30, 'rgba(200, 90, 30, 0.5)'],
        [0, 30, 80, 30, 'rgba(20, 90, 200, 0.12)'],
    ]);
    await page.evaluate(() => {
        (window as ProbeWindow).probe.lossy = true;
    });
    // Beside the strokes, inside the area each of them changes.
    const beside = [
        [20, 20],
        [60, 20],
        [20, 44],
        [66, 36],
    ];
    let first: number[][] = [];
    for (let stroke = 1; stroke <= 15; stroke++) {
        await page.getByTestId(`touchup-tool-${stroke % 2 ? 'brush' : 'eraser'}`).click();
        await page.mouse.move(...at(10, 10));
        await page.mouse.down();
        await page.mouse.move(...at(40, 32), { steps: 2 });
        await page.mouse.move(...at(70, 52), { steps: 2 });
        await page.mouse.up();
        await expect.poll(() => saves(page)).toBe(stroke);
        const pixels = (await savedPixels(page, beside))!;
        if (stroke === 1) {
            first = pixels;
            expect(first.map((pixel) => pixel[3])).toEqual([128, 128, 31, 31]);
            expect(first[0][0]).toBeGreaterThan(197);
            expect(first[0][0]).toBeLessThan(203);
        }
        expect(pixels, `stroke ${stroke}`).toEqual(first);
    }
});

test('@smoke drawing a stroke never copies or reads the whole image on a move', async ({
    page,
}) => {
    const at = await openImage(page, [[0, 0, 80, 60, '#404040']]);
    // Chrome moves a canvas off the graphics card once it was read twice, and then every move of
    // the later strokes uploaded the whole image again.
    for (const [stroke, tool] of ['brush', 'eraser', 'brush', 'brush'].entries()) {
        if (stroke !== 3) await page.getByTestId(`touchup-tool-${tool}`).click();
        await page.mouse.move(...at(10, 10 + stroke * 12));
        await page.mouse.down();
        await page.evaluate(() => {
            (window as ProbeWindow).probe.work = { reads: 0, wholeWrites: 0, shown: [] };
        });
        await page.mouse.move(...at(60, 10 + stroke * 12), { steps: 10 });
        const work = await page.evaluate(async () => {
            await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
            return (window as ProbeWindow).probe.work;
        });
        await page.mouse.up();
        expect(work, `stroke ${stroke + 1}`).toMatchObject({ reads: 0, wholeWrites: 0 });
        expect(work.shown.length).toBeGreaterThan(0);
        // It stays on the graphics card: neither asked off it nor ever read.
        expect(work.shown.every(({ readable, reads }) => !readable && !reads)).toBe(true);
        await expect.poll(() => saves(page)).toBe(stroke + 1);
    }
});

test('@smoke Fill and Text bring an emptied picture back before they change it', async ({
    page,
}) => {
    const at = await openImage(page, [
        [0, 0, 80, 60, '#404040'],
        [0, 0, 10, 10, '#c0c0c0'],
    ]);
    await page.getByTestId('touchup-tool-fill').click();
    await crash(page);
    await expect(async () => {
        await page.mouse.click(...at(5, 5));
        await expect(undoButton(page)).toHaveAttribute('title', 'Undo Fill', { timeout: 1000 });
    }).toPass();
    await expect
        .poll(() =>
            savedPixels(page, [
                [5, 5],
                [70, 50],
            ])
        )
        .toEqual([[0, 0, 0, 255], GRAY]);

    // The text stays in its box until the picture is back.
    await page.getByTestId('touchup-tool-text').click();
    await page.mouse.click(...at(20, 20));
    await page.keyboard.type('H');
    await crash(page);
    await expect(async () => {
        const apply = page.getByTestId('touchup-text-apply');
        if (await apply.isVisible()) await apply.click();
        await expect(undoButton(page)).toHaveAttribute('title', 'Undo Text', { timeout: 1000 });
    }).toPass();
    await expect
        .poll(() =>
            savedPixels(page, [
                [5, 5],
                [70, 50],
            ])
        )
        .toEqual([[0, 0, 0, 255], GRAY]);
});

test('@smoke an image without a visible pixel can be painted on', async ({ page }) => {
    const at = await openImage(page, []);
    await page.getByTestId('touchup-tool-brush').click();
    await expect(async () => {
        await page.mouse.click(...at(40, 30));
        await expect(undoButton(page)).toBeEnabled({ timeout: 1000 });
    }).toPass();
    await expect
        .poll(() =>
            savedPixels(page, [
                [40, 30],
                [10, 10],
            ])
        )
        .toEqual([
            [0, 0, 0, 255],
            [0, 0, 0, 0],
        ]);
});
