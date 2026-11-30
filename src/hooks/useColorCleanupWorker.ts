/**
 * Runs Image colors cleanup jobs in a Web Worker.
 *
 * `run()` transfers the pixel buffer to a fresh worker and resolves with the job's result, or
 * null if it was cancelled. Calling it again or `cancel()` stops the run in flight.
 */

import { useCallback, useEffect, useRef } from 'react';
import type { ColorCleanupJobRequest, ColorCleanupJobResponse } from '../lib/colorCleanupJob';

type ResultOf<K extends ColorCleanupJobRequest['kind']> = Extract<
    ColorCleanupJobResponse,
    { type: K }
>;
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
export type ColorCleanupJobInput = DistributiveOmit<ColorCleanupJobRequest, 'id' | 'pixels'>;

let nextId = 1;

/** The worker refused an image with more colors than Clean edges and Merge small colors allow. */
export class TooManyColorsError extends Error {}

export function useColorCleanupWorker() {
    const workerRef = useRef<Worker | null>(null);
    const pendingResolveRef = useRef<((result: null) => void) | null>(null);

    const cancel = useCallback(() => {
        workerRef.current?.terminate();
        workerRef.current = null;
        pendingResolveRef.current?.(null);
        pendingResolveRef.current = null;
    }, []);

    useEffect(() => cancel, [cancel]);

    const run = useCallback(
        <J extends ColorCleanupJobInput>(
            job: J,
            pixels: Uint8ClampedArray,
            onProgress?: (fraction: number) => void
        ): Promise<ResultOf<J['kind']> | null> => {
            cancel();
            const id = nextId++;
            return new Promise((resolve, reject) => {
                const settle = resolve as (result: ResultOf<J['kind']> | null) => void;
                const finish = () => {
                    pendingResolveRef.current = null;
                    workerRef.current?.terminate();
                    workerRef.current = null;
                };
                const fail = (message: string, tooManyColors = false) => {
                    if (pendingResolveRef.current !== settle) return;
                    finish();
                    reject(tooManyColors ? new TooManyColorsError(message) : new Error(message));
                };
                pendingResolveRef.current = settle;
                let worker: Worker;
                try {
                    worker = new Worker(
                        new URL('../workers/colorCleanup.worker.ts', import.meta.url),
                        { type: 'module' }
                    );
                    workerRef.current = worker;
                } catch (err) {
                    fail(err instanceof Error ? err.message : String(err));
                    return;
                }
                worker.onmessage = (e: MessageEvent<ColorCleanupJobResponse>) => {
                    const response = e.data;
                    if (response.id !== id || pendingResolveRef.current !== settle) return;
                    if (response.type === 'progress') {
                        onProgress?.(response.fraction);
                    } else if (response.type === 'error') {
                        fail(response.error, response.tooManyColors);
                    } else {
                        finish();
                        settle(response as ResultOf<J['kind']>);
                    }
                };
                worker.onerror = (err) => {
                    err.preventDefault();
                    fail(err.message || 'Color cleanup worker failed');
                };
                worker.onmessageerror = () =>
                    fail('Color cleanup worker returned an unreadable result');
                const owned =
                    pixels.byteOffset === 0 && pixels.byteLength === pixels.buffer.byteLength
                        ? pixels
                        : pixels.slice();
                const buffer = owned.buffer as ArrayBuffer;
                const request = { ...job, id, pixels: buffer } as ColorCleanupJobRequest;
                try {
                    worker.postMessage(request, [buffer]);
                } catch (err) {
                    fail(err instanceof Error ? err.message : String(err));
                }
            });
        },
        [cancel]
    );

    return { run, cancel };
}
