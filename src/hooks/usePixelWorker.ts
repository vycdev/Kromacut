import { useCallback, useEffect, useRef } from 'react';

interface PixelJob<Request, Response, Result> {
    createWorker: () => Worker;
    workerLabel: string;
    buildRequest: (id: number, buffer: ArrayBuffer) => Request;
    /** Return undefined for progress, return the result on completion, or throw on failure. */
    onMessage: (response: Response) => Result | undefined;
}

let nextWorkerJobId = 1;

/** Run one pixel job at a time. Cancelling or replacing a job resolves it with null. */
export function usePixelWorker(cancelOnUnmount = true) {
    const cancelCurrent = useRef<(() => void) | null>(null);
    const cancel = useCallback(() => cancelCurrent.current?.(), []);
    useEffect(() => (cancelOnUnmount ? cancel : undefined), [cancel, cancelOnUnmount]);

    const runJob = useCallback(
        <Request, Response extends { id: number }, Result>(
            pixels: Uint8ClampedArray,
            job: PixelJob<Request, Response, Result>
        ): Promise<Result | null> => {
            cancel();
            const id = nextWorkerJobId++;
            return new Promise((resolve, reject) => {
                const worker = job.createWorker();
                const stop = () => {
                    worker.terminate();
                    cancelCurrent.current = null;
                };
                const cancelJob = () => {
                    stop();
                    resolve(null);
                };
                cancelCurrent.current = cancelJob;

                const fail = (error: unknown) => {
                    if (cancelCurrent.current !== cancelJob) return;
                    stop();
                    reject(error);
                };
                worker.onmessage = ({ data }: MessageEvent<Response>) => {
                    if (data.id !== id || cancelCurrent.current !== cancelJob) return;
                    try {
                        const result = job.onMessage(data);
                        if (result === undefined) return;
                        stop();
                        resolve(result);
                    } catch (error) {
                        fail(error);
                    }
                };
                worker.onerror = (error) => {
                    error.preventDefault();
                    fail(new Error(error.message || job.workerLabel + ' failed'));
                };
                worker.onmessageerror = () =>
                    fail(new Error(job.workerLabel + ' returned an unreadable result'));

                try {
                    // Transfer just the view, copying only when it shares a larger buffer.
                    const buffer =
                        pixels.byteLength === pixels.buffer.byteLength &&
                        pixels.buffer instanceof ArrayBuffer
                            ? pixels.buffer
                            : pixels.slice().buffer;
                    worker.postMessage(job.buildRequest(id, buffer), [buffer]);
                } catch (error) {
                    fail(error);
                }
            });
        },
        [cancel]
    );

    return { runJob, cancel };
}
