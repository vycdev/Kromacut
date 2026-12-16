/**
 * The full-image color passes of the quantize steps (counting colors, and replacing them through a
 * lookup) and the K-means and Median Cut color choices, with the Rust kernels compiled to
 * WebAssembly (wasm/kromacut-wasm/src/color_passes.rs, kmeans.rs and median_cut.rs). The JavaScript in `algorithms.ts` stays
 * the reference and the fallback; the output must match it byte for byte.
 */

/** The parts of the wasm-bindgen `ColorHistogram` class this module uses. */
export interface WasmColorHistogram {
    chunkPtr(): number;
    /** Where `add` put the colors it handed over. Absent before #68's round 2. */
    missesPtr?(): number;
    /**
     * How many pixels of the chunk had a color past the `COLOR_PASS_MAX_COLORS` it holds. A
     * package built before #68's round 2 returns false instead once it is past them.
     */
    add(pixels: number): number | boolean;
    keys(): Uint32Array;
    counts(): Uint32Array;
    free(): void;
}

/** The parts of the wasm-bindgen `ColorLookup` class this module uses. */
export interface WasmColorLookup {
    chunkPtr(): number;
    /** Fills a lookup from `compactFor`; false once it has more than 256 distinct colors. */
    insert?(keys: Uint32Array, values: Uint32Array): boolean;
    apply(pixels: number, includeTransparent: boolean, opaquePartial: boolean): void;
    free(): void;
}

/** The parts of the wasm-bindgen `MedianCut` class this module uses. */
export interface WasmMedianCut {
    readonly progress: number;
    keysPtr(): number;
    countsPtr(): number;
    valuesPtr(): number;
    step(budget: number): boolean;
    free(): void;
}

/** The parts of the wasm-bindgen `KMeans` class this module uses. */
export interface WasmKMeans {
    readonly progress: number;
    keysPtr(): number;
    countsPtr(): number;
    step(budget: number): boolean;
    values(): Uint32Array;
    free(): void;
}

/** An initialized kernel module: its memory and the color pass classes. */
export interface ColorPassWasm {
    memory: WebAssembly.Memory;
    ColorHistogram: new (maxPixels: number) => WasmColorHistogram;
    ColorLookup: {
        new (keys: Uint32Array, values: Uint32Array, maxPixels: number): WasmColorLookup;
        /**
         * An empty lookup for `len` keys onto at most 256 distinct colors, filled with `insert`.
         * Absent before #68's round 2.
         */
        compactFor?(len: number, maxPixels: number): WasmColorLookup;
    };
    KMeans: new (len: number, weight: number, seed: number) => WasmKMeans;
    /** Absent from a package built before the Median Cut kernel. */
    MedianCut?: new (len: number, weight: number) => WasmMedianCut;
}

/** Pixels copied into WebAssembly memory per call; the caller can yield between chunks. */
export const COLOR_PASS_CHUNK_PIXELS = 1 << 18;

/**
 * The most colors a WebAssembly pass handles; must equal `MAX_COLORS` in the kernel. WebAssembly
 * memory never shrinks, so on an image with more colors (an unquantized photo, or noise) the
 * histogram kernel counts the first this many and hands the pixels of the others to JavaScript,
 * and the kernels' memory stays at a few tens of MB.
 */
export const COLOR_PASS_MAX_COLORS = 1 << 19;

/**
 * The most colors a WebAssembly lookup pass replaces; must equal `MAX_COMPACT_COLORS` in the
 * kernel. Above `COLOR_PASS_MAX_COLORS` it takes only lookups onto at most 256 distinct colors,
 * which it keeps in a table of 4 bytes per slot (16 MiB at this limit), as every quantizer's lookup
 * is; any other larger lookup runs in JavaScript.
 */
export const COLOR_LOOKUP_MAX_COLORS = 1 << 21;

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * The WebAssembly kernels one quantize step may use for its passes. The first failure drops them
 * and reports why; that pass and every later one then run in JavaScript.
 */
export class WasmColorPasses {
    #kernels: ColorPassWasm | null;
    readonly #onFallback?: (reason: string) => void;

    constructor(kernels: ColorPassWasm | null, onFallback?: (reason: string) => void) {
        this.#kernels = kernels;
        this.#onFallback = onFallback;
    }

    get kernels(): ColorPassWasm | null {
        return this.#kernels;
    }

    fail(error: unknown) {
        if (!this.#kernels) return;
        this.#kernels = null;
        this.#onFallback?.(message(error));
    }
}

/** What a pass does between chunks: report the fraction done and maybe give the browser a frame. */
export type PassTick = (fraction: number) => Promise<void> | void;

/** A free that cannot hide the error that made the caller give up. */
function release(instance: { free(): void }) {
    try {
        instance.free();
    } catch {
        // The instance is unusable either way.
    }
}

function bytesOf(rgba: Uint8ClampedArray) {
    return new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength);
}

/**
 * The distinct colors of the pixels that are not fully transparent, in order of first appearance,
 * with their pixel counts. The kernel holds the first `COLOR_PASS_MAX_COLORS` colors and hands
 * every pixel of any other color back; those are counted here, after its colors, which keeps the
 * order of first appearance. When nearly every pixel is handed back with few new colors among
 * them, JavaScript takes the kernel's counts and counts the rest of the image itself, as it would
 * have from the start. Reads `rgba` only; it must hold whole RGBA pixels.
 *
 * With `handOver` false it returns null at the first color past the kernel's instead, as kernels
 * from before the hand-over do, for a caller with a cheaper way past that.
 */
export async function wasmColorHistogram(
    wasm: ColorPassWasm,
    rgba: Uint8ClampedArray,
    tick?: PassTick,
    handOver = true
): Promise<{ keys: Uint32Array; counts: Uint32Array } | null> {
    if (rgba.length % 4 !== 0) throw new RangeError('Expected whole RGBA pixels');
    const bytes = bytesOf(rgba);
    const total = bytes.length >> 2;
    // Colors past the kernel's limit, counted here in order of first appearance.
    const more = new Map<number, number>();
    let histogram: WasmColorHistogram | undefined;
    try {
        try {
            histogram = new wasm.ColorHistogram(Math.min(total, COLOR_PASS_CHUNK_PIXELS));
        } catch (error) {
            throw new WasmPassError(0, error);
        }
        // Every color so far, the kernel's first, once JavaScript counts the rest of the image.
        let counted: Map<number, number> | undefined;
        for (let start = 0; start < total; start += COLOR_PASS_CHUNK_PIXELS) {
            const pixels = Math.min(COLOR_PASS_CHUNK_PIXELS, total - start);
            if (counted) {
                countColors(bytes, start, start + pixels, counted);
                await tick?.((start + pixels) / total);
                continue;
            }
            let misses: Uint32Array | undefined;
            try {
                new Uint8Array(wasm.memory.buffer, histogram.chunkPtr(), pixels * 4).set(
                    bytes.subarray(start * 4, (start + pixels) * 4)
                );
                const handed = histogram.add(pixels);
                if (typeof handed === 'boolean') {
                    if (!handed) return null;
                } else if (handed > 0) {
                    if (!Number.isInteger(handed) || handed > pixels || !histogram.missesPtr) {
                        throw new Error('Histogram handed over more pixels than its chunk');
                    }
                    if (!handOver) return null;
                    misses = new Uint32Array(wasm.memory.buffer, histogram.missesPtr(), handed);
                }
            } catch (error) {
                throw new WasmPassError(0, error);
            }
            if (misses) {
                const before = more.size;
                for (let i = 0; i < misses.length; i++) {
                    const key = misses[i];
                    more.set(key, (more.get(key) ?? 0) + 1);
                }
                // Nearly every pixel past the kernel's colors, and few new colors among them, with
                // enough of the image left to repay putting every color into one map: counting the
                // rest in JavaScript alone, into that map as JavaScript would have, costs less than
                // scanning in the kernel first.
                if (
                    misses.length * 8 >= pixels * 7 &&
                    (more.size - before) * 64 < misses.length &&
                    total - start - pixels > 8 * (COLOR_PASS_MAX_COLORS + more.size)
                ) {
                    const { keys, counts } = histogramArrays(histogram);
                    counted = new Map();
                    for (let i = 0; i < keys.length; i++) {
                        counted.set(keys[i], counts[i]);
                        if ((i & 0x3fff) === 0x3fff) await tick?.((start + pixels) / total);
                    }
                    for (const [key, count] of more) counted.set(key, count);
                    more.clear();
                }
            }
            await tick?.((start + pixels) / total);
        }
        let keys: Uint32Array;
        let counts: Uint32Array;
        if (counted) {
            keys = Uint32Array.from(counted.keys());
            counts = Uint32Array.from(counted.values());
        } else {
            ({ keys, counts } = histogramArrays(histogram));
        }
        if (more.size === 0) return { keys, counts };
        const allKeys = new Uint32Array(keys.length + more.size);
        const allCounts = new Uint32Array(allKeys.length);
        allKeys.set(keys);
        allCounts.set(counts);
        let i = keys.length;
        for (const [key, count] of more) {
            allKeys[i] = key;
            allCounts[i++] = count;
            if ((i & 0x3fff) === 0) await tick?.(1);
        }
        return { keys: allKeys, counts: allCounts };
    } finally {
        if (histogram) release(histogram);
    }
}

/** Counts the colors of the pixels from `start` to `end` that are not fully transparent. */
function countColors(bytes: Uint8Array, start: number, end: number, map: Map<number, number>) {
    for (let p = start * 4; p < end * 4; p += 4) {
        if (bytes[p + 3] === 0) continue;
        const key = (bytes[p] << 16) | (bytes[p + 1] << 8) | bytes[p + 2];
        map.set(key, (map.get(key) || 0) + 1);
    }
}

/** The kernel's colors and their counts, in order of first appearance. */
function histogramArrays(histogram: WasmColorHistogram) {
    try {
        const keys = histogram.keys();
        const counts = histogram.counts();
        if (counts.length !== keys.length) {
            throw new Error('Histogram counts do not match its keys');
        }
        return { keys, counts };
    } catch (error) {
        throw new WasmPassError(0, error);
    }
}

/** Which pixels a lookup changes; see `ColorLookup.apply` in the kernel. */
export interface LookupMode {
    /** Also recolor fully transparent pixels whose RGB is in the lookup. */
    includeTransparent: boolean;
    /** Make partially transparent pixels opaque. */
    opaquePartial: boolean;
}

/**
 * A WebAssembly pass that failed. A lookup pass had written the first `donePixels` pixels; the
 * rest are still the input. A histogram pass writes nothing.
 */
export class WasmPassError extends Error {
    readonly donePixels: number;

    constructor(donePixels: number, cause: unknown) {
        super(message(cause), { cause });
        this.donePixels = donePixels;
    }
}

/**
 * Replaces each color `keys[i]` (packed RGB) with `values[i]` in `rgba`, in place. Each chunk is
 * written back only once the kernel has processed it, so after a `WasmPassError` the pixels from
 * `donePixels` on are still the input and JavaScript can finish them. Takes at most
 * `COLOR_LOOKUP_MAX_COLORS` keys and whole RGBA pixels. Returns false, having written nothing,
 * when the kernels cannot hold the lookup: more than `COLOR_PASS_MAX_COLORS` keys onto more than
 * 256 distinct colors, or a package built before the compact lookup.
 */
export async function wasmApplyLookup(
    wasm: ColorPassWasm,
    rgba: Uint8ClampedArray,
    keys: Uint32Array,
    values: Uint32Array,
    mode: LookupMode,
    tick?: PassTick
): Promise<boolean> {
    if (rgba.length % 4 !== 0) throw new RangeError('Expected whole RGBA pixels');
    if (keys.length > COLOR_LOOKUP_MAX_COLORS) throw new RangeError('Too many lookup colors');
    const bytes = bytesOf(rgba);
    const total = bytes.length >> 2;
    const maxPixels = Math.min(total, COLOR_PASS_CHUNK_PIXELS);
    let done = 0;
    let lookup: WasmColorLookup | undefined;
    try {
        try {
            if (keys.length <= COLOR_PASS_MAX_COLORS) {
                lookup = new wasm.ColorLookup(keys, values, maxPixels);
            } else {
                if (typeof wasm.ColorLookup.compactFor !== 'function') return false;
                lookup = wasm.ColorLookup.compactFor(keys.length, maxPixels);
                // A part at a time, so the keys and values never sit beside the table whole.
                for (let at = 0; at < keys.length; at += COLOR_PASS_CHUNK_PIXELS) {
                    const end = Math.min(keys.length, at + COLOR_PASS_CHUNK_PIXELS);
                    if (!lookup.insert!(keys.subarray(at, end), values.subarray(at, end))) {
                        return false;
                    }
                }
            }
        } catch (error) {
            throw new WasmPassError(done, error);
        }
        while (done < total) {
            const pixels = Math.min(COLOR_PASS_CHUNK_PIXELS, total - done);
            const range = bytes.subarray(done * 4, (done + pixels) * 4);
            try {
                new Uint8Array(wasm.memory.buffer, lookup.chunkPtr(), range.length).set(range);
                lookup.apply(pixels, mode.includeTransparent, mode.opaquePartial);
                range.set(new Uint8Array(wasm.memory.buffer, lookup.chunkPtr(), range.length));
            } catch (error) {
                throw new WasmPassError(done, error);
            }
            done += pixels;
            await tick?.(done / total);
        }
        return true;
    } finally {
        if (lookup) release(lookup);
    }
}

/**
 * The most colors a WebAssembly K-means run takes; must equal `MAX_COLORS` in
 * `wasm/kromacut-wasm/src/kmeans.rs`. A run keeps 13 bytes per color, so this caps it at about
 * 28 MiB of instance memory.
 * It is above `COLOR_PASS_MAX_COLORS` because K-means on photos with many colors is where most of
 * the time goes; above it, K-means runs in JavaScript.
 */
export const KMEANS_MAX_COLORS = 1 << 21;

/** Color–centroid comparisons per K-means step: a few milliseconds between progress ticks. */
export const KMEANS_STEP_BUDGET = 1 << 22;

/**
 * The K-means color choice of `kmeansLookup` in `algorithms.ts`, in WebAssembly: each color of
 * `keys` (packed RGB, `counts` pixels each) gets the packed RGB of its centroid. The same seed
 * gives the same centroids as JavaScript. Takes at most `KMEANS_MAX_COLORS` colors and 1 to 256
 * centroids; any failure of the kernel throws a `WasmPassError`. Returns null, without touching
 * the kernels, when they have no `KMeans` (a package built before it), so JavaScript chooses and
 * the other passes keep using WebAssembly.
 */
export async function wasmKMeans(
    wasm: ColorPassWasm,
    keys: ArrayLike<number>,
    counts: ArrayLike<number>,
    weight: number,
    seed: number,
    tick?: PassTick
): Promise<Uint32Array | null> {
    const len = keys.length;
    if (counts.length !== len) throw new RangeError('Expected one count per color');
    if (len > KMEANS_MAX_COLORS) throw new RangeError('Too many K-means colors');
    if (!Number.isInteger(weight) || weight < 1 || weight > 256) {
        throw new RangeError('Expected 1 to 256 centroids');
    }
    // A stale src/wasm/pkg from before the K-means kernel has the other classes but not this one.
    if (typeof wasm.KMeans !== 'function') return null;
    let run: WasmKMeans | undefined;
    try {
        try {
            run = new wasm.KMeans(len, weight, seed >>> 0);
            // Both views are taken after the run has allocated everything it needs up front.
            new Uint32Array(wasm.memory.buffer, run.keysPtr(), len).set(keys);
            new Uint32Array(wasm.memory.buffer, run.countsPtr(), len).set(counts);
        } catch (error) {
            throw new WasmPassError(0, error);
        }
        for (;;) {
            let done: boolean;
            let progress: number;
            try {
                done = run.step(KMEANS_STEP_BUDGET);
                progress = run.progress;
            } catch (error) {
                throw new WasmPassError(0, error);
            }
            if (done) break;
            await tick?.(progress);
        }
        try {
            const values = run.values();
            if (values.length !== len)
                throw new Error('K-means returned the wrong number of colors');
            return values;
        } catch (error) {
            throw new WasmPassError(0, error);
        }
    } finally {
        if (run) release(run);
    }
}

/**
 * The most colors a WebAssembly Median Cut run takes; must equal `MAX_COLORS` in
 * `wasm/kromacut-wasm/src/median_cut.rs`. A run keeps 16 bytes per color up to about 1.5 million
 * colors and 12 above, so it never needs more instance memory than a K-means run of as many
 * colors. Above it, Median Cut runs in JavaScript.
 */
export const MEDIAN_CUT_MAX_COLORS = 1 << 21;

/** Colors sorted per Median Cut step: a few milliseconds between progress ticks. */
export const MEDIAN_CUT_STEP_BUDGET = 1 << 20;

/**
 * The Median Cut color choice of `medianCutLookup` in `algorithms.ts`, in WebAssembly: the colors
 * of `keys` (packed RGB, `counts` pixels each) and the packed RGB of each one's box, in the order
 * the JavaScript fills its lookup, which is the same lookup. Takes more than 1 and at most
 * `MEDIAN_CUT_MAX_COLORS` colors and 1 to 256 boxes; any failure of the kernel throws a
 * `WasmPassError`. Returns null, without touching the kernels, when they have no `MedianCut` (a
 * package built before it), so JavaScript chooses and the other passes keep using WebAssembly.
 */
export async function wasmMedianCut(
    wasm: ColorPassWasm,
    keys: ArrayLike<number>,
    counts: ArrayLike<number>,
    weight: number,
    tick?: PassTick
): Promise<{ keys: Uint32Array; values: Uint32Array } | null> {
    const len = keys.length;
    if (counts.length !== len) throw new RangeError('Expected one count per color');
    if (len > MEDIAN_CUT_MAX_COLORS) throw new RangeError('Too many Median Cut colors');
    if (!Number.isInteger(weight) || weight < 1 || weight > 256) {
        throw new RangeError('Expected 1 to 256 boxes');
    }
    if (typeof wasm.MedianCut !== 'function') return null;
    let run: WasmMedianCut | undefined;
    try {
        try {
            run = new wasm.MedianCut(len, weight);
            // Both views are taken after the run has allocated everything it needs up front.
            new Uint32Array(wasm.memory.buffer, run.keysPtr(), len).set(keys);
            new Uint32Array(wasm.memory.buffer, run.countsPtr(), len).set(counts);
        } catch (error) {
            throw new WasmPassError(0, error);
        }
        for (;;) {
            let done: boolean;
            let progress: number;
            try {
                done = run.step(MEDIAN_CUT_STEP_BUDGET);
                progress = run.progress;
            } catch (error) {
                throw new WasmPassError(0, error);
            }
            if (done) break;
            await tick?.(progress);
        }
        try {
            return {
                keys: new Uint32Array(wasm.memory.buffer, run.keysPtr(), len).slice(),
                values: new Uint32Array(wasm.memory.buffer, run.valuesPtr(), len).slice(),
            };
        } catch (error) {
            throw new WasmPassError(0, error);
        }
    } finally {
        if (run) release(run);
    }
}

const channel = new Uint8ClampedArray(3);

/** Packs RGB as a `Uint8ClampedArray` store would convert each channel. */
export function packRgb(r: number, g: number, b: number): number {
    channel[0] = r;
    channel[1] = g;
    channel[2] = b;
    return (channel[0] << 16) | (channel[1] << 8) | channel[2];
}

/**
 * `packLookup` for a lookup of more than `COLOR_PASS_MAX_COLORS` colors, which the kernels take
 * only onto at most 256 distinct colors: null as soon as it finds more, or when the kernels have no
 * compact lookup, so JavaScript recolors without the packing. Yields between parts.
 */
export async function packLargeLookup(
    wasm: ColorPassWasm,
    lookup: Map<number, readonly [number, number, number]>,
    maybeYield: () => Promise<void> | void
): Promise<{ keys: Uint32Array; values: Uint32Array } | null> {
    if (typeof wasm.ColorLookup?.compactFor !== 'function') return null;
    let keys = new Uint32Array(lookup.size);
    let values = new Uint32Array(lookup.size);
    const distinct = new Set<number>();
    let i = 0;
    for (const [key, value] of lookup) {
        if (!Number.isInteger(key) || key < 0 || key > 0xffffff) continue;
        const packed = packRgb(value[0], value[1], value[2]);
        if (!distinct.has(packed)) {
            if (distinct.size === 256) return null;
            distinct.add(packed);
        }
        keys[i] = key;
        values[i++] = packed;
        if ((i & 0x3fff) === 0) await maybeYield();
    }
    if (i < keys.length) {
        keys = keys.slice(0, i);
        values = values.slice(0, i);
    }
    return { keys, values };
}

/**
 * Packs a `Map` lookup (color key → RGB) into the arrays `wasmApplyLookup` takes. Channels are
 * converted as a `Uint8ClampedArray` store would convert them, so the kernel writes the same bytes.
 * A key that is not a packed RGB color can never match a pixel, so it is left out.
 */
export function packLookup(lookup: Map<number, readonly [number, number, number]>) {
    let keys = new Uint32Array(lookup.size);
    let values = new Uint32Array(lookup.size);
    let i = 0;
    for (const [key, value] of lookup) {
        if (!Number.isInteger(key) || key < 0 || key > 0xffffff) continue;
        keys[i] = key;
        values[i] = packRgb(value[0], value[1], value[2]);
        i++;
    }
    if (i < keys.length) {
        keys = keys.slice(0, i);
        values = values.slice(0, i);
    }
    return { keys, values };
}

/**
 * The kernels for one quantize Apply, or undefined to run it in JavaScript. A kernel that fails
 * during the Apply calls `retire` with the reason, since a trapped instance may be left
 * half-updated; `load` then reports no kernels for the rest of the session. `warn` gets the reason
 * whenever WebAssembly was asked for but JavaScript runs.
 */
export async function colorPassesForApply(
    load: () => Promise<ColorPassWasm | null>,
    retire: (reason: string) => void,
    warn: (reason: string) => void
): Promise<WasmColorPasses | undefined> {
    try {
        const kernels = await load();
        if (kernels) {
            return new WasmColorPasses(kernels, (reason) => {
                retire(reason);
                warn(reason);
            });
        }
        warn('this build has no WebAssembly kernels');
    } catch (error) {
        warn(message(error));
    }
    return undefined;
}
