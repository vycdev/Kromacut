import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
    createDeditherRun,
    dedither,
    deditherChunkRows,
    deditherTieHash,
    deditherTieIndex,
} from '../src/lib/dedither.ts';
import {
    deditherCases,
    deditherFixtures,
    deditherGoldensPath,
    rgbaDigest,
} from './helpers/deditherFixtures.ts';
import { legacyDedither, type LegacyDeditherTie } from './helpers/legacyDedither.ts';

const fixtures = deditherFixtures();
const cases = deditherCases(fixtures);
const run = (rgba: Uint8ClampedArray, width: number, height: number, weight: number, passes = 1) =>
    dedither(new Uint8ClampedArray(rgba), width, height, { weight, passes });

test('dedither output matches the pinned goldens', () => {
    const { goldens } = JSON.parse(readFileSync(deditherGoldensPath, 'utf8')) as {
        goldens: Record<string, string>;
    };
    assert.deepEqual(Object.keys(goldens).sort(), cases.map(({ key }) => key).sort());
    for (const { key, fixture, weight, passes } of cases) {
        const output = run(fixture.rgba, fixture.width, fixture.height, weight, passes);
        assert.equal(rgbaDigest(output), goldens[key], key);
    }
});

test('dedither matches the old inline loop byte for byte given the same tie-break', () => {
    for (const { key, fixture, weight, passes } of cases) {
        const legacy = legacyDedither(
            fixture.rgba,
            fixture.width,
            fixture.height,
            weight,
            passes,
            deditherTieIndex
        );
        const output = run(fixture.rgba, fixture.width, fixture.height, weight, passes);
        assert.equal(rgbaDigest(output), rgbaDigest(legacy), key);
    }
});

test('dedither agrees with the old random loop on every pixel that is not a tie', () => {
    let ties = 0;
    for (const fixture of fixtures) {
        const { width, height, rgba } = fixture;
        for (const weight of [1, 4, 8, 9]) {
            const tieAt = new Map<number, LegacyDeditherTie>();
            const legacy = legacyDedither(rgba, width, height, weight, 1, undefined, (tie) =>
                tieAt.set(tie.y * width + tie.x, tie)
            );
            const output = run(rgba, width, height, weight);
            ties += tieAt.size;
            for (let i = 0; i < width * height; i++) {
                const at = `${fixture.name} w${weight} pixel ${i % width},${Math.floor(i / width)}`;
                const pixel = output.subarray(i * 4, i * 4 + 4);
                const tie = tieAt.get(i);
                if (!tie) {
                    assert.deepEqual(pixel, legacy.subarray(i * 4, i * 4 + 4), at);
                    continue;
                }
                const packed = (pixel[0] << 24) | (pixel[1] << 16) | (pixel[2] << 8) | pixel[3] | 0;
                assert.ok(tie.candidates.includes(packed), `${at} picked a tied color`);
            }
        }
    }
    assert.ok(ties > 1000, `fixtures should exercise ties, saw ${ties}`);
});

test('dedither output does not depend on chunk size', () => {
    const { width, height, rgba } = fixtures.find(({ name }) => name === 'noise-3')!;
    const expected = rgbaDigest(run(rgba, width, height, 4, 3));
    for (const rows of [1, 7, height - 1, height + 1]) {
        const pixels = new Uint8ClampedArray(rgba);
        const dedithering = createDeditherRun(pixels, width, height, { weight: 4, passes: 3 });
        let steps = 0;
        while (!dedithering.step(rows)) steps++;
        assert.equal(dedithering.processedRows, dedithering.totalRows);
        assert.equal(rgbaDigest(pixels), expected, `${rows} rows per step`);
        assert.equal(steps, Math.ceil((3 * height) / rows) - 1);
    }
});

test('dedither run reports rows and passes as it goes', () => {
    const pixels = new Uint8ClampedArray(5 * 4 * 4);
    const dedithering = createDeditherRun(pixels, 5, 4, { weight: 4, passes: 2 });
    assert.equal(dedithering.totalRows, 8);
    assert.equal(dedithering.step(3), false);
    assert.deepEqual([dedithering.pass, dedithering.row, dedithering.processedRows], [0, 3, 3]);
    assert.equal(dedithering.step(3), false);
    assert.deepEqual([dedithering.pass, dedithering.row, dedithering.processedRows], [1, 2, 6]);
    assert.equal(dedithering.step(3), true);
    assert.deepEqual([dedithering.pass, dedithering.processedRows], [2, 8]);
});

test('dedither handles empty images, zero passes, and rejects mismatched buffers', () => {
    assert.deepEqual(run(new Uint8ClampedArray(0), 0, 0, 4, 3), new Uint8ClampedArray(0));
    const { width, height, rgba } = fixtures.find(({ name }) => name === 'noise-3')!;
    assert.deepEqual(run(rgba, width, height, 9, 0), rgba);
    assert.throws(() => run(new Uint8ClampedArray(12), 2, 2, 4), RangeError);
    assert.throws(() => run(new Uint8ClampedArray(16), 2.5, 2, 4), RangeError);
});

test('dedither tie-break is pinned and spreads evenly across tied colors', () => {
    // Pinned so another implementation (such as a future WASM kernel) can match it exactly.
    assert.deepEqual(
        [
            deditherTieHash(0, 0, 0),
            deditherTieHash(1, 0, 0),
            deditherTieHash(0, 1, 0),
            deditherTieHash(0, 0, 1),
            deditherTieHash(16383, 16383, 9),
        ],
        [641118416, 1999563142, 1698499208, 3725475654, 2900642036]
    );
    for (let tieCount = 2; tieCount <= 8; tieCount++) {
        const hits = new Array<number>(tieCount).fill(0);
        for (let y = 0; y < 200; y++) {
            for (let x = 0; x < 200; x++) hits[deditherTieIndex(x, y, y % 3, tieCount)]++;
        }
        const expected = 40_000 / tieCount;
        for (const count of hits) {
            assert.ok(Math.abs(count - expected) < expected * 0.05, `${tieCount}: ${hits}`);
        }
    }
});

test('dedither chunks are about a quarter megapixel and never empty', () => {
    assert.equal(deditherChunkRows(1024), 256);
    assert.equal(deditherChunkRows(3888), 67);
    assert.equal(deditherChunkRows(1_000_000), 1);
    assert.equal(deditherChunkRows(0), 262_144);
});

test('dedither worker transfers the buffer back and reports progress between chunks', async () => {
    const messages: Array<{ message: unknown; transfer?: unknown[] }> = [];
    const scope = globalThis as unknown as {
        self?: unknown;
        onmessage?: (event: { data: unknown }) => void;
    };
    const previousSelf = scope.self;
    const workerScope: {
        onmessage?: (event: { data: unknown }) => void;
        postMessage: (message: unknown, options?: { transfer?: unknown[] }) => void;
    } = {
        postMessage: (message, options) => messages.push({ message, transfer: options?.transfer }),
    };
    scope.self = workerScope;
    try {
        await import(`../src/workers/dedither.worker.ts?test=${Date.now()}`);
        const { width, height, rgba } = fixtures.find(({ name }) => name === 'logo')!;
        const pixels = new Uint8ClampedArray(rgba).buffer;
        workerScope.onmessage!({
            data: { id: 7, width, height, pixels, settings: { weight: 4, passes: 2 } },
        });
        const progress = messages.slice(0, -1).map(({ message }) => message);
        // 1024 rows per pass in 256-row chunks: 8 chunks, the last one answered by the result.
        assert.deepEqual(
            progress.map((message) => (message as { processedRows: number }).processedRows),
            [256, 512, 768, 1024, 1280, 1536, 1792]
        );
        assert.deepEqual(progress[4], {
            id: 7,
            type: 'progress',
            pass: 1,
            row: 256,
            processedRows: 1280,
        });
        const last = messages.at(-1)!;
        assert.deepEqual(last.transfer, [pixels]);
        const result = last.message as { id: number; type: string; pixels: ArrayBuffer };
        assert.equal(result.type, 'result');
        assert.equal(result.id, 7);
        assert.equal(
            rgbaDigest(new Uint8ClampedArray(result.pixels)),
            rgbaDigest(run(rgba, width, height, 4, 2))
        );

        messages.length = 0;
        workerScope.onmessage!({
            data: {
                id: 8,
                width: 3,
                height: 3,
                pixels: new ArrayBuffer(4),
                settings: { weight: 4, passes: 1 },
            },
        });
        assert.equal(messages.length, 1);
        assert.equal((messages[0].message as { type: string }).type, 'error');
    } finally {
        scope.self = previousSelf;
    }
});
