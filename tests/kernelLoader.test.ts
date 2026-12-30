import test from 'node:test';
import assert from 'node:assert/strict';

import { createKernelLoader } from '../src/lib/kernelLoader.ts';
import { createQuantizeRunner, type QuantizeRunOptions } from '../src/lib/quantizeClient.ts';
import {
    runQuantizeJob,
    type QuantizeJobRequest,
    type QuantizeJobResponse,
} from '../src/lib/quantizeJob.ts';
import type { ColorPassWasm } from '../src/lib/colorPassesWasm.ts';
import type { WorkerPort } from '../src/lib/workerClient.ts';

const FILE = () => new Response('kernels');

/** A loader whose downloads the test answers by hand; its kernels are the file's text. */
function manualLoader(start = (file: Response) => file.text()) {
    const downloads: {
        resolve: (file: Response) => void;
        reject: (error: Error) => void;
    }[] = [];
    const loader = createKernelLoader(
        () =>
            new Promise<Response>((resolve, reject) => {
                downloads.push({ resolve, reject });
            }),
        start
    );
    return { loader, downloads };
}

test('a failed download is tried again, and the kernels are then kept', async () => {
    const { loader, downloads } = manualLoader();
    const offline = loader.load();
    downloads[0].reject(new TypeError('Failed to fetch'));
    await assert.rejects(offline, /Failed to fetch/);

    const unavailable = loader.load();
    downloads[1].resolve(new Response('busy', { status: 503 }));
    await assert.rejects(unavailable, /HTTP 503/);

    const broken = loader.load();
    downloads[2].resolve(new Response(new ReadableStream({ pull: (c) => c.error('cut off') })));
    await assert.rejects(broken, (error) => error === 'cut off');

    const both = [loader.load(), loader.load()];
    downloads[3].resolve(FILE());
    assert.deepEqual(await Promise.all(both), ['kernels', 'kernels']);
    assert.equal(await loader.load(), 'kernels');
    assert.equal(downloads.length, 4);
});

test('after a worker missed the kernels, jobs do not wait until the page has the file', async () => {
    const { loader, downloads } = manualLoader();
    const settle = () => new Promise((resolve) => setTimeout(resolve));
    assert.equal(loader.expected(), true);
    assert.equal(downloads.length, 0, 'the page downloads nothing before a miss');

    loader.noteMiss();
    assert.equal(loader.expected(), false);
    assert.equal(downloads.length, 1, 'one download at a time');
    downloads[0].reject(new TypeError('Failed to fetch'));
    await settle();

    // Each job tries again, beside its own work.
    assert.equal(loader.expected(), false);
    assert.equal(downloads.length, 2);
    downloads[1].resolve(FILE());
    await settle();
    assert.equal(loader.expected(), true);
    assert.equal(downloads.length, 2);
});

test('kernels that cannot start, or were retired, are not loaded again', async () => {
    const { loader, downloads } = manualLoader(() =>
        Promise.reject(new WebAssembly.CompileError('refused'))
    );
    const first = loader.load();
    downloads[0].resolve(FILE());
    await assert.rejects(first, /refused/);
    await assert.rejects(loader.load(), /refused/);
    assert.equal(downloads.length, 1);

    const crashed = manualLoader();
    crashed.loader.retire(new Error('trapped'));
    await assert.rejects(crashed.loader.load(), /trapped/);
    assert.equal(crashed.downloads.length, 0);

    // Also when a download that was still running fails afterwards.
    const late = manualLoader();
    const running = late.loader.load();
    late.loader.retire(new Error('trapped'));
    late.downloads[0].reject(new TypeError('Failed to fetch'));
    await assert.rejects(running, /Failed to fetch/);
    const next = late.loader.load();
    assert.equal(late.downloads.length, 1);
    await assert.rejects(next, /trapped/);
});

/** Runs quantize jobs here, with `loadWasm` for the kernels, as the worker would. */
function quantizer(loadWasm: () => Promise<ColorPassWasm | null>) {
    const backends: string[] = [];
    const page = { expected: true, misses: 0 };
    const createWorker = () => {
        const worker: WorkerPort = {
            onmessage: null,
            onerror: null,
            onmessageerror: null,
            terminate() {},
            postMessage(message: unknown) {
                const request = message as QuantizeJobRequest;
                backends.push(request.backend);
                void runQuantizeJob(request, {
                    post: (data: QuantizeJobResponse) =>
                        worker.onmessage?.({ data } as MessageEvent),
                    loadWasm,
                    retireWasm: () => {},
                });
            },
        };
        return worker;
    };
    const runner = createQuantizeRunner({
        createWorker,
        mainThreadWasm: async () => undefined,
        onWasmFallback: () => {},
        wasmExpected: () => page.expected,
        onWasmMiss: () => page.misses++,
        retireMainThreadWasm: () => {},
    });
    const options: QuantizeRunOptions = {
        readPixels: () =>
            ({ data: new Uint8ClampedArray(64).fill(255), width: 4, height: 4 }) as ImageData,
        settings: { algorithm: 'median-cut', weight: 1, target: { kind: 'auto', finalColors: 2 } },
        wasm: true,
        swatches: false,
    };
    return { backends, page, run: async () => assert.ok(await runner.run(options)) };
}

// These share the count of misses and the crash, which last until a reload.
test('quantize asks for WebAssembly again once the page has the file', async () => {
    const { backends, page, run } = quantizer(() => Promise.reject(new Error('Failed to fetch')));
    await run();
    assert.equal(page.misses, 1);
    page.expected = false;
    await run();
    page.expected = true;
    await run();
    assert.deepEqual(backends, ['wasm', 'js', 'wasm']);
});

test('quantize stays on JavaScript after a kernel crashed', async () => {
    // Without its classes, the first kernel call fails.
    const kernels = { memory: new WebAssembly.Memory({ initial: 1 }) } as ColorPassWasm;
    const { backends, page, run } = quantizer(async () => kernels);
    await run();
    await run();
    assert.deepEqual(backends, ['wasm', 'js']);
    assert.equal(page.misses, 0);
});
