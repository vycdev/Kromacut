/**
 * Web Worker that builds the 3D model's part buffers and writes its STL and 3MF exports, so
 * large images don't block the page. The work itself lives in `lib/meshBuildHost.ts`.
 */
import { createMeshBuildHost } from '../lib/meshBuildHost';
import type { MeshWorkerRequest, MeshWorkerResponse } from '../lib/meshWorkerProtocol';
import { loadWasmKernels, retireWasmKernels } from '../lib/wasmKernels';
import objectWriterUrl from './objectWriter.worker?worker&url';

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
        loadWasm: loadWasmKernels,
        retireWasm: retireWasmKernels,
        // The browser keeps the script, so an export starts its workers without the network.
        preloadObjectWriter: () => void fetch(objectWriterUrl).catch(() => {}),
        objectWriters: {
            createWorker: () => new Worker(objectWriterUrl, { type: 'module' }),
            cores: navigator.hardwareConcurrency,
            memoryGiB: (navigator as Navigator & { deviceMemory?: number }).deviceMemory,
        },
    }
);

self.onmessage = (event: MessageEvent<MeshWorkerRequest>) => {
    void host.handle(event.data);
};
