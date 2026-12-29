import { applyAdjustments, isAllDefault } from './applyAdjustments.ts';
import { applyThresholdLookup, createThresholdLookup } from './thresholds.ts';
import { applyReplacementLookup, createReplacementLookup } from './replaceImageColors.ts';
import type { ImageEditSnapshot } from '../types';
import { yieldToEventLoop } from './yield.ts';

/** Side of the square tiles used when clarity needs the pixels around them. */
const TILE_SIZE = 256;
/** Other edits work on whole rows, at most this many pixels at a time. */
const ROW_TILE_PIXELS = TILE_SIZE ** 2;
/** An image is read in at most this many bands, however many tiles it has. */
const MAX_BANDS = 4;
/** Images up to this size are read in one band. */
const MIN_BAND_PIXELS = 1 << 21;

/** Rows per band: whole tiles, so only the last band and tile can be shorter. */
function bandRows(width: number, height: number, tileHeight: number) {
    const pixels = Math.max(MIN_BAND_PIXELS, (width * height) / MAX_BANDS);
    return Math.ceil(pixels / width / tileHeight) * tileHeight;
}

/** Whole rows of a larger image, sharing its pixels. */
function viewRows({ data, width }: ImageData, top: number, rows: number) {
    return new ImageData(data.subarray(top * width * 4, (top + rows) * width * 4), width, rows);
}

/** A rectangle of a larger image, as `getImageData` would return it. */
function copyPixels(from: ImageData, left: number, top: number, w: number, h: number) {
    const data = new Uint8ClampedArray(w * h * 4);
    for (let row = 0; row < h; row++) {
        const at = ((top + row) * from.width + left) * 4;
        data.set(from.data.subarray(at, at + w * 4), row * w * 4);
    }
    return new ImageData(data, w, h);
}

/**
 * Process contiguous tiles with a one-pixel clarity halo so seams match a full-frame render.
 *
 * The source is read in a few large bands, never tile by tile. Drawing any part of an image the
 * browser keeps on the GPU into a readable canvas can copy the whole image back (Chrome and Safari
 * do), and reading any part of a large worker canvas can copy that whole canvas (Firefox does), so
 * reads per tile would make the time grow with the square of the image size.
 */
export async function renderImageEdit<Canvas extends HTMLCanvasElement | OffscreenCanvas>(
    source: HTMLCanvasElement | ImageBitmap,
    edit: Omit<ImageEditSnapshot, 'bitmap'>,
    makeCanvas: (width: number, height: number) => Canvas,
    signal: AbortSignal
): Promise<Canvas> {
    signal.throwIfAborted();
    const { width, height } = source;
    const output = makeCanvas(width, height);
    const destination = output.getContext('2d') as
        | CanvasRenderingContext2D
        | OffscreenCanvasRenderingContext2D
        | null;
    if (!destination) throw new Error('Cannot create image-edit canvas');

    const { adjustments, replacements, thresholds } = edit;
    const bands = thresholds
        ? createThresholdLookup(thresholds.boundaries, thresholds.colors)
        : null;
    const lookup = createReplacementLookup(replacements ?? {});
    const adjust = !isAllDefault(adjustments);
    if (!adjust && !lookup.size && !bands) {
        destination.drawImage(source, 0, 0);
        return output;
    }

    const halo = adjustments.clarity ? 1 : 0;
    // Whole rows are edited inside their band. Tiles with a halo overlap, so each gets a copy.
    const tileWidth = halo ? TILE_SIZE : width;
    const tileHeight = halo
        ? TILE_SIZE
        : Math.min(height, Math.max(1, Math.floor(ROW_TILE_PIXELS / width)));
    const tileBytes = (tileWidth + 2 * halo) * (tileHeight + 2 * halo) * 4;
    const rowsPerBand = bandRows(width, height, tileHeight);
    const reader = makeCanvas(width, Math.min(height, rowsPerBand + 2 * halo));
    const ctx = reader.getContext('2d', { willReadFrequently: true }) as
        | CanvasRenderingContext2D
        | OffscreenCanvasRenderingContext2D
        | null;
    if (!ctx) throw new Error('Cannot read the image to edit');
    const scratch = adjust
        ? {
              output: new Uint8ClampedArray(tileBytes),
              blurred: new Uint8ClampedArray(tileBytes),
          }
        : undefined;
    const readBand = (top: number, rows: number) => {
        ctx.clearRect(0, 0, width, reader.height);
        ctx.drawImage(source, 0, top, width, rows, 0, 0, width, rows);
        return ctx.getImageData(0, 0, width, rows);
    };
    let band: ImageData | null = null;
    let bandTop = 0;
    let lastYield = performance.now();

    try {
        for (let y = 0; y < height; y += tileHeight) {
            for (let x = 0; x < width; x += tileWidth) {
                if (performance.now() - lastYield >= 12) {
                    await yieldToEventLoop();
                    lastYield = performance.now();
                }
                signal.throwIfAborted();
                const right = Math.min(width, x + tileWidth);
                const bottom = Math.min(height, y + tileHeight);
                const left = Math.max(0, x - halo);
                const top = Math.max(0, y - halo);
                const w = Math.min(width, right + halo) - left;
                const h = Math.min(height, bottom + halo) - top;

                if (x === 0 && y % rowsPerBand === 0) {
                    band = null; // Let the old pixels go before reading the next ones.
                    bandTop = top;
                    band = readBand(top, Math.min(height, y + rowsPerBand + halo) - top);
                }
                const pixels = halo
                    ? copyPixels(band!, left, top - bandTop, w, h)
                    : viewRows(band!, top - bandTop, h);
                applyReplacementLookup(pixels.data, lookup);
                const rendered = adjust ? applyAdjustments(pixels, adjustments, scratch) : pixels;
                if (bands) applyThresholdLookup(rendered.data, bands);
                destination.putImageData(
                    rendered,
                    left,
                    top,
                    x - left,
                    y - top,
                    right - x,
                    bottom - y
                );
            }
        }
        return output;
    } catch (error) {
        output.width = output.height = 1;
        throw error;
    } finally {
        reader.width = reader.height = 1;
    }
}
