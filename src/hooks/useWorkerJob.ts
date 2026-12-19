import { useCallback, useEffect, useRef, useState } from 'react';
import { errorFromWorker, errorMessage, type WorkerErrorFields } from '../lib/messageError.ts';
import { runWorkerRequest, type WorkerName, type WorkerPort } from '../lib/workerClient';
import type { RuntimeMessage } from '../types';

/**
 * Runs one worker job at a time. Starting another job, calling `cancel()`, or (unless
 * `cancelOnUnmount` is false) unmounting aborts the job in flight, whose promise then resolves
 * with null. A job that fails rejects.
 *
 * `start` gets the job's abort signal; pass it to `createWorkerClient` requests or `runPixelJob`.
 */
export function useWorkerJob(cancelOnUnmount = true) {
    const current = useRef<AbortController | null>(null);

    const cancel = useCallback(() => {
        const controller = current.current;
        current.current = null;
        controller?.abort();
    }, []);

    useEffect(() => (cancelOnUnmount ? cancel : undefined), [cancel, cancelOnUnmount]);

    const run = useCallback(
        <Result>(start: (signal: AbortSignal) => Promise<Result>): Promise<Result | null> => {
            cancel();
            const controller = new AbortController();
            current.current = controller;
            const release = () => {
                if (current.current === controller) current.current = null;
            };
            let job: Promise<Result>;
            try {
                job = start(controller.signal);
            } catch (error) {
                job = Promise.reject(error);
            }
            return job.then(
                (result) => {
                    release();
                    return result;
                },
                (error: unknown) => {
                    release();
                    if (controller.signal.aborted) return null;
                    throw error;
                }
            );
        },
        [cancel]
    );

    return { run, cancel };
}

/**
 * A worker that answers one structured-cloned request with `{ id, result }` or `{ id, error }`
 * (with `errorCode` when the error has a catalog code), run one at a time with `isComputing`
 * and `error` state. Starting a new run, calling `cancel()`,
 * or unmounting terminates the worker in flight and resolves its promise with null; a failure
 * also resolves null and sets `error`.
 */
export function useWorkerTask<
    Request,
    Response extends { id: number; result?: Result | null } & Partial<WorkerErrorFields>,
    Result,
>(createWorker: () => WorkerPort, workerLabel: WorkerName) {
    const [isComputing, setIsComputing] = useState(false);
    const [error, setError] = useState<RuntimeMessage | undefined>(undefined);
    const { run: runJob, cancel: cancelJob } = useWorkerJob();
    const generation = useRef(0);

    const cancel = useCallback(() => {
        generation.current += 1;
        cancelJob();
        setIsComputing(false);
    }, [cancelJob]);

    const clearError = useCallback(() => setError(undefined), []);

    const run = useCallback(
        (buildRequest: (id: number) => Request): Promise<Result | null> => {
            const runGeneration = ++generation.current;
            setError(undefined);
            setIsComputing(true);
            const isCurrent = () => generation.current === runGeneration;
            return runJob((signal) =>
                runWorkerRequest<Request, Response, Result | null>(
                    createWorker,
                    workerLabel,
                    buildRequest,
                    {
                        signal,
                        handle: (response) => {
                            if (response.error) {
                                throw errorFromWorker({
                                    error: response.error,
                                    errorCode: response.errorCode,
                                });
                            }
                            return response.result ?? null;
                        },
                    }
                )
            ).then(
                (result) => {
                    if (isCurrent()) setIsComputing(false);
                    return result;
                },
                (failure: unknown) => {
                    if (isCurrent()) {
                        setIsComputing(false);
                        setError(errorMessage(failure));
                    }
                    return null;
                }
            );
        },
        [createWorker, runJob, workerLabel]
    );

    return { isComputing, error, run, cancel, clearError };
}
