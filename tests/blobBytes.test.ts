import assert from 'node:assert/strict';
import test from 'node:test';
import JSZip from 'jszip';
import { BLOB_SLICE_BYTES, blobSlices, readBlobBytes } from '../src/lib/blobBytes.ts';
import { openModelInSlicer } from '../src/lib/desktopSlicer.ts';
import { decodeProject } from '../src/lib/projectFile.ts';
import { readSlicerProject } from '../src/lib/slicerProjectPresets.ts';
import { patternBytes, WebviewBlob } from './helpers/webviewBlob.ts';

const S = BLOB_SLICE_BYTES;

test('blobs of every size around the slice boundaries come back whole and in order', async () => {
    const source = patternBytes(3 * S + 1);
    for (const size of [0, 1, S - 1, S, S + 1, 2 * S - 1, 2 * S, 2 * S + 1, 3 * S, 3 * S + 1]) {
        const expected = source.subarray(0, size);
        const slices: Uint8Array[] = [];
        for await (const slice of blobSlices(new WebviewBlob([expected], S))) slices.push(slice);
        assert.equal(slices.length, Math.ceil(size / S), `${size} bytes`);
        assert.ok(slices.slice(0, -1).every((slice) => slice.length === S));
        assert.ok(Buffer.concat(slices).equals(expected), `${size} bytes`);
        const whole = await readBlobBytes(new WebviewBlob([expected], S));
        assert.ok(Buffer.from(whole.buffer).equals(expected), `${size} bytes`);
    }
});

test('a blob the webview can read whole is read in one go', async () => {
    const bytes = patternBytes(2 * S);
    const blob = new WebviewBlob([bytes], bytes.length);
    assert.ok(Buffer.from((await readBlobBytes(blob)).buffer).equals(bytes));
    assert.deepEqual(blob.reads, []);
});

test('a slice that fails or comes back short is an error, not a hole', async () => {
    const bytes = patternBytes(3 * S);
    for (const short of [true, false]) {
        const blob = () => new WebviewBlob([bytes], S, { index: 1, short });
        await assert.rejects(readBlobBytes(blob()));
        const read: number[] = [];
        await assert.rejects(async () => {
            for await (const slice of blobSlices(blob())) read.push(slice.length);
        });
        assert.deepEqual(read, [S]);
    }
});

test('Open in slicer sends a model the webview cannot read whole', async () => {
    const bytes = patternBytes(2 * S + 5);
    const sent: unknown[] = [];
    const host = globalThis as { window?: unknown };
    const before = host.window;
    host.window = {
        __TAURI_INTERNALS__: {
            invoke: async (command: string, model: Uint8Array) => {
                sent.push(command);
                assert.ok(Buffer.from(model.buffer).equals(bytes));
                return '/cache/model.3mf';
            },
        },
    };
    try {
        const path = await openModelInSlicer(new WebviewBlob([bytes], S), 'model.3mf');
        assert.equal(path, '/cache/model.3mf');
        assert.deepEqual(sent, ['open_model_in_slicer']);
    } finally {
        host.window = before;
    }
});

test('projects and slicer files the webview cannot read whole still open', async () => {
    const png = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ3YAAAAASUVORK5CYII=',
        'base64'
    );
    const state = { name: 'Large' };
    const archive = new JSZip()
        .file('project.json', JSON.stringify({ format: 'kromacut-project', version: 1, state }))
        .file('image.png', png)
        .file('padding.bin', patternBytes(2 * S));
    const project = new WebviewBlob([await archive.generateAsync({ type: 'arraybuffer' })], S);
    assert.equal((await decodeProject(project)).image.size, png.length);

    const print = new JSZip()
        .file('Metadata/project_settings.config', '{}')
        .file('padding.bin', patternBytes(2 * S));
    const file = new WebviewBlob([await print.generateAsync({ type: 'arraybuffer' })], S);
    // It was read: its settings name no preset. A file that cannot be read is `invalid`.
    await assert.rejects(readSlicerProject(file), /noPreset/);
});
