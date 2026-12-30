/**
 * Runs Image colors cleanup jobs in a Web Worker.
 *
 * `run()` transfers the pixel buffer to a fresh worker and resolves with the job's result, or
 * null if it was cancelled. Calling it again or `cancel()` stops the run in flight. With
 * WebAssembly on, large images try the WebAssembly kernel first.
 */

import { useCallback } from 'react';
import type { ColorCleanupJobRequest, ColorCleanupJobResponse } from '../lib/colorCleanupJob';
import { getWasmEnabled } from '../lib/experimentalFeatures';
import { noteWasmMiss, wasmExpected } from '../lib/wasmKernels';
import { runPixelJob, type PixelJob } from '../lib/workerClient';
import { useWorkerJob } from './useWorkerJob';

type ResultOf<K extends ColorCleanupJobRequest['kind']> = Extract<
    ColorCleanupJobResponse,
    { type: K }
>;
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
export type ColorCleanupJobInput = DistributiveOmit<
    ColorCleanupJobRequest,
    'id' | 'pixels' | 'backend'
>;

/** The worker refused an image with more colors than Clean edges and Merge small colors allow. */
export class TooManyColorsError extends Error {}

let warnedFallback = false;

/** The worker job for one cleanup action; also used to replay project history. */
export function colorCleanupJob<J extends ColorCleanupJobInput>(
    job: J,
    onProgress?: (fraction: number) => void
): PixelJob<ColorCleanupJobRequest, ColorCleanupJobResponse, ResultOf<J['kind']>> {
    return {
        createWorker: () =>
            new Worker(new URL('../workers/colorCleanup.worker.ts', import.meta.url), {
                type: 'module',
            }),
        workerLabel: 'Color cleanup worker',
        onMessage: (response) => {
            if (response.type === 'progress') {
                onProgress?.(response.fraction);
                return;
            }
            if (response.type === 'error') {
                if (response.tooManyColors) throw new TooManyColorsError(response.error);
                throw new Error(response.error);
            }
            if (response.fallbackReason) noteWasmMiss();
            if (response.fallbackReason && !warnedFallback) {
                warnedFallback = true;
                console.warn(
                    `Color cleanup used JavaScript instead of WebAssembly: ${response.fallbackReason}`
                );
            }
            return response as ResultOf<J['kind']>;
        },
        buildRequest: (id, buffer) =>
            ({
                ...job,
                id,
                pixels: buffer,
                backend: getWasmEnabled() && wasmExpected() ? 'wasm' : 'js',
            }) as ColorCleanupJobRequest,
    };
}

export function useColorCleanupWorker() {
    const { run: runJob, cancel } = useWorkerJob();

    const run = useCallback(
        <J extends ColorCleanupJobInput>(
            job: J,
            pixels: Uint8ClampedArray,
            onProgress?: (fraction: number) => void
        ): Promise<ResultOf<J['kind']> | null> =>
            runJob((signal) => runPixelJob(pixels, colorCleanupJob(job, onProgress), signal)),
        [runJob]
    );

    return { run, cancel };
}
