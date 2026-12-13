import test from 'node:test';
import assert from 'node:assert/strict';
import { createLatestRenderQueue } from '../src/lib/latestRenderQueue.ts';

function deferredRenderer() {
    const calls: { input: number; signal: AbortSignal; resolve: (out: string) => void }[] = [];
    const render = (input: number, signal: AbortSignal) =>
        new Promise<string>((resolve) => calls.push({ input, signal, resolve }));
    return { calls, render };
}

const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

test('a running preview render coalesces queued settings to the newest one', async () => {
    const { calls, render } = deferredRenderer();
    const results: string[] = [];
    const queue = createLatestRenderQueue(render, {
        onResult: (out) => results.push(out),
        onError: (error) => assert.fail(String(error)),
    });
    queue.push(1);
    queue.push(2);
    queue.push(3);
    queue.push(4);
    assert.deepEqual(
        calls.map((c) => c.input),
        [1]
    );

    calls[0].resolve('frame 1');
    await settle();
    // 2 and 3 were stale while 1 rendered; only the newest settings render next.
    assert.deepEqual(
        calls.map((c) => c.input),
        [1, 4]
    );
    assert.deepEqual(results, ['frame 1']);

    calls[1].resolve('frame 4');
    await settle();
    assert.deepEqual(results, ['frame 1', 'frame 4']);
    assert.equal(calls.length, 2);
});

test('disposing aborts the running render, drops queued settings and releases late frames', async () => {
    const { calls, render } = deferredRenderer();
    const results: string[] = [];
    const released: string[] = [];
    const queue = createLatestRenderQueue(render, {
        onResult: (out) => results.push(out),
        onError: () => results.push('error'),
        release: (out) => released.push(out),
    });
    queue.push(1);
    queue.push(2);
    queue.dispose();
    assert.equal(calls[0].signal.aborted, true);

    calls[0].resolve('late frame');
    await settle();
    queue.push(3);
    await settle();
    assert.deepEqual(results, []);
    assert.deepEqual(released, ['late frame']);
    assert.deepEqual(
        calls.map((c) => c.input),
        [1]
    );
});

test('a failed render reports once and the next settings still render', async () => {
    let fail = true;
    const inputs: number[] = [];
    const errors: unknown[] = [];
    const results: string[] = [];
    const queue = createLatestRenderQueue(
        async (input: number) => {
            inputs.push(input);
            if (fail) {
                fail = false;
                throw new Error('render failed');
            }
            return `frame ${input}`;
        },
        { onResult: (out) => results.push(out), onError: (error) => errors.push(error) }
    );
    queue.push(1);
    queue.push(2);
    await settle();
    await settle();
    assert.equal(errors.length, 1);
    assert.deepEqual(inputs, [1, 2]);
    assert.deepEqual(results, ['frame 2']);
});
