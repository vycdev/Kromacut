import { buildDistanceEnvelope } from './distanceTransform.ts';
import {
    PRINTABLE_FEATURE_NEIGHBOR_TAKEOVER,
    PRINTABLE_FEATURE_NO_SUPPORT,
    simulatePrintableFeatures,
} from './printableFeatures.ts';
import type { NozzlePreviewResult, NozzleSourceImage } from '../types/imageEditing.ts';

/**
 * Read-only nozzle size preview. Everything here is a geometric estimate on the image grid:
 * no slicing, toolpaths, extrusion or color blending is simulated.
 */

/** Longest side of the sampled preview, so large images stay responsive. */
export const NOZZLE_PREVIEW_MAX_SIDE = 1024;
export const NOZZLE_DEFAULT_LINE_WIDTHS = [0.4, 0.2] as const;
export const NOZZLE_LINE_WIDTH_MIN = 0.1;
export const NOZZLE_LINE_WIDTH_MAX = 2;
export const NOZZLE_PRINT_SIZE_MIN = 1;
export const NOZZLE_PRINT_SIZE_MAX = 2000;
/** Narrow-region categories in `NozzlePreviewResult.narrow`. */
export const NOZZLE_NARROW_NEAR_WIDER = PRINTABLE_FEATURE_NEIGHBOR_TAKEOVER;
export const NOZZLE_NARROW_ISOLATED = PRINTABLE_FEATURE_NO_SUPPORT;
/** Error message for an image without a single visible pixel; the UI matches on it. */
export const NOZZLE_EMPTY_IMAGE = 'Nozzle preview: the image has no visible pixels';

export type NozzlePreviewView = 'estimate' | 'original' | 'narrow';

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

/** Size of the bounded preview grid for a cropped image, keeping its aspect ratio. */
export function nozzleSampleSize(
    cropWidth: number,
    cropHeight: number,
    maxSide = NOZZLE_PREVIEW_MAX_SIDE
): { width: number; height: number } {
    const scale = Math.min(1, maxSide / Math.max(cropWidth, cropHeight));
    return {
        width: Math.max(1, Math.min(cropWidth, Math.round(cropWidth * scale))),
        height: Math.max(1, Math.min(cropHeight, Math.round(cropHeight * scale))),
    };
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
 * Crops to every pixel with any alpha (alpha > 0, so faint anti-aliased edges count) and
 * samples the crop to at most `maxSide` pixels per side. Reads in bounded strips and then one
 * row per sample, so a large image never needs a full-frame pixel copy.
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
    const output = new Uint8ClampedArray(size.width * size.height * 4);
    for (let oy = 0; oy < size.height; oy++) {
        await maybeYield();
        const row = read(minX, minY + ys[oy], cropWidth, 1);
        let at = oy * size.width * 4;
        for (let ox = 0; ox < size.width; ox++, at += 4) {
            const from = xs[ox] * 4;
            output[at] = row[from];
            output[at + 1] = row[from + 1];
            output[at + 2] = row[from + 2];
            output[at + 3] = row[from + 3];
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

/**
 * Estimated printed appearance. Keeps the pixels with room for half the line width inside
 * their exact-color region ("cores"), then gives every visible pixel the color of its nearest
 * core. Regions narrower than the line lose their color to wider neighbors and corners round
 * off. Alpha, the silhouette and the source palette are kept. With no core at all the source
 * is returned unchanged and `coreCount` is 0, so callers can say no estimate is available.
 */
export function estimateNozzleAppearance(
    width: number,
    height: number,
    source: Uint8ClampedArray,
    pixelSizeMm: number,
    lineWidthMm: number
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
    const visible = (i: number) => source[i * 4 + 3] !== 0;
    const sameRegion = (a: number, b: number) =>
        visible(b) &&
        source[a * 4] === source[b * 4] &&
        source[a * 4 + 1] === source[b * 4 + 1] &&
        source[a * 4 + 2] === source[b * 4 + 2];
    const boundary = new Uint8Array(count);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const i = y * width + x;
            if (
                !visible(i) ||
                x === 0 ||
                y === 0 ||
                x === width - 1 ||
                y === height - 1 ||
                !sameRegion(i, i - 1) ||
                !sameRegion(i, i + 1) ||
                !sameRegion(i, i - width) ||
                !sameRegion(i, i + width)
            ) {
                boundary[i] = 1;
            }
        }
    }
    const edgeDistance = nearestSeeds(width, height, boundary).distance;
    // A pixel center sits half a pixel inside its region's edge.
    const radius = lineWidthMm / pixelSizeMm / 2;
    const cores = new Uint8Array(count);
    let coreCount = 0;
    for (let i = 0; i < count; i++) {
        if (visible(i) && Math.sqrt(edgeDistance[i]) + 0.5 + 1e-9 >= radius) {
            cores[i] = 1;
            coreCount++;
        }
    }
    const data = new Uint8ClampedArray(source);
    if (coreCount === 0) return { data, changedPixelCount: 0, coreCount };

    const { nearest } = nearestSeeds(width, height, cores);
    let changedPixelCount = 0;
    for (let i = 0; i < count; i++) {
        if (!visible(i)) continue;
        const from = nearest[i] * 4;
        const to = i * 4;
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
}

/**
 * Narrow-region classification plus the estimated appearance for one preview. Yields between
 * phases so a cancelled request stops early instead of finishing stale work.
 */
export async function computeNozzlePreview(
    { source, printWidthMm, lineWidthMm }: NozzlePreviewInput,
    signal?: AbortSignal
): Promise<NozzlePreviewResult> {
    const { width, height, data } = source;
    if (!(printWidthMm > 0) || !Number.isFinite(printWidthMm)) {
        throw new Error('Nozzle preview needs a positive print width');
    }
    if (!(lineWidthMm > 0) || !Number.isFinite(lineWidthMm)) {
        throw new Error('Nozzle preview needs a positive line width');
    }
    const pixelSizeMm = printWidthMm / width;
    throwIfAborted(signal);
    await yieldToEvents();
    throwIfAborted(signal);
    const features = simulatePrintableFeatures({ width, height, data, pixelSizeMm, lineWidthMm });
    await yieldToEvents();
    throwIfAborted(signal);
    const appearance = estimateNozzleAppearance(width, height, data, pixelSizeMm, lineWidthMm);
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
