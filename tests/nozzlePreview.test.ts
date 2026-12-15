import test from 'node:test';
import assert from 'node:assert/strict';

import {
    NOZZLE_DEFAULT_LINE_WIDTHS,
    NOZZLE_EMPTY_IMAGE,
    NOZZLE_NARROW_ISOLATED,
    NOZZLE_NARROW_NEAR_WIDER,
    NOZZLE_ISOLATED_ALPHA,
    computeNozzlePreview,
    estimateNozzleAppearance,
    nozzlePixelSizeMm,
    nozzleSampleSize,
    renderNozzleView,
    sampleAxis,
    sampleNozzleSource,
    type NozzlePixelReader,
} from '../src/lib/nozzlePreview.ts';
import { DEFAULT_EFFECTIVE_LINE_WIDTH } from '../src/lib/printSettingsStorage.ts';
import type { NozzlePreviewResult, NozzleSourceImage } from '../src/types/imageEditing.ts';
import { loadViteModule } from './helpers/viteModule.ts';

type Rgba = readonly [number, number, number, number];
const BLUE: Rgba = [20, 40, 200, 255];
const RED: Rgba = [255, 10, 10, 255];
const GREEN: Rgba = [20, 180, 40, 255];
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

test('the default line widths are 0.42 mm and 0.21 mm', () => {
    assert.deepEqual([...NOZZLE_DEFAULT_LINE_WIDTHS], [0.42, 0.21]);
    // The coarse default matches Kromacut's default effective line width.
    assert.equal(NOZZLE_DEFAULT_LINE_WIDTHS[0], DEFAULT_EFFECTIVE_LINE_WIDTH);
    // A 0.3 mm bar is lost to the 0.42 mm default and kept by the 0.21 mm default.
    const input = barImage();
    const [coarseWidth, fineWidth] = NOZZLE_DEFAULT_LINE_WIDTHS;
    const coarse = estimateNozzleAppearance(64, 64, input, 0.1, coarseWidth);
    const fine = estimateNozzleAppearance(64, 64, input, 0.1, fineWidth);
    assert.equal(countRgb(coarse.data, RED), 0);
    assert.ok(countRgb(fine.data, RED) > 0);
});

test('line-width sampling: no estimate is invented when nothing is wide enough', () => {
    const input = barImage();
    const result = estimateNozzleAppearance(64, 64, input, 0.1, 20);
    assert.equal(result.coreCount, 0);
    assert.deepEqual(result.data, input);
    assert.throws(() => estimateNozzleAppearance(0, 64, input, 0.1, 0.4));
    assert.throws(() => estimateNozzleAppearance(64, 64, input, 0, 0.4));
});

test('preview sampling stays bounded, keeps square pixels and spans the exact crop', () => {
    assert.deepEqual(nozzleSampleSize(300, 200, 1024), { width: 300, height: 200 });
    assert.deepEqual(nozzleSampleSize(4096, 4096, 1024), { width: 1024, height: 1024 });
    assert.deepEqual(nozzleSampleSize(4096, 1024, 1024), { width: 2048, height: 512 });
    // Thin strips are sampled pixel-exact instead of being squashed to one stretched row.
    assert.deepEqual(nozzleSampleSize(5000, 3, 1024), { width: 5000, height: 3 });
    assert.deepEqual(nozzleSampleSize(1, 5000, 1024), { width: 1, height: 5000 });
    // A short side thinner than one sample at the budget becomes one sample of its own width.
    assert.deepEqual(nozzleSampleSize(5000, 3, 64), { width: 1667, height: 1 });
    for (const [w, h, maxSide] of [
        [2851, 1130, 1024],
        [16384, 3, 1024],
        [3, 16384, 64],
        [9000, 700, 1024],
        [12345, 6789, 1024],
        [5000, 3, 64],
    ]) {
        const size = nozzleSampleSize(w, h, maxSide);
        const across = w / size.width;
        const down = h / size.height;
        assert.ok(Math.abs(across - down) / Math.max(across, down) < 0.01, `${w}×${h} is square`);
        assert.ok(
            size.width * size.height <= Math.max(w, h, maxSide * maxSide),
            `${w}×${h} stays bounded`
        );
    }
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
    assert.deepEqual(
        { width: sampled.width, height: sampled.height },
        nozzleSampleSize(2851, 1130, 1024)
    );
    assert.ok(sampled.width < 2851 && sampled.width * sampled.height <= 1024 * 1024 * 1.01);
    assert.equal(sampled.data.length, sampled.width * sampled.height * 4);
    // The faint corner pixel is the top-right sample, alpha intact.
    const corner = (sampled.width - 1) * 4;
    assert.deepEqual([...sampled.data.subarray(corner, corner + 4)], [200, 200, 200, 1]);
    // No read is larger than one strip; the sampling pass reads one band of rows per sampled
    // row, and the bands cover the crop's rows exactly once.
    for (const [, , w, h] of reads) assert.ok(w * h <= 1 << 20);
    const bands = reads.filter(([x, , w]) => x === 100 && w === 2851);
    assert.equal(bands.length, sampled.height);
    assert.equal(
        bands.reduce((rows, [, , , h]) => rows + h, 0),
        1130
    );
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
        const first = client.nozzlePreview(input, 10, 0.4, 'nearest', stale.signal);
        stale.abort();
        await assert.rejects(first, { name: 'AbortError' });
        const second = client.nozzlePreview(
            input,
            20,
            0.4,
            'nearest',
            new AbortController().signal
        );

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

test('thin details survive downsampling and are still flagged as narrow', async () => {
    // A 4096 × 64 blue field with 1 px red lines, sampled four times smaller per side.
    const lines = [101, 502, 1003, 2005, 3007];
    const width = 4096;
    const height = 64;
    const data = image(width, height, (x, y) => (lines.includes(x) || y === 33 ? RED : BLUE));
    const sampled = await sampleNozzleSource(reader(width, data).read, width, height, 128);
    assert.deepEqual([sampled.width, sampled.height], [1024, 16]);
    // Plain nearest sampling would miss some of these lines.
    const centers = new Set(sampleAxis(width, sampled.width));
    assert.ok(
        lines.some((x) => !centers.has(x)),
        'the test needs lines between samples'
    );

    const redColumns = (row: number) => {
        const found: number[] = [];
        for (let x = 0; x < sampled.width; x++) {
            const at = (row * sampled.width + x) * 4;
            if (sampled.data[at] === RED[0] && sampled.data[at + 2] === RED[2]) found.push(x);
        }
        return found;
    };
    // Every vertical line keeps one sample column, the horizontal line one full row.
    assert.equal(redColumns(3).length, lines.length);
    for (const x of lines) {
        assert.ok(
            redColumns(3).some((column) => Math.abs(column * 4 - x) <= 4),
            `line ${x}`
        );
    }
    const horizontal = [...Array(sampled.height).keys()].filter(
        (row) => redColumns(row).length === sampled.width
    );
    assert.equal(horizontal.length, 1);

    // At 0.4 mm per sample, a 1 mm line flags every kept line as too narrow.
    const result = await computeNozzlePreview({
        source: sampled,
        printWidthMm: 409.6,
        lineWidthMm: 1,
    });
    assert.ok(Math.abs(result.pixelSizeMm - 0.4) < 1e-9);
    for (const column of redColumns(3)) {
        assert.notEqual(result.narrow[3 * sampled.width + column], 0);
    }
});

test('thin strips keep square pixels and are not measured wider than they are', async () => {
    for (const [width, height, maxSide] of [
        [5000, 3, 1024],
        [3, 5000, 1024],
        [5000, 3, 64],
        [3, 5000, 64],
    ]) {
        const data = image(width, height, () => BLUE);
        const sampled = await sampleNozzleSource(reader(width, data).read, width, height, maxSide);
        // 0.1 mm per source pixel: the strip is 0.3 mm across its short side.
        const printWidthMm = width * 0.1;
        const pixelSizeMm = nozzlePixelSizeMm(sampled, printWidthMm);
        const shortSamples = Math.min(sampled.width, sampled.height);
        assert.ok(shortSamples * pixelSizeMm <= 0.3 + 1e-9, `${width}×${height} short side`);
        const coarse = await computeNozzlePreview({
            source: sampled,
            printWidthMm,
            lineWidthMm: 0.4,
        });
        assert.equal(
            coarse.narrowIsolatedCount,
            coarse.visiblePixelCount,
            `${width}×${height}: a 0.3 mm strip is too narrow for a 0.4 mm line`
        );
        assert.equal(coarse.coreCount, 0);
        if (shortSamples === 3) {
            const fine = await computeNozzlePreview({
                source: sampled,
                printWidthMm,
                lineWidthMm: 0.2,
            });
            assert.equal(fine.narrowIsolatedCount + fine.narrowNearWiderCount, 0);
        }
    }
});

test('"Estimated print" and "Too narrow" agree on stripes at the line width', async () => {
    for (const stripe of [2, 3, 4, 5, 6]) {
        const data = image(60, 40, (x) => (x >= 20 && x < 20 + stripe ? RED : BLUE));
        const input = source(60, 40, data);
        // 6 mm wide: 0.1 mm per pixel. The stripe fits a line exactly as wide as it is, and
        // not one half a pixel wider.
        for (const [lineWidthMm, fits] of [
            [stripe * 0.1, true],
            [(stripe + 0.5) * 0.1, false],
        ] as const) {
            const result = await computeNozzlePreview({
                source: input,
                printWidthMm: 6,
                lineWidthMm,
            });
            let flagged = 0;
            for (let y = 0; y < 40; y++) {
                for (let x = 20; x < 20 + stripe; x++) if (result.narrow[y * 60 + x]) flagged++;
            }
            const kept = countRgb(result.appearance, RED);
            const label = `${stripe} px stripe, ${lineWidthMm.toFixed(2)} mm line`;
            if (fits) {
                assert.equal(flagged, 0, `${label}: not too narrow`);
                assert.ok(kept > 0, `${label}: kept in the estimate`);
            } else {
                assert.equal(flagged, stripe * 40, `${label}: too narrow`);
                assert.equal(kept, 0, `${label}: taken over in the estimate`);
            }
        }
    }
});

test('an isolated narrow island is faded, never repainted from another island', async () => {
    // A wide blue block and, two transparent pixels away, a lone 1 px red line.
    const data = image(30, 20, (x, y) => {
        if (x < 20) return BLUE;
        return x === 22 && y >= 2 && y < 18 ? RED : CLEAR;
    });
    const result = await computeNozzlePreview({
        source: source(30, 20, data),
        printWidthMm: 3,
        lineWidthMm: 0.4,
    });
    assert.equal(result.narrowIsolatedCount, 16);
    for (let y = 2; y < 18; y++) {
        const at = (y * 30 + 22) * 4;
        assert.deepEqual(
            [...result.appearance.subarray(at, at + 3)],
            [...RED.slice(0, 3)],
            'keeps its own color'
        );
        assert.equal(result.appearance[at + 3], Math.round(255 * NOZZLE_ISOLATED_ALPHA));
    }
    assert.equal(countRgb(result.appearance, BLUE), 20 * 20);
});

test('a narrow line takes the color of the wider region it touches, not one across a gap', async () => {
    // Blue block left of a 1 px gap. Right of the gap, a red line runs down into a green block.
    // The nearest blue core is much closer to the line than any green core.
    const data = image(61, 60, (x, y) => {
        if (x < 20) return y < 40 ? BLUE : CLEAR;
        if (x === 20) return CLEAR;
        if (y >= 40) return GREEN;
        return x === 21 ? RED : CLEAR;
    });
    const result = await computeNozzlePreview({
        source: source(61, 60, data),
        printWidthMm: 6.1,
        lineWidthMm: 0.4,
    });
    assert.equal(result.narrowNearWiderCount, 40);
    for (let y = 0; y < 40; y++) {
        const at = (y * 61 + 21) * 4;
        assert.deepEqual([...result.appearance.subarray(at, at + 4)], [...GREEN]);
    }
});
