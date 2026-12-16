// Lightweight image algorithms for Kromacut
// Each function operates on an ImageData instance and returns the modified ImageData.

import { bt601Luma } from './colorSpace.ts';
import {
    PaletteGapCounter,
    createYielder,
    gapVerdict,
    indexImageColors,
    keepDetailColors,
    nearestPaletteIndex,
    parsePaletteColor,
    srgbToLab,
    uniquePaletteColors,
    type PaletteGap,
} from './paletteMapping.ts';
import {
    COLOR_LOOKUP_MAX_COLORS,
    KMEANS_MAX_COLORS,
    MEDIAN_CUT_MAX_COLORS,
    WasmColorPasses,
    WasmPassError,
    packLookup,
    packRgb,
    wasmApplyLookup,
    wasmColorHistogram,
    wasmKMeans,
    wasmMedianCut,
    type LookupMode,
    type WasmHistogram,
} from './colorPassesWasm.ts';

/** sRGB (0–255 per channel) to CIE Lab, D65 white; shared with fixed-palette mapping. */
export { srgbToLab };

/** Options accepted by all async algorithm functions. */
export interface AlgoOptions {
    /** Called with a 0..1 value representing sub-step progress within the algorithm. */
    onProgress?: (value: number) => void;
    /** Seed for algorithms that sample (K-means). Defaults to a fixed seed. */
    seed?: number;
    /**
     * WebAssembly kernels for the passes over every pixel (experimental). The output is the same
     * with or without them; a kernel that fails is dropped and the JavaScript pass runs instead.
     */
    wasm?: WasmColorPasses;
}

/** Fixed K-means seed, so the same image and settings always give the same colors. */
export const KMEANS_SEED = 0x4b4d4541;

/** mulberry32: a small, fast, seeded PRNG returning floats in [0, 1). */
export function createSeededRandom(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) | 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/**
 * Async pixel-loop helper: build a histogram of unique opaque colors.
 * Yields periodically so the UI stays responsive. With `map`, it goes on counting into that
 * histogram of the pixels before pixel `start`.
 */
async function buildHistogramAsync(
    d: Uint8ClampedArray,
    onProgress?: (frac: number) => void,
    start = 0,
    map = new Map<number, number>()
) {
    const maybeYield = createYielder();
    const total = d.length / 4;
    for (let i = start * 4; i < d.length; i += 4) {
        const a = d[i + 3];
        if (a !== 0) {
            const key = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
            map.set(key, (map.get(key) || 0) + 1);
        }
        if ((i & 0x3fffc) === 0) {
            // every ~65k pixels
            onProgress?.(i / 4 / total);
            await maybeYield();
        }
    }
    onProgress?.(1);
    return map;
}

/** A tick for a WebAssembly pass: report progress, then maybe give the browser a frame. */
function passTick(onProgress?: (frac: number) => void) {
    const maybeYield = createYielder();
    return async (fraction: number) => {
        onProgress?.(fraction);
        await maybeYield();
    };
}

/**
 * The opaque colors and their pixel counts, in order of first appearance, counted in WebAssembly.
 * On an image with more colors than the kernels hold, only the pixels before `pixels` are
 * counted. Null when JavaScript has to count instead: no kernels, or a kernel failed (which drops
 * the kernels).
 */
async function wasmHistogramAsync(
    d: Uint8ClampedArray,
    onProgress: ((frac: number) => void) | undefined,
    wasm: WasmColorPasses | undefined
): Promise<WasmHistogram | null> {
    const kernels = wasm?.kernels;
    if (!kernels || d.length % 4 !== 0) return null;
    try {
        const histogram = await wasmColorHistogram(kernels, d, passTick(onProgress));
        if (histogram?.pixels === d.length / 4) onProgress?.(1);
        return histogram;
    } catch (error) {
        if (!(error instanceof WasmPassError)) throw error;
        wasm.fail(error.cause);
        return null;
    }
}

/**
 * `wasmHistogramAsync` as histogram entries. When the kernels stopped counting part way, the
 * colors they counted seed a JavaScript count of the remaining pixels, so no pixel is counted
 * twice and the order of first appearance is the same as a JavaScript count of the whole image.
 */
async function wasmEntriesAsync(
    d: Uint8ClampedArray,
    onProgress: ((frac: number) => void) | undefined,
    wasm: WasmColorPasses | undefined
): Promise<HistogramEntry[] | null> {
    const histogram = await wasmHistogramAsync(d, onProgress, wasm);
    if (!histogram) return null;
    const { keys, counts } = histogram;
    if (histogram.pixels < d.length / 4) {
        const map = new Map<number, number>();
        for (let i = 0; i < keys.length; i++) map.set(keys[i], counts[i]);
        return histogramToEntries(await buildHistogramAsync(d, onProgress, histogram.pixels, map));
    }
    const entries: HistogramEntry[] = new Array(keys.length);
    for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        entries[i] = {
            key,
            r: (key >> 16) & 0xff,
            g: (key >> 8) & 0xff,
            b: key & 0xff,
            count: counts[i],
        };
    }
    return entries;
}

/** Progress that never goes below what it already showed, for a JavaScript redo of a pass. */
function monotonic(onProgress?: (frac: number) => void) {
    let shown = 0;
    return (fraction: number) => {
        shown = Math.max(shown, fraction);
        onProgress?.(shown);
    };
}

/** Histogram entries of the opaque colors, in order of first appearance. */
async function buildEntriesAsync(
    d: Uint8ClampedArray,
    onProgress?: (frac: number) => void,
    wasm?: WasmColorPasses
): Promise<HistogramEntry[]> {
    const progress = monotonic(onProgress);
    const entries = await wasmEntriesAsync(d, progress, wasm);
    return entries ?? histogramToEntries(await buildHistogramAsync(d, progress));
}

/**
 * Pixel counts of the colors of every pixel that is not fully transparent, in order of first
 * appearance. Yields periodically, and uses WebAssembly when `opts.wasm` has kernels.
 */
export async function countImageColors(
    d: Uint8ClampedArray,
    onProgress?: (frac: number) => void,
    opts?: Pick<AlgoOptions, 'wasm'>
): Promise<{ key: number; count: number }[]> {
    return buildEntriesAsync(d, onProgress, opts?.wasm);
}

/** Lookup modes of the quantize steps. */
const QUANTIZER_LOOKUP: LookupMode = { includeTransparent: false, opaquePartial: false };
/** The Auto step recolors transparent pixels too and makes partial alpha opaque. */
const AUTO_LOOKUP: LookupMode = { includeTransparent: true, opaquePartial: true };
const PALETTE_LOOKUP: LookupMode = { includeTransparent: false, opaquePartial: true };

/**
 * Async pixel-loop helper: replace each pixel color found in `lookup`, from pixel `start` on.
 * Yields periodically so the UI stays responsive.
 */
async function applyLookupJs(
    d: Uint8ClampedArray,
    lookup: Map<number, [number, number, number]>,
    mode: LookupMode,
    start: number,
    onProgress?: (frac: number) => void
) {
    const maybeYield = createYielder();
    const total = d.length / 4;
    for (let i = start * 4; i < d.length; i += 4) {
        const a = d[i + 3];
        if (a !== 0 || mode.includeTransparent) {
            const key = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
            const v = lookup.get(key);
            if (v) {
                d[i] = v[0];
                d[i + 1] = v[1];
                d[i + 2] = v[2];
            }
            if (mode.opaquePartial && a > 0 && a < 255) d[i + 3] = 255;
        }
        if ((i & 0x3fffc) === 0) {
            onProgress?.(i / 4 / total);
            await maybeYield();
        }
    }
    onProgress?.(1);
}

/** Apply a color lookup to every pixel, in WebAssembly when `wasm` has kernels. */
async function applyLookupAsync(
    d: Uint8ClampedArray,
    lookup: Map<number, [number, number, number]>,
    onProgress?: (frac: number) => void,
    wasm?: WasmColorPasses,
    mode: LookupMode = QUANTIZER_LOOKUP
) {
    if (wasm?.kernels && lookup.size <= COLOR_LOOKUP_MAX_COLORS) {
        const { keys, values } = packLookup(lookup);
        const start = await wasmApplyLookupAsync(d, keys, values, onProgress, wasm, mode);
        if (start === null) return;
        await applyLookupJs(d, lookup, mode, start, onProgress);
    } else {
        await applyLookupJs(d, lookup, mode, 0, onProgress);
    }
}

/**
 * Apply a lookup already packed for the kernels (packed RGB keys and values), in WebAssembly when
 * `wasm` has kernels. The JavaScript fallback builds its `Map` only when it is needed.
 */
async function applyPackedLookupAsync(
    d: Uint8ClampedArray,
    keys: Uint32Array,
    values: Uint32Array,
    onProgress: ((frac: number) => void) | undefined,
    wasm: WasmColorPasses,
    mode: LookupMode
) {
    const start = await wasmApplyLookupAsync(d, keys, values, onProgress, wasm, mode);
    if (start === null) return;
    const maybeYield = createYielder();
    const lookup = new Map<number, [number, number, number]>();
    for (let i = 0; i < keys.length; i++) {
        const v = values[i];
        lookup.set(keys[i], [(v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff]);
        if ((i & 0x3fff) === 0x3fff) await maybeYield();
    }
    await applyLookupJs(d, lookup, mode, start, onProgress);
}

/**
 * Runs a lookup pass in WebAssembly. Returns null when it is done, or the pixel JavaScript must
 * go on from: 0 when the kernels cannot take it, or where a failed kernel stopped.
 */
async function wasmApplyLookupAsync(
    d: Uint8ClampedArray,
    keys: Uint32Array,
    values: Uint32Array,
    onProgress: ((frac: number) => void) | undefined,
    wasm: WasmColorPasses,
    mode: LookupMode
): Promise<number | null> {
    const kernels = wasm.kernels;
    if (!kernels || d.length % 4 !== 0 || keys.length > COLOR_LOOKUP_MAX_COLORS) return 0;
    try {
        if (!(await wasmApplyLookup(kernels, d, keys, values, mode, passTick(onProgress)))) {
            return 0;
        }
        onProgress?.(1);
        return null;
    } catch (error) {
        if (!(error instanceof WasmPassError)) throw error;
        wasm.fail(error.cause);
        // The pixels from here on are still the input.
        return error.donePixels;
    }
}

/** Convert a histogram Map into the entry array used by all algorithms. */
function histogramToEntries(map: Map<number, number>) {
    const entries: { key: number; r: number; g: number; b: number; count: number }[] = [];
    map.forEach((count, key) => {
        entries.push({
            key,
            r: (key >> 16) & 0xff,
            g: (key >> 8) & 0xff,
            b: key & 0xff,
            count,
        });
    });
    return entries;
}

export async function posterizeImageData(
    data: ImageData,
    weight: number,
    opts?: AlgoOptions
): Promise<ImageData> {
    const d = data.data;
    const maybeYield = createYielder();
    // sanitize and clamp
    weight = Math.max(2, Math.min(256, Math.floor(weight)));

    // For very small palettes it's usually more visually pleasing to
    // quantize luminance (grayscale) rather than breaking color channels
    // which can produce strong color tints (e.g. red outlines at 2 colors).
    if (weight <= 4) {
        const levels = weight;
        const steps = Math.max(0, levels - 1);
        const scale = steps > 0 ? 255 / steps : 0;
        const total = d.length / 4;
        for (let i = 0; i < d.length; i += 4) {
            const l = bt601Luma(d[i], d[i + 1], d[i + 2]);
            const idx = steps > 0 ? Math.round((l * steps) / 255) : 0;
            const v = Math.round(idx * scale);
            d[i] = d[i + 1] = d[i + 2] = v;
            if ((i & 0x3fffc) === 0) {
                opts?.onProgress?.((0.5 * (i / 4)) / total);
                await maybeYield();
            }
        }
        opts?.onProgress?.(0.5);
        return enforcePaletteSizeAsync(
            data,
            weight,
            (f) => opts?.onProgress?.(0.5 + f * 0.5),
            opts
        );
    }

    // For larger palettes, distribute levels across R/G/B trying to get
    // a product close to the requested weight while keeping channels balanced.
    let r = Math.max(1, Math.floor(Math.cbrt(weight)));
    let g = r;
    let b = r;

    // Grow the smallest channel as long as it doesn't make the product exceed weight
    while (r * g * b < weight) {
        if (r <= g && r <= b) {
            if ((r + 1) * g * b <= weight) r++;
            else break;
        } else if (g <= r && g <= b) {
            if (r * (g + 1) * b <= weight) g++;
            else break;
        } else {
            if (r * g * (b + 1) <= weight) b++;
            else break;
        }
    }

    const levels = [r, g, b];
    const stepsArr = levels.map((l) => Math.max(0, l - 1));
    const scales = stepsArr.map((s) => (s > 0 ? 255 / s : 0));

    const total = d.length / 4;
    for (let i = 0; i < d.length; i += 4) {
        // quantize each channel independently; if a channel has only one
        // level (steps === 0) map to mid-range (128) to avoid pushing the
        // overall color toward black.
        for (let c = 0; c < 3; c++) {
            const val = d[i + c];
            const steps = stepsArr[c];
            if (steps === 0) {
                d[i + c] = 128;
            } else {
                const idx = Math.round((val * steps) / 255);
                d[i + c] = Math.round(idx * scales[c]);
            }
        }
        // leave alpha untouched
        if ((i & 0x3fffc) === 0) {
            opts?.onProgress?.((0.5 * (i / 4)) / total);
            await maybeYield();
        }
    }

    opts?.onProgress?.(0.5);
    return enforcePaletteSizeAsync(data, weight, (f) => opts?.onProgress?.(0.5 + f * 0.5), opts);
}

type HistogramEntry = ReturnType<typeof histogramToEntries>[number];
/** Source color → output RGB, as a `Map` or packed for the kernels (see `packLookup`). */
type ColorLookup = Map<number, [number, number, number]> | PackedLookup;
interface PackedLookup {
    keys: Uint32Array;
    values: Uint32Array;
}

// The quantizers differ in how they choose a color for each histogram entry.
// All four apply the mapping in place and use Ward merging for the final count.
async function quantizeHistogram(
    data: ImageData,
    weight: number,
    opts: AlgoOptions | undefined,
    buildLookup: (
        entries: HistogramEntry[],
        limit: number,
        opts?: AlgoOptions
    ) => ColorLookup | Promise<ColorLookup>,
    mappingStart: 0.4 | 0.5
) {
    const pixels = data.data;
    const limit = Math.max(2, Math.min(256, Math.floor(weight)));
    const entries = await buildEntriesAsync(pixels, (f) => opts?.onProgress?.(f * 0.2), opts?.wasm);
    if (entries.length <= limit) {
        return enforcePaletteSizeAsync(data, limit, (f) => opts?.onProgress?.(0.2 + f * 0.8), opts);
    }
    opts?.onProgress?.(0.2);
    const lookup = await buildLookup(entries, limit, opts);
    const span = mappingStart === 0.4 ? 0.3 : 0.2;
    const mappingProgress = (f: number) => opts?.onProgress?.(mappingStart + f * span);
    if (lookup instanceof Map) {
        await applyLookupAsync(pixels, lookup, mappingProgress, opts?.wasm);
    } else {
        // Only a WebAssembly step returns a packed lookup; the pass falls back on its own.
        const wasm = opts?.wasm ?? new WasmColorPasses(null);
        await applyPackedLookupAsync(
            pixels,
            lookup.keys,
            lookup.values,
            mappingProgress,
            wasm,
            QUANTIZER_LOOKUP
        );
    }
    opts?.onProgress?.(0.7);
    return enforcePaletteSizeAsync(data, limit, (f) => opts?.onProgress?.(0.7 + f * 0.3), opts);
}

/**
 * Median-cut quantization: builds a palette of up to `weight` colors
 * by recursively splitting color boxes along the longest channel at the
 * pixel-count median. Operates on ImageData in-place and returns it.
 */
export async function medianCutImageData(
    data: ImageData,
    weight: number,
    opts?: AlgoOptions
): Promise<ImageData> {
    return quantizeHistogram(data, weight, opts, medianCutLookup, 0.4);
}

async function medianCutLookup(
    entries: HistogramEntry[],
    weight: number,
    opts?: AlgoOptions
): Promise<ColorLookup> {
    // A JavaScript redo after a failed kernel must not move the progress bar back.
    const steady = { ...opts, onProgress: monotonic(opts?.onProgress) };
    return (
        (await wasmMedianCutLookup(entries, weight, steady)) ??
        medianCutLookupJs(entries, weight, steady)
    );
}

/**
 * `medianCutLookupJs` in WebAssembly, packed for the lookup pass, or null when JavaScript has to
 * choose: no kernels or no Median Cut kernel, too many colors for them, a weight the kernel does
 * not take, or a kernel failed (which drops the kernels).
 */
async function wasmMedianCutLookup(
    entries: HistogramEntry[],
    weight: number,
    opts?: AlgoOptions
): Promise<PackedLookup | null> {
    const wasm = opts?.wasm;
    const kernels = wasm?.kernels;
    if (!wasm || !kernels || entries.length > MEDIAN_CUT_MAX_COLORS) return null;
    if (!Number.isInteger(weight) || weight < 1 || weight > 256) return null;
    const keys = new Uint32Array(entries.length);
    const counts = new Uint32Array(entries.length);
    for (let i = 0; i < entries.length; i++) {
        keys[i] = entries[i].key;
        counts[i] = entries[i].count;
    }
    // Same progress range as the JavaScript choice: 0.2 to 0.4 of the step.
    const progress = (f: number) => opts?.onProgress?.(0.2 + 0.2 * f);
    try {
        const lookup = await wasmMedianCut(kernels, keys, counts, weight, passTick(progress));
        if (!lookup) return null;
        progress(1);
        return lookup;
    } catch (error) {
        if (!(error instanceof WasmPassError)) throw error;
        wasm.fail(error.cause);
        return null;
    }
}

function medianCutLookupJs(entries: HistogramEntry[], weight: number, opts?: AlgoOptions) {
    type Box = {
        items: typeof entries;
        rMin: number;
        rMax: number;
        gMin: number;
        gMax: number;
        bMin: number;
        bMax: number;
        count: number;
    };

    const makeBox = (items: typeof entries): Box => {
        let rMin = 255,
            rMax = 0,
            gMin = 255,
            gMax = 0,
            bMin = 255,
            bMax = 0,
            count = 0;
        for (const it of items) {
            if (it.r < rMin) rMin = it.r;
            if (it.r > rMax) rMax = it.r;
            if (it.g < gMin) gMin = it.g;
            if (it.g > gMax) gMax = it.g;
            if (it.b < bMin) bMin = it.b;
            if (it.b > bMax) bMax = it.b;
            count += it.count;
        }
        return { items, rMin, rMax, gMin, gMax, bMin, bMax, count };
    };

    // start with one box containing all entries
    const boxes: Box[] = [makeBox(entries)];

    while (boxes.length < weight) {
        // pick the box with largest color range (by max channel span)
        let idx = -1;
        let maxRange = -1;
        for (let i = 0; i < boxes.length; i++) {
            const b = boxes[i];
            const rRange = b.rMax - b.rMin;
            const gRange = b.gMax - b.gMin;
            const bRange = b.bMax - b.bMin;
            const span = Math.max(rRange, gRange, bRange);
            if (span > maxRange && b.items.length > 1) {
                maxRange = span;
                idx = i;
            }
        }
        if (idx === -1) break; // no splitable box left

        const box = boxes[idx];

        // choose channel to split: the one with largest range
        const rRange = box.rMax - box.rMin;
        const gRange = box.gMax - box.gMin;
        const bRange = box.bMax - box.bMin;
        let channel: 'r' | 'g' | 'b' = 'r';
        if (gRange >= rRange && gRange >= bRange) channel = 'g';
        else if (bRange >= rRange && bRange >= gRange) channel = 'b';

        // sort items by chosen channel
        box.items.sort((a, b) =>
            channel === 'r' ? a.r - b.r : channel === 'g' ? a.g - b.g : a.b - b.b
        );

        // find median split by cumulative pixel counts
        const total = box.count;
        let acc = 0;
        let splitIndex = 0;
        for (let i = 0; i < box.items.length; i++) {
            acc += box.items[i].count;
            if (acc >= total / 2) {
                splitIndex = i;
                break;
            }
        }

        // avoid degenerate split
        if (splitIndex <= 0) splitIndex = 1;
        if (splitIndex >= box.items.length) splitIndex = box.items.length - 1;

        const aItems = box.items.slice(0, splitIndex);
        const bItems = box.items.slice(splitIndex);

        // replace the box with two new boxes
        boxes.splice(idx, 1, makeBox(aItems), makeBox(bItems));
    }

    opts?.onProgress?.(0.4);

    // compute palette (weighted average per box) and build lookup
    const lookup = new Map<number, [number, number, number]>();
    for (const box of boxes) {
        let rSum = 0,
            gSum = 0,
            bSum = 0,
            cnt = 0;
        for (const it of box.items) {
            rSum += it.r * it.count;
            gSum += it.g * it.count;
            bSum += it.b * it.count;
            cnt += it.count;
        }
        const rr = cnt ? Math.round(rSum / cnt) : 0;
        const gg = cnt ? Math.round(gSum / cnt) : 0;
        const bb = cnt ? Math.round(bSum / cnt) : 0;
        for (const it of box.items) {
            lookup.set(it.key, [rr, gg, bb]);
        }
    }
    return lookup;
}

/**
 * K-means color quantization (weighted by pixel counts).
 * Uses k-means++ initialization and a small fixed number of iterations.
 */
export async function kmeansImageData(
    data: ImageData,
    weight: number,
    opts?: AlgoOptions
): Promise<ImageData> {
    return quantizeHistogram(data, weight, opts, kmeansLookup, 0.5);
}

async function kmeansLookup(
    entries: HistogramEntry[],
    weight: number,
    opts?: AlgoOptions
): Promise<ColorLookup> {
    // A JavaScript redo after a failed kernel must not move the progress bar back.
    const steady = { ...opts, onProgress: monotonic(opts?.onProgress) };
    return (
        (await wasmKMeansLookup(entries, weight, steady)) ?? kmeansLookupJs(entries, weight, steady)
    );
}

/**
 * `kmeansLookupJs` in WebAssembly, packed for the lookup pass, or null when JavaScript has to
 * choose: no kernels or no K-means kernel, too many colors for them, a weight the kernel does not
 * take (such as NaN, which JavaScript turns into one centroid), or a kernel failed (which drops
 * the kernels).
 */
async function wasmKMeansLookup(
    entries: HistogramEntry[],
    weight: number,
    opts?: AlgoOptions
): Promise<PackedLookup | null> {
    const wasm = opts?.wasm;
    const kernels = wasm?.kernels;
    if (!wasm || !kernels || entries.length > KMEANS_MAX_COLORS) return null;
    if (!Number.isInteger(weight) || weight < 1 || weight > 256) return null;
    const keys = new Uint32Array(entries.length);
    const counts = new Uint32Array(entries.length);
    for (let i = 0; i < entries.length; i++) {
        keys[i] = entries[i].key;
        counts[i] = entries[i].count;
    }
    // Same progress range as the JavaScript choice: 0.2 to 0.5 of the step.
    const progress = (f: number) => opts?.onProgress?.(0.2 + 0.3 * f);
    try {
        const seed = opts?.seed ?? KMEANS_SEED;
        const values = await wasmKMeans(kernels, keys, counts, weight, seed, passTick(progress));
        if (!values) return null;
        progress(1);
        return { keys, values };
    } catch (error) {
        if (!(error instanceof WasmPassError)) throw error;
        wasm.fail(error.cause);
        return null;
    }
}

async function kmeansLookupJs(entries: HistogramEntry[], weight: number, opts?: AlgoOptions) {
    // helper: squared distance
    const dist2 = (
        a: { r: number; g: number; b: number },
        b: { r: number; g: number; b: number }
    ) => {
        const dr = a.r - b.r;
        const dg = a.g - b.g;
        const db = a.b - b.b;
        return dr * dr + dg * dg + db * db;
    };

    // k-means++ init, seeded so repeated runs on the same image agree
    const random = createSeededRandom(opts?.seed ?? KMEANS_SEED);
    const centroids: { r: number; g: number; b: number }[] = [];
    // pick first randomly weighted
    let totalCount = 0;
    for (const e of entries) totalCount += e.count;
    let r = random() * totalCount;
    for (const e of entries) {
        r -= e.count;
        if (r <= 0) {
            centroids.push({ r: e.r, g: e.g, b: e.b });
            break;
        }
    }
    if (centroids.length === 0)
        centroids.push({ r: entries[0].r, g: entries[0].g, b: entries[0].b });

    // Squared distance from each entry to its nearest centroid so far. Updating it with only the
    // newest centroid gives the same values as rescanning every centroid, in O(k·n) instead of
    // O(k²·n), so a 256-color run on a photo no longer blocks for seconds.
    const nearest = new Float64Array(entries.length).fill(Infinity);
    const dists: number[] = new Array(entries.length);
    const maybeYield = createYielder();
    while (centroids.length < weight) {
        const newest = centroids[centroids.length - 1];
        let sum = 0;
        for (let i = 0; i < entries.length; i++) {
            if ((i & 16383) === 16383) await maybeYield();
            const v = dist2(entries[i], newest);
            if (v < nearest[i]) nearest[i] = v;
            dists[i] = nearest[i] * entries[i].count;
            sum += dists[i];
        }
        // Progress 0.2–0.35 while seeding, 0.35–0.45 while refining, 0.45–0.5 for the lookup.
        opts?.onProgress?.(0.2 + (0.15 * centroids.length) / weight);
        await maybeYield();
        if (sum === 0) break;
        // pick new centroid weighted by dists
        let pick = random() * sum;
        let idx = 0;
        for (; idx < entries.length; idx++) {
            pick -= dists[idx];
            if (pick <= 0) break;
        }
        if (idx >= entries.length) idx = entries.length - 1;
        centroids.push({
            r: entries[idx].r,
            g: entries[idx].g,
            b: entries[idx].b,
        });
    }

    // iterate k-means (weighted) -- limited iterations for speed
    const maxIter = 8;
    const assignments = new Array(entries.length).fill(-1);
    for (let iter = 0; iter < maxIter; iter++) {
        let changed = false;
        // assign
        for (let i = 0; i < entries.length; i++) {
            if ((i & 4095) === 0) {
                opts?.onProgress?.(0.35 + (0.1 * (iter + i / entries.length)) / maxIter);
                await maybeYield();
            }
            let best = -1;
            let bestDist = Infinity;
            for (let c = 0; c < centroids.length; c++) {
                const v = dist2(entries[i], centroids[c]);
                if (v < bestDist) {
                    bestDist = v;
                    best = c;
                }
            }
            if (assignments[i] !== best) {
                assignments[i] = best;
                changed = true;
            }
        }
        // recompute centroids
        const sums: { r: number; g: number; b: number; w: number }[] = centroids.map(() => ({
            r: 0,
            g: 0,
            b: 0,
            w: 0,
        }));
        for (let i = 0; i < entries.length; i++) {
            const a = assignments[i];
            const e = entries[i];
            sums[a].r += e.r * e.count;
            sums[a].g += e.g * e.count;
            sums[a].b += e.b * e.count;
            sums[a].w += e.count;
        }
        for (let c = 0; c < centroids.length; c++) {
            if (sums[c].w === 0) {
                // re-seed empty centroid with a random entry
                const pick = entries[Math.floor(random() * entries.length)];
                centroids[c] = { r: pick.r, g: pick.g, b: pick.b };
            } else {
                centroids[c] = {
                    r: Math.round(sums[c].r / sums[c].w),
                    g: Math.round(sums[c].g / sums[c].w),
                    b: Math.round(sums[c].b / sums[c].w),
                };
            }
        }
        opts?.onProgress?.(0.35 + (0.1 * (iter + 1)) / maxIter);
        if (!changed) break;
    }

    // build lookup: map original color to nearest centroid
    const lookup = new Map<number, [number, number, number]>();
    for (let i = 0; i < entries.length; i++) {
        if ((i & 4095) === 0) {
            opts?.onProgress?.(0.45 + (0.05 * i) / entries.length);
            await maybeYield();
        }
        let best = -1;
        let bestDist = Infinity;
        for (let c = 0; c < centroids.length; c++) {
            const v = dist2(entries[i], centroids[c]);
            if (v < bestDist) {
                bestDist = v;
                best = c;
            }
        }
        const cent = centroids[best];
        lookup.set(entries[i].key, [cent.r, cent.g, cent.b]);
    }

    opts?.onProgress?.(0.5);
    return lookup;
}

/**
 * Octree color quantization. Builds an octree up to depth 8, reduces
 * nodes until the leaf count <= weight, then maps pixels to leaf averages.
 */
export async function octreeImageData(
    data: ImageData,
    weight: number,
    opts?: AlgoOptions
): Promise<ImageData> {
    return quantizeHistogram(data, weight, opts, octreeLookup, 0.4);
}

function octreeLookup(entries: HistogramEntry[], weight: number, opts?: AlgoOptions) {
    const MAX_DEPTH = 8;

    type Node = {
        children: (Node | null)[];
        isLeaf: boolean;
        pixelCount: number;
        rSum: number;
        gSum: number;
        bSum: number;
        level: number;
    };

    const reducible: Node[][] = Array.from({ length: MAX_DEPTH }, () => []);

    const makeNode = (level: number): Node => ({
        children: Array(8).fill(null),
        isLeaf: level >= MAX_DEPTH - 1,
        pixelCount: 0,
        rSum: 0,
        gSum: 0,
        bSum: 0,
        level,
    });

    const root = makeNode(0);
    let leafCount = 0;

    const addColor = (r: number, g: number, b: number, count: number) => {
        let node = root;
        for (let level = 0; level < MAX_DEPTH; level++) {
            if (node.isLeaf) {
                node.pixelCount += count;
                node.rSum += r * count;
                node.gSum += g * count;
                node.bSum += b * count;
                return;
            }
            const shift = 7 - level;
            const idx = (((r >> shift) & 1) << 2) | (((g >> shift) & 1) << 1) | ((b >> shift) & 1);
            if (!node.children[idx]) {
                const child = makeNode(level + 1);
                node.children[idx] = child;
                if (!child.isLeaf) reducible[level + 1].push(child);
                else leafCount++;
            }
            node = node.children[idx] as Node;
        }
        node.pixelCount += count;
        node.rSum += r * count;
        node.gSum += g * count;
        node.bSum += b * count;
    };

    for (const e of entries) addColor(e.r, e.g, e.b, e.count);

    const reduceOnce = (): boolean => {
        for (let level = MAX_DEPTH - 1; level > 0; level--) {
            const list = reducible[level];
            while (list.length > 0) {
                const node = list.pop() as Node;
                let rSum = 0,
                    gSum = 0,
                    bSum = 0,
                    cnt = 0,
                    removed = 0;
                for (let i = 0; i < 8; i++) {
                    const ch = node.children[i];
                    if (ch) {
                        rSum += ch.rSum;
                        gSum += ch.gSum;
                        bSum += ch.bSum;
                        cnt += ch.pixelCount;
                        if (ch.isLeaf) removed++;
                        node.children[i] = null;
                    }
                }
                node.isLeaf = true;
                node.rSum += rSum;
                node.gSum += gSum;
                node.bSum += bSum;
                node.pixelCount += cnt;
                leafCount = leafCount - removed + 1;
                return true;
            }
        }
        return false;
    };

    while (leafCount > weight) {
        if (!reduceOnce()) break;
    }

    const lookup = new Map<number, [number, number, number]>();

    const mapColorToLeaf = (r: number, g: number, b: number): [number, number, number] => {
        let node = root;
        for (let level = 0; level < MAX_DEPTH; level++) {
            if (node.isLeaf) break;
            const shift = 7 - level;
            const idx = (((r >> shift) & 1) << 2) | (((g >> shift) & 1) << 1) | ((b >> shift) & 1);
            if (!node.children[idx]) break;
            node = node.children[idx] as Node;
        }
        const findLeaf = (n: Node): Node => {
            if (n.isLeaf) return n;
            for (let i = 0; i < 8; i++) {
                if (n.children[i]) {
                    const leaf = findLeaf(n.children[i] as Node);
                    if (leaf) return leaf;
                }
            }
            return n;
        };
        const leaf = node.isLeaf ? node : findLeaf(node);
        if (leaf && leaf.pixelCount > 0) {
            return [
                Math.round(leaf.rSum / leaf.pixelCount),
                Math.round(leaf.gSum / leaf.pixelCount),
                Math.round(leaf.bSum / leaf.pixelCount),
            ];
        }
        return [0, 0, 0];
    };

    for (const e of entries) {
        lookup.set(e.key, mapColorToLeaf(e.r, e.g, e.b));
    }

    opts?.onProgress?.(0.4);
    return lookup;
}

/**
 * Wu color quantization (fast, high-quality). Builds 3D moments over a
 * 33x33x33 color cube, partitions space to minimize squared error, and
 * maps pixels to the computed palette. Operates in-place on ImageData.
 */
export async function wuImageData(
    data: ImageData,
    weight: number,
    opts?: AlgoOptions
): Promise<ImageData> {
    return quantizeHistogram(data, weight, opts, wuLookup, 0.5);
}

function wuLookup(entries: HistogramEntry[], weight: number, opts?: AlgoOptions) {
    // Wu uses a 33x33x33 cube (indices 0..32) where colors are quantized by >> 3
    const SIDE = 33;
    const SIZE = SIDE * SIDE * SIDE;

    const getIndex = (r: number, g: number, b: number) => (r * SIDE + g) * SIDE + b;

    // moments: weight, r, g, b, and sum of squares
    const vwt = new Float64Array(SIZE);
    const vmr = new Float64Array(SIZE);
    const vmg = new Float64Array(SIZE);
    const vmb = new Float64Array(SIZE);
    const m2 = new Float64Array(SIZE);

    // populate histogram at quantized positions (1..32). leave 0 as padding
    for (const e of entries) {
        const ir = (e.r >> 3) + 1;
        const ig = (e.g >> 3) + 1;
        const ib = (e.b >> 3) + 1;
        const idx = getIndex(ir, ig, ib);
        vwt[idx] += e.count;
        vmr[idx] += e.r * e.count;
        vmg[idx] += e.g * e.count;
        vmb[idx] += e.b * e.count;
        m2[idx] += (e.r * e.r + e.g * e.g + e.b * e.b) * e.count;
    }

    // Prefix sums for each weight, channel and squared magnitude use the same
    // order of accumulation. Index zero is padding on all three axes.
    const area = new Float64Array(SIDE);
    for (const moment of [vwt, vmr, vmg, vmb, m2]) {
        for (let r = 1; r < SIDE; r++) {
            area.fill(0);
            for (let g = 1; g < SIDE; g++) {
                let row = 0;
                for (let b = 1; b < SIDE; b++) {
                    const i = getIndex(r, g, b);
                    row += moment[i];
                    area[b] += row;
                    moment[i] = moment[i - SIDE * SIDE] + area[b];
                }
            }
        }
    }

    type Box = { r0: number; r1: number; g0: number; g1: number; b0: number; b1: number };
    function sum(values: Float64Array, { r0, r1, g0, g1, b0, b1 }: Box) {
        return (
            values[getIndex(r1, g1, b1)] -
            values[getIndex(r1, g1, b0 - 1)] -
            values[getIndex(r1, g0 - 1, b1)] -
            values[getIndex(r0 - 1, g1, b1)] +
            values[getIndex(r1, g0 - 1, b0 - 1)] +
            values[getIndex(r0 - 1, g1, b0 - 1)] +
            values[getIndex(r0 - 1, g0 - 1, b1)] -
            values[getIndex(r0 - 1, g0 - 1, b0 - 1)]
        );
    }
    const magnitude = (r: number, g: number, b: number) => r * r + g * g + b * b;
    function variance(box: Box) {
        const w = sum(vwt, box);
        return w ? sum(m2, box) - magnitude(sum(vmr, box), sum(vmg, box), sum(vmb, box)) / w : 0;
    }

    // Visit red, green, blue in order. Strict improvement retains the first split on ties.
    const axes = [
        ['r0', 'r1'],
        ['g0', 'g1'],
        ['b0', 'b1'],
    ] as const;
    function split(box: Box): [Box, Box] {
        const w = sum(vwt, box),
            r = sum(vmr, box),
            g = sum(vmg, box),
            b = sum(vmb, box);
        let bestScore = 0;
        let cut = 0;
        let axis: (typeof axes)[number] = axes[0];
        for (const candidate of axes) {
            const [low, high] = candidate;
            const left = { ...box };
            for (let i = box[low]; i < box[high]; i++) {
                left[high] = i;
                const count = sum(vwt, left);
                if (!count || count === w) continue;
                const lr = sum(vmr, left),
                    lg = sum(vmg, left),
                    lb = sum(vmb, left);
                const score =
                    magnitude(lr, lg, lb) / count + magnitude(r - lr, g - lg, b - lb) / (w - count);
                if (score > bestScore) {
                    bestScore = score;
                    axis = candidate;
                    cut = i;
                }
            }
        }
        // If no split separates colors, bisect the longest axis (green wins ties, then blue).
        if (!bestScore) {
            const red = box.r1 - box.r0,
                green = box.g1 - box.g0,
                blue = box.b1 - box.b0;
            axis = green >= red && green >= blue ? axes[1] : blue >= red ? axes[2] : axes[0];
            cut = Math.floor((box[axis[0]] + box[axis[1]]) / 2);
        }
        return [
            { ...box, [axis[1]]: cut },
            { ...box, [axis[0]]: cut + 1 },
        ];
    }

    const boxes: Box[] = [{ r0: 1, r1: SIDE - 1, g0: 1, g1: SIDE - 1, b0: 1, b1: SIDE - 1 }];
    const variances = [variance(boxes[0])];
    while (boxes.length < weight) {
        let index = 0;
        for (let i = 1; i < boxes.length; i++) if (variances[i] > variances[index]) index = i;
        if (variances[index] <= 0) break;
        const [left, right] = split(boxes[index]);
        boxes[index] = left;
        boxes.push(right);
        variances[index] = variance(left);
        variances.push(variance(right));
    }

    // The boxes partition the entire 32^3 cube. Fill each cell once so mapping
    // an image color no longer needs a linear search through the palette.
    const cube = new Uint8Array(SIZE);
    const palette = boxes.map((box, index): [number, number, number] => {
        const w = sum(vwt, box);
        if (!w) return [0, 0, 0];
        for (let r = box.r0; r <= box.r1; r++) {
            for (let g = box.g0; g <= box.g1; g++) {
                cube.fill(index, getIndex(r, g, box.b0), getIndex(r, g, box.b1) + 1);
            }
        }
        return [
            Math.round(sum(vmr, box) / w),
            Math.round(sum(vmg, box) / w),
            Math.round(sum(vmb, box) / w),
        ];
    });
    const lookup = new Map<number, [number, number, number]>();
    for (const e of entries) {
        const cell = getIndex((e.r >> 3) + 1, (e.g >> 3) + 1, (e.b >> 3) + 1);
        lookup.set(e.key, palette[cube[cell]]);
    }

    opts?.onProgress?.(0.5);
    return lookup;
}

export default {
    posterizeImageData,
    medianCutImageData,
    kmeansImageData,
    octreeImageData,
    wuImageData,
    mapImageToPalette,
};

/**
 * Ward merge, the Auto "Number of Colors" step. Repeatedly merges the two color clusters with
 * the smallest Ward cost
 *
 *     nᵢ·nⱼ / (nᵢ + nⱼ) · ΔE²      (n = pixel count, ΔE = Lab distance between the cluster colors)
 *
 * until `target` clusters remain. Rare colors (anti-aliasing and blur tones) merge first, and two
 * large regions merge only when nothing cheaper is left. A merged cluster keeps the color of its
 * heavier member, so no new averaged color appears. Each source color then takes the nearest
 * surviving color in Lab.
 *
 * Deterministic: a cost tie goes to the pair with the lowest color indices (histogram order, which
 * is first appearance in the image), and an equal-weight pair keeps the lower index.
 *
 * Each cluster caches its cheapest partner among higher indices. A merge only raises the costs
 * that involve the kept cluster, so only clusters whose partner was one of the two merged ones
 * need a rescan. The result is the same as checking every pair on every merge.
 *
 * Generator: yields the number of merges done after each merge (and 0 during the first scan), so
 * the async caller can report progress and give the browser a frame. Returns source color key →
 * output RGB.
 */
function* wardMergeSteps(
    entries: HistogramEntry[],
    target: number
): Generator<number, Map<number, [number, number, number]>> {
    const n = entries.length;
    const labL = new Float64Array(n);
    const labA = new Float64Array(n);
    const labB = new Float64Array(n);
    const mass = new Float64Array(n);
    const alive = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
        const e = entries[i];
        const lab = srgbToLab(e.r, e.g, e.b);
        labL[i] = lab[0];
        labA[i] = lab[1];
        labB[i] = lab[2];
        mass[i] = e.count;
        alive[i] = 1;
    }

    const cost = (i: number, j: number) => {
        const dl = labL[i] - labL[j];
        const da = labA[i] - labA[j];
        const db = labB[i] - labB[j];
        return ((mass[i] * mass[j]) / (mass[i] + mass[j])) * (dl * dl + da * da + db * db);
    };
    // Cheapest partner of i among alive j > i (first such j on a tie).
    const partner = new Int32Array(n).fill(-1);
    const partnerCost = new Float64Array(n).fill(Infinity);
    const rescan = (i: number) => {
        let best = -1;
        let bestCost = Infinity;
        for (let j = i + 1; j < n; j++) {
            if (!alive[j]) continue;
            const c = cost(i, j);
            if (c < bestCost) {
                bestCost = c;
                best = j;
            }
        }
        partner[i] = best;
        partnerCost[i] = bestCost;
    };
    // The first scan is O(n²); on a large palette (algorithm None on a photo) let the async caller
    // yield a frame after every few million pair checks.
    let pairsSinceYield = 0;
    for (let i = 0; i < n; i++) {
        rescan(i);
        pairsSinceYield += n - i;
        if (pairsSinceYield >= 1 << 22) {
            pairsSinceYield = 0;
            yield 0;
        }
    }

    let clusters = n;
    let merges = 0;
    while (clusters > target) {
        let a = -1;
        let bestCost = Infinity;
        for (let i = 0; i < n; i++) {
            if (alive[i] && partnerCost[i] < bestCost) {
                bestCost = partnerCost[i];
                a = i;
            }
        }
        if (a < 0) break;
        const b = partner[a];
        const keep = mass[a] >= mass[b] ? a : b;
        const drop = keep === a ? b : a;
        mass[keep] += mass[drop];
        alive[drop] = 0;
        partner[drop] = -1;
        partnerCost[drop] = Infinity;
        clusters--;
        for (let i = 0; i < n; i++) {
            if (alive[i] && (i === keep || partner[i] === keep || partner[i] === drop)) rescan(i);
        }
        merges++;
        yield merges;
    }

    // Map every source color to the nearest surviving color in Lab (lowest index on a tie), not
    // to the cluster it merged into: a noise tone merged early can belong to a cluster whose color
    // is far from it, which would leave speckles in flat areas.
    const survivors: number[] = [];
    for (let i = 0; i < n; i++) if (alive[i]) survivors.push(i);
    const lookup = new Map<number, [number, number, number]>();
    for (let i = 0; i < n; i++) {
        let best = survivors[0];
        let bestDist = Infinity;
        for (const s of survivors) {
            const dl = labL[i] - labL[s];
            const da = labA[i] - labA[s];
            const db = labB[i] - labB[s];
            const dist = dl * dl + da * da + db * db;
            if (dist < bestDist) {
                bestDist = dist;
                best = s;
            }
        }
        const rep = entries[best];
        lookup.set(entries[i].key, [rep.r, rep.g, rep.b]);
    }
    return lookup;
}

/**
 * The Auto step: reduce the image to at most `target` colors with a Ward merge (see
 * wardMergeSteps). An image that already has `target` colors or fewer is left unchanged.
 * Operates in-place on the provided ImageData and returns it.
 */
export function enforcePaletteSize(data: ImageData, target: number): ImageData {
    target = Math.max(2, Math.min(256, Math.floor(target)));
    const d = data.data;

    const map = new Map<number, number>();
    for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] === 0) continue;
        const key = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
        map.set(key, (map.get(key) || 0) + 1);
    }
    const entries = histogramToEntries(map);
    // Fewer colors than the target are allowed.
    if (entries.length <= target) return data;

    const steps = wardMergeSteps(entries, target);
    let step = steps.next();
    while (!step.done) step = steps.next();
    const lookup = step.value;

    for (let i = 0; i < d.length; i += 4) {
        const v = lookup.get((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]);
        if (v) {
            d[i] = v[0];
            d[i + 1] = v[1];
            d[i + 2] = v[2];
        }
        // normalize any partial alpha to fully opaque
        if (d[i + 3] > 0 && d[i + 3] < 255) d[i + 3] = 255;
    }
    return data;
}

/**
 * Async version of enforcePaletteSize that yields periodically so the browser can paint
 * progress updates. Same output.
 */
export async function enforcePaletteSizeAsync(
    data: ImageData,
    target: number,
    onProgress?: (value: number) => void,
    opts?: Pick<AlgoOptions, 'wasm'>
): Promise<ImageData> {
    target = Math.max(2, Math.min(256, Math.floor(target)));
    const d = data.data;

    const entries = await buildEntriesAsync(d, (f) => onProgress?.(f * 0.3), opts?.wasm);
    // Fewer colors than the target are allowed.
    if (entries.length <= target) {
        onProgress?.(1);
        return data;
    }
    onProgress?.(0.3);

    const mergesNeeded = entries.length - target;
    const maybeYield = createYielder();
    const steps = wardMergeSteps(entries, target);
    let step = steps.next();
    while (!step.done) {
        onProgress?.(0.3 + (step.value / mergesNeeded) * 0.3);
        await maybeYield();
        step = steps.next();
    }
    const lookup = step.value;
    onProgress?.(0.6);

    await applyLookupAsync(d, lookup, (f) => onProgress?.(0.6 + f * 0.4), opts?.wasm, AUTO_LOOKUP);
    return data;
}

/** Options for `mapImageToPalette`. */
interface MapToPaletteOptions extends AlgoOptions {
    /**
     * "Keep detail": choose the palette color of every source color together, so touching colors
     * that differ in the source stay different when the palette allows it. Off by default; off
     * keeps the per-color nearest mapping exactly.
     */
    keepDetail?: boolean;
    /**
     * Receives the palette gap (see PaletteGap), counted during the mapping from each color's
     * nearest palette color. Asking for it does not change the mapped pixels.
     */
    onPaletteGap?: (gap: PaletteGap) => void;
}

/**
 * Map every pixel color in `data` to the nearest color from `palette`, or, with `keepDetail`, to
 * a palette color chosen to keep visible edges (see `solveKeepDetail`).
 * `palette` is an array of hex strings like `#rrggbb`.
 */
export async function mapImageToPalette(
    data: ImageData,
    palette: string[],
    opts?: MapToPaletteOptions
): Promise<ImageData> {
    const d = data.data;
    if (!palette || palette.length === 0) return data;
    if (opts?.keepDetail) return mapImageToPaletteKeepingDetail(data, palette, opts);

    const parseColor = parsePaletteColor;

    const palRGB: [number, number, number][] = palette.map(parseColor);

    const palLab = palRGB.map(([r, g, b]) => srgbToLab(r, g, b));
    const allowed = new Set<number>(palRGB.map(([r, g, b]) => (r << 16) | (g << 8) | b));

    // Cache original color -> nearest palette color to avoid repeated Lab distance work. With
    // onPaletteGap, a fourth entry holds the color's gapVerdict.
    // Each color is resolved once, so its Lab value needs no cache of its own.
    const cache = new Map<number, number[]>();
    const getLab = (key: number) => srgbToLab((key >> 16) & 0xff, (key >> 8) & 0xff, key & 0xff);

    const maybeYield = createYielder();
    const total = d.length / 4;
    // Palette gap, only when asked for: each color's gapVerdict, counted per pixel.
    const gap = opts?.onPaletteGap ? new PaletteGapCounter() : null;

    const resolve = (key: number): number[] => {
        // If already exactly a palette color just reuse
        if (allowed.has(key)) {
            return gap
                ? [(key >> 16) & 0xff, (key >> 8) & 0xff, key & 0xff, -1]
                : [(key >> 16) & 0xff, (key >> 8) & 0xff, key & 0xff];
        }
        const lab = getLab(key);
        let best = 0;
        let bestD = Infinity;
        for (let pi = 0; pi < palLab.length; pi++) {
            const dl = lab[0] - palLab[pi][0];
            const da = lab[1] - palLab[pi][1];
            const db = lab[2] - palLab[pi][2];
            const d2 = dl * dl + da * da + db * db;
            if (d2 < bestD) {
                bestD = d2;
                best = pi;
            }
        }
        return gap
            ? [palRGB[best][0], palRGB[best][1], palRGB[best][2], gapVerdict(key, bestD)]
            : [palRGB[best][0], palRGB[best][1], palRGB[best][2]];
    };

    const progress = monotonic(opts?.onProgress);
    // With WebAssembly: count the colors, map each once, then replace them in one pass. When the
    // image has more colors than the kernels hold, they count only the pixels up to that point:
    // those are replaced the same way, and the single JavaScript pass below maps the rest, reusing
    // the colors already mapped.
    const wasm = opts?.wasm;
    const histogram = await wasmHistogramAsync(d, (f) => progress(f * 0.4), wasm);
    let start = 0;
    let passProgress = (f: number) => progress(f);
    if (histogram && wasm) {
        const { keys, counts, pixels: counted } = histogram;
        const values = new Uint32Array(keys.length);
        const partial = counted < total;
        for (let e = 0; e < keys.length; e++) {
            const mapped = resolve(keys[e]);
            values[e] = packRgb(mapped[0], mapped[1], mapped[2]);
            gap?.add(mapped[3], counts[e]);
            if (partial) cache.set(keys[e], mapped);
            if ((e & 0x3ff) === 0) {
                progress(0.4 + (0.2 * e) / keys.length);
                await maybeYield();
            }
        }
        const share = counted / total;
        await applyPackedLookupAsync(
            partial ? d.subarray(0, counted * 4) : d,
            keys,
            values,
            (f) => progress(0.6 + f * 0.4 * share),
            wasm,
            PALETTE_LOOKUP
        );
        if (!partial) {
            if (gap) opts?.onPaletteGap?.(gap.result());
            opts?.onProgress?.(1);
            return data;
        }
        start = counted;
        passProgress = (f) => progress(0.6 + f * 0.4);
    }

    for (let i = start * 4; i < d.length; i += 4) {
        const a = d[i + 3];
        if (a === 0) continue; // leave fully transparent pixels as-is
        const key = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
        let mapped = cache.get(key);
        if (!mapped) {
            mapped = resolve(key);
            cache.set(key, mapped);
        }
        if (gap) gap.add(mapped[3]);
        d[i] = mapped[0];
        d[i + 1] = mapped[1];
        d[i + 2] = mapped[2];
        if (a < 255) d[i + 3] = 255; // normalize any partial alpha
        if ((i & 0x3fffc) === 0) {
            passProgress(i / 4 / total);
            await maybeYield();
        }
    }

    if (gap) opts?.onPaletteGap?.(gap.result());
    opts?.onProgress?.(1);
    return data;
}

/** `mapImageToPalette` with "Keep detail" on. Same alpha handling as the nearest mapping. */
async function mapImageToPaletteKeepingDetail(
    data: ImageData,
    palette: string[],
    opts: MapToPaletteOptions
): Promise<ImageData> {
    const d = data.data;
    const maybeYield = createYielder();
    opts.onProgress?.(0);
    const index = await indexImageColors(d, data.width, data.height, undefined, maybeYield);
    opts.onProgress?.(0.4);
    const paletteRgb = palette.map(parsePaletteColor);
    const { colors } = await keepDetailColors(index, paletteRgb, maybeYield);
    opts.onProgress?.(0.6);
    const { keys, counts, pixelColor } = index;
    if (opts.onPaletteGap) {
        // Same verdicts as the nearest mapping: distance to each color's nearest palette color.
        const paletteLab = uniquePaletteColors(paletteRgb).map(([r, g, b]) => srgbToLab(r, g, b));
        const gap = new PaletteGapCounter();
        for (let c = 0; c < keys.length; c++) {
            const key = keys[c];
            const lab = srgbToLab((key >> 16) & 0xff, (key >> 8) & 0xff, key & 0xff);
            const m = paletteLab[nearestPaletteIndex(lab, paletteLab)];
            const d2 = (lab[0] - m[0]) ** 2 + (lab[1] - m[1]) ** 2 + (lab[2] - m[2]) ** 2;
            gap.add(gapVerdict(key, d2), counts[c]);
            if ((c & 0x3f) === 0) await maybeYield();
        }
        opts.onPaletteGap(gap.result());
    }
    const total = pixelColor.length;
    for (let p = 0, i = 0; p < total; p++, i += 4) {
        if ((p & 0xffff) === 0) {
            opts.onProgress?.(0.6 + (p / total) * 0.4);
            await maybeYield();
        }
        const c = pixelColor[p];
        if (c < 0) continue; // fully transparent pixels stay as they are
        const mapped = colors[c];
        d[i] = mapped[0];
        d[i + 1] = mapped[1];
        d[i + 2] = mapped[2];
        if (d[i + 3] < 255) d[i + 3] = 255; // normalize any partial alpha
    }
    opts.onProgress?.(1);
    return data;
}
