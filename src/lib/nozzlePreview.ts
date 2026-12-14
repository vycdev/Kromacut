import { buildDistanceEnvelope } from './distanceTransform.ts';
import {
    PRINTABLE_FEATURE_NEIGHBOR_TAKEOVER,
    PRINTABLE_FEATURE_NO_SUPPORT,
    printableCorePixels,
    simulatePrintableFeatures,
} from './printableFeatures.ts';
import { mergeNarrowRegions, type NarrowMergeRule } from './narrowRegionMerge.ts';
import type { NozzlePreviewResult, NozzleSourceImage } from '../types/imageEditing.ts';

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

const yieldToEvents = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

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
 * samples the crop to a bounded size (see `nozzleSampleSize`). Reads in bounded strips and then
 * one band of rows per sampled row, so a large image never needs a full-frame pixel copy. When
 * the image is reduced, each sample looks at the whole block it covers so thin lines survive.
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
        await yieldToEvents();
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
    for (let oy = 0; oy < size.height; oy++) {
        await maybeYield();
        const top = ySpans[oy];
        const bandHeight = ySpans[oy + 1] - top;
        const band = read(minX, minY + top, cropWidth, bandHeight);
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

/**
 * Exact squared Euclidean distance to the nearest seed on the pixel grid, with the index of
 * that seed. Ties go to the earlier seed, so results are deterministic.
 */
function nearestSeeds(width: number, height: number, seeds: Uint8Array) {
    const count = width * height;
    const horizontal = new Float64Array(count).fill(Infinity);
    const rowSeed = new Int32Array(count).fill(-1);
    for (let y = 0; y < height; y++) {
        const row = y * width;
        let last = -1;
        for (let x = 0; x < width; x++) {
            if (seeds[row + x]) last = x;
            if (last >= 0) {
                horizontal[row + x] = (x - last) ** 2;
                rowSeed[row + x] = row + last;
            }
        }
        last = -1;
        for (let x = width - 1; x >= 0; x--) {
            if (seeds[row + x]) last = x;
            if (last >= 0 && (x - last) ** 2 < horizontal[row + x]) {
                horizontal[row + x] = (x - last) ** 2;
                rowSeed[row + x] = row + last;
            }
        }
    }

    const distance = new Float64Array(count).fill(Infinity);
    const nearest = new Int32Array(count).fill(-1);
    const values = new Float64Array(height);
    const locations = new Int32Array(height);
    const intersections = new Float64Array(height + 1);
    for (let x = 0; x < width; x++) {
        for (let y = 0; y < height; y++) values[y] = horizontal[y * width + x];
        if (!buildDistanceEnvelope(values, locations, intersections, height)) continue;
        let j = 0;
        for (let y = 0; y < height; y++) {
            while (intersections[j + 1] < y) j++;
            const site = locations[j];
            distance[y * width + x] = (y - site) ** 2 + values[site];
            nearest[y * width + x] = rowSeed[site * width + x];
        }
    }
    return { distance, nearest };
}

export interface NozzleAppearance {
    data: Uint8ClampedArray;
    changedPixelCount: number;
    coreCount: number;
}

/** Isolated narrow regions are drawn at this share of their alpha in the estimate. */
export const NOZZLE_ISOLATED_ALPHA = 0.35;

/** 8-connected islands of visible pixels, whatever their color; -1 for transparency. */
function visibleIslands(width: number, height: number, source: Uint8ClampedArray) {
    const count = width * height;
    const islands = new Int32Array(count).fill(-1);
    const queue = new Int32Array(count);
    let islandCount = 0;
    for (let start = 0; start < count; start++) {
        if (source[start * 4 + 3] === 0 || islands[start] >= 0) continue;
        const id = islandCount++;
        islands[start] = id;
        let head = 0;
        let tail = 1;
        queue[0] = start;
        while (head < tail) {
            const pixel = queue[head++];
            const x = pixel % width;
            const y = (pixel - x) / width;
            for (let dy = -1; dy <= 1; dy++) {
                const ny = y + dy;
                if (ny < 0 || ny >= height) continue;
                for (let dx = -1; dx <= 1; dx++) {
                    const nx = x + dx;
                    if (nx < 0 || nx >= width) continue;
                    const next = ny * width + nx;
                    if (islands[next] >= 0 || source[next * 4 + 3] === 0) continue;
                    islands[next] = id;
                    queue[tail++] = next;
                }
            }
        }
    }
    return { islands, islandCount };
}

/**
 * For every visible pixel, a core reached by walking over visible pixels only (8-connected,
 * breadth first), so a color never jumps across transparency. -1 where no core is reachable.
 */
function connectedNearestCores(
    width: number,
    height: number,
    source: Uint8ClampedArray,
    cores: Uint8Array
) {
    const count = width * height;
    const nearest = new Int32Array(count).fill(-1);
    const queue = new Int32Array(count);
    let tail = 0;
    for (let i = 0; i < count; i++) {
        if (!cores[i]) continue;
        nearest[i] = i;
        queue[tail++] = i;
    }
    for (let head = 0; head < tail; head++) {
        const pixel = queue[head];
        const x = pixel % width;
        const y = (pixel - x) / width;
        for (let dy = -1; dy <= 1; dy++) {
            const ny = y + dy;
            if (ny < 0 || ny >= height) continue;
            for (let dx = -1; dx <= 1; dx++) {
                const nx = x + dx;
                if (nx < 0 || nx >= width) continue;
                const next = ny * width + nx;
                if (nearest[next] >= 0 || source[next * 4 + 3] === 0) continue;
                nearest[next] = nearest[pixel];
                queue[tail++] = next;
            }
        }
    }
    return nearest;
}

/**
 * Estimated printed appearance. Cores are the pixels touching a point with room for the whole
 * line inside their exact-color region, on the same half-pixel lattice the "Too narrow" view
 * uses (symmetric closed-cell mask, see `printableCorePixels`), so a region
 * keeps its color here exactly when it is not flagged there. Every other visible pixel takes
 * the color of its nearest core in the same visible island: regions narrower than the line lose
 * their color to wider neighbors and corners round off, but a color never jumps across
 * transparency. Isolated narrow regions (no wider color next to them) keep their color and are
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
    let coreCount = 0;
    for (let i = 0; i < count; i++) coreCount += coreMask[i];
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

    const { nearest } = nearestSeeds(width, height, coreMask);
    const { islands } = visibleIslands(width, height, source);
    let connected: Int32Array | undefined;
    let changedPixelCount = 0;
    for (let i = 0; i < count; i++) {
        const to = i * 4;
        if (source[to + 3] === 0) continue;
        if (categories[i] === NOZZLE_NARROW_ISOLATED) {
            data[to + 3] = Math.max(1, Math.round(source[to + 3] * NOZZLE_ISOLATED_ALPHA));
            changedPixelCount++;
            continue;
        }
        let core = nearest[i];
        if (islands[core] !== islands[i]) {
            connected ??= connectedNearestCores(width, height, source, coreMask);
            core = connected[i];
            if (core < 0) continue;
        }
        const from = core * 4;
        if (
            source[to] !== source[from] ||
            source[to + 1] !== source[from + 1] ||
            source[to + 2] !== source[from + 2]
        ) {
            changedPixelCount++;
            data[to] = source[from];
            data[to + 1] = source[from + 1];
            data[to + 2] = source[from + 2];
        }
    }
    return { data, changedPixelCount, coreCount };
}

export interface NozzlePreviewInput {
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
    await yieldToEvents();
    throwIfAborted(signal);
    // One core mask serves both views, so "Estimated print" and "Too narrow" always agree.
    const cores = printableCorePixels(data, width, height, lineWidthMm / pixelSizeMm, true);
    await yieldToEvents();
    throwIfAborted(signal);
    const features = simulatePrintableFeatures({
        width,
        height,
        data,
        pixelSizeMm,
        lineWidthMm,
        coreMask: cores,
    });
    await yieldToEvents();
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
    await yieldToEvents();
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
): Uint8ClampedArray {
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
