/**
 * Web Worker for next-best-color suggestions.
 *
 * The scoring loop can get expensive with large image palettes and filament
 * inventories, so keep it off the UI thread.
 */

import { nextBestColor, type NextBestColorResult } from '../lib/nextBestColor';
import type { Filament } from '../types';
import type { AppearanceEffectiveOpticsModelV1 } from '../types/appearance';
import { workerErrorFields } from '../lib/messageError.ts';
import type { MessageCode } from '../types';

export interface NextBestColorWorkerRequest {
    id: number;
    filaments: Filament[];
    imageSwatches: Array<{ hex: string; count?: number }>;
    /** The fitted optics of the Auto-paint result the suggestion extends. */
    effectiveOptics?: AppearanceEffectiveOpticsModelV1;
}

export interface NextBestColorWorkerResponse {
    id: number;
    result?: NextBestColorResult;
    error?: string;
    /** The catalog code of `error`, when it has one. */
    errorCode?: MessageCode;
}

self.onmessage = (e: MessageEvent<NextBestColorWorkerRequest>) => {
    const req = e.data;

    try {
        const result = nextBestColor(req.filaments, req.imageSwatches, req.effectiveOptics);
        const response: NextBestColorWorkerResponse = { id: req.id, result };
        self.postMessage(response);
    } catch (err) {
        const response: NextBestColorWorkerResponse = {
            id: req.id,
            ...workerErrorFields(err),
        };
        self.postMessage(response);
    }
};
