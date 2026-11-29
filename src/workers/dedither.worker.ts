/**
 * Web Worker for dedithering.
 *
 * Runs the kernel off the main thread on a transferred pixel buffer, reports progress after
 * each row chunk, and transfers the result back. Cancelling terminates the worker.
 */

import { runDeditherJob, type DeditherJobRequest } from '../lib/deditherJob.ts';
import { loadDeditherWasm } from './deditherWasmLoader.ts';

self.onmessage = (event: MessageEvent<DeditherJobRequest>) => {
    void runDeditherJob(
        event.data,
        (response, transfer) => self.postMessage(response, { transfer: transfer ?? [] }),
        loadDeditherWasm
    );
};
