/**
 * Runs shape-edge jobs (Border, Round edges) in a Web Worker.
 *
 * `run()` transfers the pixel buffer to a fresh worker and resolves with the job's result, or
 * null if it was cancelled. Calling it again or `cancel()` stops the run in flight.
 */

import { useCallback, useEffect, useRef } from 'react';
import type { ShapeEdgesJobRequest, ShapeEdgesJobResponse } from '../lib/shapeEdgesJob';

type ResultOf<K extends ShapeEdgesJobRequest['kind']> = Extract<ShapeEdgesJobResponse, { type: K }>;
export type ShapeEdgesJobInput = Omit<ShapeEdgesJobRequest, 'id' | 'pixels'>;

let nextId = 1;

export function useShapeEdgesWorker() {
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
        <J extends ShapeEdgesJobInput>(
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
                const fail = (message: string) => {
                    if (pendingResolveRef.current !== settle) return;
                    finish();
                    reject(new Error(message));
                };
                pendingResolveRef.current = settle;
                let worker: Worker;
                try {
                    worker = new Worker(
                        new URL('../workers/shapeEdges.worker.ts', import.meta.url),
                        { type: 'module' }
                    );
                    workerRef.current = worker;
                } catch (err) {
                    fail(err instanceof Error ? err.message : String(err));
                    return;
                }
                worker.onmessage = (e: MessageEvent<ShapeEdgesJobResponse>) => {
                    const response = e.data;
                    if (response.id !== id || pendingResolveRef.current !== settle) return;
                    if (response.type === 'progress') {
                        onProgress?.(response.fraction);
                    } else if (response.type === 'error') {
                        fail(response.error);
                    } else {
                        finish();
                        settle(response as ResultOf<J['kind']>);
                    }
                };
                worker.onerror = (err) => {
                    err.preventDefault();
                    fail(err.message || 'Shape edges worker failed');
                };
                worker.onmessageerror = () =>
                    fail('Shape edges worker returned an unreadable result');
                const owned =
                    pixels.byteOffset === 0 && pixels.byteLength === pixels.buffer.byteLength
                        ? pixels
                        : pixels.slice();
                const buffer = owned.buffer as ArrayBuffer;
                const request = { ...job, id, pixels: buffer } as ShapeEdgesJobRequest;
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
