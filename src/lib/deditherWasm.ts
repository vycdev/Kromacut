/**
 * Dedithering with the Rust kernel compiled to WebAssembly (wasm/kromacut-wasm). Its output must
 * match `src/lib/dedither.ts` byte for byte; that JavaScript kernel stays the reference and the
 * fallback.
 */

import type { DeditherRun, DeditherSettings } from './dedither.ts';

/** The parts of the wasm-bindgen `Dedither` class this module uses. */
export interface WasmDedither {
    readonly totalRows: number;
    readonly processedRows: number;
    readonly pass: number;
    readonly row: number;
    pixelsPtr(): number;
    step(maxRows: number): boolean;
    free(): void;
}

/** An initialized kernel module: its memory and the `Dedither` class. */
export interface DeditherWasm {
    memory: WebAssembly.Memory;
    Dedither: new (width: number, height: number, weight: number, passes: number) => WasmDedither;
}

const MAX_U32 = 0xffff_ffff;

/**
 * Like `createDeditherRun`, but the rows are processed in WebAssembly memory. The pixels are
 * copied in once here and copied back into `pixels` when the last step finishes; until then
 * `pixels` is untouched, so a failed run can be redone in JavaScript from the same input.
 */
export function createWasmDeditherRun(
    wasm: DeditherWasm,
    pixels: Uint8ClampedArray,
    width: number,
    height: number,
    settings: DeditherSettings
): DeditherRun {
    if (
        !Number.isInteger(width) ||
        !Number.isInteger(height) ||
        width < 0 ||
        height < 0 ||
        width > MAX_U32 ||
        height > MAX_U32 ||
        pixels.length !== width * height * 4
    ) {
        throw new RangeError(`Dedither expects ${width}x${height} RGBA pixels`);
    }
    const passes = Math.min(MAX_U32, Math.max(0, Math.floor(settings.passes)));
    const run = new wasm.Dedither(width, height, settings.weight, passes);
    try {
        new Uint8Array(wasm.memory.buffer, run.pixelsPtr(), pixels.length).set(pixels);
    } catch (error) {
        run.free();
        throw error;
    }
    const totalRows = run.totalRows;
    let finished: { pass: number; row: number; processedRows: number } | null = null;

    return {
        totalRows,
        get processedRows() {
            return finished ? finished.processedRows : run.processedRows;
        },
        get pass() {
            return finished ? finished.pass : run.pass;
        },
        get row() {
            return finished ? finished.row : run.row;
        },
        step(maxRows: number) {
            if (finished) return true;
            const done = run.step(Math.min(MAX_U32, Math.max(1, Math.floor(maxRows))));
            if (done) {
                finished = { pass: run.pass, row: run.row, processedRows: run.processedRows };
                pixels.set(new Uint8Array(wasm.memory.buffer, run.pixelsPtr(), pixels.length));
                run.free();
            }
            return done;
        },
    };
}
