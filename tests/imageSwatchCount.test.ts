import assert from 'node:assert/strict';
import test from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import {
    createSwatchCounter,
    createSwatchTileHandler,
    type SwatchSource,
    type SwatchTileRequest,
} from '../src/lib/imageSwatchCount.ts';
import { createImageSwatchScanner } from '../src/lib/imageSwatches.ts';
import type { WorkerPort } from '../src/lib/workerClient.ts';
import { delay } from '../src/lib/yield.ts';

/** Noise in a few thousand colors, some of them see-through. Counts what is read. */
function noise(width: number, height: number, seed = 1) {
    const pixels = new Uint32Array(width * height);
    for (let i = 0; i < pixels.length; i++) {
        seed = Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + i;
        pixels[i] = seed & (i % 7 ? 0xff1f1f1f : 0x7f0f0f0f);
    }
    const reads: string[] = [];
    const source: SwatchSource = {
        width,
        height,
        read(x, y, w, h) {
            reads.push(`${x},${y} ${w}x${h}`);
            const tile = new Uint32Array(w * h);
            for (let row = 0; row < h; row++) {
                const start = (y + row) * width + x;
                tile.set(pixels.subarray(start, start + w), row * w);
            }
            return new Uint8ClampedArray(tile.buffer);
        },
    };
    return { source, reads };
}

/** Whole tiles in one go, as the page counted before there was a worker. */
function plainCount({ width, height, read }: SwatchSource) {
    const scanner = createImageSwatchScanner(width, height);
    for (let y = 0; y < height; y += 1024) {
        for (let x = 0; x < width; x += 1024) {
            const [w, h] = [Math.min(1024, width - x), Math.min(1024, height - y)];
            scanner.addTile(read(x, y, w, h), x, y, w);
        }
    }
    return scanner.finish();
}

/** Runs the worker's code in tasks of its own; `fail` is asked before each message. */
function fakeWorkers(fail: (message: SwatchTileRequest) => boolean = () => false) {
    const state = { created: 0, tiles: 0, pending: 0, mostPending: 0, terminated: 0 };
    const create = (): WorkerPort => {
        state.created++;
        const handle = createSwatchTileHandler();
        let alive = true;
        const port: WorkerPort = {
            onmessage: null,
            onerror: null,
            onmessageerror: null,
            postMessage(message, transfer) {
                const request = structuredClone(message, { transfer }) as SwatchTileRequest;
                if (request.tile) state.tiles++;
                state.mostPending = Math.max(state.mostPending, ++state.pending);
                setImmediate(() => {
                    state.pending--;
                    if (!alive) return;
                    if (fail(request)) port.onerror?.({ message: 'crashed' } as ErrorEvent);
                    else port.onmessage?.({ data: handle(request) } as MessageEvent);
                });
            },
            terminate() {
                alive = false;
                state.terminated++;
            },
        };
        return port;
    };
    return { state, create };
}

const always = () => true;

/** A counter whose worker has started, which a first large image does in the background. */
async function startedCounter(workers: ReturnType<typeof fakeWorkers>) {
    const counter = createSwatchCounter(workers.create);
    await counter.count(noise(600, 600).source, always);
    await delay(5);
    assert.deepEqual([workers.state.created, workers.state.tiles], [1, 0]);
    return counter;
}

test('the page and the worker count exactly what one plain pass counts', async () => {
    const { source } = noise(2100, 1100);
    const expected = plainCount(source);
    assert.ok(expected.swatches.length > 1000);
    assert.deepEqual(await createSwatchCounter(null).count(source, always), expected);

    const workers = fakeWorkers();
    const counter = await startedCounter(workers);
    assert.deepEqual(await counter.count(source, always), expected);
    assert.equal(workers.state.tiles, 6, 'counted in the worker');
    counter.dispose();
    assert.equal(workers.state.terminated, 1);
});

test('large images do not pile up in front of the worker', async () => {
    const workers = fakeWorkers();
    const counter = await startedCounter(workers);
    await counter.count(noise(1024, 9000).source, always);
    assert.equal(workers.state.tiles, 9);
    assert.ok(workers.state.mostPending <= 4, `${workers.state.mostPending} tiles at once`);
    counter.dispose();
});

test('small images start no worker', async () => {
    const workers = fakeWorkers();
    const counter = createSwatchCounter(workers.create);
    const { source } = noise(512, 512);
    assert.deepEqual(await counter.count(source, always), plainCount(source));
    assert.equal(workers.state.created, 0);
});

test('nothing waits for a worker that never answers or cannot start', async () => {
    const { source } = noise(700, 600);
    const silent = (): WorkerPort => ({
        onmessage: null,
        onerror: null,
        onmessageerror: null,
        postMessage() {},
        terminate() {},
    });
    const refused = () => {
        throw new Error('blocked');
    };
    const failing = fakeWorkers(always);
    for (const create of [silent, refused, failing.create]) {
        const counter = createSwatchCounter(create);
        for (let i = 0; i < 3; i++) {
            assert.deepEqual(await counter.count(source, always), plainCount(source));
            await delay(5);
        }
        counter.dispose();
    }
    assert.ok(failing.state.created > 1, 'a script that did not load is tried again');
});

test('a worker that crashes midway hands the count to the page and is not used again', async () => {
    const { source } = noise(1024, 3000);
    const { warn } = console;
    console.warn = () => {};
    try {
        for (const crashAt of [0, 1024, 2048]) {
            const workers = fakeWorkers(({ tile }) => tile?.y === crashAt);
            const counter = await startedCounter(workers);
            for (let i = 0; i < 2; i++) {
                const scan = await counter.count(source, always);
                // Not deepEqual on the whole: its message for thousands of colors takes minutes.
                assert.ok(isDeepStrictEqual(scan, plainCount(source)), `crash at ${crashAt}`);
            }
            assert.equal(workers.state.created, 1, 'no worker gets the rest of the tiles');
        }
    } finally {
        console.warn = warn;
    }
});

test('an edit during a count drops it, and only the new image is counted', async () => {
    const workers = fakeWorkers();
    const started = await startedCounter(workers);
    for (const counter of [started, createSwatchCounter(null)]) {
        let current = 0;
        const [old, next] = [noise(1024, 9000, 3), noise(1500, 1100, 4)];
        const read = old.source.read;
        old.source.read = (...args) => {
            // The new image arrives while the third tile is on its way.
            if (old.reads.length === 2) {
                current = 1;
                replaced = counter.count(next.source, () => current === 1);
            }
            return read(...args);
        };
        let replaced: ReturnType<typeof counter.count> | undefined;
        assert.equal(await counter.count(old.source, () => current === 0), null);
        assert.equal(old.reads.length, 3, 'the old image is not read any further');
        assert.deepEqual(await replaced, plainCount(next.source));
    }
    started.dispose();
});
