/**
 * Web Worker for the Image colors cleanup actions (Clean edges, Merge small colors).
 * Runs one job on a transferred pixel buffer; cancelling terminates the worker.
 */

import { runColorCleanupJob, type ColorCleanupJobRequest } from '../lib/colorCleanupJob.ts';
import { loadWasmKernels } from '../lib/wasmKernels.ts';

self.onmessage = (event: MessageEvent<ColorCleanupJobRequest>) => {
    void runColorCleanupJob(
        event.data,
        (response, transfer) => self.postMessage(response, { transfer: transfer ?? [] }),
        loadWasmKernels
    );
};
