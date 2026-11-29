/**
 * Web Worker for dedithering.
 *
 * Runs the kernel off the main thread on a transferred pixel buffer, reports progress after
 * each row chunk, and transfers the result back. Cancelling terminates the worker.
 */

import { createDeditherRun, deditherChunkRows, type DeditherSettings } from '../lib/dedither.ts';

export interface DeditherWorkerRequest {
    id: number;
    width: number;
    height: number;
    /** RGBA bytes, transferred. */
    pixels: ArrayBuffer;
    settings: DeditherSettings;
}

export type DeditherWorkerResponse =
    | { id: number; type: 'progress'; pass: number; row: number; processedRows: number }
    | { id: number; type: 'result'; pixels: ArrayBuffer }
    | { id: number; type: 'error'; error: string };

self.onmessage = (event: MessageEvent<DeditherWorkerRequest>) => {
    const { id, width, height, pixels, settings } = event.data;
    try {
        const run = createDeditherRun(new Uint8ClampedArray(pixels), width, height, settings);
        const chunkRows = deditherChunkRows(width);
        while (!run.step(chunkRows)) {
            const progress: DeditherWorkerResponse = {
                id,
                type: 'progress',
                pass: run.pass,
                row: run.row,
                processedRows: run.processedRows,
            };
            self.postMessage(progress);
        }
        const result: DeditherWorkerResponse = { id, type: 'result', pixels };
        self.postMessage(result, { transfer: [pixels] });
    } catch (error) {
        const response: DeditherWorkerResponse = {
            id,
            type: 'error',
            error: error instanceof Error ? error.message : String(error),
        };
        self.postMessage(response);
    }
};
