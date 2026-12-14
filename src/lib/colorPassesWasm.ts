/**
 * The full-image color passes of the quantize steps (counting colors, and replacing them through a
 * lookup) and the K-means color choice, with the Rust kernels compiled to WebAssembly
 * (wasm/kromacut-wasm/src/color_passes.rs and kmeans.rs). The JavaScript in `algorithms.ts` stays
 * the reference and the fallback; the output must match it byte for byte.
 */

/** The parts of the wasm-bindgen `ColorHistogram` class this module uses. */
export interface WasmColorHistogram {
    chunkPtr(): number;
    add(pixels: number): boolean;
    keys(): Uint32Array;
    counts(): Uint32Array;
    free(): void;
}

/** The parts of the wasm-bindgen `ColorLookup` class this module uses. */
export interface WasmColorLookup {
    chunkPtr(): number;
    apply(pixels: number, includeTransparent: boolean, opaquePartial: boolean): void;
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
    ColorLookup: new (keys: Uint32Array, values: Uint32Array, maxPixels: number) => WasmColorLookup;
    KMeans: new (len: number, weight: number, seed: number) => WasmKMeans;
}

/** Pixels copied into WebAssembly memory per call; the caller can yield between chunks. */
export const COLOR_PASS_CHUNK_PIXELS = 1 << 18;

/**
 * The most colors a WebAssembly pass handles; must equal `MAX_COLORS` in the kernel. WebAssembly
 * memory never shrinks, so an image with more colors (an unquantized photo, or noise) is counted
 * and recolored in JavaScript instead, and the kernels' memory stays at a few tens of MB.
 */
export const COLOR_PASS_MAX_COLORS = 1 << 19;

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
 * with their pixel counts, or null when there are more than `COLOR_PASS_MAX_COLORS`. Reads `rgba`
 * only; it must hold whole RGBA pixels.
 */
export async function wasmColorHistogram(
    wasm: ColorPassWasm,
    rgba: Uint8ClampedArray,
    tick?: PassTick
): Promise<{ keys: Uint32Array; counts: Uint32Array } | null> {
    if (rgba.length % 4 !== 0) throw new RangeError('Expected whole RGBA pixels');
    const bytes = bytesOf(rgba);
    const total = bytes.length >> 2;
    let histogram: WasmColorHistogram | undefined;
    try {
        try {
            histogram = new wasm.ColorHistogram(Math.min(total, COLOR_PASS_CHUNK_PIXELS));
        } catch (error) {
            throw new WasmPassError(0, error);
        }
        for (let start = 0; start < total; start += COLOR_PASS_CHUNK_PIXELS) {
            const pixels = Math.min(COLOR_PASS_CHUNK_PIXELS, total - start);
            let counted: boolean;
            try {
                new Uint8Array(wasm.memory.buffer, histogram.chunkPtr(), pixels * 4).set(
                    bytes.subarray(start * 4, (start + pixels) * 4)
                );
                counted = histogram.add(pixels);
            } catch (error) {
                throw new WasmPassError(0, error);
            }
            if (!counted) return null;
            await tick?.((start + pixels) / total);
        }
        try {
            return { keys: histogram.keys(), counts: histogram.counts() };
        } catch (error) {
            throw new WasmPassError(0, error);
        }
    } finally {
        if (histogram) release(histogram);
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
 * `COLOR_PASS_MAX_COLORS` keys and whole RGBA pixels.
 */
export async function wasmApplyLookup(
    wasm: ColorPassWasm,
    rgba: Uint8ClampedArray,
    keys: Uint32Array,
    values: Uint32Array,
    mode: LookupMode,
    tick?: PassTick
): Promise<void> {
    if (rgba.length % 4 !== 0) throw new RangeError('Expected whole RGBA pixels');
    if (keys.length > COLOR_PASS_MAX_COLORS) throw new RangeError('Too many lookup colors');
    const bytes = bytesOf(rgba);
    const total = bytes.length >> 2;
    let done = 0;
    let lookup: WasmColorLookup | undefined;
    try {
        try {
            lookup = new wasm.ColorLookup(keys, values, Math.min(total, COLOR_PASS_CHUNK_PIXELS));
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

const channel = new Uint8ClampedArray(3);

/** Packs RGB as a `Uint8ClampedArray` store would convert each channel. */
export function packRgb(r: number, g: number, b: number): number {
    channel[0] = r;
    channel[1] = g;
    channel[2] = b;
    return (channel[0] << 16) | (channel[1] << 8) | channel[2];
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
