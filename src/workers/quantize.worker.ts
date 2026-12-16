/**
 * Web Worker for the pixel passes of a quantize Apply (and its replay in project history).
 *
 * Runs `quantizeImageData` and the color count on a transferred pixel buffer, reports progress,
 * and transfers the result back. The worker stays alive between Applies, so the WebAssembly
 * kernels load once; cancelling terminates it. It runs one job at a time and is stopped by
 * terminating, so the passes skip their time-slice yields here.
 */

import { runQuantizeJob, type QuantizeJobRequest } from '../lib/quantizeJob.ts';
import { loadWasmKernels, retireWasmKernels } from '../lib/wasmKernels.ts';
import { setTimeSlicing } from '../lib/yield.ts';

setTimeSlicing(false);

self.onmessage = (event: MessageEvent<QuantizeJobRequest>) => {
    void runQuantizeJob(event.data, {
        post: (response, transfer) => self.postMessage(response, { transfer: transfer ?? [] }),
        loadWasm: loadWasmKernels,
        retireWasm: retireWasmKernels,
    });
};
