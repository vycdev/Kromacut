/**
 * Hook that plans per-region stacks in a Web Worker.
 *
 * Planning runs when the user clicks "Build 3D Model" (call `run()`). Calling
 * it again, or unmounting, cancels the run in flight.
 */

import { useCallback } from 'react';
import type { RegionStackPlan, RuntimeMessage } from '../types';
import type { RegionStackPlanOptions } from '../lib/regionStacks';
import type {
    RegionStacksWorkerRequest,
    RegionStacksWorkerResponse,
} from '../workers/regionStacks.worker';
import { useWorkerTask } from './useWorkerJob';

export interface UseRegionStacksWorkerResult {
    isComputing: boolean;
    error?: RuntimeMessage;
    run: (options: RegionStackPlanOptions) => Promise<RegionStackPlan | null>;
    /** Stop planning in flight; its pending run resolves null. */
    cancel: () => void;
}

const createRegionStacksWorker = () =>
    new Worker(new URL('../workers/regionStacks.worker.ts', import.meta.url), { type: 'module' });

export function useRegionStacksWorker(): UseRegionStacksWorkerResult {
    const {
        isComputing,
        error,
        run: runWorker,
        cancel,
    } = useWorkerTask<RegionStacksWorkerRequest, RegionStacksWorkerResponse, RegionStackPlan>(
        createRegionStacksWorker,
        'Region stack worker'
    );

    const run = useCallback(
        (options: RegionStackPlanOptions): Promise<RegionStackPlan | null> =>
            runWorker((id) => ({ id, ...options })),
        [runWorker]
    );

    return { isComputing, error, run, cancel };
}
