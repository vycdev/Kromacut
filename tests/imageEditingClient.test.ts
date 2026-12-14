import test from 'node:test';
import assert from 'node:assert/strict';

import { createImageEditingClient } from '../src/lib/imageEditingClient.ts';
import type { ImageEditRequest, ImageEditResponse } from '../src/types/imageEditing.ts';

/**
 * The shared image worker, faked: it records requests and answers only when told to, so a test
 * can deliver a result after the request that asked for it was superseded.
 */
class FakeWorker {
    static last: FakeWorker | null = null;
    onmessage: ((event: { data: ImageEditResponse }) => void) | null = null;
    onerror: unknown = null;
    onmessageerror: unknown = null;
    posted: ImageEditRequest[] = [];
    terminated = false;
    constructor() {
        FakeWorker.last = this;
    }
    postMessage(message: ImageEditRequest) {
        this.posted.push(message);
    }
    terminate() {
        this.terminated = true;
    }
    reply(data: ImageEditResponse) {
        this.onmessage?.({ data });
    }
}

class FakeBitmap {
    closed = false;
    readonly label: string;
    constructor(label: string) {
        this.label = label;
    }
    close() {
        this.closed = true;
    }
}

async function withFakeWorker(run: (bitmaps: FakeBitmap[]) => Promise<void>) {
    const globals = globalThis as Record<string, unknown>;
    const saved = ['Worker', 'createImageBitmap', 'OffscreenCanvas'].map((k) => [k, globals[k]]);
    const bitmaps: FakeBitmap[] = [];
    globals.Worker = FakeWorker;
    globals.OffscreenCanvas = class {};
    globals.createImageBitmap = async () => {
        const bitmap = new FakeBitmap(`source-${bitmaps.length}`);
        bitmaps.push(bitmap);
        return bitmap;
    };
    try {
        await run(bitmaps);
    } finally {
        for (const [key, value] of saved) globals[key as string] = value;
        FakeWorker.last = null;
    }
}

const source = { width: 4, height: 4 } as unknown as HTMLCanvasElement;
const edit = { adjustments: {}, replacements: { '#ff0000': '#C12E1F' } };
const renders = (worker: FakeWorker) =>
    worker.posted.filter(
        (m): m is Extract<ImageEditRequest, { kind: 'render' }> => m.kind === 'render'
    );

test('a superseded render is cancelled in the worker and its late result is discarded', async () => {
    await withFakeWorker(async () => {
        const client = createImageEditingClient();
        const first = new AbortController();
        const stale = client.render(source, edit, 'preview', first.signal);
        // Let the first request reach the worker before the image changes.
        await new Promise((resolve) => setTimeout(resolve, 0));
        const worker = FakeWorker.last!;
        const [staleRequest] = renders(worker);
        assert.deepEqual(staleRequest.snapshot.replacements, edit.replacements);

        // The image changed: the old render is aborted and a new one starts.
        first.abort(new DOMException('Image changed', 'AbortError'));
        await assert.rejects(stale, { name: 'AbortError' });
        assert.deepEqual(worker.posted.at(-1), { kind: 'cancel', id: staleRequest.id });

        const fresh = client.render(source, edit, 'preview', new AbortController().signal);
        await new Promise((resolve) => setTimeout(resolve, 0));
        const freshRequest = renders(worker).at(-1)!;
        assert.notEqual(freshRequest.id, staleRequest.id);

        // The old render finishes anyway: its pixels are released, never delivered.
        const late = new FakeBitmap('late');
        worker.reply({
            id: staleRequest.id,
            kind: 'result',
            image: late as unknown as ImageBitmap,
        });
        assert.equal(late.closed, true);

        const current = new FakeBitmap('current');
        worker.reply({
            id: freshRequest.id,
            kind: 'result',
            image: current as unknown as ImageBitmap,
        });
        assert.equal(await fresh, current);
        assert.equal(current.closed, false);
        client.dispose();
        assert.equal(worker.terminated, true);
    });
});

test('a render aborted before it reaches the worker sends nothing and frees its snapshot', async () => {
    await withFakeWorker(async (bitmaps) => {
        const client = createImageEditingClient();
        const controller = new AbortController();
        const pending = client.render(source, edit, 'png', controller.signal);
        controller.abort(new DOMException('Image changed', 'AbortError'));
        await assert.rejects(pending, { name: 'AbortError' });
        assert.equal(bitmaps.length, 1);
        assert.equal(bitmaps[0].closed, true);
        assert.equal(FakeWorker.last?.posted.length ?? 0, 0);
        client.dispose();
    });
});

test('disposing the client rejects renders still in flight', async () => {
    await withFakeWorker(async () => {
        const client = createImageEditingClient();
        const pending = client.render(source, edit, 'png', new AbortController().signal);
        await new Promise((resolve) => setTimeout(resolve, 0));
        client.dispose();
        await assert.rejects(pending, { name: 'AbortError' });
    });
});
