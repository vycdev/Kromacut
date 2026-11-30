/**
 * The full-image color passes of the quantize steps (counting colors, and replacing them through a
 * lookup) with the Rust kernels compiled to WebAssembly (wasm/kromacut-wasm/src/color_passes.rs).
 * The JavaScript passes in `algorithms.ts` stay the reference and the fallback; the output must
 * match them byte for byte.
 */

/** The parts of the wasm-bindgen `ColorHistogram` class this module uses. */
export interface WasmColorHistogram {
    chunkPtr(): number;
    add(pixels: number): void;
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

/** An initialized kernel module: its memory and the color pass classes. */
export interface ColorPassWasm {
    memory: WebAssembly.Memory;
    ColorHistogram: new (maxPixels: number) => WasmColorHistogram;
    ColorLookup: new (keys: Uint32Array, values: Uint32Array, maxPixels: number) => WasmColorLookup;
}

/**
 * Pixels copied into WebAssembly memory per call. Memory stays small whatever the image size, and
 * the caller can yield between chunks.
 */
export const COLOR_PASS_CHUNK_PIXELS = 1 << 18;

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
 * with their pixel counts. Reads `rgba` only.
 */
export async function wasmColorHistogram(
    wasm: ColorPassWasm,
    rgba: Uint8ClampedArray,
    tick?: PassTick
): Promise<{ keys: Uint32Array; counts: Uint32Array }> {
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
            try {
                new Uint8Array(wasm.memory.buffer, histogram.chunkPtr(), pixels * 4).set(
                    bytes.subarray(start * 4, (start + pixels) * 4)
                );
                histogram.add(pixels);
            } catch (error) {
                throw new WasmPassError(0, error);
            }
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
 * `donePixels` on are still the input and JavaScript can finish them.
 */
export async function wasmApplyLookup(
    wasm: ColorPassWasm,
    rgba: Uint8ClampedArray,
    keys: Uint32Array,
    values: Uint32Array,
    mode: LookupMode,
    tick?: PassTick
): Promise<void> {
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
 * Packs a `Map` lookup (color key → RGB) into the arrays `wasmApplyLookup` takes. Channels are
 * converted as a `Uint8ClampedArray` store would convert them, so the kernel writes the same bytes.
 */
export function packLookup(lookup: Map<number, readonly [number, number, number]>) {
    const keys = new Uint32Array(lookup.size);
    const values = new Uint32Array(lookup.size);
    const rgb = new Uint8ClampedArray(3);
    let i = 0;
    for (const [key, value] of lookup) {
        rgb[0] = value[0];
        rgb[1] = value[1];
        rgb[2] = value[2];
        keys[i] = key;
        values[i] = (rgb[0] << 16) | (rgb[1] << 8) | rgb[2];
        i++;
    }
    return { keys, values };
}
