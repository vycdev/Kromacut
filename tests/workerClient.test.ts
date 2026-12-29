import test from 'node:test';
import assert from 'node:assert/strict';

import {
    createWorkerClient,
    runPixelJob,
    transferablePixels,
    WorkerCrashError,
    type PixelJob,
    type WorkerPort,
} from '../src/lib/workerClient.ts';
import { messageCode } from '../src/lib/messageCode.ts';
import {
    errorFromWorker,
    errorMessage,
    MessageError,
    OUT_OF_MEMORY_CODE,
    workerErrorFields,
} from '../src/lib/messageError.ts';
import type { MessageCode } from '../src/types/index.ts';

interface Request {
    id: number;
    kind: 'job' | 'cancel';
    value?: number;
}
type Response =
    | { id: number; type: 'progress'; fraction: number }
    | { id: number; type: 'done'; value: number }
    | { id: number; type: 'error'; error: string };

/** A worker that records what it is sent and answers only when a test tells it to. */
class FakeWorker implements WorkerPort {
    onmessage: WorkerPort['onmessage'] = null;
    onerror: WorkerPort['onerror'] = null;
    onmessageerror: WorkerPort['onmessageerror'] = null;
    posted: { message: Request; transfer: Transferable[] }[] = [];
    terminated = false;
    failPost: Error | null = null;

    postMessage(message: unknown, transfer: Transferable[]) {
        if (this.failPost) throw this.failPost;
        this.posted.push({ message: message as Request, transfer });
    }
    terminate() {
        this.terminated = true;
    }
    reply(data: Response) {
        this.onmessage?.({ data } as MessageEvent);
    }
    crash(message = '') {
        let prevented = false;
        this.onerror?.({
            message,
            preventDefault: () => (prevented = true),
        } as unknown as ErrorEvent);
        return prevented;
    }
    lastId() {
        return this.posted.at(-1)!.message.id;
    }
}

function fakeFactory() {
    const workers: FakeWorker[] = [];
    return {
        workers,
        create: () => {
            const worker = new FakeWorker();
            workers.push(worker);
            return worker;
        },
    };
}

const handle = (response: Response) => {
    if (response.type === 'progress') return undefined;
    if (response.type === 'error') throw new Error(response.error);
    return response.value;
};

test('a per-request worker resolves with the result, reports progress and is terminated', async () => {
    const { workers, create } = fakeFactory();
    const client = createWorkerClient<Request, Response>({ create, label: 'Test worker' });
    const progress: number[] = [];
    const buffer = new ArrayBuffer(8);
    const done = client.request((id) => ({ id, kind: 'job', value: 3 }), {
        transfer: [buffer],
        handle: (response) => {
            if (response.type === 'progress') progress.push(response.fraction);
            return handle(response);
        },
    });
    const [worker] = workers;
    assert.deepEqual(worker.posted[0].transfer, [buffer]);
    const id = worker.lastId();
    worker.reply({ id, type: 'progress', fraction: 0.5 });
    // A reply for another id is ignored.
    worker.reply({ id: id + 1, type: 'done', value: 99 });
    assert.equal(worker.terminated, false);
    worker.reply({ id, type: 'done', value: 6 });
    assert.equal(await done, 6);
    assert.deepEqual(progress, [0.5]);
    assert.equal(worker.terminated, true);

    // The next request gets a fresh worker with its own id.
    const second = client.request((nextId) => ({ id: nextId, kind: 'job' }), { handle });
    assert.equal(workers.length, 2);
    assert.notEqual(workers[1].lastId(), id);
    workers[1].reply({ id: workers[1].lastId(), type: 'done', value: 1 });
    assert.equal(await second, 1);
});

test('an error response or a throwing handler rejects with that error', async () => {
    const { workers, create } = fakeFactory();
    const client = createWorkerClient<Request, Response>({ create, label: 'Test worker' });
    const done = client.request((id) => ({ id, kind: 'job' }), { handle });
    workers[0].reply({ id: workers[0].lastId(), type: 'error', error: 'bad input' });
    await assert.rejects(done, { message: 'bad input' });
    assert.equal(workers[0].terminated, true);
});

test('a crash rejects with WorkerCrashError, using the event message or "<label> failed"', async () => {
    const { workers, create } = fakeFactory();
    const client = createWorkerClient<Request, Response>({ create, label: 'Test worker' });

    const first = client.request((id) => ({ id, kind: 'job' }), { handle });
    assert.equal(workers[0].crash('out of memory'), true, 'the error event is handled');
    await assert.rejects(first, (error) => {
        assert.ok(error instanceof WorkerCrashError);
        assert.equal(error.message, 'out of memory');
        return true;
    });
    assert.equal(workers[0].terminated, true);

    const second = client.request((id) => ({ id, kind: 'job' }), { handle });
    workers[1].crash();
    await assert.rejects(second, { message: 'Test worker failed' });

    const third = client.request((id) => ({ id, kind: 'job' }), { handle });
    workers[2].onmessageerror?.({} as MessageEvent);
    await assert.rejects(third, { message: 'Test worker returned an unreadable result' });

    const custom = createWorkerClient<Request, Response>({
        create,
        label: 'Image worker',
        unreadableMessage: 'Image worker response could not be read',
    });
    const fourth = custom.request((id) => ({ id, kind: 'job' }), { handle });
    workers[3].onmessageerror?.({} as MessageEvent);
    await assert.rejects(fourth, { message: 'Image worker response could not be read' });
});

test('aborting a per-request job terminates its worker and rejects with the reason', async () => {
    const { workers, create } = fakeFactory();
    const client = createWorkerClient<Request, Response>({ create, label: 'Test worker' });
    const controller = new AbortController();
    const done = client.request((id) => ({ id, kind: 'job' }), {
        handle,
        signal: controller.signal,
    });
    const reason = new Error('replaced');
    controller.abort(reason);
    await assert.rejects(done, (error) => error === reason);
    assert.equal(workers[0].terminated, true);
    // Nothing is sent to a per-request worker on cancel; it is terminated instead.
    assert.equal(workers[0].posted.length, 1);
    // A late reply changes nothing.
    workers[0].reply({ id: workers[0].posted[0].message.id, type: 'done', value: 1 });
});

test('an already aborted signal rejects without starting a worker', async () => {
    const { workers, create } = fakeFactory();
    const client = createWorkerClient<Request, Response>({ create, label: 'Test worker' });
    const controller = new AbortController();
    controller.abort(new DOMException('gone', 'AbortError'));
    await assert.rejects(
        client.request((id) => ({ id, kind: 'job' }), { handle, signal: controller.signal }),
        { name: 'AbortError' }
    );
    assert.equal(workers.length, 0);
});

test('a failed create or post rejects, and onPosted runs only after a post', async () => {
    const client = createWorkerClient<Request, Response>({
        create: () => {
            throw new Error('no workers here');
        },
        label: 'Test worker',
    });
    await assert.rejects(
        client.request((id) => ({ id, kind: 'job' }), { handle }),
        {
            message: 'no workers here',
        }
    );

    const { workers, create } = fakeFactory();
    const posting = createWorkerClient<Request, Response>({ create, label: 'Test worker' });
    let posted = 0;
    const ok = posting.request((id) => ({ id, kind: 'job' }), {
        handle,
        onPosted: () => (posted += 1),
    });
    assert.equal(posted, 1);
    workers[0].reply({ id: workers[0].lastId(), type: 'done', value: 2 });
    await ok;

    const failing = new FakeWorker();
    failing.failPost = new Error('DataCloneError');
    const broken = createWorkerClient<Request, Response>({
        create: () => failing,
        label: 'Test worker',
    });
    await assert.rejects(
        broken.request((id) => ({ id, kind: 'job' }), { handle, onPosted: () => (posted += 1) }),
        { message: 'DataCloneError' }
    );
    assert.equal(posted, 1);
    assert.equal(failing.terminated, true);
});

test('a shared worker runs requests side by side, cancels in the worker and drops stale replies', async () => {
    const { workers, create } = fakeFactory();
    const stale: Response[] = [];
    const client = createWorkerClient<Request, Response>({
        create,
        label: 'Shared worker',
        lifetime: 'shared',
        cancelMessage: (id) => ({ id, kind: 'cancel' }),
        onStaleMessage: (response) => stale.push(response),
    });
    const controller = new AbortController();
    const first = client.request((id) => ({ id, kind: 'job' }), {
        handle,
        signal: controller.signal,
    });
    const second = client.request((id) => ({ id, kind: 'job' }), { handle });
    assert.equal(workers.length, 1);
    const [worker] = workers;
    const [firstId, secondId] = worker.posted.map((p) => p.message.id);

    controller.abort(new DOMException('changed', 'AbortError'));
    await assert.rejects(first, { name: 'AbortError' });
    assert.deepEqual(worker.posted.at(-1)!.message, { id: firstId, kind: 'cancel' });
    assert.equal(worker.terminated, false);

    worker.reply({ id: firstId, type: 'done', value: 1 });
    assert.deepEqual(stale, [{ id: firstId, type: 'done', value: 1 }]);
    worker.reply({ id: secondId, type: 'done', value: 2 });
    assert.equal(await second, 2);
    assert.equal(worker.terminated, false, 'a shared worker outlives its requests');

    client.dispose();
    assert.equal(worker.terminated, true);
});

test('a shared worker crash fails every pending request; the next request starts a new worker', async () => {
    const { workers, create } = fakeFactory();
    const client = createWorkerClient<Request, Response>({
        create,
        label: 'Shared worker',
        lifetime: 'shared',
    });
    const a = client.request((id) => ({ id, kind: 'job' }), { handle });
    const b = client.request((id) => ({ id, kind: 'job' }), { handle });
    workers[0].crash('boom');
    await assert.rejects(a, { message: 'boom' });
    await assert.rejects(b, { message: 'boom' });
    assert.equal(workers[0].terminated, true);

    const c = client.request((id) => ({ id, kind: 'job' }), { handle });
    assert.equal(workers.length, 2);
    // The old worker's late events are ignored.
    workers[0].crash('late');
    workers[1].reply({ id: workers[1].lastId(), type: 'done', value: 3 });
    assert.equal(await c, 3);
});

test('dispose rejects pending requests with its reason', async () => {
    const { workers, create } = fakeFactory();
    const client = createWorkerClient<Request, Response>({ create, label: 'Test worker' });
    const pending = client.request((id) => ({ id, kind: 'job' }), { handle });
    const reason = new Error('closing');
    client.dispose(reason);
    await assert.rejects(pending, (error) => error === reason);
    assert.equal(workers[0].terminated, true);
});

test('runPixelJob transfers the pixel buffer, copying a view into a larger buffer', async () => {
    const whole = new Uint8ClampedArray([1, 2, 3, 4]);
    assert.equal(transferablePixels(whole), whole.buffer);
    const view = new Uint8ClampedArray(new ArrayBuffer(16), 4, 4);
    view.set([5, 6, 7, 8]);
    const copy = transferablePixels(view);
    assert.notEqual(copy, view.buffer);
    assert.deepEqual([...new Uint8ClampedArray(copy)], [5, 6, 7, 8]);

    const { workers, create } = fakeFactory();
    const job: PixelJob<Request & { pixels: ArrayBuffer }, Response, number> = {
        createWorker: create,
        workerLabel: 'Pixel worker',
        buildRequest: (id, pixels) => ({ id, kind: 'job', pixels }),
        onMessage: handle,
    };
    const done = runPixelJob(whole, job);
    const { message, transfer } = workers[0].posted[0];
    assert.deepEqual(transfer, [whole.buffer]);
    assert.equal((message as Request & { pixels: ArrayBuffer }).pixels, whole.buffer);
    workers[0].reply({ id: message.id, type: 'done', value: 4 });
    assert.equal(await done, 4);

    const controller = new AbortController();
    const cancelled = runPixelJob(view, job, controller.signal);
    controller.abort(new DOMException('cancel', 'AbortError'));
    await assert.rejects(cancelled, { name: 'AbortError' });
    assert.equal(workers[1].terminated, true);
});

test('notify posts to a running shared worker and never starts one', async () => {
    const { workers, create } = fakeFactory();
    const client = createWorkerClient<Request, Response>({
        create,
        label: 'Shared worker',
        lifetime: 'shared',
    });
    client.notify({ id: 0, kind: 'cancel' });
    assert.equal(workers.length, 0, 'no worker is started just to be told something');
    const pending = client.request((id) => ({ id, kind: 'job' }), { handle });
    const jobId = workers[0].lastId();
    client.notify({ id: 0, kind: 'cancel' });
    assert.deepEqual(workers[0].posted.at(-1)!.message, { id: 0, kind: 'cancel' });
    workers[0].reply({ id: jobId, type: 'done', value: 1 });
    assert.equal(await pending, 1);
    client.dispose();
});

test('a fallback crash message carries its catalog code; browser text and error replies keep theirs', async () => {
    const { workers, create } = fakeFactory();
    const failedCode = messageCode('messages:workers.autoPaintFailed');
    const unreadableCode = messageCode('messages:workers.autoPaintUnreadable');
    const client = createWorkerClient<Request, Response>({
        create,
        label: 'Auto-paint worker',
        failedCode,
        unreadableCode,
    });

    const crashed = client.request((id) => ({ id, kind: 'job' }), { handle });
    workers[0].crash();
    await assert.rejects(crashed, (error) => {
        assert.equal((error as Error).message, 'Auto-paint worker failed');
        assert.deepEqual(errorMessage(error), failedCode);
        return true;
    });

    const browser = client.request((id) => ({ id, kind: 'job' }), { handle });
    workers[1].crash('Uncaught TypeError: x is not a function');
    await assert.rejects(browser, (error) => {
        assert.equal(errorMessage(error), 'Uncaught TypeError: x is not a function');
        return true;
    });

    // Running out of memory shows one translated notice instead of the engine's text.
    const memory = client.request((id) => ({ id, kind: 'job' }), { handle });
    workers[2].crash('Uncaught RangeError: Array buffer allocation failed');
    await assert.rejects(memory, (error) => {
        assert.deepEqual(errorMessage(error), OUT_OF_MEMORY_CODE);
        return true;
    });

    const unreadable = client.request((id) => ({ id, kind: 'job' }), { handle });
    workers[3].onmessageerror?.({} as MessageEvent);
    await assert.rejects(unreadable, (error) => {
        assert.deepEqual(errorMessage(error), unreadableCode);
        return true;
    });

    // An error reply posted with workerErrorFields is rebuilt with its code.
    const replied = client.request((id) => ({ id, kind: 'job' }), {
        handle: (response: Response & { errorCode?: MessageCode }) => {
            if (response.type === 'error') throw errorFromWorker(response);
            return handle(response);
        },
    });
    const posted = structuredClone({
        id: workers[4].lastId(),
        type: 'error' as const,
        ...workerErrorFields(new MessageError('messages:matrix.pickCorners')),
    });
    workers[4].reply(posted);
    await assert.rejects(replied, (error) => {
        assert.equal((error as Error).message, 'Pick all four Stack Matrix corner markers');
        assert.deepEqual(errorMessage(error), { key: 'messages:matrix.pickCorners' });
        return true;
    });
});
