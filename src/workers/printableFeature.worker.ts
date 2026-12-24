import {
    simulatePrintableFeatures,
    type PrintableFeatureSimulation,
} from '../lib/printableFeatures.ts';
import { restoreSoftEdgeColors } from '../lib/imageSwatches.ts';
import { workerErrorFields } from '../lib/messageError.ts';
import type { MessageCode } from '../types';
import type { ImportantArea } from '../lib/importantArea.ts';

export interface PrintableFeatureWorkerRequest {
    id: number;
    width: number;
    height: number;
    data: Uint8ClampedArray;
    pixelSizeMm: number;
    lineWidthMm: number;
    omitAtRiskPixels: boolean;
    importantArea?: ImportantArea | null;
    measureShading: boolean;
}

export interface PrintableFeatureWorkerResponse {
    id: number;
    result?: PrintableFeatureSimulation;
    error?: string;
    /** The catalog code of `error`, when it has one. */
    errorCode?: MessageCode;
}

self.onmessage = (event: MessageEvent<PrintableFeatureWorkerRequest>) => {
    const request = event.data;
    try {
        const result = simulatePrintableFeatures({
            ...request,
            data: restoreSoftEdgeColors(request.data),
        });
        const response: PrintableFeatureWorkerResponse = { id: request.id, result };
        self.postMessage(response, {
            transfer: [result.data.buffer as ArrayBuffer, result.changeMask.buffer as ArrayBuffer],
        });
    } catch (error) {
        const response: PrintableFeatureWorkerResponse = {
            id: request.id,
            ...workerErrorFields(error),
        };
        self.postMessage(response);
    }
};
