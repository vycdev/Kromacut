import test from 'node:test';
import assert from 'node:assert/strict';

import {
    afterNextPaint,
    createYielder,
    delay,
    nextAnimationFrame,
    nextFrameOrTask,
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

/** A browser tab whose frames run when the test says so. */
async function withTab(
    run: (
        tab: { hidden: boolean } & EventTarget,
        frames: (() => void)[],
        cancelled: number[]
    ) => Promise<void>
) {
    const globals = globalThis as unknown as Record<string, unknown>;
    const names = ['document', 'requestAnimationFrame', 'cancelAnimationFrame'] as const;
    const saved = names.map((name) => globals[name]);
    const tab = Object.assign(new EventTarget(), { hidden: false });
    const frames: (() => void)[] = [];
    globals.document = tab;
    globals.requestAnimationFrame = (cb: () => void) => frames.push(cb);
    const cancelled: number[] = [];
    globals.cancelAnimationFrame = (frame: number) => cancelled.push(frame);
    try {
        await run(tab, frames, cancelled);
    } finally {
        names.forEach((name, index) => {
            globals[name] = saved[index];
        });
    }
}

test('nextAnimationFrame and afterNextPaint wait for a frame', () =>
    withTab(async (_tab, frames) => {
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
    }));

test('afterNextPaint goes on in a tab hidden while it waits', () =>
    withTab(async (tab) => {
        const paint = afterNextPaint();
        tab.hidden = true;
        tab.dispatchEvent(new Event('visibilitychange'));
        await paint;
        await afterNextPaint();
    }));

test('nextFrameOrTask waits for a frame, and goes on without one in a hidden tab', () =>
    withTab(async (tab, frames, cancelled) => {
        let done = false;
        const frame = nextFrameOrTask().then(() => (done = true));
        await yieldToEventLoop();
        assert.equal(done, false, 'a visible tab waits for its frame');
        for (const run of frames.splice(0)) run();
        await frame;

        // Hidden while it waits: the frame never comes.
        cancelled.length = 0;
        const hiding = nextFrameOrTask();
        tab.hidden = true;
        tab.dispatchEvent(new Event('visibilitychange'));
        await hiding;
        assert.equal(cancelled.length, 1);

        frames.length = 0;
        await nextFrameOrTask();
        assert.equal(frames.length, 0, 'a hidden tab asks for no frame');
    }));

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
