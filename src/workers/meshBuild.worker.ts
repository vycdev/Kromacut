/**
 * Web Worker that builds the 3D model's part buffers and writes its STL and 3MF exports, so
 * large images don't block the page. The work itself lives in `lib/meshBuildHost.ts`.
 */
import { createMeshBuildHost } from '../lib/meshBuildHost';
import { BACKGROUND_WAIT_MS } from '../lib/kernelLoader';
import type { MeshWorkerRequest, MeshWorkerResponse } from '../lib/meshWorkerProtocol';
import { loadWasmKernels, retireWasmKernels } from '../lib/wasmKernels';

// Yield through a message to ourselves: unlike nested timers it is never clamped, and a
// newer build or a cancel queued meanwhile runs first.
const channel = new MessageChannel();
const waiting: Array<() => void> = [];
channel.port1.onmessage = () => waiting.shift()?.();
const yieldToEvents = () =>
    new Promise<void>((resolve) => {
        waiting.push(resolve);
        channel.port2.postMessage(null);
    });

const host = createMeshBuildHost(
    (message: MeshWorkerResponse, transfer?: Transferable[]) =>
        self.postMessage(message, { transfer: transfer ?? [] }),
    {
        yieldToEvents,
        // An export does not wait for a slow download, so it can take its time.
        loadWasm: () => loadWasmKernels(BACKGROUND_WAIT_MS),
        retireWasm: retireWasmKernels,
    }
);

self.onmessage = (event: MessageEvent<MeshWorkerRequest>) => {
    void host.handle(event.data);
};
