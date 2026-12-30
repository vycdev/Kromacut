import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { applyAdjustments, isAllDefault } from '../src/lib/applyAdjustments.ts';
import { renderImageEdit } from '../src/lib/renderImageEdit.ts';
import { replaceImageColors } from '../src/lib/replaceImageColors.ts';
import { applyThresholdLookup, createThresholdLookup } from '../src/lib/thresholds.ts';
import type { ImageEditSnapshot } from '../src/types/index.ts';

// The renderer only needs rectangular copies. Unpremultiplied test storage
// isolates the adjustment math and exact tile seams from browser color conversion.
class Raster {
    readonly pixels: Uint8ClampedArray;
    readonly width: number;
    readonly height: number;
    /** Times this image was drawn onto another canvas, and times it was read back. */
    draws = 0;
    reads = 0;
    constructor(width: number, height: number) {
        this.width = width;
        this.height = height;
        this.pixels = new Uint8ClampedArray(width * height * 4);
    }

    copy(x: number, y: number, w: number, h: number) {
        const data = new Uint8ClampedArray(w * h * 4);
        for (let j = 0; j < h; j++) {
            const offset = ((y + j) * this.width + x) * 4;
            data.set(this.pixels.subarray(offset, offset + w * 4), j * w * 4);
        }
        return data;
    }

    getContext() {
        return {
            clearRect: () => this.pixels.fill(0),
            drawImage: (source: Raster, x: number, y: number, w: number, h: number) => {
                source.draws++;
                const tile = { data: source.copy(x, y, w, h) };
                for (let j = 0; j < h; j++) {
                    this.pixels.set(
                        tile.data.subarray(j * w * 4, (j + 1) * w * 4),
                        j * this.width * 4
                    );
                }
            },
            getImageData: (x: number, y: number, w: number, h: number) => {
                this.reads++;
                return new ImageData(this.copy(x, y, w, h), w, h);
            },
            putImageData: (
                image: ImageData,
                x: number,
                y: number,
                left: number,
                top: number,
                w: number,
                h: number
            ) => {
                for (let j = top; j < top + h; j++) {
                    const offset = (j * image.width + left) * 4;
                    this.pixels.set(
                        image.data.subarray(offset, offset + w * 4),
                        ((y + j) * this.width + x + left) * 4
                    );
                }
            },
        };
    }
}

const originalImageData = globalThis.ImageData;
before(() => {
    globalThis.ImageData = class {
        readonly data: Uint8ClampedArray;
        readonly width: number;
        readonly height: number;
        constructor(data: Uint8ClampedArray, width: number, height: number) {
            this.data = data;
            this.width = width;
            this.height = height;
        }
    } as unknown as typeof ImageData;
});
after(() => {
    globalThis.ImageData = originalImageData;
});

type Edit = Omit<ImageEditSnapshot, 'bitmap'>;

async function render(source: Raster, edit: Edit, signal = new AbortController().signal) {
    const canvases: Raster[] = [];
    const output = await renderImageEdit(
        source as unknown as HTMLCanvasElement,
        edit,
        (w, h) => {
            const canvas = new Raster(w, h);
            canvases.push(canvas);
            return canvas as unknown as HTMLCanvasElement;
        },
        signal
    );
    return { output: output as unknown as Raster, canvases };
}

function noise(width: number, height: number, seed: number) {
    const raster = new Raster(width, height);
    const words = new Uint32Array(raster.pixels.buffer);
    for (let i = 0; i < words.length; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
        words[i] = seed ^ (seed >>> 13);
    }
    return raster;
}

/** The plain version: every 128 px tile, with its halo, read from the source by itself. */
function renderTileByTile(source: Raster, { adjustments, replacements, thresholds }: Edit) {
    const { width, height } = source;
    const output = new Raster(width, height);
    const bands = thresholds && createThresholdLookup(thresholds.boundaries, thresholds.colors);
    const halo = adjustments.clarity ? 1 : 0;
    for (let y = 0; y < height; y += 128) {
        for (let x = 0; x < width; x += 128) {
            const [left, top] = [Math.max(0, x - halo), Math.max(0, y - halo)];
            const [right, bottom] = [Math.min(width, x + 128), Math.min(height, y + 128)];
            const w = Math.min(width, right + halo) - left;
            const h = Math.min(height, bottom + halo) - top;
            const pixels = new ImageData(source.copy(left, top, w, h), w, h);
            replaceImageColors(pixels.data, replacements ?? {});
            const edited = isAllDefault(adjustments)
                ? pixels
                : applyAdjustments(pixels, adjustments);
            if (bands) applyThresholdLookup(edited.data, bands);
            output
                .getContext()
                .putImageData(edited, left, top, x - left, y - top, right - x, bottom - y);
        }
    }
    return output;
}

test('tile seams, clipped halos and alpha match the full-frame adjustment and style', async () => {
    const source = new Raster(515, 259);
    for (let i = 0; i < source.pixels.length; i++) {
        source.pixels[i] = (i * 17 + Math.floor(i / 249)) % 256;
    }
    source.pixels.set([40, 81, 15, 200], (256 * source.width + 256) * 4);
    const edit = {
        adjustments: {
            clarity: 53,
            exposure: -0.23,
            hue: 30,
            saturation: -20,
            'style.warm': 60,
        },
        replacements: { '#28510F': '#9A0F26' },
    };
    const fullFrame = source.getContext().getImageData(0, 0, source.width, source.height);
    replaceImageColors(fullFrame.data, edit.replacements);
    const expected = applyAdjustments(fullFrame, edit.adjustments);
    const tiled = await renderImageEdit(
        source as unknown as HTMLCanvasElement,
        edit,
        (w, h) => new Raster(w, h) as unknown as HTMLCanvasElement,
        new AbortController().signal
    );
    assert.deepEqual((tiled as unknown as Raster).pixels, expected.data);
});

test('any size and edit gives the same pixels as reading every tile by itself', async () => {
    const thresholds = { boundaries: [70, 150], colors: ['#101010', '#808080', '#f0f0f0'] };
    const edits: Edit[] = [
        { adjustments: { exposure: 0.2 } },
        { adjustments: { clarity: 60, contrast: 15 } },
        { adjustments: { clarity: -40, 'style.warm': 50 }, replacements: { '#000000': '#ff0000' } },
        { adjustments: {}, thresholds },
    ];
    // One pixel, tile edges, thin strips, and sizes read in two and three bands.
    const sizes = [
        [1, 1],
        [100, 100],
        [256, 257],
        [513, 256],
        [3001, 2],
        [3, 700],
        [2049, 1100],
        [1500, 2900],
    ];
    for (const [index, [width, height]] of sizes.entries()) {
        const source = noise(width, height, index + 1);
        // On the large ones clarity alone crosses every kind of seam.
        for (const edit of width * height > 1e6 ? edits.slice(1, 2) : edits) {
            const { output } = await render(source, edit);
            assert.ok(
                Buffer.from(output.pixels.buffer).equals(
                    Buffer.from(renderTileByTile(source, edit).pixels.buffer)
                ),
                `${width} × ${height}, ${JSON.stringify(edit)}`
            );
        }
    }
});

test('colors that replace each other are swapped once, also where tiles overlap', async () => {
    const swap = { '#102030': '#a0b0c0', '#a0b0c0': '#102030' };
    for (const [width, height] of [
        [3, 700],
        [300, 260],
    ]) {
        const source = new Raster(width, height);
        for (let i = 0; i < width * height; i++) {
            source.pixels.set(i % 5 ? [16, 32, 48, 255] : [160, 176, 192, 255], i * 4);
        }
        for (const adjustments of [{ clarity: 0 }, { clarity: 50 }]) {
            const edit = { adjustments, replacements: swap };
            const { output } = await render(source, edit);
            assert.deepEqual(output.pixels, renderTileByTile(source, edit).pixels);
        }
    }
});

// Browsers with a GPU canvas can copy the whole image back for every draw or read, however small.
test('the source is read a few times, however many tiles it has', async () => {
    for (const [width, height, most] of [
        [100, 100, 1],
        [1400, 1400, 1],
        [2600, 1700, 3],
        [3888, 2916, 4],
        [200, 30000, 3],
    ]) {
        const source = new Raster(width, height);
        // Clarity works on square tiles, the other edits on whole rows.
        for (const adjustments of [{ clarity: 0 }, { clarity: 1 }]) {
            source.draws = 0;
            const { canvases } = await render(source, {
                adjustments,
                replacements: { '#102030': '#ff0000' },
            });
            const reads = canvases.reduce((sum, canvas) => sum + canvas.reads, 0);
            assert.ok(source.draws <= most, `${width} × ${height}: ${source.draws} draws`);
            assert.ok(reads <= most, `${width} × ${height}: ${reads} reads`);
            // The canvas beside the output holds one band, not a second copy of a large image.
            const reader = canvases[1];
            assert.ok(
                reader.width * reader.height <=
                    Math.max(2 ** 21, (width * height) / 4) + Math.max(2 ** 16, 258 * width)
            );
        }
    }
});

test('a cancelled render stops before its next tile', async () => {
    const controller = new AbortController();
    const source = new Raster(2600, 1700);
    const pending = render(source, { adjustments: { clarity: 40 } }, controller.signal);
    controller.abort();
    await assert.rejects(pending, { name: 'AbortError' });
    assert.equal(source.draws, 1);
});
