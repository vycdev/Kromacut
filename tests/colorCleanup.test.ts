import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';

import { runColorCleanupJob, type ColorCleanupJobResponse } from '../src/lib/colorCleanupJob.ts';
import { cleanEdges, countOpaqueColors, indexOpaquePixels, labOf } from '../src/lib/edgeClean.ts';
import {
    mergeColorStats,
    mergeSmallColors,
    planMergeSmallColors,
    type MergeColorStats,
} from '../src/lib/mergeSmallColors.ts';

const RED = [210, 45, 72];
const LIGHT = [238, 218, 208];
const INK = [24, 18, 25];
const STRAND = [150, 125, 120];
const BLUE = [61, 111, 176];

/**
 * Synthetic line art: a light disc with a dark outline on red, a thin strand and a small blue eye
 * inside the disc, 4×4 supersampled so every edge has anti-aliasing blends, and a transparent
 * corner. Small enough to stay well under 256 colors.
 */
function lineArt(size = 96) {
    const S = 4;
    const data = new Uint8ClampedArray(size * size * 4);
    const c = size / 2;
    const R = size * 0.36;
    const shade = (x: number, y: number) => {
        const d = Math.hypot(x - c, y - c);
        if (d > R + 1.6) return RED;
        if (d > R - 1.6) return INK;
        if (Math.hypot(x - (c + 9), y - (c - 6)) < 2.6) return BLUE;
        // a 1 px strand from top-left to bottom-right of the disc
        if (Math.abs(x - y + 6) / Math.SQRT2 < 0.55) return STRAND;
        return LIGHT;
    };
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const acc = [0, 0, 0];
            for (let sy = 0; sy < S; sy++) {
                for (let sx = 0; sx < S; sx++) {
                    const v = shade(x + (sx + 0.5) / S, y + (sy + 0.5) / S);
                    acc[0] += v[0];
                    acc[1] += v[1];
                    acc[2] += v[2];
                }
            }
            const i = (y * size + x) * 4;
            data[i] = Math.round(acc[0] / (S * S));
            data[i + 1] = Math.round(acc[1] / (S * S));
            data[i + 2] = Math.round(acc[2] / (S * S));
            data[i + 3] = x < 3 && y < 3 ? 0 : 255;
        }
    }
    return { data, width: size, height: size };
}

const digest = (data: Uint8ClampedArray) =>
    createHash('sha1').update(data).digest('hex').slice(0, 16);
const colorSet = (data: Uint8ClampedArray) => {
    const set = new Set<number>();
    for (let i = 0; i < data.length; i += 4)
        if (data[i + 3] === 255) set.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
    return set;
};
const rgb = ([r, g, b]: number[]) => (r << 16) | (g << 8) | b;
const pixel = (img: { data: Uint8ClampedArray; width: number }, x: number, y: number) => {
    const i = (y * img.width + x) * 4;
    return rgb([img.data[i], img.data[i + 1], img.data[i + 2]]);
};

test('Clean edges output matches the pinned golden and is deterministic', () => {
    const src = lineArt();
    const a = new Uint8ClampedArray(src.data);
    const b = new Uint8ClampedArray(src.data);
    const statsA = cleanEdges(a, src.width, src.height);
    const statsB = cleanEdges(b, src.width, src.height);
    assert.equal(digest(a), digest(b));
    assert.deepEqual(statsA, statsB);
    assert.deepEqual(statsA, {
        colorsBefore: 35,
        colorsAfter: 8,
        regionColors: 2,
        lineColors: 6,
        changedPixels: 494,
    });
    assert.equal(digest(a), '33d11fc4d5dfefc3');
});

test('Clean edges snaps blends to existing colors and keeps lines, regions and transparency', () => {
    const src = lineArt();
    const out = new Uint8ClampedArray(src.data);
    const stats = cleanEdges(out, src.width, src.height);
    const before = colorSet(src.data);
    const after = colorSet(out);
    assert.equal(stats.colorsBefore, before.size);
    assert.equal(stats.colorsAfter, after.size);
    assert.ok(after.size < before.size / 4, `${before.size} → ${after.size}`);
    // No new colors: every output color was already in the image.
    for (const c of after) assert.ok(before.has(c), c.toString(16));
    // Region, outline and strand colors survive.
    for (const c of [RED, LIGHT, INK]) assert.ok(after.has(rgb(c)), c.join(','));
    // Region interiors are untouched.
    const img = { data: out, width: src.width };
    assert.equal(pixel(img, 5, 48), rgb(RED));
    assert.equal(pixel(img, 30, 60), rgb(LIGHT));
    // Every outline cross-section reads one ink tone, red outside and light inside.
    const c = src.width / 2;
    const R = src.width * 0.36;
    for (let y = Math.round(c - 10); y <= Math.round(c + 10); y++) {
        const row: number[] = [];
        for (let x = 0; x < Math.round(c - R + 6); x++) row.push(pixel(img, x, y));
        const tones = new Set(row);
        assert.ok(tones.size <= 3, `row ${y} has ${tones.size} tones`);
        assert.equal(row[0], rgb(RED));
        assert.equal(row.at(-1), rgb(LIGHT));
    }
    // Transparent pixels never change.
    for (let i = 0; i < out.length; i += 4)
        if (src.data[i + 3] !== 255)
            assert.deepEqual([...out.subarray(i, i + 4)], [...src.data.subarray(i, i + 4)]);
});

test('Clean edges leaves an image without blends alone', () => {
    const width = 20;
    const height = 20;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let p = 0; p < width * height; p++) {
        const v = p % width < 10 ? RED : LIGHT;
        data.set([...v, 255], p * 4);
    }
    const out = new Uint8ClampedArray(data);
    const stats = cleanEdges(out, width, height);
    assert.equal(stats.changedPixels, 0);
    assert.deepEqual(out, data);
});

test('the worker job matches the direct call and reports progress up to 1', () => {
    const src = lineArt();
    const direct = new Uint8ClampedArray(src.data);
    const stats = cleanEdges(direct, src.width, src.height);
    const responses: ColorCleanupJobResponse[] = [];
    runColorCleanupJob(
        {
            id: 7,
            kind: 'cleanEdges',
            width: src.width,
            height: src.height,
            pixels: new Uint8ClampedArray(src.data).buffer,
        },
        (response) => responses.push(response)
    );
    const result = responses.at(-1);
    assert.equal(result?.type, 'cleanEdges');
    if (result?.type !== 'cleanEdges') return;
    assert.deepEqual(new Uint8ClampedArray(result.pixels), direct);
    assert.deepEqual(result.stats, stats);
    const progress = responses.flatMap((r) => (r.type === 'progress' ? [r.fraction] : []));
    assert.ok(progress.length > 1);
    assert.deepEqual(
        progress,
        [...progress].sort((a, b) => a - b)
    );
    assert.equal(progress.at(-1), 1);
});

test('the worker job reports a size mismatch as an error', () => {
    const responses: ColorCleanupJobResponse[] = [];
    runColorCleanupJob(
        { id: 1, kind: 'cleanEdges', width: 4, height: 4, pixels: new ArrayBuffer(8) },
        (response) => responses.push(response)
    );
    assert.equal(responses.at(-1)?.type, 'error');
});

// Hand-built statistics for the merge plan. Colors are listed in image order.
function stats(colors: [number[], number, boolean?][]): MergeColorStats {
    const list = colors.map(([c, count, line]) => ({ rgb: rgb(c), count, line: !!line }));
    return { colors: list, opaquePixels: list.reduce((s, c) => s + c.count, 0) };
}

test('Merge small colors merges into the nearest Lab color, smallest first', () => {
    const plan = planMergeSmallColors(
        stats([
            [RED, 6000],
            [LIGHT, 3900],
            [[205, 50, 75], 40], // near red
            [[230, 210, 200], 30], // near light
            [[215, 40, 70], 30], // near red, ties with the previous on size
        ]),
        { thresholdPercent: 1, keepThinLines: true }
    );
    assert.deepEqual([...plan.target], [0, 1, 0, 1, 0]);
    assert.equal(plan.under, 3);
    assert.equal(plan.merged, 3);
    assert.equal(plan.colorsAfter, 2);
    assert.equal(plan.keptDistinct, 0);
});

test('Merge small colors keeps a small distinct color (ΔE guard) and thin lines', () => {
    const input = stats([
        [RED, 6000],
        [LIGHT, 3800],
        [BLUE, 40], // eye: nothing within ΔE 20
        [[200, 182, 175], 90, true], // a line tone within ΔE 20 of the light region
        [[230, 210, 200], 70],
    ]);
    const eyeDistance = Math.hypot(...labOf(rgb(BLUE)).map((v, i) => v - labOf(rgb(RED))[i]));
    assert.ok(eyeDistance > 20);
    const kept = planMergeSmallColors(input, { thresholdPercent: 2, keepThinLines: true });
    assert.deepEqual([...kept.target], [0, 1, 2, 3, 1]);
    assert.equal(kept.under, 3);
    assert.equal(kept.keptDistinct, 1);
    assert.equal(kept.keptLines, 1);
    assert.equal(kept.colorsAfter, 4);
    // Without Keep thin lines, the line merges into its nearest color, and nothing counts as a line.
    const merged = planMergeSmallColors(input, { thresholdPercent: 2, keepThinLines: false });
    assert.equal(merged.keptLines, 0);
    assert.notEqual(merged.target[3], 3);
    assert.equal(merged.target[2], 2);
});

test('Merge small colors never merges below two colors', () => {
    const plan = planMergeSmallColors(
        stats([
            [RED, 10],
            [[200, 50, 70], 10],
            [[205, 48, 72], 10],
        ]),
        { thresholdPercent: 100, keepThinLines: false }
    );
    assert.equal(plan.colorsAfter, 2);
});

test('Merge small colors on line art: pinned golden, determinism and the preview agrees', () => {
    const src = lineArt();
    const a = new Uint8ClampedArray(src.data);
    const b = new Uint8ClampedArray(src.data);
    const options = { thresholdPercent: 0.5, keepThinLines: true };
    const planA = mergeSmallColors(a, src.width, src.height, options);
    const planB = mergeSmallColors(b, src.width, src.height, options);
    assert.equal(digest(a), digest(b));
    assert.deepEqual(planA, planB);
    // The helper's preview runs the same plan on statistics from the unmodified image.
    const preview = planMergeSmallColors(
        mergeColorStats(src.data, src.width, src.height, true),
        options
    );
    assert.deepEqual(preview, planA);
    assert.equal(colorSet(a).size, planA.colorsAfter);
    assert.equal(countOpaqueColors(src.data), planA.colorsAfter + planA.merged);
    // The blue eye is small but distinct, so it stays.
    assert.ok(colorSet(a).has(rgb(BLUE)));
    assert.deepEqual(
        {
            under: planA.under,
            merged: planA.merged,
            colorsAfter: planA.colorsAfter,
            keptDistinct: planA.keptDistinct,
            keptLines: planA.keptLines,
        },
        { under: 30, merged: 22, colorsAfter: 13, keptDistinct: 2, keptLines: 5 }
    );
    assert.equal(digest(a), 'df8916000216e567');
    // Keep thin lines protects line tones that the plain merge removes.
    const plain = new Uint8ClampedArray(src.data);
    const plainPlan = mergeSmallColors(plain, src.width, src.height, {
        ...options,
        keepThinLines: false,
    });
    assert.ok(plainPlan.colorsAfter < planA.colorsAfter);
});

test('indexOpaquePixels skips pixels that are not fully opaque', () => {
    const data = new Uint8ClampedArray([1, 2, 3, 255, 1, 2, 3, 128, 0, 0, 0, 0, 4, 5, 6, 255]);
    const image = indexOpaquePixels(data, 2, 2);
    assert.deepEqual(image.palette, [0x010203, 0x040506]);
    assert.deepEqual([...image.idx], [0, -1, -1, 1]);
});
