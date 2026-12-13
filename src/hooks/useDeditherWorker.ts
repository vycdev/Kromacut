/**
 * Hook that dedithers pixels in a Web Worker.
 *
 * `run()` transfers the pixel buffer to a fresh worker and resolves with the result, or null if
 * it was cancelled. Calling it again or `cancel()` stops the run in flight. Unmounting does not:
 * switching to 3D unmounts the panel, and a dedither started in 2D still finishes and commits.
 * With experimental WebAssembly on, the worker tries the WebAssembly kernel first and falls back to
 * JavaScript, which gives the same pixels, if it cannot load or run.
 */

import { useCallback } from 'react';
import type { DeditherSettings } from '../lib/dedither';
import type { DeditherJobRequest, DeditherJobResponse } from '../lib/deditherJob';
import { getWasmEnabled } from '../lib/experimentalFeatures';
import { usePixelWorker } from './usePixelWorker';

export interface DeditherProgress {
    pass: number;
    row: number;
    processedRows: number;
}

export interface UseDeditherWorkerResult {
    /** Rejects if the worker fails; the input buffer is transferred either way. */
    run: (
        pixels: Uint8ClampedArray,
        width: number,
        height: number,
        settings: DeditherSettings,
        onProgress?: (progress: DeditherProgress) => void
    ) => Promise<Uint8ClampedArray<ArrayBuffer> | null>;
    cancel: () => void;
}

let warnedFallback = false;

export function useDeditherWorker(): UseDeditherWorkerResult {
    const { runJob, cancel } = usePixelWorker(false);

    const run = useCallback<UseDeditherWorkerResult['run']>(
        (pixels, width, height, settings, onProgress) =>
            runJob<DeditherJobRequest, DeditherJobResponse, Uint8ClampedArray<ArrayBuffer>>(
                pixels,
                {
                    createWorker: () =>
                        new Worker(new URL('../workers/dedither.worker.ts', import.meta.url), {
                            type: 'module',
                        }),
                    workerLabel: 'Dedither worker',
                    onMessage: (response) => {
                        if (response.type === 'progress') {
                            onProgress?.(response);
                            return;
                        }
                        if (response.type === 'error') throw new Error(response.error);
                        if (response.fallbackReason && !warnedFallback) {
                            warnedFallback = true;
                            console.warn(
                                `Dedither used JavaScript instead of WebAssembly: ${response.fallbackReason}`
                            );
                        }
                        return new Uint8ClampedArray(response.pixels);
                    },
                    buildRequest: (id, buffer) => ({
                        id,
                        width,
                        height,
                        pixels: buffer,
                        settings,
                        backend: getWasmEnabled() ? 'wasm' : 'js',
                    }),
                }
            ),
        [runJob]
    );

    return { run, cancel };
}
