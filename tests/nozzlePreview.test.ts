import test from 'node:test';
import assert from 'node:assert/strict';

import {
    NOZZLE_EMPTY_IMAGE,
    NOZZLE_NARROW_ISOLATED,
    NOZZLE_NARROW_NEAR_WIDER,
    computeNozzlePreview,
    estimateNozzleAppearance,
    nozzleSampleSize,
    renderNozzleView,
    sampleAxis,
    sampleNozzleSource,
    type NozzlePixelReader,
} from '../src/lib/nozzlePreview.ts';
import type { NozzlePreviewResult, NozzleSourceImage } from '../src/types/imageEditing.ts';
import { loadViteModule } from './helpers/viteModule.ts';

type Rgba = readonly [number, number, number, number];
const BLUE: Rgba = [20, 40, 200, 255];
const RED: Rgba = [255, 10, 10, 255];
const CLEAR: Rgba = [0, 0, 0, 0];

function image(width: number, height: number, paint: (x: number, y: number) => Rgba) {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) data.set(paint(x, y), (y * width + x) * 4);
    }
    return data;
}

function source(width: number, height: number, data: Uint8ClampedArray): NozzleSourceImage {
    return { width, height, data, cropWidth: width, cropHeight: height };
}

function countRgb(data: Uint8ClampedArray, [r, g, b]: Rgba) {
    let count = 0;
    for (let i = 0; i < data.length; i += 4) {
        if (data[i] === r && data[i + 1] === g && data[i + 2] === b && data[i + 3] > 0) count++;
    }
    return count;
}

/** A reader over an in-memory RGBA image that records each read rectangle. */
function reader(width: number, data: Uint8ClampedArray) {
    const reads: [number, number, number, number][] = [];
    const read: NozzlePixelReader = (x, y, w, h) => {
        reads.push([x, y, w, h]);
        const out = new Uint8ClampedArray(w * h * 4);
        for (let row = 0; row < h; row++) {
            const from = ((y + row) * width + x) * 4;
            out.set(data.subarray(from, from + w * 4), row * w * 4);
        }
        return out;
    };
    return { read, reads };
}

// A 64 × 64 blue field with a red bar three pixels wide.
const barImage = () =>
    image(64, 64, (x, y) => (x >= 30 && x <= 32 && y > 8 && y < 55 ? RED : BLUE));

test('line-width sampling: the estimate drops details narrower than the line', () => {
    const input = barImage();
    const before = input.slice();
    // 3 px at 0.1 mm/px is a 0.3 mm bar: kept by a 0.2 mm line, lost to a 0.4 mm line.
    const fine = estimateNozzleAppearance(64, 64, input, 0.1, 0.2);
    const coarse = estimateNozzleAppearance(64, 64, input, 0.1, 0.4);
    assert.ok(countRgb(fine.data, RED) > 0);
    assert.equal(countRgb(coarse.data, RED), 0);
    assert.ok(coarse.changedPixelCount > fine.changedPixelCount);
    assert.deepEqual(input, before, 'the source pixels are never changed');
    // Doubling the print size and the line width describes the same physical ratio.
    assert.deepEqual(estimateNozzleAppearance(64, 64, input, 0.2, 0.4).data, fine.data);
});

test('line-width sampling: no estimate is invented when nothing is wide enough', () => {
    const input = barImage();
    const result = estimateNozzleAppearance(64, 64, input, 0.1, 20);
    assert.equal(result.coreCount, 0);
    assert.deepEqual(result.data, input);
    assert.throws(() => estimateNozzleAppearance(0, 64, input, 0.1, 0.4));
    assert.throws(() => estimateNozzleAppearance(64, 64, input, 0, 0.4));
});

test('preview sampling stays bounded and spans the exact crop', () => {
    assert.deepEqual(nozzleSampleSize(300, 200, 1024), { width: 300, height: 200 });
    assert.deepEqual(nozzleSampleSize(4096, 1024, 1024), { width: 1024, height: 256 });
    assert.deepEqual(nozzleSampleSize(5000, 3, 1024), { width: 1024, height: 1 });
    assert.deepEqual([...sampleAxis(5, 5)], [0, 1, 2, 3, 4]);
    const axis = sampleAxis(4096, 1024);
    assert.equal(axis[0], 0);
    assert.equal(axis[1023], 4095, 'the last sample lands on the last source pixel');
});

test('sampleNozzleSource crops to faint alpha edges and reads in bounded pieces', async () => {
    const width = 3000;
    const height = 1200;
    // Opaque art from x 100–2899, y 50–1149, plus a faint (alpha 1) pixel further out.
    const data = image(width, height, (x, y) => {
        if (x === 2950 && y === 20) return [200, 200, 200, 1];
        return x >= 100 && x < 2900 && y >= 50 && y < 1150 ? BLUE : CLEAR;
    });
    const { read, reads } = reader(width, data);
    const sampled = await sampleNozzleSource(read, width, height, 1024);
    assert.equal(sampled.cropWidth, 2950 - 100 + 1);
    assert.equal(sampled.cropHeight, 1149 - 20 + 1);
    assert.ok(sampled.width <= 1024 && sampled.height <= 1024);
    assert.equal(sampled.width, 1024);
    assert.equal(sampled.height, Math.round((1130 * 1024) / 2851));
    assert.equal(sampled.data.length, sampled.width * sampled.height * 4);
    // The faint corner pixel is the top-right sample, alpha intact.
    const corner = (sampled.width - 1) * 4;
    assert.deepEqual([...sampled.data.subarray(corner, corner + 4)], [200, 200, 200, 1]);
    // No read is larger than one strip, and the sampling pass reads one row per sample.
    for (const [, , w, h] of reads) assert.ok(w * h <= 1 << 20);
    assert.equal(reads.filter(([, , , h]) => h === 1).length, sampled.height);
});

test('sampleNozzleSource keeps small images pixel-exact and rejects empty ones', async () => {
    const data = image(6, 4, (x, y) => (x === 0 && y === 0 ? CLEAR : [x * 10, y * 10, 5, 3 + x]));
    const sampled = await sampleNozzleSource(reader(6, data).read, 6, 4, 1024);
    assert.equal(sampled.width, 6);
    assert.equal(sampled.height, 4);
    assert.deepEqual(sampled.data, data);
    const empty = new Uint8ClampedArray(4 * 4 * 4);
    await assert.rejects(sampleNozzleSource(reader(4, empty).read, 4, 4), {
        message: NOZZLE_EMPTY_IMAGE,
    });
});

test('narrow-region classification separates taken-over and isolated regions', async () => {
    // A red bar inside a wide blue field, and a lone red line on transparency.
    const data = image(80, 40, (x, y) => {
        if (x < 40) return x >= 18 && x <= 19 && y >= 5 && y < 35 ? RED : BLUE;
        return x === 60 && y >= 5 && y < 35 ? RED : CLEAR;
    });
    const result = await computeNozzlePreview({
        source: source(80, 40, data),
        printWidthMm: 8, // 0.1 mm per pixel
        lineWidthMm: 0.4,
    });
    const at = (x: number, y: number) => result.narrow[y * 80 + x];
    assert.equal(at(18, 20), NOZZLE_NARROW_NEAR_WIDER, 'bar beside a wider color');
    assert.equal(at(60, 20), NOZZLE_NARROW_ISOLATED, 'line with no wider neighbor');
    assert.equal(at(5, 20), 0, 'the wide field is not flagged');
    assert.equal(at(70, 20), 0, 'transparent pixels are never flagged');
    assert.equal(result.narrowNearWiderCount, 60);
    assert.equal(result.narrowIsolatedCount, 30);
    assert.equal(result.visiblePixelCount, 40 * 40 + 30);
    assert.equal(result.pixelSizeMm, 0.1);

    // At a finer line both red features have room and nothing is flagged.
    const fine = await computeNozzlePreview({
        source: source(80, 40, data),
        printWidthMm: 8,
        lineWidthMm: 0.1,
    });
    assert.equal(fine.narrowNearWiderCount + fine.narrowIsolatedCount, 0);
});

test('faint alpha edges survive every view', async () => {
    const data = image(30, 30, (x) => {
        if (x === 0) return [250, 250, 250, 3];
        return x === 15 ? RED : BLUE;
    });
    const input = source(30, 30, data);
    const result = await computeNozzlePreview({ source: input, printWidthMm: 3, lineWidthMm: 0.4 });
    for (let y = 0; y < 30; y++) {
        assert.equal(result.appearance[y * 30 * 4 + 3], 3, 'estimate keeps faint alpha');
    }
    assert.deepEqual(renderNozzleView('original', input, result), data);
    const overlay = renderNozzleView('narrow', input, result);
    for (let i = 0; i < 30 * 30; i++) {
        if (data[i * 4 + 3] === 0) assert.equal(overlay[i * 4 + 3], 0);
        else if (result.narrow[i]) assert.equal(overlay[i * 4 + 3], 255, 'flagged marks show');
        else assert.equal(overlay[i * 4 + 3], data[i * 4 + 3]);
    }
    // Views never share a buffer with the source or the result.
    assert.notEqual(renderNozzleView('estimate', input, result).buffer, result.appearance.buffer);
    assert.notEqual(renderNozzleView('original', input).buffer, data.buffer);
});

test('a cancelled estimate stops instead of finishing stale work', async () => {
    const input = source(64, 64, barImage());
    const controller = new AbortController();
    const pending = computeNozzlePreview(
        { source: input, printWidthMm: 6.4, lineWidthMm: 0.4 },
        controller.signal
    );
    controller.abort();
    await assert.rejects(pending, { name: 'AbortError' });
    const aborted = new AbortController();
    aborted.abort();
    await assert.rejects(
        computeNozzlePreview(
            { source: input, printWidthMm: 6.4, lineWidthMm: 0.4 },
            aborted.signal
        ),
        { name: 'AbortError' }
    );
});

test('the image worker client cancels stale nozzle previews and discards late answers', async () => {
    const posted: { kind: string; id: number }[] = [];
    const workers: FakeWorker[] = [];
    class FakeWorker {
        onmessage: ((event: { data: unknown }) => void) | null = null;
        onerror = null;
        onmessageerror = null;
        constructor() {
            workers.push(this);
        }
        postMessage(message: { kind: string; id: number }) {
            posted.push(message);
        }
        terminate() {}
    }
    const globals = globalThis as { Worker?: unknown };
    const NativeWorker = globals.Worker;
    globals.Worker = FakeWorker;
    try {
        const { createImageEditingClient } = await loadViteModule<
            typeof import('../src/lib/imageEditingClient.ts')
        >('/src/lib/imageEditingClient.ts');
        const client = createImageEditingClient();
        const input = source(2, 1, new Uint8ClampedArray([1, 2, 3, 255, 4, 5, 6, 255]));
        const preview = (printWidthMm: number) =>
            ({ width: 2, height: 1, printWidthMm }) as unknown as NozzlePreviewResult;

        const stale = new AbortController();
        const first = client.nozzlePreview(input, 10, 0.4, stale.signal);
        stale.abort();
        await assert.rejects(first, { name: 'AbortError' });
        const second = client.nozzlePreview(input, 20, 0.4, new AbortController().signal);

        assert.equal(workers.length, 1, 'one shared worker serves every request');
        assert.deepEqual(
            posted.map(({ kind, id }) => [kind, id]),
            [
                ['nozzle-preview', 1],
                ['cancel', 1],
                ['nozzle-preview', 2],
            ]
        );
        // The stale answer arrives late and is dropped; only the current one resolves.
        workers[0].onmessage!({ data: { id: 1, kind: 'nozzle-preview', preview: preview(10) } });
        workers[0].onmessage!({ data: { id: 2, kind: 'nozzle-preview', preview: preview(20) } });
        assert.equal((await second).printWidthMm, 20);
        // The caller's source is copied for the worker, never transferred away.
        assert.deepEqual([...input.data], [1, 2, 3, 255, 4, 5, 6, 255]);
        client.dispose();
    } finally {
        globals.Worker = NativeWorker;
    }
});
