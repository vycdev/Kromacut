/**
 * Hook that dedithers pixels in a Web Worker.
 *
 * `run()` transfers the pixel buffer to a fresh worker and resolves with the result, or null if
 * it was cancelled. Calling it again or `cancel()` stops the run in flight. Unmounting does not:
 * switching to 3D unmounts the panel, and a dedither started in 2D still finishes and commits.
 */

import { useCallback, useRef } from 'react';
import type { DeditherSettings } from '../lib/dedither';
import type { DeditherWorkerRequest, DeditherWorkerResponse } from '../workers/dedither.worker';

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

let nextId = 1;

export function useDeditherWorker(): UseDeditherWorkerResult {
    const workerRef = useRef<Worker | null>(null);
    const pendingResolveRef = useRef<
        ((result: Uint8ClampedArray<ArrayBuffer> | null) => void) | null
    >(null);

    const cancel = useCallback(() => {
        workerRef.current?.terminate();
        workerRef.current = null;
        pendingResolveRef.current?.(null);
        pendingResolveRef.current = null;
    }, []);

    const run = useCallback<UseDeditherWorkerResult['run']>(
        (pixels, width, height, settings, onProgress) => {
            cancel();
            const id = nextId++;

            return new Promise((resolve, reject) => {
                const finish = () => {
                    pendingResolveRef.current = null;
                    workerRef.current?.terminate();
                    workerRef.current = null;
                };
                const fail = (message: string) => {
                    if (pendingResolveRef.current !== resolve) return;
                    finish();
                    reject(new Error(message));
                };
                pendingResolveRef.current = resolve;
                let worker: Worker;
                try {
                    worker = new Worker(new URL('../workers/dedither.worker.ts', import.meta.url), {
                        type: 'module',
                    });
                    workerRef.current = worker;
                } catch (err) {
                    fail(err instanceof Error ? err.message : String(err));
                    return;
                }

                worker.onmessage = (e: MessageEvent<DeditherWorkerResponse>) => {
                    const response = e.data;
                    if (response.id !== id || pendingResolveRef.current !== resolve) return;
                    if (response.type === 'progress') {
                        onProgress?.(response);
                    } else if (response.type === 'error') {
                        fail(response.error);
                    } else {
                        finish();
                        resolve(new Uint8ClampedArray(response.pixels));
                    }
                };
                worker.onerror = (err) => {
                    err.preventDefault();
                    fail(err.message || 'Dedither worker failed');
                };
                worker.onmessageerror = () => fail('Dedither worker returned an unreadable result');

                // Transfer a buffer that holds exactly these pixels.
                const owned =
                    pixels.byteOffset === 0 && pixels.byteLength === pixels.buffer.byteLength
                        ? pixels
                        : pixels.slice();
                const buffer = owned.buffer as ArrayBuffer;
                const request: DeditherWorkerRequest = {
                    id,
                    width,
                    height,
                    pixels: buffer,
                    settings,
                };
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
