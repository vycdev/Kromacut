/** Object writers for tests in Node: the real host, in this thread. */
import {
    createObjectWriterHost,
    type ObjectWriterRequest,
    type ObjectWriterResponse,
} from '../../src/lib/objectWriters.ts';
import type { WorkerPort } from '../../src/lib/workerClient.ts';
import { loadExportKernel } from './wasmPackage.ts';

type Load = Parameters<typeof createObjectWriterHost>[1];
export type Intercept = (message: ObjectWriterResponse, worker: FakeWriter) => boolean;

/** An object writer in this thread, with messages cloned and transferred as postMessage does. */
class FakeWriter implements WorkerPort {
    onmessage: WorkerPort['onmessage'] = null;
    onerror: WorkerPort['onerror'] = null;
    onmessageerror: WorkerPort['onmessageerror'] = null;
    terminated = false;
    readonly requests: ObjectWriterRequest[] = [];
    readonly #host: ReturnType<typeof createObjectWriterHost>;

    /** `intercept` sees each message first, and returns true to swallow it. */
    constructor(load: Load, intercept: Intercept = () => false) {
        this.#host = createObjectWriterHost((message, transfer = []) => {
            const data = structuredClone(message, { transfer: transfer as ArrayBuffer[] });
            setImmediate(() => {
                if (this.terminated || intercept(data, this)) return;
                this.onmessage?.({ data } as MessageEvent);
            });
        }, load);
    }

    postMessage(message: unknown, transfer: Transferable[]) {
        const data = structuredClone(message, { transfer: transfer as ArrayBuffer[] });
        this.requests.push(data as ObjectWriterRequest);
        setImmediate(() => {
            if (!this.terminated) void this.#host.handle(data as ObjectWriterRequest);
        });
    }

    terminate() {
        this.terminated = true;
    }

    crash() {
        this.onerror?.({ message: 'crashed', preventDefault() {} } as unknown as ErrorEvent);
    }
}

/** Makes writers, and keeps them to look at. */
export function objectWriters(load: Load = loadExportKernel, intercept?: Intercept) {
    const started: FakeWriter[] = [];
    return {
        started,
        createWorker: () => {
            const worker = new FakeWriter(load, intercept);
            started.push(worker);
            return worker;
        },
    };
}
