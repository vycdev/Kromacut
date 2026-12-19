/**
 * Web Worker for per-region stack planning.
 *
 * Offloads `planRegionStacks` so large palettes don't block the UI while
 * every target color searches its own stack.
 */

import { planRegionStacks, type RegionStackPlanOptions } from '../lib/regionStacks';
import type { RegionStackPlan } from '../types';
import { workerErrorFields } from '../lib/messageError.ts';
import type { MessageCode } from '../types';

export interface RegionStacksWorkerRequest extends RegionStackPlanOptions {
    id: number;
}

export interface RegionStacksWorkerResponse {
    id: number;
    result?: RegionStackPlan | null;
    error?: string;
    /** The catalog code of `error`, when it has one. */
    errorCode?: MessageCode;
}

self.onmessage = (e: MessageEvent<RegionStacksWorkerRequest>) => {
    const { id, ...options } = e.data;
    try {
        const response: RegionStacksWorkerResponse = { id, result: planRegionStacks(options) };
        self.postMessage(response);
    } catch (err) {
        const response: RegionStacksWorkerResponse = {
            id,
            ...workerErrorFields(err),
        };
        self.postMessage(response);
    }
};
