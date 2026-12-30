/**
 * Hook that dedithers pixels in a Web Worker.
 *
 * `run()` transfers the pixel buffer to a fresh worker and resolves with the result, or null if
 * it was cancelled. Calling it again or `cancel()` stops the run in flight. Unmounting does not:
 * switching to 3D unmounts the panel, and a dedither started in 2D still finishes and commits.
 * With WebAssembly on, the worker tries the WebAssembly kernel first on large images and falls back
 * to JavaScript, which gives the same pixels, if it cannot load or run.
 */

import { useCallback } from 'react';
import type { DeditherSettings } from '../lib/dedither';
import type { DeditherJobRequest, DeditherJobResponse } from '../lib/deditherJob';
import { getWasmEnabled } from '../lib/experimentalFeatures';
import { noteWasmMiss, wasmExpected } from '../lib/wasmKernels';
import { runPixelJob, type PixelJob } from '../lib/workerClient';
import { useWorkerJob } from './useWorkerJob';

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

/** The worker job for one dedither; also used to replay project history. */
export function deditherJob(
    width: number,
    height: number,
    settings: DeditherSettings,
    onProgress?: (progress: DeditherProgress) => void
): PixelJob<DeditherJobRequest, DeditherJobResponse, Uint8ClampedArray<ArrayBuffer>> {
    return {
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
            if (response.fallbackReason) noteWasmMiss();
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
            backend: getWasmEnabled() && wasmExpected() ? 'wasm' : 'js',
        }),
    };
}

export function useDeditherWorker(): UseDeditherWorkerResult {
    const { run: runJob, cancel } = useWorkerJob(false);

    const run = useCallback<UseDeditherWorkerResult['run']>(
        (pixels, width, height, settings, onProgress) =>
            runJob((signal) =>
                runPixelJob(pixels, deditherJob(width, height, settings, onProgress), signal)
            ),
        [runJob]
    );

    return { run, cancel };
}
