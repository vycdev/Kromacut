/**
 * One dedither job, as the worker runs it: pick the kernel, process row chunks, report progress,
 * and hand back the result. A WebAssembly kernel that fails to load or run is replaced by the
 * JavaScript one, so the job still succeeds.
 */

import { createDeditherRun, deditherChunkRows, type DeditherSettings } from './dedither.ts';
import { createWasmDeditherRun, type DeditherWasm } from './deditherWasm.ts';
import { WASM_MIN_PIXELS } from './experimentalFeatures.ts';

export type DeditherBackend = 'js' | 'wasm';

export interface DeditherJobRequest {
    id: number;
    width: number;
    height: number;
    /** RGBA bytes, transferred. */
    pixels: ArrayBuffer;
    settings: DeditherSettings;
    /** The kernel to try first; 'js' and small images never load WebAssembly. */
    backend: DeditherBackend;
}

export type DeditherJobResponse =
    | { id: number; type: 'progress'; pass: number; row: number; processedRows: number }
    | {
          id: number;
          type: 'result';
          pixels: ArrayBuffer;
          backend: DeditherBackend;
          /** Why WebAssembly was requested but JavaScript ran. */
          fallbackReason?: string;
      }
    | { id: number; type: 'error'; error: string };

/** Resolves the kernel module, or null when this build has none. */
export type DeditherWasmLoader = () => Promise<DeditherWasm | null>;

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

export async function runDeditherJob(
    request: DeditherJobRequest,
    post: (response: DeditherJobResponse, transfer?: Transferable[]) => void,
    loadWasm: DeditherWasmLoader
): Promise<void> {
    const { id, width, height, pixels, settings } = request;
    try {
        const data = new Uint8ClampedArray(pixels);
        const chunkRows = deditherChunkRows(width);
        // A JavaScript retry restarts the rows; only report progress past what was shown.
        let reported = 0;
        const drive = (run: ReturnType<typeof createDeditherRun>) => {
            while (!run.step(chunkRows)) {
                if (run.processedRows <= reported) continue;
                reported = run.processedRows;
                post({
                    id,
                    type: 'progress',
                    pass: run.pass,
                    row: run.row,
                    processedRows: run.processedRows,
                });
            }
        };

        let backend: DeditherBackend = 'js';
        let fallbackReason: string | undefined;
        if (request.backend === 'wasm' && width * height >= WASM_MIN_PIXELS) {
            try {
                const wasm = await loadWasm();
                if (!wasm) throw new Error('this build has no WebAssembly kernels');
                drive(createWasmDeditherRun(wasm, data, width, height, settings));
                backend = 'wasm';
            } catch (error) {
                // `data` is only written when the WebAssembly run finishes, so it is still the input.
                fallbackReason = message(error);
            }
        }
        if (backend === 'js') drive(createDeditherRun(data, width, height, settings));

        post({ id, type: 'result', pixels, backend, fallbackReason }, [pixels]);
    } catch (error) {
        post({ id, type: 'error', error: message(error) });
    }
}
