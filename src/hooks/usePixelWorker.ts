import { useCallback, useEffect, useRef } from 'react';

export interface PixelJob<Request, Response, Result> {
    createWorker: () => Worker;
    workerLabel: string;
    buildRequest: (id: number, buffer: ArrayBuffer) => Request;
    /** Return undefined for progress, return the result on completion, or throw on failure. */
    onMessage: (response: Response) => Result | undefined;
}

let nextWorkerJobId = 1;

/**
 * Runs one pixel job in a fresh worker. `cancel` stops it and resolves the promise with null.
 * The pixel buffer is transferred.
 */
export function startPixelJob<Request, Response extends { id: number }, Result>(
    pixels: Uint8ClampedArray,
    job: PixelJob<Request, Response, Result>
): { done: Promise<Result | null>; cancel: () => void } {
    const id = nextWorkerJobId++;
    let cancel = () => {};
    const done = new Promise<Result | null>((resolve, reject) => {
        const worker = job.createWorker();
        let settled = false;
        const stop = () => {
            settled = true;
            worker.terminate();
        };
        cancel = () => {
            if (settled) return;
            stop();
            resolve(null);
        };
        const fail = (error: unknown) => {
            if (settled) return;
            stop();
            reject(error);
        };
        worker.onmessage = ({ data }: MessageEvent<Response>) => {
            if (data.id !== id || settled) return;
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
    return { done, cancel };
}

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
            const run = startPixelJob(pixels, job);
            cancelCurrent.current = run.cancel;
            const release = () => {
                if (cancelCurrent.current === run.cancel) cancelCurrent.current = null;
            };
            run.done.then(release, release);
            return run.done;
        },
        [cancel]
    );

    return { runJob, cancel };
}
