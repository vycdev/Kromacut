import { buildDistanceEnvelope } from './distanceTransform.ts';
import {
    PRINTABLE_FEATURE_NEIGHBOR_TAKEOVER,
    PRINTABLE_FEATURE_NO_SUPPORT,
    printableCorePixels,
    simulatePrintableFeatures,
} from './printableFeatures.ts';
import { mergeNarrowRegions, type NarrowMergeRule } from './narrowRegionMerge.ts';
import type { NozzlePreviewResult, NozzleSourceImage } from '../types/imageEditing.ts';
import { yieldToEventLoop } from './yield.ts';

/**
 * Read-only nozzle size preview. Everything here is a geometric estimate on the image grid:
 * no slicing, toolpaths, extrusion or color blending is simulated.
 */

/**
 * Sampling budget: a large image is sampled to at most about this many pixels squared, so it
 * stays responsive. Sampled pixels are always square.
 */
export const NOZZLE_PREVIEW_MAX_SIDE = 1024;
export const NOZZLE_DEFAULT_LINE_WIDTHS = [0.42, 0.21] as const;
export const NOZZLE_LINE_WIDTH_MIN = 0.1;
export const NOZZLE_LINE_WIDTH_MAX = 2;
export const NOZZLE_PRINT_SIZE_MIN = 1;
export const NOZZLE_PRINT_SIZE_MAX = 2000;
/** Narrow-region categories in `NozzlePreviewResult.narrow`. */
export const NOZZLE_NARROW_NEAR_WIDER = PRINTABLE_FEATURE_NEIGHBOR_TAKEOVER;
export const NOZZLE_NARROW_ISOLATED = PRINTABLE_FEATURE_NO_SUPPORT;
/** Error message for an image without a single visible pixel; the UI matches on it. */
export const NOZZLE_EMPTY_IMAGE = 'Nozzle preview: the image has no visible pixels';

export type NozzlePreviewView = 'estimate' | 'original' | 'narrow' | 'merged';

/** Reads RGBA pixels of a rectangle, like `getImageData(x, y, width, height).data`. */
export type NozzlePixelReader = (
    x: number,
    y: number,
    width: number,
    height: number
) => Uint8ClampedArray;

const STRIP_PIXELS = 1 << 20;
const YIELD_MS = 12;

function abortError(): DOMException {
    return new DOMException('Nozzle preview cancelled', 'AbortError');
}

function throwIfAborted(signal?: AbortSignal) {
    if (signal?.aborted) throw signal.reason ?? abortError();
}

/**
 * Size of the bounded preview grid for a cropped image: at most about `maxSide`² pixels, with
 * square sampled pixels. The short side gets a whole number of samples and the long side is
 * sampled at the same scale, so a thin strip such as 5000 × 3 is never stretched or squashed.
 */
export function nozzleSampleSize(
    cropWidth: number,
    cropHeight: number,
    maxSide = NOZZLE_PREVIEW_MAX_SIDE
): { width: number; height: number } {
    const factor = Math.sqrt(cropWidth * cropHeight) / maxSide;
    if (factor <= 1) return { width: cropWidth, height: cropHeight };
    const short = Math.min(cropWidth, cropHeight);
    const long = Math.max(cropWidth, cropHeight);
    const shortSamples = Math.max(1, Math.floor(short / factor));
    const scale = short / shortSamples;
    const longSamples = Math.max(1, Math.min(long, Math.round(long / scale)));
    return cropWidth <= cropHeight
        ? { width: shortSamples, height: longSamples }
        : { width: longSamples, height: shortSamples };
}

/**
 * Physical size of one sampled preview pixel. The two axes can differ by rounding; the finer
 * one is used, so a narrow feature is never measured wider than it is.
 */
export function nozzlePixelSizeMm(source: NozzleSourceImage, printWidthMm: number): number {
    const across = printWidthMm / source.width;
    if (source.width === source.cropWidth && source.height === source.cropHeight) return across;
    const down = (printWidthMm * source.cropHeight) / source.cropWidth / source.height;
    return Math.min(across, down);
}

/**
 * Source index for each sample along one axis. The first and last samples land on the first
 * and last source pixels, so the sampled frame spans the exact crop, faint edges included.
 */
export function sampleAxis(sourceLength: number, sampleLength: number): Int32Array {
    const indices = new Int32Array(sampleLength);
    if (sampleLength === 1) {
        indices[0] = (sourceLength - 1) >> 1;
        return indices;
    }
    const step = (sourceLength - 1) / (sampleLength - 1);
    for (let i = 0; i < sampleLength; i++) indices[i] = Math.round(i * step);
    return indices;
}

/**
 * The source span each sample stands for: from halfway after the previous sample's source
 * index to halfway before the next one, so the spans tile the axis without gaps.
 */
function sampleSpans(centers: Int32Array, sourceLength: number) {
    const starts = new Int32Array(centers.length + 1);
    for (let i = 1; i < centers.length; i++) {
        starts[i] = Math.floor((centers[i - 1] + centers[i]) / 2) + 1;
    }
    starts[centers.length] = sourceLength;
    return starts;
}

/** Blocks with more distinct colors than this (photo-like) keep their center pixel. */
const MAX_BLOCK_COLORS = 8;

/**
 * Chooses the source pixel one sample shows. By default the block's center pixel; but a color
 * that crosses the block as a thin line (at least as many pixels as the block's short side, at
 * most twice its long side) and is not the center's color wins, the rarest first. Details
 * thinner than a sample are kept one sample wide instead of vanishing between samples; at the
 * sampled pixel size they are then still classified as narrow. Specks are not promoted.
 */
function pickBlockPixel(
    rows: Uint8ClampedArray,
    rowWidth: number,
    x0: number,
    x1: number,
    y1: number,
    center: number,
    keys: Int32Array,
    counts: Int32Array,
    firsts: Int32Array
): number {
    const blockWidth = x1 - x0;
    if (blockWidth * y1 === 1) return center;
    const centerKey =
        rows[center + 3] === 0
            ? -1
            : (rows[center] << 16) | (rows[center + 1] << 8) | rows[center + 2];
    let distinct = 0;
    for (let y = 0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
            const at = (y * rowWidth + x) * 4;
            if (rows[at + 3] === 0) continue;
            const key = (rows[at] << 16) | (rows[at + 1] << 8) | rows[at + 2];
            let k = 0;
            while (k < distinct && keys[k] !== key) k++;
            if (k < distinct) {
                counts[k]++;
                continue;
            }
            if (distinct === MAX_BLOCK_COLORS) return center;
            keys[distinct] = key;
            counts[distinct] = 1;
            firsts[distinct] = at;
            distinct++;
        }
    }
    const fewest = Math.min(blockWidth, y1);
    const most = 2 * Math.max(blockWidth, y1);
    let best = -1;
    for (let k = 0; k < distinct; k++) {
        if (keys[k] === centerKey || counts[k] < fewest || counts[k] > most) continue;
        if (best < 0 || counts[k] < counts[best]) best = k;
    }
    return best < 0 ? center : firsts[best];
}

/**
 * Crops to every pixel with any alpha (alpha > 0, so faint anti-aliased edges count) and
 * samples the crop to a bounded size (see `nozzleSampleSize`). Reads in bounded strips, so a large
 * image never needs a full-frame pixel copy, but never one sampled row at a time: a single read of
 * a large worker canvas can copy all of it (Firefox does). When the image is reduced, each sample
 * looks at the whole block it covers so thin lines survive.
 */
export async function sampleNozzleSource(
    read: NozzlePixelReader,
    width: number,
    height: number,
    maxSide = NOZZLE_PREVIEW_MAX_SIDE,
    signal?: AbortSignal
): Promise<NozzleSourceImage> {
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
        throw new Error('Nozzle preview needs positive integer image dimensions');
    }
    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;
    const stripRows = Math.max(1, Math.floor(STRIP_PIXELS / width));
    let lastYield = performance.now();
    const maybeYield = async () => {
        if (performance.now() - lastYield < YIELD_MS) return;
        await yieldToEventLoop();
        lastYield = performance.now();
        throwIfAborted(signal);
    };

    throwIfAborted(signal);
    for (let top = 0; top < height; top += stripRows) {
        await maybeYield();
        const rows = Math.min(stripRows, height - top);
        const data = read(0, top, width, rows);
        for (let y = 0; y < rows; y++) {
            const row = y * width;
            let first = -1;
            let last = -1;
            for (let x = 0; x < width; x++) {
                if (data[(row + x) * 4 + 3] === 0) continue;
                if (first < 0) first = x;
                last = x;
            }
            if (first < 0) continue;
            if (first < minX) minX = first;
            if (last > maxX) maxX = last;
            if (top + y < minY) minY = top + y;
            maxY = top + y;
        }
    }
    if (maxX < 0) throw new Error(NOZZLE_EMPTY_IMAGE);

    const cropWidth = maxX - minX + 1;
    const cropHeight = maxY - minY + 1;
    const size = nozzleSampleSize(cropWidth, cropHeight, maxSide);
    const xs = sampleAxis(cropWidth, size.width);
    const ys = sampleAxis(cropHeight, size.height);
    const xSpans = sampleSpans(xs, cropWidth);
    const ySpans = sampleSpans(ys, cropHeight);
    const keys = new Int32Array(MAX_BLOCK_COLORS);
    const counts = new Int32Array(MAX_BLOCK_COLORS);
    const firsts = new Int32Array(MAX_BLOCK_COLORS);
    const output = new Uint8ClampedArray(size.width * size.height * 4);
    let strip: Uint8ClampedArray = new Uint8ClampedArray(0);
    let stripTop = 0;
    let stripEnd = 0;
    for (let oy = 0; oy < size.height; oy++) {
        await maybeYield();
        const top = ySpans[oy];
        const bandHeight = ySpans[oy + 1] - top;
        if (ySpans[oy + 1] > stripEnd) {
            // As many whole sampled rows as fit in a strip, and at least this one.
            let last = oy + 1;
            while (last < size.height && (ySpans[last + 1] - top) * cropWidth <= STRIP_PIXELS) {
                last++;
            }
            stripTop = top;
            stripEnd = ySpans[last];
            strip = read(minX, minY + top, cropWidth, stripEnd - top);
        }
        const band = strip.subarray((top - stripTop) * cropWidth * 4);
        const centerRow = (ys[oy] - top) * cropWidth;
        let at = oy * size.width * 4;
        for (let ox = 0; ox < size.width; ox++, at += 4) {
            const from = pickBlockPixel(
                band,
                cropWidth,
                xSpans[ox],
                xSpans[ox + 1],
                bandHeight,
                (centerRow + xs[ox]) * 4,
                keys,
                counts,
                firsts
            );
            output[at] = band[from];
            output[at + 1] = band[from + 1];
            output[at + 2] = band[from + 2];
            output[at + 3] = band[from + 3];
        }
    }
    throwIfAborted(signal);
    return { width: size.width, height: size.height, data: output, cropWidth, cropHeight };
}

/** Columns the nearest-seed transform handles at once, so its reads and writes run along rows. */
const SEED_COLUMN_BLOCK = 16;

/**
 * Index of the nearest seed on the pixel grid by exact Euclidean distance, ignoring what lies
 * between. Ties go to the earlier seed, so results are deterministic. Needs at least one seed.
 */
function nearestSeeds(width: number, height: number, seeds: Uint8Array) {
    const count = width * height;
    // Per row: squared distance to the nearest seed in the row, and that seed's index.
    const horizontal = new Float64Array(count);
    const rowSeed = new Int32Array(count);
    for (let y = 0; y < height; y++) {
        const row = y * width;
        let last = -1;
        for (let x = 0; x < width; x++) {
            if (seeds[row + x]) last = x;
            horizontal[row + x] = last >= 0 ? (x - last) ** 2 : Infinity;
            rowSeed[row + x] = row + last;
        }
        if (last < 0) continue;
        last = -1;
        for (let x = width - 1; x >= 0; x--) {
            if (seeds[row + x]) last = x;
            if (last >= 0 && (x - last) ** 2 < horizontal[row + x]) {
                horizontal[row + x] = (x - last) ** 2;
                rowSeed[row + x] = row + last;
            }
        }
    }

    // Per column: the row whose seed is nearest. Every column sees each row's nearest seed, so
    // with any seed every pixel gets one. Columns go in blocks: each block is copied out row by
    // row, solved column by column, and written back row by row.
    const nearest = new Int32Array(count);
    const block = new Float64Array(height * SEED_COLUMN_BLOCK);
    const sites = new Int32Array(height * SEED_COLUMN_BLOCK);
    const locations = new Int32Array(height);
    const intersections = new Float64Array(height + 1);
    for (let left = 0; left < width; left += SEED_COLUMN_BLOCK) {
        const columns = Math.min(SEED_COLUMN_BLOCK, width - left);
        for (let y = 0; y < height; y++) {
            const row = y * width + left;
            for (let k = 0; k < columns; k++) block[k * height + y] = horizontal[row + k];
        }
        for (let k = 0; k < columns; k++) {
            const column = block.subarray(k * height, (k + 1) * height);
            buildDistanceEnvelope(column, locations, intersections, height);
            let j = 0;
            for (let y = 0; y < height; y++) {
                while (intersections[j + 1] < y) j++;
                sites[k * height + y] = locations[j];
            }
        }
        for (let y = 0; y < height; y++) {
            const row = y * width + left;
            for (let k = 0; k < columns; k++) {
                nearest[row + k] = rowSeed[sites[k * height + y] * width + left + k];
            }
        }
    }
    return nearest;
}

interface NozzleAppearance {
    data: Uint8ClampedArray;
    changedPixelCount: number;
    coreCount: number;
}

/** Isolated narrow regions are drawn at this share of their alpha in the estimate. */
export const NOZZLE_ISOLATED_ALPHA = 0.35;

// Per-pixel state while cores are checked for a clear path. Pending and the two clear states
// come first, so `state <= ISOLATED_CLEAR` is "may lead to a core".
const PENDING = 0;
const CLEAR_PATH = 1;
/** Isolated pixels with a clear path: a path may cross them, but they never give a color. */
const ISOLATED_CLEAR = 2;
const NO_PATH = 3;
const VISITING = 4;
const QUEUED = 5;
/** Transparent pixels, and isolated pixels without a path: they never take a color. */
const BLOCKED = 6;
/**
 * A `stepsToward` result: no path, and transparency surely lies on the straight line to the core:
 * the one step toward it is transparent, or has no path to the same core along the same line.
 */
const WALLED = 7;
/** `stepsToward` results at or above this are a pending step to settle first, plus this. */
const WAIT = 8;

/** Masks for one RGBA pixel read as a 32-bit word, on this platform's byte order. */
const LITTLE_ENDIAN = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
const RGB_MASK = LITTLE_ENDIAN ? 0x00ffffff : 0xffffff00;
const ALPHA_MASK = LITTLE_ENDIAN ? 0xff000000 : 0x000000ff;

/** The RGBA pixels as 32-bit words, sharing memory when the buffer is aligned. */
function pixelWords(source: Uint8ClampedArray, count: number): Uint32Array {
    if (source.byteOffset % 4 === 0)
        return new Uint32Array(source.buffer, source.byteOffset, count);
    return new Uint32Array(source.slice().buffer, 0, count);
}

/**
 * Whether `pixel`, at column `x`, has a clear path to its nearest core `core` (at column
 * `coreX`, `dy` rows away in sign): CLEAR_PATH when a neighbor one step closer to the core (the
 * diagonal, then the two straight steps) has one to a core of the same color, NO_PATH when none
 * can, else WAIT plus the first such neighbor that is still pending.
 */
function stepsToward(
    state: Uint8Array,
    nearest: Int32Array,
    words: Uint32Array,
    width: number,
    pixel: number,
    x: number,
    core: number,
    coreX: number,
    dy: number
): number {
    const dx = coreX > x ? 1 : coreX < x ? -1 : 0;
    let waiting = -1;
    for (let k = 0; k < 3; k++) {
        const step = k === 0 ? pixel + dy * width + dx : k === 1 ? pixel + dx : pixel + dy * width;
        const stepState = state[step];
        if (stepState <= ISOLATED_CLEAR) {
            const stepCore = nearest[step];
            if (stepCore === core || ((words[stepCore] ^ words[core]) & RGB_MASK) === 0) {
                if (stepState !== PENDING) return CLEAR_PATH;
                if (waiting < 0) waiting = step;
            }
        }
        // A straight step toward the core is the only step, and it lies on the straight line
        // to the core, so it can prove that line blocked.
        if (dx === 0 || dy === 0) {
            if (waiting >= 0) return WAIT + waiting;
            if (stepState === BLOCKED && (words[step] & ALPHA_MASK) === 0) return WALLED;
            return (stepState === NO_PATH || stepState === BLOCKED) && nearest[step] === core
                ? WALLED
                : NO_PATH;
        }
    }
    return waiting < 0 ? NO_PATH : WAIT + waiting;
}

/** How many bytes of a 0/1 mask are set, four at a time where the buffer allows it. */
function countSet(mask: Uint8Array): number {
    let total = 0;
    let start = 0;
    if (mask.byteOffset % 4 === 0) {
        const words = new Uint32Array(mask.buffer, mask.byteOffset, mask.length >> 2);
        // Each byte is 0 or 1, so the four bytes add up in the top byte of the product.
        for (let i = 0; i < words.length; i++) total += Math.imul(words[i], 0x01010101) >>> 24;
        start = words.length << 2;
    }
    for (let i = start; i < mask.length; i++) total += mask[i];
    return total;
}

/**
 * Summed-area table of transparent pixels: entry `(y * (width + 1) + x)` counts those above row
 * `y` and left of column `x`.
 */
function transparentCounts(words: Uint32Array, width: number, height: number): Int32Array {
    const stride = width + 1;
    const sums = new Int32Array(stride * (height + 1));
    for (let y = 0; y < height; y++) {
        let row = 0;
        const above = y * stride;
        const below = above + stride;
        for (let x = 0, i = y * width; x < width; x++, i++) {
            if ((words[i] & ALPHA_MASK) === 0) row++;
            sums[below + x + 1] = sums[above + x + 1] + row;
        }
    }
    return sums;
}

/**
 * Whether the straight line between a pixel and its core crosses no transparent pixel. Then
 * the pixel keeps that core, as it did before #310, so transparency that isn't in the way
 * never changes the estimate, even where the areas nearest one color's cores split apart on the
 * pixel grid. First the rectangle the two span: with no transparency in it, the line is clear.
 * Small rectangles are scanned directly while a budget of a quarter of the pixel count lasts;
 * after that a summed-area table answers each one at once. Otherwise the 8-connected line
 * (Bresenham's) is walked to the core. That walk is exact but not bounded: an image built so
 * that many pixels' straight lines run far before meeting transparency can take much longer
 * than before (#311 chose exactness over that bound).
 */
class TransparencyQuery {
    private sums: Int32Array | undefined;
    private scanBudget: number;
    private readonly words: Uint32Array;
    private readonly width: number;
    private readonly height: number;

    constructor(words: Uint32Array, width: number, height: number) {
        this.words = words;
        this.width = width;
        this.height = height;
        this.scanBudget = (width * height) >> 2;
    }

    clearLine(pixel: number, core: number): boolean {
        const { width, words } = this;
        let x = pixel % width;
        let y = (pixel - x) / width;
        const coreX = core % width;
        const coreY = (core - coreX) / width;
        if (this.clearRectangle(x, y, coreX, coreY)) return true;
        const spanX = Math.abs(coreX - x);
        const spanY = -Math.abs(coreY - y);
        const stepX = x < coreX ? 1 : -1;
        const stepY = y < coreY ? 1 : -1;
        let error = spanX + spanY;
        while (x !== coreX || y !== coreY) {
            const twice = 2 * error;
            if (twice >= spanY) {
                error += spanY;
                x += stepX;
            }
            if (twice <= spanX) {
                error += spanX;
                y += stepY;
            }
            if ((words[y * width + x] & ALPHA_MASK) === 0) return false;
        }
        return true;
    }

    private clearRectangle(x: number, y: number, coreX: number, coreY: number): boolean {
        const { width, words } = this;
        const left = Math.min(x, coreX);
        const right = Math.max(x, coreX) + 1;
        const top = Math.min(y, coreY);
        const bottom = Math.max(y, coreY) + 1;
        const area = (right - left) * (bottom - top);
        if (!this.sums && area <= this.scanBudget) {
            this.scanBudget -= area;
            for (let row = top; row < bottom; row++) {
                for (let at = row * width + left, end = row * width + right; at < end; at++) {
                    if ((words[at] & ALPHA_MASK) === 0) return false;
                }
            }
            return true;
        }
        this.sums ??= transparentCounts(words, width, this.height);
        const sums = this.sums;
        const stride = width + 1;
        return (
            sums[bottom * stride + right] -
                sums[top * stride + right] -
                sums[bottom * stride + left] +
                sums[top * stride + left] ===
            0
        );
    }
}

/** A copy of `list` with twice the room. */
function grown(list: Int32Array): Int32Array<ArrayBuffer> {
    const copy = new Int32Array(list.length * 2);
    copy.set(list);
    return copy;
}

/**
 * The state a settled pixel keeps. An isolated pixel never takes a color nor gives one, but a
 * clear path may cross it.
 */
function settledState(result: number, category: number): number {
    if (category !== NOZZLE_NARROW_ISOLATED) return result;
    return result === NO_PATH ? BLOCKED : ISOLATED_CLEAR;
}

/** Queues `next` with `core` when it still has no path; returns the new queue length. */
function reach(
    state: Uint8Array,
    nearest: Int32Array,
    queue: Int32Array,
    queueColumns: Int32Array,
    end: number,
    next: number,
    core: number,
    column: number
): number {
    if (state[next] !== NO_PATH) return end;
    state[next] = QUEUED;
    nearest[next] = core;
    queue[end] = next;
    queueColumns[end] = column;
    return end + 1;
}

/**
 * Keeps each pixel's straight-line nearest core (from `nearestSeeds`) only where a path of
 * visible pixels leads to it, so a color never jumps across transparency, even when both sides
 * of a gap join up elsewhere (#310). Where that path is clear, the straight-line nearest core
 * is also the nearest one by walking. Every other pixel takes its color the way "Merged" does:
 * breadth first over visible, 8-connected pixels, each taking the core of the neighbor that
 * reaches it first (edges before corners; the first wave picks the nearest core among its
 * neighbors with a path). Edits `nearest` in place, with -1 where no core is reachable (the
 * caller keeps the source color there).
 *
 * A pixel has a clear path when one of its neighbors one step closer to its core (the diagonal
 * and the two straight steps toward it) is a core of the same color or has a clear path to
 * one, or when the straight line to its core crosses no transparent pixel. Each such
 * step is strictly closer to the neighbor's own core too, so this never loops. Isolated pixels
 * keep their own color, so they never take or give a color, but a clear path may cross them,
 * as it may cross any visible pixel.
 *
 * Linear in the pixel count, apart from the straight-line walks in `TransparencyQuery` for
 * pixels whose step check fails. A backward raster pass settles the pixels whose core is down,
 * or right in the same row: their steps come earlier in the pass. The others wait on a list,
 * or, once there are many, get a forward pass of their own. Pixels whose step was still
 * pending are settled depth first. The breadth-first walk visits each pixel without a path
 * once.
 */
function keepReachableCores(
    width: number,
    height: number,
    words: Uint32Array,
    cores: Uint8Array,
    coreCount: number,
    categories: Uint8Array,
    nearest: Int32Array
) {
    // Each phase is its own function, so each is optimized on its own.
    const paths: PathSearch = {
        width,
        height,
        words,
        categories,
        nearest,
        // Cores have a clear path; the backward pass marks transparent pixels as blocked.
        state: new Uint8Array(cores),
        transparency: new TransparencyQuery(words, width, height),
        unreached: 0,
        givers: coreCount,
        waiting: new Int32Array(256),
        waitingCount: 0,
    };
    if (settleBackward(paths)) settleForward(paths);
    if (paths.waitingCount > 0) settleWaiting(paths);
    if (paths.unreached > 0) {
        spreadFromPaths(width, height, paths.state, nearest, paths.unreached, paths.givers);
    }
}

/** The shared state of `keepReachableCores` while paths are settled. */
interface PathSearch {
    width: number;
    height: number;
    words: Uint32Array;
    categories: Uint8Array;
    nearest: Int32Array;
    state: Uint8Array;
    /** NO_PATH stays only when transparency lies between the pixel and its core. */
    transparency: TransparencyQuery;
    /** Painted pixels without a path, and with one (cores included). */
    unreached: number;
    givers: number;
    /** Pixels left for the depth-first walk. */
    waiting: Int32Array;
    waitingCount: number;
}

function addWaiting(paths: PathSearch, pixel: number) {
    if (paths.waitingCount === paths.waiting.length) paths.waiting = grown(paths.waiting);
    paths.waiting[paths.waitingCount++] = pixel;
}

/** Records a settled `stepsToward` result for `pixel`. */
function settle(paths: PathSearch, pixel: number, core: number, result: number) {
    if (result === WALLED) result = NO_PATH;
    else if (result === NO_PATH && paths.transparency.clearLine(pixel, core)) result = CLEAR_PATH;
    const settled = settledState(result, paths.categories[pixel]);
    paths.state[pixel] = settled;
    if (settled === NO_PATH) paths.unreached++;
    else if (settled === CLEAR_PATH) paths.givers++;
}

/**
 * Backward raster pass: marks transparent pixels and settles the pixels whose core is down, or
 * right in the same row, as their steps come earlier in the pass. Isolated pixels are settled
 * only when a path steps onto them. Pixels whose core is up or to the left wait on the list;
 * returns true once there are so many that a forward pass is cheaper.
 */
function settleBackward(paths: PathSearch): boolean {
    const { width, height, words, categories, nearest, state } = paths;
    const count = width * height;
    const forwardFrom = count >> 3;
    let forward = false;
    for (let y = height - 1, i = count - 1; y >= 0; y--) {
        const row = y * width;
        const next = row + width;
        for (let x = width - 1; x >= 0; x--, i--) {
            if ((words[i] & ALPHA_MASK) === 0) {
                state[i] = BLOCKED;
                continue;
            }
            if (state[i] !== PENDING || categories[i] === NOZZLE_NARROW_ISOLATED) continue;
            const core = nearest[i];
            if (core < i) {
                if (forward) continue;
                if (paths.waitingCount >= forwardFrom) forward = true;
                else addWaiting(paths, i);
                continue;
            }
            const sameRow = core < next;
            const coreX = sameRow ? core - row : core % width;
            const dy = sameRow ? 0 : 1;
            const result = stepsToward(state, nearest, words, width, i, x, core, coreX, dy);
            if (result >= WAIT) addWaiting(paths, i);
            else settle(paths, i, core, result);
        }
    }
    return forward;
}

/** Forward raster pass, every transparent pixel marked: pixels whose core is up or left. */
function settleForward(paths: PathSearch) {
    const { width, height, words, categories, nearest, state } = paths;
    for (let y = 0, i = 0; y < height; y++) {
        const row = y * width;
        for (let x = 0; x < width; x++, i++) {
            if (state[i] !== PENDING || categories[i] === NOZZLE_NARROW_ISOLATED) continue;
            const core = nearest[i];
            if (core > i) continue;
            const above = core < row;
            const coreX = above ? core % width : core - row;
            const dy = above ? -1 : 0;
            const result = stepsToward(state, nearest, words, width, i, x, core, coreX, dy);
            if (result >= WAIT) addWaiting(paths, i);
            else settle(paths, i, core, result);
        }
    }
}

/**
 * Depth first over the waiting pixels, from the end of the list: the backward pass added them
 * in reverse raster order, so pixels whose core is up or to the left mostly find their steps
 * settled. A pixel waits on the stack until the step it depends on is settled.
 */
function settleWaiting(paths: PathSearch) {
    const { width, words, nearest, state, waiting } = paths;
    let stack = new Int32Array(1024);
    for (let w = paths.waitingCount - 1; w >= 0; w--) {
        const start = waiting[w];
        if (state[start] !== PENDING) continue;
        state[start] = VISITING;
        stack[0] = start;
        let top = 1;
        while (top > 0) {
            const pixel = stack[top - 1];
            const x = pixel % width;
            const row = pixel - x;
            const core = nearest[pixel];
            const coreX = core % width;
            const dy = core < row ? -1 : core < row + width ? 0 : 1;
            const result = stepsToward(state, nearest, words, width, pixel, x, core, coreX, dy);
            if (result >= WAIT) {
                const step = result - WAIT;
                state[step] = VISITING;
                if (top === stack.length) stack = grown(stack);
                stack[top++] = step;
                continue;
            }
            top--;
            settle(paths, pixel, core, result);
        }
    }
}

// Neighbor order, edges before corners, as in "Merged".
const NEIGHBOR_COLUMNS = new Int32Array([0, -1, 1, 0, -1, 1, -1, 1]);
const NEIGHBOR_ROWS = new Int32Array([-1, 0, 0, 1, -1, -1, 1, 1]);

/** Bit k set when neighbor k of the pixel at (x, y) is inside the image. */
function insideMask(x: number, y: number, width: number, height: number): number {
    let mask = 0;
    for (let k = 0; k < 8; k++) {
        const nx = x + NEIGHBOR_COLUMNS[k];
        const ny = y + NEIGHBOR_ROWS[k];
        if (nx >= 0 && ny >= 0 && nx < width && ny < height) mask |= 1 << k;
    }
    return mask;
}

/**
 * Painted pixels without a path take a core from a neighbor, breadth first: the first wave,
 * next to pixels with a path, picks the nearest core among those neighbors; each later pixel
 * takes the core of the queued neighbor that reaches it first. Pixels no wave reaches get -1.
 */
function spreadFromPaths(
    width: number,
    height: number,
    state: Uint8Array,
    nearest: Int32Array,
    unreached: number,
    givers: number
) {
    const count = width * height;
    const offsets = new Int32Array(8);
    for (let k = 0; k < 8; k++) offsets[k] = NEIGHBOR_ROWS[k] * width + NEIGHBOR_COLUMNS[k];
    const queue = new Int32Array(unreached);
    // The column of each queued pixel, so the walk never divides.
    const queueColumns = new Int32Array(unreached);
    let end = firstWave(width, height, state, offsets, queue, queueColumns, unreached <= givers);
    pickNearestCores(width, height, state, nearest, offsets, queue, queueColumns, end);
    const last = width - 1;
    for (let head = 0; head < end; head++) {
        const pixel = queue[head];
        const core = nearest[pixel];
        const x = queueColumns[head];
        if (x > 0 && x < last && pixel >= width && pixel < count - width) {
            const up = pixel - width;
            const down = pixel + width;
            end = reach(state, nearest, queue, queueColumns, end, up, core, x);
            end = reach(state, nearest, queue, queueColumns, end, pixel - 1, core, x - 1);
            end = reach(state, nearest, queue, queueColumns, end, pixel + 1, core, x + 1);
            end = reach(state, nearest, queue, queueColumns, end, down, core, x);
            end = reach(state, nearest, queue, queueColumns, end, up - 1, core, x - 1);
            end = reach(state, nearest, queue, queueColumns, end, up + 1, core, x + 1);
            end = reach(state, nearest, queue, queueColumns, end, down - 1, core, x - 1);
            end = reach(state, nearest, queue, queueColumns, end, down + 1, core, x + 1);
            continue;
        }
        const mask = insideMask(x, (pixel - x) / width, width, height);
        for (let k = 0; k < 8; k++) {
            if ((mask & (1 << k)) === 0) continue;
            const next = pixel + offsets[k];
            end = reach(
                state,
                nearest,
                queue,
                queueColumns,
                end,
                next,
                core,
                x + NEIGHBOR_COLUMNS[k]
            );
        }
    }
    if (end < unreached) {
        for (let i = 0; i < count; i++) if (state[i] === NO_PATH) nearest[i] = -1;
    }
}

/**
 * Queues the pixels without a path next to one with a path, found from whichever side is
 * smaller, four states at a time: a word without the state looked for is skipped whole.
 * Returns the queue length.
 */
function firstWave(
    width: number,
    height: number,
    state: Uint8Array,
    offsets: Int32Array,
    queue: Int32Array,
    queueColumns: Int32Array,
    fromTakers: boolean
): number {
    const count = width * height;
    const last = width - 1;
    const below = height - 1;
    const wanted = fromTakers ? NO_PATH : CLEAR_PATH;
    const repeated = Math.imul(wanted, 0x01010101);
    const stateWords = new Uint32Array(state.buffer, state.byteOffset, count >> 2);
    let end = 0;
    for (let base = 0; base < count; base += 4) {
        if (base + 4 <= count) {
            const differ = stateWords[base >> 2] ^ repeated;
            if (((differ - 0x01010101) & ~differ & 0x80808080) === 0) continue;
        }
        for (let i = base; i < base + 4 && i < count; i++) {
            if (state[i] !== wanted) continue;
            const x = i % width;
            const y = (i - x) / width;
            const mask =
                y === 0 || y === below || x === 0 || x === last
                    ? insideMask(x, y, width, height)
                    : 0xff;
            for (let k = 0; k < 8; k++) {
                if ((mask & (1 << k)) === 0) continue;
                const next = i + offsets[k];
                if (fromTakers) {
                    if (state[next] === CLEAR_PATH) {
                        state[i] = QUEUED;
                        queueColumns[end] = x;
                        queue[end++] = i;
                        break;
                    }
                } else if (state[next] === NO_PATH) {
                    state[next] = QUEUED;
                    queueColumns[end] = x + NEIGHBOR_COLUMNS[k];
                    queue[end++] = next;
                }
            }
        }
    }
    return end;
}

/** Gives each first-wave pixel the nearest core among its neighbors with a path. */
function pickNearestCores(
    width: number,
    height: number,
    state: Uint8Array,
    nearest: Int32Array,
    offsets: Int32Array,
    queue: Int32Array,
    queueColumns: Int32Array,
    end: number
) {
    const last = width - 1;
    const below = height - 1;
    for (let q = 0; q < end; q++) {
        const pixel = queue[q];
        const x = queueColumns[q];
        const y = (pixel - x) / width;
        const mask =
            x === 0 || y === 0 || x === last || y === below
                ? insideMask(x, y, width, height)
                : 0xff;
        let best = -1;
        let bestDistance = Infinity;
        for (let k = 0; k < 8; k++) {
            if ((mask & (1 << k)) === 0) continue;
            const next = pixel + offsets[k];
            if (state[next] !== CLEAR_PATH) continue;
            const core = nearest[next];
            if (core === best) continue;
            const coreX = core % width;
            const distance = (coreX - x) ** 2 + ((core - coreX) / width - y) ** 2;
            if (distance < bestDistance || (distance === bestDistance && core < best)) {
                best = core;
                bestDistance = distance;
            }
        }
        nearest[pixel] = best;
    }
}

/**
 * Estimated printed appearance. Cores are the pixels touching a point with room for the whole
 * line inside their exact-color region, on the same half-pixel lattice the "Too narrow" view
 * uses (symmetric closed-cell mask, see `printableCorePixels`), so a region
 * keeps its color here exactly when it is not flagged there. Every other visible pixel takes
 * the color of its nearest core, reached over visible pixels only (see `keepReachableCores`):
 * regions narrower than the line lose their color to wider neighbors and corners round off,
 * but a color never jumps across transparency. Isolated narrow regions (no wider color next to them) keep their color and are
 * faded, as they may print thin, broken or not at all. Alpha (except that fade), the silhouette
 * and the source palette are kept. With no core at all the source is returned unchanged and
 * `coreCount` is 0, so callers can say no estimate is available.
 *
 * `narrow` and `cores` may be passed in when the caller already has them for the same input.
 */
export function estimateNozzleAppearance(
    width: number,
    height: number,
    source: Uint8ClampedArray,
    pixelSizeMm: number,
    lineWidthMm: number,
    narrow?: Uint8Array,
    cores?: Uint8Array
): NozzleAppearance {
    if (
        !Number.isInteger(width) ||
        !Number.isInteger(height) ||
        width < 1 ||
        height < 1 ||
        source.length !== width * height * 4 ||
        !(pixelSizeMm > 0) ||
        !(lineWidthMm > 0) ||
        !Number.isFinite(pixelSizeMm) ||
        !Number.isFinite(lineWidthMm)
    ) {
        throw new Error('Invalid nozzle preview dimensions');
    }
    const count = width * height;
    const coreMask =
        cores ?? printableCorePixels(source, width, height, lineWidthMm / pixelSizeMm, true);
    const coreCount = countSet(coreMask);
    const data = new Uint8ClampedArray(source);
    if (coreCount === 0) return { data, changedPixelCount: 0, coreCount };
    const categories =
        narrow ??
        simulatePrintableFeatures({
            width,
            height,
            data: source,
            pixelSizeMm,
            lineWidthMm,
            coreMask,
        }).changeMask;

    const nearest = nearestSeeds(width, height, coreMask);
    const words = pixelWords(source, count);
    keepReachableCores(width, height, words, coreMask, coreCount, categories, nearest);
    let changedPixelCount = 0;
    const output = pixelWords(data, count);
    for (let i = 0; i < count; i++) {
        const word = words[i];
        if ((word & ALPHA_MASK) === 0) continue;
        if (categories[i] === NOZZLE_NARROW_ISOLATED) {
            const at = i * 4 + 3;
            data[at] = Math.max(1, Math.round(source[at] * NOZZLE_ISOLATED_ALPHA));
            changedPixelCount++;
            continue;
        }
        const core = nearest[i];
        if (core < 0) continue;
        const coreWord = words[core];
        if (((word ^ coreWord) & RGB_MASK) === 0) continue;
        changedPixelCount++;
        output[i] = (coreWord & RGB_MASK) | (word & ALPHA_MASK);
    }
    return { data, changedPixelCount, coreCount };
}

interface NozzlePreviewInput {
    source: NozzleSourceImage;
    printWidthMm: number;
    lineWidthMm: number;
    /** How the "Merged" view picks colors for narrow regions; nearest by default. */
    mergeRule?: NarrowMergeRule;
}

/**
 * Narrow-region classification plus the estimated appearance for one preview. Yields between
 * phases so a cancelled request stops early instead of finishing stale work.
 */
export async function computeNozzlePreview(
    { source, printWidthMm, lineWidthMm, mergeRule = 'nearest' }: NozzlePreviewInput,
    signal?: AbortSignal
): Promise<NozzlePreviewResult> {
    const { width, height, data } = source;
    if (!(printWidthMm > 0) || !Number.isFinite(printWidthMm)) {
        throw new Error('Nozzle preview needs a positive print width');
    }
    if (!(lineWidthMm > 0) || !Number.isFinite(lineWidthMm)) {
        throw new Error('Nozzle preview needs a positive line width');
    }
    const pixelSizeMm = nozzlePixelSizeMm(source, printWidthMm);
    throwIfAborted(signal);
    await yieldToEventLoop();
    throwIfAborted(signal);
    // One core mask serves both views, so "Estimated print" and "Too narrow" always agree.
    const cores = printableCorePixels(data, width, height, lineWidthMm / pixelSizeMm, true);
    await yieldToEventLoop();
    throwIfAborted(signal);
    const features = simulatePrintableFeatures({
        width,
        height,
        data,
        pixelSizeMm,
        lineWidthMm,
        coreMask: cores,
    });
    await yieldToEventLoop();
    throwIfAborted(signal);
    const appearance = estimateNozzleAppearance(
        width,
        height,
        data,
        pixelSizeMm,
        lineWidthMm,
        features.changeMask,
        cores
    );
    throwIfAborted(signal);
    await yieldToEventLoop();
    throwIfAborted(signal);
    // The same merge Apply runs at full resolution, here on the sampled pixels.
    const merged = new Uint8ClampedArray(data);
    const merge = mergeNarrowRegions({
        width,
        height,
        data: merged,
        pixelSizeMm,
        lineWidthMm,
        rule: mergeRule,
        cores,
    });
    throwIfAborted(signal);
    const narrow = features.changeMask;
    let narrowNearWiderCount = 0;
    let narrowIsolatedCount = 0;
    let visiblePixelCount = 0;
    for (let i = 0; i < narrow.length; i++) {
        if (data[i * 4 + 3] !== 0) visiblePixelCount++;
        if (narrow[i] === NOZZLE_NARROW_NEAR_WIDER) narrowNearWiderCount++;
        else if (narrow[i] === NOZZLE_NARROW_ISOLATED) narrowIsolatedCount++;
    }
    return {
        width,
        height,
        appearance: appearance.data,
        narrow,
        merged,
        mergeRule,
        mergedPixelCount: merge.mergedPixelCount,
        lineWidthMm,
        printWidthMm,
        pixelSizeMm,
        visiblePixelCount,
        changedPixelCount: appearance.changedPixelCount,
        narrowNearWiderCount,
        narrowIsolatedCount,
        coreCount: appearance.coreCount,
    };
}

const NEAR_WIDER_RGB = [245, 158, 11] as const;
const ISOLATED_RGB = [236, 72, 153] as const;
const DIM = 0.4;

/** RGBA pixels for one preview view. Never returns a buffer shared with its inputs. */
export function renderNozzleView(
    view: NozzlePreviewView,
    source: NozzleSourceImage,
    result?: NozzlePreviewResult
): Uint8ClampedArray<ArrayBuffer> {
    if (view === 'original' || !result) return new Uint8ClampedArray(source.data);
    if (view === 'estimate') return new Uint8ClampedArray(result.appearance);
    if (view === 'merged') return new Uint8ClampedArray(result.merged);
    const pixels = new Uint8ClampedArray(source.data);
    for (let i = 0; i < result.narrow.length; i++) {
        const at = i * 4;
        if (pixels[at + 3] === 0) continue;
        const category = result.narrow[i];
        const marker =
            category === NOZZLE_NARROW_NEAR_WIDER
                ? NEAR_WIDER_RGB
                : category === NOZZLE_NARROW_ISOLATED
                  ? ISOLATED_RGB
                  : null;
        if (marker) {
            pixels[at] = marker[0];
            pixels[at + 1] = marker[1];
            pixels[at + 2] = marker[2];
            // Faint edge pixels still need a visible marker.
            pixels[at + 3] = 255;
        } else {
            pixels[at] = Math.round(pixels[at] * DIM);
            pixels[at + 1] = Math.round(pixels[at + 1] * DIM);
            pixels[at + 2] = Math.round(pixels[at + 2] * DIM);
        }
    }
    return pixels;
}

/**
 * Hide large typed arrays from generic enumeration (React dev tooling walks props and state)
 * while keeping them directly readable.
 */
export function concealNozzleBuffers<T extends object>(value: T): T {
    for (const key of Object.keys(value) as (keyof T)[]) {
        const field = value[key];
        if (ArrayBuffer.isView(field)) {
            Object.defineProperty(value, key, {
                value: field,
                enumerable: false,
                writable: true,
                configurable: true,
            });
        }
    }
    return value;
}
