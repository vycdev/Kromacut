import { deltaE2000Lab, rgbToLab, type Lab } from './colorDifference.ts';
import { printableCorePixels } from './printableFeatures.ts';
import type { NarrowMergeRule, NarrowMergeSettings } from '../types/imageEditing.ts';

export type { NarrowMergeRule };

/**
 * Merge regions too narrow for the nozzle line into a wider color they touch.
 *
 * A region is an 8-connected area of one exact color. It is narrow when no point inside it has
 * room for the whole line (the shared half-pixel core model in `printableCorePixels`), the same
 * rule as the nozzle preview's "Too narrow" view. A narrow region that touches a wide region
 * takes a wide color; one that touches none (an isolated island, or a narrow region touching only
 * other narrow regions or transparency) is left alone. Alpha never changes, transparent pixels
 * are never painted, and colors never cross transparency. One pass: a merge never makes another
 * region eligible in the same run.
 *
 * Memory: the image's RGBA pixels are edited in place. Besides them the merge keeps one byte of
 * state per pixel, the core lattice while it is computed (1 or 2 bytes per lattice point for
 * usual line widths), and queues sized by the pixels that are not cores and by the flagged
 * pixels. The output is deterministic: the same pixels and settings give the same result.
 */

/** Largest image (transparent margins included) a full-resolution merge accepts: 4096 × 4096. */
export const NARROW_MERGE_MAX_PIXELS = 4096 * 4096;
/** Error message when the image is over `NARROW_MERGE_MAX_PIXELS`; the UI matches on it. */
export const NARROW_MERGE_TOO_LARGE = 'Narrow region merge: the image is too large';

export function canMergeNarrowRegions(width: number, height: number): boolean {
    return (
        Number.isInteger(width) &&
        Number.isInteger(height) &&
        width > 0 &&
        height > 0 &&
        width * height <= NARROW_MERGE_MAX_PIXELS
    );
}

/** Throws before any per-pixel allocation when the image is over the limit. */
export function assertNarrowMergeSize(width: number, height: number): void {
    if (!canMergeNarrowRegions(width, height)) throw new RangeError(NARROW_MERGE_TOO_LARGE);
}

interface NarrowMergeOptions {
    width: number;
    height: number;
    /** RGBA pixels, edited in place. */
    data: Uint8ClampedArray;
    pixelSizeMm: number;
    lineWidthMm: number;
    rule: NarrowMergeRule;
    /**
     * A precomputed core mask for the same pixels and line diameter (either `printableCorePixels`
     * mode). It is copied, never changed.
     */
    cores?: Uint8Array;
}

interface NarrowMergeResult {
    /** Pixels whose color changed. */
    mergedPixelCount: number;
    /** Narrow regions next to a wider color, all of which were merged. */
    mergedRegionCount: number;
    /** Narrow pixels with no wider color to merge into, left as they were. */
    isolatedPixelCount: number;
}

// Per-pixel state. Transparent pixels stay UNSET and are told apart by alpha.
const UNSET = 0;
const CORE = 1;
const WIDE = 2;
const NEAR = 3;
const ISOLATED = 4;
const MERGED = 5;

const isWide = (state: number) => state === CORE || state === WIDE;

// Orthogonal neighbors first, so a seed prefers an edge contact over a corner contact.
const DX = [0, -1, 1, 0, -1, 1, -1, 1];
const DY = [-1, 0, 0, 1, -1, -1, 1, 1];

function rgbAt(data: Uint8ClampedArray, pixel: number): number {
    const at = pixel * 4;
    return (data[at] << 16) | (data[at + 1] << 8) | data[at + 2];
}

function writeRgb(data: Uint8ClampedArray, pixel: number, rgb: number) {
    const at = pixel * 4;
    data[at] = (rgb >>> 16) & 0xff;
    data[at + 1] = (rgb >>> 8) & 0xff;
    data[at + 2] = rgb & 0xff;
}

/**
 * Marks every pixel of a region that has a core as WIDE, walking from the cores over same-color
 * neighbors. The queue only ever holds non-core pixels. Returns the narrow pixel count.
 */
function markWideRegions(
    data: Uint8ClampedArray,
    width: number,
    height: number,
    state: Uint8Array
): number {
    const count = width * height;
    let nonCore = 0;
    for (let pixel = 0; pixel < count; pixel++) {
        if (state[pixel] === UNSET && data[pixel * 4 + 3] !== 0) nonCore++;
    }
    if (nonCore === 0) return 0;
    const queue = new Int32Array(nonCore);
    let tail = 0;
    for (let pixel = 0; pixel < count; pixel++) {
        if (state[pixel] !== UNSET || data[pixel * 4 + 3] === 0) continue;
        const x = pixel % width;
        const y = (pixel - x) / width;
        const left = x === 0 ? 0 : -1;
        const right = x === width - 1 ? 0 : 1;
        const last = y === height - 1 ? pixel : pixel + width;
        const color = rgbAt(data, pixel);
        search: for (let row = y === 0 ? pixel : pixel - width; row <= last; row += width) {
            for (let next = row + left; next <= row + right; next++) {
                if (state[next] !== CORE || rgbAt(data, next) !== color) continue;
                state[pixel] = WIDE;
                queue[tail++] = pixel;
                break search;
            }
        }
    }
    for (let head = 0; head < tail; head++) {
        const pixel = queue[head];
        const x = pixel % width;
        const y = (pixel - x) / width;
        const left = x === 0 ? 0 : -1;
        const right = x === width - 1 ? 0 : 1;
        const last = y === height - 1 ? pixel : pixel + width;
        const color = rgbAt(data, pixel);
        for (let row = y === 0 ? pixel : pixel - width; row <= last; row += width) {
            for (let next = row + left; next <= row + right; next++) {
                if (state[next] !== UNSET || data[next * 4 + 3] === 0) continue;
                if (rgbAt(data, next) !== color) continue;
                state[next] = WIDE;
                queue[tail++] = next;
            }
        }
    }
    return nonCore - tail;
}

/** The first wide neighbor's color (edges before corners), or -1. */
function wideNeighborColor(
    data: Uint8ClampedArray,
    width: number,
    height: number,
    state: Uint8Array,
    pixel: number
): number {
    const x = pixel % width;
    const y = (pixel - x) / width;
    for (let k = 0; k < 8; k++) {
        const nx = x + DX[k];
        const ny = y + DY[k];
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const next = ny * width + nx;
        if (isWide(state[next])) return rgbAt(data, next);
    }
    return -1;
}

/**
 * Merges narrow regions in place and reports what changed. Throws a `RangeError` with
 * `NARROW_MERGE_TOO_LARGE` before allocating anything when the image is over the limit.
 */
export function mergeNarrowRegions(options: NarrowMergeOptions): NarrowMergeResult {
    const { width, height, data, rule } = options;
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
        throw new Error('Narrow region merge needs positive integer dimensions');
    }
    assertNarrowMergeSize(width, height);
    if (data.length !== width * height * 4) {
        throw new Error('Narrow region merge RGBA data does not match its dimensions');
    }
    if (!(options.pixelSizeMm > 0) || !Number.isFinite(options.pixelSizeMm)) {
        throw new Error('Narrow region merge needs a positive pixel size');
    }
    if (!(options.lineWidthMm > 0) || !Number.isFinite(options.lineWidthMm)) {
        throw new Error('Narrow region merge needs a positive line width');
    }
    if (rule !== 'nearest' && rule !== 'similar') {
        throw new Error(`Unknown narrow region merge rule: ${String(rule)}`);
    }
    const count = width * height;
    const state =
        options.cores?.length === count
            ? new Uint8Array(options.cores)
            : printableCorePixels(data, width, height, options.lineWidthMm / options.pixelSizeMm);
    const result: NarrowMergeResult = {
        mergedPixelCount: 0,
        mergedRegionCount: 0,
        isolatedPixelCount: 0,
    };
    const narrowCount = markWideRegions(data, width, height, state);
    if (narrowCount === 0) return result;

    // Sized by the narrow pixels only; reused for each region and then for the merge.
    const queue = new Int32Array(narrowCount);
    const labs = new Map<number, Lab>();
    const labOf = (rgb: number) => {
        let lab = labs.get(rgb);
        if (!lab) {
            lab = rgbToLab([(rgb >>> 16) & 0xff, (rgb >>> 8) & 0xff, rgb & 0xff]);
            labs.set(rgb, lab);
        }
        return lab;
    };
    const contacts = new Map<number, number>();

    // Find each narrow region that touches a wide one; walk it whole.
    for (let start = 0; start < count; start++) {
        if (state[start] !== UNSET || data[start * 4 + 3] === 0) continue;
        if (wideNeighborColor(data, width, height, state, start) < 0) continue;
        const color = rgbAt(data, start);
        state[start] = NEAR;
        queue[0] = start;
        let tail = 1;
        contacts.clear();
        for (let head = 0; head < tail; head++) {
            const pixel = queue[head];
            const x = pixel % width;
            const y = (pixel - x) / width;
            for (let k = 0; k < 8; k++) {
                const nx = x + DX[k];
                const ny = y + DY[k];
                if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
                const next = ny * width + nx;
                const nextState = state[next];
                if (isWide(nextState)) {
                    if (rule === 'similar') {
                        // Edge neighbors measure the shared edge; a corner-only neighbor is
                        // still a candidate, with no edge.
                        const contact = rgbAt(data, next);
                        contacts.set(contact, (contacts.get(contact) ?? 0) + (k < 4 ? 1 : 0));
                    }
                } else if (
                    nextState === UNSET &&
                    data[next * 4 + 3] !== 0 &&
                    rgbAt(data, next) === color
                ) {
                    state[next] = NEAR;
                    queue[tail++] = next;
                }
            }
        }
        result.mergedRegionCount++;
        // Every pixel of the region takes a wide color unlike its own, so all of them change.
        result.mergedPixelCount += tail;
        if (rule === 'nearest') {
            // Breadth first from the region's wide edges, inside this region only: each pixel
            // takes the color of the wide neighbor it is closest to. The region's pixels are the
            // only NEAR ones now, so the walk can't enter another narrow region. The queue is
            // reused in place: seeds are written over pixels already read.
            let seeds = 0;
            for (let q = 0; q < tail; q++) {
                const pixel = queue[q];
                const wide = wideNeighborColor(data, width, height, state, pixel);
                if (wide < 0) continue;
                writeRgb(data, pixel, wide);
                state[pixel] = MERGED;
                queue[seeds++] = pixel;
            }
            let end = seeds;
            for (let head = 0; head < end; head++) {
                const pixel = queue[head];
                const x = pixel % width;
                const y = (pixel - x) / width;
                const fill = rgbAt(data, pixel);
                for (let k = 0; k < 8; k++) {
                    const nx = x + DX[k];
                    const ny = y + DY[k];
                    if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
                    const next = ny * width + nx;
                    if (state[next] !== NEAR) continue;
                    writeRgb(data, next, fill);
                    state[next] = MERGED;
                    queue[end++] = next;
                }
            }
            continue;
        }
        // The most similar touching wide color; then the longest contact; then the lower RGB.
        const own = labOf(color);
        let best = -1;
        let bestDistance = Infinity;
        let bestContact = 0;
        for (const [candidate, contact] of contacts) {
            const distance = deltaE2000Lab(own, labOf(candidate));
            const closer = distance < bestDistance - 1e-9;
            const tied = !closer && Math.abs(distance - bestDistance) <= 1e-9;
            if (
                closer ||
                (tied && (contact > bestContact || (contact === bestContact && candidate < best)))
            ) {
                best = candidate;
                bestDistance = distance;
                bestContact = contact;
            }
        }
        for (let q = 0; q < tail; q++) {
            writeRgb(data, queue[q], best);
            state[queue[q]] = MERGED;
        }
    }

    for (let pixel = 0; pixel < count; pixel++) {
        if (state[pixel] === UNSET && data[pixel * 4 + 3] !== 0) {
            state[pixel] = ISOLATED;
            result.isolatedPixelCount++;
        }
    }
    return result;
}

/** Width of the columns holding any pixel with alpha, or 0 for an image with none. */
export function visibleCropWidth(data: Uint8ClampedArray, width: number, height: number): number {
    let minX = width;
    let maxX = -1;
    for (let y = 0; y < height; y++) {
        const row = y * width;
        for (let x = 0; x < minX; x++) {
            if (data[(row + x) * 4 + 3] !== 0) {
                minX = x;
                break;
            }
        }
        for (let x = width - 1; x > maxX; x--) {
            if (data[(row + x) * 4 + 3] !== 0) {
                maxX = x;
                break;
            }
        }
    }
    return maxX < 0 ? 0 : maxX - minX + 1;
}

/**
 * Full-resolution merge for the nozzle preview's Apply. The print width is the width of the
 * visible crop, as in the preview, so the pixel size is that width over the crop's pixel width.
 */
export function mergeNarrowRegionsForPrint(
    width: number,
    height: number,
    data: Uint8ClampedArray,
    settings: NarrowMergeSettings
): NarrowMergeResult {
    assertNarrowMergeSize(width, height);
    const cropWidth = visibleCropWidth(data, width, height);
    if (cropWidth === 0)
        return { mergedPixelCount: 0, mergedRegionCount: 0, isolatedPixelCount: 0 };
    return mergeNarrowRegions({
        width,
        height,
        data,
        pixelSizeMm: settings.printWidthMm / cropWidth,
        lineWidthMm: settings.lineWidthMm,
        rule: settings.rule,
    });
}
