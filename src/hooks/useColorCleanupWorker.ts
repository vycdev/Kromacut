/**
 * Runs Image colors cleanup jobs in a Web Worker.
 *
 * `run()` transfers the pixel buffer to a fresh worker and resolves with the job's result, or
 * null if it was cancelled. Calling it again or `cancel()` stops the run in flight.
 */

import { useCallback } from 'react';
import type { ColorCleanupJobRequest, ColorCleanupJobResponse } from '../lib/colorCleanupJob';
import { usePixelWorker } from './usePixelWorker';

type ResultOf<K extends ColorCleanupJobRequest['kind']> = Extract<
    ColorCleanupJobResponse,
    { type: K }
>;
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
export type ColorCleanupJobInput = DistributiveOmit<ColorCleanupJobRequest, 'id' | 'pixels'>;

/** The worker refused an image with more colors than Clean edges and Merge small colors allow. */
export class TooManyColorsError extends Error {}

export function useColorCleanupWorker() {
    const { runJob, cancel } = usePixelWorker();

    const run = useCallback(
        <J extends ColorCleanupJobInput>(
            job: J,
            pixels: Uint8ClampedArray,
            onProgress?: (fraction: number) => void
        ): Promise<ResultOf<J['kind']> | null> =>
            runJob<ColorCleanupJobRequest, ColorCleanupJobResponse, ResultOf<J['kind']>>(pixels, {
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
                    return response as ResultOf<J['kind']>;
                },
                buildRequest: (id, buffer) =>
                    ({ ...job, id, pixels: buffer }) as ColorCleanupJobRequest,
            }),
        [runJob]
    );

    return { run, cancel };
}
