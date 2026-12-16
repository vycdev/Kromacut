import { useCallback, useRef } from 'react';
import { messageCode } from '../lib/messageCode.ts';
import { errorFromWorker } from '../lib/messageError.ts';
import { runWorkerRequest } from '../lib/workerClient';
import type {
    StackMatrixWorkerCompleteResponse,
    StackMatrixWorkerJob,
    StackMatrixWorkerRequest,
    StackMatrixWorkerResponse,
} from '../workers/stackMatrix.worker';

type Phase = Extract<StackMatrixWorkerResponse, { type: 'phase' }>['phase'];

const createStackMatrixWorker = () =>
    new Worker(new URL('../workers/stackMatrix.worker.ts', import.meta.url), { type: 'module' });
const STACK_MATRIX_WORKER = {
    label: 'Stack Matrix worker',
    failedCode: messageCode('calibration:runtime.workerFailed'),
    unreadableCode: messageCode('calibration:runtime.workerUnreadable'),
};

/**
 * Builds or exports a Stack Matrix in a fresh worker, one job at a time. `run` resolves with the
 * finished record and 3MF; `cancel(message)` (or starting another job) terminates the worker and
 * rejects the job in flight with `Error(message)`. `onPhase` reports the worker's phases; pass a stable callback.
 */
export function useStackMatrixWorker(onPhase: (phase: Phase) => void) {
    const current = useRef<AbortController | null>(null);

    const cancel = useCallback((message: string) => {
        const controller = current.current;
        if (!controller) return;
        current.current = null;
        controller.abort(new Error(message));
    }, []);

    const run = useCallback(
        (job: StackMatrixWorkerJob): Promise<StackMatrixWorkerCompleteResponse> => {
            cancel('Stack Matrix generation was replaced');
            const controller = new AbortController();
            current.current = controller;
            const release = () => {
                if (current.current === controller) current.current = null;
            };
            const done = runWorkerRequest<
                StackMatrixWorkerRequest,
                StackMatrixWorkerResponse,
                StackMatrixWorkerCompleteResponse
            >(
                createStackMatrixWorker,
                STACK_MATRIX_WORKER,
                (id) => ({ id, ...job }) as StackMatrixWorkerRequest,
                {
                    signal: controller.signal,
                    handle: (response) => {
                        if (response.type === 'phase') {
                            onPhase(response.phase);
                            return;
                        }
                        if (response.type === 'error') throw errorFromWorker(response);
                        return response;
                    },
                }
            );
            done.then(release, release);
            return done;
        },
        [cancel, onPhase]
    );

    return { run, cancel };
}
