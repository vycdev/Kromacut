/**
 * Web Worker for the shape-edge tools (Border, Round edges). Runs one job on a transferred pixel
 * buffer; cancelling terminates the worker.
 */

import { runShapeEdgesJob, type ShapeEdgesJobRequest } from '../lib/shapeEdgesJob.ts';

self.onmessage = (event: MessageEvent<ShapeEdgesJobRequest>) => {
    runShapeEdgesJob(event.data, (response, transfer) =>
        self.postMessage(response, { transfer: transfer ?? [] })
    );
};
