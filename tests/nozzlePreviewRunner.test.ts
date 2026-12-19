import test from 'node:test';
import assert from 'node:assert/strict';

import type { NozzlePreviewResult, NozzleSourceImage } from '../src/types/imageEditing.ts';
import { loadViteModule } from './helpers/viteModule.ts';

type HookModule = typeof import('../src/hooks/useNozzlePreview.ts');
type Completed = import('../src/hooks/useNozzlePreview.ts').NozzlePreviewCompleted;

const hook = () => loadViteModule<HookModule>('/src/hooks/useNozzlePreview.ts');

function source(): NozzleSourceImage {
    return {
        width: 2,
        height: 1,
        cropWidth: 2,
        cropHeight: 1,
        data: new Uint8ClampedArray([1, 2, 3, 255, 4, 5, 6, 255]),
    };
}

const preview = (printWidthMm: number, lineWidthMm: number) =>
    ({
        width: 2,
        height: 1,
        printWidthMm,
        lineWidthMm,
        appearance: new Uint8ClampedArray(8),
        narrow: new Uint8Array(2),
    }) as unknown as NozzlePreviewResult;

/** A renderer whose requests the test answers by hand. */
function heldRenderer() {
    const calls: {
        printWidthMm: number;
        lineWidthMm: number;
        signal: AbortSignal;
        resolve: (result: NozzlePreviewResult) => void;
        reject: (error: unknown) => void;
    }[] = [];
    const render = (
        _source: NozzleSourceImage,
        printWidthMm: number,
        lineWidthMm: number,
        _mergeRule: string,
        signal: AbortSignal
    ) =>
        new Promise<NozzlePreviewResult>((resolve, reject) =>
            calls.push({ printWidthMm, lineWidthMm, signal, resolve, reject })
        );
    return { calls, render };
}

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 5));

test('the nozzle preview runner caches results per source', async () => {
    const { createNozzlePreviewRunner } = await hook();
    const { calls, render } = heldRenderer();
    const completed: Completed[] = [];
    const runner = createNozzlePreviewRunner(render, (c) => completed.push(c), 0);
    const first = source();

    runner.run(first, 10, 0.4);
    await settle();
    assert.equal(calls.length, 1);
    calls[0].resolve(preview(10, 0.4));
    await settle();
    assert.equal(completed.at(-1)?.result?.printWidthMm, 10);

    // The same settings again are served at once, without the worker.
    runner.run(first, 10, 0.4);
    assert.equal(completed.at(-1)?.result?.printWidthMm, 10);
    await settle();
    assert.equal(calls.length, 1);

    // A new source starts over.
    runner.run(source(), 10, 0.4);
    await settle();
    assert.equal(calls.length, 2);
});

test('the nozzle preview runner keeps only the latest few results', async () => {
    const { createNozzlePreviewRunner, NOZZLE_PREVIEW_CACHE_SIZE } = await hook();
    const { calls, render } = heldRenderer();
    const runner = createNozzlePreviewRunner(render, () => {}, 0);
    const input = source();
    for (let i = 0; i <= NOZZLE_PREVIEW_CACHE_SIZE; i++) {
        runner.run(input, 10 + i, 0.4);
        await settle();
        calls.at(-1)!.resolve(preview(10 + i, 0.4));
        await settle();
    }
    const before = calls.length;
    runner.run(input, 10 + NOZZLE_PREVIEW_CACHE_SIZE, 0.4);
    await settle();
    assert.equal(calls.length, before, 'the newest result is still cached');
    runner.run(input, 10, 0.4);
    await settle();
    assert.equal(calls.length, before + 1, 'the oldest result was dropped');
});

test('the merge rule is part of the nozzle preview cache key', async () => {
    const { createNozzlePreviewRunner, nozzlePreviewKey } = await hook();
    const { calls, render } = heldRenderer();
    const completed: Completed[] = [];
    const runner = createNozzlePreviewRunner(render, (c) => completed.push(c), 0);
    const input = source();
    assert.notEqual(nozzlePreviewKey(10, 0.4, 'nearest'), nozzlePreviewKey(10, 0.4, 'similar'));

    runner.run(input, 10, 0.4, 'nearest');
    await settle();
    calls[0].resolve(preview(10, 0.4));
    await settle();
    // Another rule renders again; switching back is served from the cache.
    runner.run(input, 10, 0.4, 'similar');
    await settle();
    assert.equal(calls.length, 2);
    calls[1].resolve(preview(10, 0.4));
    await settle();
    runner.run(input, 10, 0.4, 'nearest');
    await settle();
    assert.equal(calls.length, 2);
    assert.deepEqual(
        completed.map((c) => c.key),
        ['10:0.4:nearest', '10:0.4:similar', '10:0.4:nearest']
    );
});

test('the nozzle preview runner drops stale answers and settles before rendering', async () => {
    const { createNozzlePreviewRunner } = await hook();
    const { calls, render } = heldRenderer();
    const completed: Completed[] = [];
    const runner = createNozzlePreviewRunner(render, (c) => completed.push(c), 0);
    const input = source();

    // Cancelled while still settling: nothing is sent.
    runner.run(input, 5, 0.4)();
    await settle();
    assert.equal(calls.length, 0);

    const cancelStale = runner.run(input, 10, 0.4);
    await settle();
    cancelStale();
    runner.run(input, 20, 0.4);
    await settle();
    assert.equal(calls.length, 2);
    assert.equal(calls[0].signal.aborted, true, 'the stale request is aborted');

    // The stale answer arrives last and is ignored.
    calls[1].resolve(preview(20, 0.4));
    calls[0].resolve(preview(10, 0.4));
    await settle();
    assert.deepEqual(
        completed.map((c) => c.key),
        ['20:0.4:nearest']
    );
});

test('a failed nozzle preview is not cached, so a retry renders again', async () => {
    const { createNozzlePreviewRunner } = await hook();
    const { calls, render } = heldRenderer();
    const completed: Completed[] = [];
    const runner = createNozzlePreviewRunner(render, (c) => completed.push(c), 0);
    const input = source();
    const warn = console.warn;
    console.warn = () => {};
    try {
        runner.run(input, 10, 0.4);
        await settle();
        calls[0].reject(new Error('worker failed'));
        await settle();
        assert.equal(completed.at(-1)?.error, true);

        runner.run(input, 10, 0.4);
        await settle();
        assert.equal(calls.length, 2);
        calls[1].resolve(preview(10, 0.4));
        await settle();
        assert.equal(completed.at(-1)?.error, undefined);
        assert.equal(completed.at(-1)?.result?.printWidthMm, 10);
    } finally {
        console.warn = warn;
    }
});

test('the nozzle preview shows the latest result for its source while busy', async () => {
    const { selectNozzlePreview, nozzlePreviewKey } = await hook();
    const input = source();
    const older = preview(10, 0.4);
    const done: Completed = { source: input, key: nozzlePreviewKey(10, 0.4), result: older };

    assert.deepEqual(selectNozzlePreview(null, input, '10:0.4:nearest'), {
        result: undefined,
        shown: undefined,
        busy: true,
        error: false,
    });
    assert.equal(selectNozzlePreview(done, input, '10:0.4:nearest').result, older);
    assert.equal(selectNozzlePreview(done, input, '10:0.4:nearest').busy, false);
    // New settings: the older estimate stays on screen, dimmed, until the new one lands.
    const pending = selectNozzlePreview(done, input, '20:0.4');
    assert.equal(pending.result, undefined);
    assert.equal(pending.shown, older);
    assert.equal(pending.busy, true);
    // A result for another source is never shown.
    assert.equal(selectNozzlePreview(done, source(), '10:0.4:nearest').shown, undefined);
    assert.equal(
        selectNozzlePreview(
            { source: input, key: '10:0.4:nearest', error: true },
            input,
            '10:0.4:nearest'
        ).error,
        true
    );
    assert.equal(selectNozzlePreview(null, null, '10:0.4:nearest').busy, false);
});

/** A canvas holding RGBA pixels, with the few 2D calls the main-thread path uses. */
class FakeCanvas {
    #width = 0;
    #height = 0;
    pixels = new Uint8ClampedArray(0);
    get width() {
        return this.#width;
    }
    set width(value: number) {
        this.#width = value;
        this.pixels = new Uint8ClampedArray(value * this.#height * 4);
    }
    get height() {
        return this.#height;
    }
    set height(value: number) {
        this.#height = value;
        this.pixels = new Uint8ClampedArray(this.#width * value * 4);
    }
    getContext() {
        return {
            drawImage: (from: FakeCanvas) => this.pixels.set(from.pixels),
            getImageData: (x: number, y: number, w: number, h: number) => {
                const data = new Uint8ClampedArray(w * h * 4);
                for (let row = 0; row < h; row++) {
                    const at = ((y + row) * this.#width + x) * 4;
                    data.set(this.pixels.subarray(at, at + w * 4), row * w * 4);
                }
                return { data };
            },
        };
    }
}

/** A 4 × 3 canvas: transparent except a 2 × 2 colored block at x 1–2, y 1–2. */
function paintedCanvas() {
    const canvas = new FakeCanvas();
    canvas.width = 4;
    canvas.height = 3;
    for (let y = 1; y < 3; y++) {
        for (let x = 1; x < 3; x++) canvas.pixels.set([x * 50, y * 60, 7, 255], (y * 4 + x) * 4);
    }
    return canvas;
}

const EXPECTED_BLOCK = [50, 60, 7, 255, 100, 60, 7, 255, 50, 120, 7, 255, 100, 120, 7, 255];

async function withGlobals<T>(values: Record<string, unknown>, run: () => Promise<T>) {
    const globals = globalThis as Record<string, unknown>;
    const saved = Object.keys(values).map(
        (key) => [key, Object.getOwnPropertyDescriptor(globals, key)] as const
    );
    for (const [key, value] of Object.entries(values)) {
        Object.defineProperty(globals, key, { configurable: true, writable: true, value });
    }
    try {
        return await run();
    } finally {
        for (const [key, descriptor] of saved) {
            if (descriptor) Object.defineProperty(globals, key, descriptor);
            else delete globals[key];
        }
    }
}

const fakeDocument = { createElement: () => new FakeCanvas() };

test('the nozzle source is read on the main thread when there is no worker', async () => {
    const { createImageEditingClient } = await loadViteModule<
        typeof import('../src/lib/imageEditingClient.ts')
    >('/src/lib/imageEditingClient.ts');
    await withGlobals({ document: fakeDocument, Worker: undefined }, async () => {
        const client = createImageEditingClient();
        const result = await client.nozzleSource(
            paintedCanvas() as unknown as HTMLCanvasElement,
            { adjustments: {} },
            1024,
            new AbortController().signal
        );
        assert.deepEqual(
            [result.width, result.height, result.cropWidth, result.cropHeight],
            [2, 2, 2, 2]
        );
        assert.deepEqual([...result.data], EXPECTED_BLOCK);
        client.dispose();
    });
});

test('the nozzle source falls back to the main thread when the worker has no 2D canvas', async () => {
    const { createImageEditingClient } = await loadViteModule<
        typeof import('../src/lib/imageEditingClient.ts')
    >('/src/lib/imageEditingClient.ts');
    const posted: string[] = [];
    class UnsupportedWorker {
        onmessage: ((event: { data: unknown }) => void) | null = null;
        onerror = null;
        onmessageerror = null;
        postMessage(message: { kind: string; id: number }) {
            posted.push(message.kind);
            if (message.kind === 'cancel') return;
            queueMicrotask(() =>
                this.onmessage?.({ data: { id: message.id, kind: 'unsupported' } })
            );
        }
        terminate() {}
    }
    await withGlobals(
        {
            document: fakeDocument,
            Worker: UnsupportedWorker,
            OffscreenCanvas: class {},
            createImageBitmap: async () => ({ close() {} }),
        },
        async () => {
            const client = createImageEditingClient();
            const read = () =>
                client.nozzleSource(
                    paintedCanvas() as unknown as HTMLCanvasElement,
                    { adjustments: {} },
                    1024,
                    new AbortController().signal
                );
            assert.deepEqual([...(await read()).data], EXPECTED_BLOCK);
            // Once the worker said no, later reads go straight to the main thread.
            assert.deepEqual([...(await read()).data], EXPECTED_BLOCK);
            assert.deepEqual(posted, ['nozzle-source']);
            client.dispose();
        }
    );
});
