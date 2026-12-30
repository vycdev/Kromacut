import {
    describePrintablePicture,
    findPrintableWarnings,
    type PrintablePicture,
    type PrintableWarnings,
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
    /** The page has this image's picture already and needs only the warnings. Omit must be off. */
    pictureKnown: boolean;
}

export interface PrintableFeatureWorkerResponse {
    id: number;
    /** Sent before the warnings when they cannot change it, so Auto-paint can start on it. */
    picture?: PrintablePicture;
    /** Ends the request. */
    warnings?: PrintableWarnings;
    error?: string;
    /** The catalog code of `error`, when it has one. */
    errorCode?: MessageCode;
}

self.onmessage = (event: MessageEvent<PrintableFeatureWorkerRequest>) => {
    const request = event.data;
    try {
        const data = restoreSoftEdgeColors(request.data);
        const post = (response: Omit<PrintableFeatureWorkerResponse, 'id'>) =>
            self.postMessage(
                { id: request.id, ...response } satisfies PrintableFeatureWorkerResponse,
                {
                    transfer: [
                        response.picture?.data.buffer,
                        response.warnings?.changeMask.buffer,
                    ].filter((buffer) => buffer instanceof ArrayBuffer),
                }
            );
        if (!request.omitAtRiskPixels && !request.pictureKnown) {
            post({ picture: describePrintablePicture({ ...request, data: data.slice() }) });
        }
        const { data: cleaned, ...warnings } = findPrintableWarnings({ ...request, data });
        post({
            ...(cleaned && { picture: describePrintablePicture({ ...request, data: cleaned }) }),
            warnings,
        });
    } catch (error) {
        const response: PrintableFeatureWorkerResponse = {
            id: request.id,
            ...workerErrorFields(error),
        };
        self.postMessage(response);
    }
};
