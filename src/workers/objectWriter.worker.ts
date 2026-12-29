/**
 * Web Worker that writes some of a 3MF's objects while others write the rest. The mesh worker
 * starts these; the work itself lives in `lib/objectWriters.ts`.
 */
import {
    createObjectWriterHost,
    type ObjectWriterRequest,
    type ObjectWriterResponse,
} from '../lib/objectWriters';
import { loadWasmKernels } from '../lib/wasmKernels';

const host = createObjectWriterHost(
    (message: ObjectWriterResponse, transfer?: Transferable[]) =>
        self.postMessage(message, { transfer: transfer ?? [] }),
    loadWasmKernels
);

self.onmessage = (event: MessageEvent<ObjectWriterRequest>) => {
    void host.handle(event.data);
};
