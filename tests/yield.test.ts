import test from 'node:test';
import assert from 'node:assert/strict';

import {
    afterNextPaint,
    createYielder,
    delay,
    nextAnimationFrame,
    setTimeSlicing,
    yieldToEventLoop,
} from '../src/lib/yield.ts';

test('yieldToEventLoop resumes in a new task, after queued microtasks', async () => {
    const order: string[] = [];
    setTimeout(() => order.push('earlier timer'), 0);
    const done = yieldToEventLoop().then(() => order.push('yield'));
    void Promise.resolve().then(() => order.push('microtask'));
    await done;
    assert.deepEqual(order, ['microtask', 'earlier timer', 'yield']);
});

test('delay waits at least the given time', async () => {
    const start = performance.now();
    await delay(20);
    assert.ok(performance.now() - start >= 15);
});

test('nextAnimationFrame and afterNextPaint wait for a frame', async () => {
    const globals = globalThis as { requestAnimationFrame?: (cb: () => void) => number };
    const saved = globals.requestAnimationFrame;
    const frames: (() => void)[] = [];
    globals.requestAnimationFrame = (cb) => frames.push(cb);
    try {
        let frameDone = false;
        const frame = nextAnimationFrame().then(() => (frameDone = true));
        let paintDone = false;
        const paint = afterNextPaint().then(() => (paintDone = true));
        await yieldToEventLoop();
        assert.equal(frameDone, false);
        assert.equal(paintDone, false);

        for (const run of frames.splice(0)) run();
        await frame;
        assert.equal(frameDone, true);
        // afterNextPaint resolves only in a task after the frame callback.
        assert.equal(paintDone, false);
        await paint;
        assert.equal(paintDone, true);
    } finally {
        globals.requestAnimationFrame = saved;
    }
});

test('createYielder yields only once the interval has passed', async () => {
    let yields = 0;
    const maybeYield = createYielder(25, async () => {
        yields += 1;
    });
    await maybeYield();
    assert.equal(yields, 0, 'no yield before the interval');
    const start = performance.now();
    while (performance.now() - start < 30) {
        // Busy work past the interval.
    }
    await maybeYield();
    assert.equal(yields, 1);
    await maybeYield();
    assert.equal(yields, 1, 'the interval restarts after a yield');
});

test('createYielder defaults to a setTimeout yield', async () => {
    const maybeYield = createYielder(0);
    const order: string[] = [];
    setTimeout(() => order.push('timer'), 0);
    const done = maybeYield().then(() => order.push('yielded'));
    await done;
    assert.deepEqual(order, ['timer', 'yielded']);
});

test('setTimeSlicing(false) makes createYielder loops run without yielding', async () => {
    let yields = 0;
    const maybeYield = createYielder(0, async () => {
        yields += 1;
    });
    setTimeSlicing(false);
    try {
        await maybeYield();
        await maybeYield();
        assert.equal(yields, 0);
    } finally {
        setTimeSlicing(true);
    }
    await maybeYield();
    assert.equal(yields, 1);
});
