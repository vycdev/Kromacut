import { useCallback, useEffect, useRef, useState } from 'react';

let nextWorkerJobId = 1;

/**
 * Run one structured-cloned worker request at a time with `isComputing` and `error` state.
 * Starting a new run, calling `cancel()`, or unmounting terminates the in-flight worker and
 * resolves its pending promise with `null`.
 */
export function useOneShotWorker<
    Request,
    Response extends { id: number; error?: string; result?: Result | null },
    Result,
>(createWorker: () => Worker, workerLabel: string) {
    const [isComputing, setIsComputing] = useState(false);
    const [error, setError] = useState<string | undefined>(undefined);
    const workerRef = useRef<Worker | null>(null);
    const pendingResolveRef = useRef<((result: Result | null) => void) | null>(null);

    const cancelWorker = useCallback(() => {
        workerRef.current?.terminate();
        workerRef.current = null;
        pendingResolveRef.current?.(null);
        pendingResolveRef.current = null;
    }, []);

    const cancel = useCallback(() => {
        cancelWorker();
        setIsComputing(false);
    }, [cancelWorker]);

    const clearError = useCallback(() => setError(undefined), []);

    useEffect(() => cancelWorker, [cancelWorker]);

    const run = useCallback(
        (buildRequest: (id: number) => Request): Promise<Result | null> => {
            cancelWorker();
            setError(undefined);
            setIsComputing(true);
            const id = nextWorkerJobId++;

            return new Promise((resolve) => {
                const finish = (nextResult: Result | null, nextError?: string) => {
                    if (pendingResolveRef.current !== resolve) return;
                    pendingResolveRef.current = null;
                    cancelWorker();
                    setIsComputing(false);
                    if (nextError !== undefined) setError(nextError);
                    resolve(nextResult);
                };
                pendingResolveRef.current = resolve;

                let worker: Worker;
                try {
                    worker = createWorker();
                    workerRef.current = worker;
                } catch (err) {
                    finish(null, err instanceof Error ? err.message : String(err));
                    return;
                }

                worker.onmessage = (e: MessageEvent<Response>) => {
                    if (e.data.id !== id) return;
                    if (e.data.error) finish(null, e.data.error);
                    else finish(e.data.result ?? null);
                };
                worker.onerror = (err) => finish(null, err.message || `${workerLabel} failed`);
                worker.onmessageerror = () =>
                    finish(null, `${workerLabel} returned an unreadable result`);

                try {
                    worker.postMessage(buildRequest(id));
                } catch (err) {
                    finish(null, err instanceof Error ? err.message : String(err));
                }
            });
        },
        [cancelWorker, createWorker, workerLabel]
    );

    return { isComputing, error, run, cancel, clearError };
}
