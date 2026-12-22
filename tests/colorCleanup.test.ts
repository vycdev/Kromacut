import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { runColorCleanupJob, type ColorCleanupJobResponse } from '../src/lib/colorCleanupJob.ts';
import {
    analyzeEdges,
    cleanEdges,
    countOpaqueColors,
    indexOpaquePixels,
    labOf,
} from '../src/lib/edgeClean.ts';
import { i18n } from '../src/lib/i18n.ts';
import { translateMessage } from '../src/lib/runtimeMessages.ts';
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

test('the worker job matches the direct call and reports progress up to 1', async () => {
    const src = lineArt();
    const direct = new Uint8ClampedArray(src.data);
    const stats = cleanEdges(direct, src.width, src.height);
    const responses: ColorCleanupJobResponse[] = [];
    await runColorCleanupJob(
        {
            id: 7,
            kind: 'cleanEdges',
            width: src.width,
            height: src.height,
            pixels: new Uint8ClampedArray(src.data).buffer,
        },
        (response) => responses.push(response),
        async () => null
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

test('the worker job reports a size mismatch as an error', async () => {
    const responses: ColorCleanupJobResponse[] = [];
    await runColorCleanupJob(
        { id: 1, kind: 'cleanEdges', width: 4, height: 4, pixels: new ArrayBuffer(8) },
        (response) => responses.push(response),
        async () => null
    );
    assert.equal(responses.at(-1)?.type, 'error');
});

// Hand-built statistics for the merge plan. Colors are listed in image order.
function stats(colors: [number[], number, boolean?, number?][]): MergeColorStats {
    const list = colors.map(([c, count, line, lineOf]) => ({
        rgb: rgb(c),
        count,
        line: !!line,
        lineOf: lineOf ?? -1,
    }));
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

test('Merge small colors counts a small color that grows past the threshold as kept', () => {
    // The two greens are far from red and blue but close to each other. The smaller merges into
    // the larger, which then covers more than 1% and stays.
    const plan = planMergeSmallColors(
        stats([
            [RED, 6000],
            [BLUE, 3900],
            [[40, 160, 60], 60],
            [[45, 165, 65], 50],
        ]),
        { thresholdPercent: 1, keepThinLines: true }
    );
    assert.deepEqual([...plan.target], [0, 1, 2, 2]);
    assert.equal(plan.under, 2);
    assert.equal(plan.merged, 1);
    assert.equal(plan.keptDistinct, 0);
    assert.equal(plan.keptLines, 0);
    assert.equal(plan.keptGrown, 1);
    assert.equal(plan.under, plan.merged + plan.keptDistinct + plan.keptLines + plan.keptGrown);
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
        { under: 30, merged: 21, colorsAfter: 14, keptDistinct: 2, keptLines: 5 }
    );
    assert.equal(digest(a), 'b675e4d10050c4ae');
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

test('Clean edges and Merge small colors leave semi-transparent pixels alone', () => {
    const src = lineArt();
    // A soft ring just outside the outline, half transparent.
    const c = src.width / 2;
    const R = src.width * 0.36;
    let ring = 0;
    for (let y = 0; y < src.height; y++) {
        for (let x = 0; x < src.width; x++) {
            const d = Math.hypot(x + 0.5 - c, y + 0.5 - c);
            if (d > R + 2 && d < R + 3.5) {
                src.data[(y * src.width + x) * 4 + 3] = 128;
                ring++;
            }
        }
    }
    assert.ok(ring > 100);
    const cleaned = new Uint8ClampedArray(src.data);
    cleanEdges(cleaned, src.width, src.height);
    const merged = new Uint8ClampedArray(src.data);
    mergeSmallColors(merged, src.width, src.height, { thresholdPercent: 1, keepThinLines: true });
    for (const out of [cleaned, merged]) {
        for (let i = 0; i < out.length; i += 4) {
            if (src.data[i + 3] === 255) continue;
            assert.deepEqual([...out.subarray(i, i + 4)], [...src.data.subarray(i, i + 4)]);
        }
    }
});

test('tiny and fully transparent images do not throw and keep their pixels sensible', () => {
    for (const [w, h] of [
        [1, 1],
        [1, 7],
        [7, 1],
        [2, 2],
        [3, 3],
    ]) {
        const data = new Uint8ClampedArray(w * h * 4);
        for (let p = 0; p < w * h; p++) data.set([...(p % 2 ? RED : LIGHT), 255], p * 4);
        const before = colorSet(data);
        const a = new Uint8ClampedArray(data);
        cleanEdges(a, w, h);
        for (const color of colorSet(a)) assert.ok(before.has(color));
        const b = new Uint8ClampedArray(data);
        mergeSmallColors(b, w, h, { thresholdPercent: 10, keepThinLines: true });
        for (const color of colorSet(b)) assert.ok(before.has(color));
    }
    const clear = new Uint8ClampedArray(5 * 5 * 4);
    const stats = cleanEdges(clear, 5, 5);
    assert.equal(stats.colorsBefore, 0);
    assert.deepEqual(clear, new Uint8ClampedArray(5 * 5 * 4));
    const plan = mergeSmallColors(clear, 5, 5, { thresholdPercent: 1, keepThinLines: true });
    assert.equal(plan.colorsAfter, 0);
});

test('Clean edges rejects a radius its byte distances cannot hold', () => {
    const src = lineArt(16);
    const image = indexOpaquePixels(src.data, src.width, src.height);
    for (const radius of [0, 1.5, 256])
        assert.throws(() => analyzeEdges(image, { radius }), RangeError);
    assert.doesNotThrow(() => analyzeEdges(image, { radius: 255 }));
});

test('a chain of merges never moves a color more than ΔE 20', () => {
    const grey = (v: number) => [v, v, v];
    const input = stats([
        [grey(0x40), 40],
        [grey(0x62), 60],
        [grey(0x88), 9900],
        [RED, 5000], // keeps more than two colors alive, so the floor does not stop the loop
    ]);
    const dE = (a: number[], b: number[]) =>
        Math.hypot(...labOf(rgb(a)).map((v, i) => v - labOf(rgb(b))[i]));
    assert.ok(dE(grey(0x40), grey(0x62)) < 20);
    assert.ok(dE(grey(0x62), grey(0x88)) < 20);
    assert.ok(dE(grey(0x40), grey(0x88)) > 20);
    const plan = planMergeSmallColors(input, { thresholdPercent: 5, keepThinLines: false });
    // #404040 merges into #626262 first; that group then cannot move on to #888888.
    assert.deepEqual([...plan.target], [1, 1, 2, 3]);
    assert.equal(plan.merged, 1);
    assert.equal(plan.keptDistinct, 1);
    for (let c = 0; c < input.colors.length; c++) {
        const from = input.colors[c].rgb;
        const to = input.colors[plan.target[c]].rgb;
        const lab = (v: number) => labOf(v);
        assert.ok(Math.hypot(...lab(from).map((v, i) => v - lab(to)[i])) <= 20);
    }
});

test('a near-duplicate of a line color merges into it, so both lines survive', () => {
    // Two separate one-pixel lines in two nearly equal greys (ΔE < 5) on a white field.
    const size = 128;
    const data = new Uint8ClampedArray(size * size * 4);
    for (let p = 0; p < size * size; p++) data.set([250, 250, 250, 255], p * 4);
    for (let y = 8; y < 120; y++) {
        data.set([100, 100, 100, 255], (y * size + 40) * 4);
        data.set([103, 103, 103, 255], (y * size + 90) * 4);
    }
    const merged = new Uint8ClampedArray(data);
    mergeSmallColors(merged, size, size, { thresholdPercent: 1, keepThinLines: true });
    const img = { data: merged, width: size };
    for (let y = 8; y < 120; y++) {
        assert.equal(pixel(img, 40, y), 0x646464);
        assert.ok([0x646464, 0x676767].includes(pixel(img, 90, y)));
        assert.equal(pixel(img, 65, y), 0xfafafa);
    }
});

test('the worker job refuses images with more than 256 colors', async () => {
    const width = 17;
    const height = 17;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let p = 0; p < width * height; p++) data.set([p & 255, p >> 8, 7, 255], p * 4);
    assert.equal(countOpaqueColors(data), 289);
    for (const kind of ['cleanEdges', 'mergeStats'] as const) {
        const responses: ColorCleanupJobResponse[] = [];
        await runColorCleanupJob(
            kind === 'cleanEdges'
                ? { id: 3, kind, width, height, pixels: data.slice().buffer }
                : { id: 3, kind, width, height, pixels: data.slice().buffer, detectLines: true },
            (response) => responses.push(response),
            async () => null
        );
        const last = responses.at(-1);
        assert.equal(last?.type, 'error');
        assert.equal(last?.type === 'error' && last.tooManyColors, true);
    }
});

test('the cleanup progress labels are localized runtime messages', async () => {
    const en = JSON.parse(readFileSync('src/locales/en/messages.json', 'utf8'));
    assert.equal(en.progress.cleanEdges, 'Cleaning edges');
    assert.equal(en.progress.mergeSmallColors, 'Merging small colors');
    const hook = readFileSync('src/hooks/useColorCleanup.ts', 'utf8');
    assert.ok(
        hook.includes("messageCode('messages:progress.cleanEdges')") &&
            hook.includes("messageCode('messages:progress.mergeSmallColors')")
    );
    const de = JSON.parse(readFileSync('src/locales/de/messages.json', 'utf8'));
    i18n.addResourceBundle('de', 'messages', de, true, true);
    try {
        await i18n.changeLanguage('de');
        assert.equal(
            translateMessage({ key: 'messages:progress.cleanEdges' }),
            de.progress.cleanEdges
        );
        assert.equal(
            translateMessage({ key: 'messages:progress.mergeSmallColors' }),
            de.progress.mergeSmallColors
        );
    } finally {
        await i18n.changeLanguage('en');
    }
});

test('a lone pixel no kept color can explain stays, and the stats say nothing changed', () => {
    const size = 100;
    const data = new Uint8ClampedArray(size * size * 4).fill(255);
    data.set([0, 0, 0, 255], (50 * size + 50) * 4);
    const out = new Uint8ClampedArray(data);
    const stats = cleanEdges(out, size, size);
    assert.deepEqual(out, data);
    assert.equal(stats.changedPixels, 0);
    assert.equal(stats.colorsAfter, 2);
});

test('a group the guard stops at its nearest color merges into the nearest color it fits', () => {
    const grey = (v: number) => [v, v, v];
    const plan = planMergeSmallColors(
        stats([
            [grey(0x44), 1],
            [grey(0x5c), 2],
            [grey(0x75), 497],
            [[0x7e, 0x60, 0x60], 500],
        ]),
        { thresholdPercent: 1, keepThinLines: false }
    );
    // #444444 joins #5c5c5c; #757575 is nearest to the group but too far from #444444.
    assert.deepEqual([...plan.target], [3, 3, 2, 3]);
    assert.equal(plan.keptDistinct, 0);
});

test('a near-duplicate shade of a protected line merges into that line', () => {
    // One-pixel lines in #303030 and its near-duplicate #363636 on #d0d0d0, with small grey
    // patches in between that a nearest-color chain could otherwise route through.
    const size = 200;
    const data = new Uint8ClampedArray(size * size * 4);
    const put = (x: number, y: number, v: number) => data.set([v, v, v, 255], (y * size + x) * 4);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) put(x, y, 0xd0);
    for (let y = 10; y < 190; y++) put(50, y, 0x30);
    for (let y = 10; y < 130; y++) put(120, y, 0x36);
    const patches: [number, number][] = [
        [0x3c, 9],
        [0x48, 10],
        [0x58, 10],
    ];
    patches.forEach(([v, n], k) => {
        for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) put(150 + x, 20 + k * 40 + y, v);
    });
    const stats = mergeColorStats(data, size, size, true);
    const index = new Map(stats.colors.map((c, i) => [c.rgb, i]));
    assert.equal(stats.colors[index.get(0x303030)!].line, true);
    assert.equal(stats.colors[index.get(0x363636)!].lineOf, index.get(0x303030));
    const out = new Uint8ClampedArray(data);
    mergeSmallColors(out, size, size, { thresholdPercent: 2, keepThinLines: true });
    const img = { data: out, width: size };
    for (let y = 10; y < 130; y++) assert.equal(pixel(img, 120, y), 0x303030);
});

test('a color exactly at the threshold is not under it', () => {
    // 7 of 100 pixels is exactly 7%, though 7 / 100 * 100 rounds to 7.000000000000001.
    const plan = planMergeSmallColors(
        stats([
            [RED, 50],
            [LIGHT, 43],
            [[205, 50, 75], 7],
        ]),
        { thresholdPercent: 7, keepThinLines: false }
    );
    assert.equal(plan.under, 0);
    assert.equal(plan.merged, 0);
});

test('a line shade merges only into its line color and never receives other colors', () => {
    const grey = (v: number) => [v, v, v];
    const input = stats([
        [grey(0xd0), 9000],
        [grey(0x30), 400, true],
        [grey(0x36), 100, false, 1], // near-duplicate of the #303030 line
        [grey(0x3a), 500],
    ]);
    const plan = planMergeSmallColors(input, { thresholdPercent: 2, keepThinLines: true });
    // Without the rule, #363636 would drift to the closer #3a3a3a.
    assert.deepEqual([...plan.target], [0, 1, 1, 3]);
    // A patch next to the shade goes to the line color, not into the shade.
    const patch = planMergeSmallColors(
        stats([
            [grey(0xd0), 9000],
            [grey(0x30), 180, true],
            [grey(0x38), 120, false, 1],
            [grey(0x4a), 81],
        ]),
        { thresholdPercent: 2, keepThinLines: true }
    );
    assert.deepEqual([...patch.target], [0, 1, 1, 1]);
    // With Keep thin lines off, the shade is an ordinary color.
    const plain = planMergeSmallColors(input, { thresholdPercent: 2, keepThinLines: false });
    assert.equal(plain.target[2], 3);
});

test('a share just under a typed threshold counts as under it', () => {
    const plan = planMergeSmallColors(
        stats([
            [RED, 50],
            [LIGHT, 43],
            [[205, 50, 75], 7],
        ]),
        { thresholdPercent: 7.000000000001, keepThinLines: false }
    );
    assert.equal(plan.under, 1);
});

test('a faint warm-grey strand does not take a blue-grey region color such as #8796ab', () => {
    // The colors from the research scene: light hair, the blue-grey hair shadow, the outline ink
    // and a kept strand-tone line color, plus a short faint strand in #a79893. "Shadow diluted
    // over hair" fits that strand (residual < 14) though its hue is different.
    const HAIR = [0xed, 0xd9, 0xcf];
    const SHADOW = [0x87, 0x96, 0xab];
    const INK = [0x17, 0x11, 0x18];
    const STRAND_LINE = [0xc7, 0xb0, 0xa8];
    const STRAND = [0xa7, 0x98, 0x93];
    const size = 400;
    const scene = (darkRegion: boolean) => {
        const data = new Uint8ClampedArray(size * size * 4);
        const put = (x: number, y: number, c: number[]) =>
            data.set([...c, 255], (y * size + x) * 4);
        for (let y = 0; y < size; y++)
            for (let x = 0; x < size; x++)
                put(x, y, Math.hypot(x - 280, y - 200) < 60 ? SHADOW : HAIR);
        for (let y = 40; y < 360; y++) {
            for (let x = 370; x < 376; x++) put(x, y, INK);
            put(20, y, STRAND_LINE);
        }
        if (darkRegion)
            for (let y = 60; y < 180; y++) for (let x = 103; x < 160; x++) put(x, y, [60, 40, 30]);
        for (let y = 100; y < 140; y++) put(100, y, STRAND);
        return data;
    };
    const strandColors = (out: Uint8ClampedArray) => {
        const img = { data: out, width: size };
        return [...new Set(Array.from({ length: 40 }, (_, k) => pixel(img, 100, 100 + k)))];
    };
    for (const darkRegion of [false, true]) {
        // Without the chroma check (the prototype), the strand turns blue-grey.
        const unchecked = scene(darkRegion);
        cleanEdges(unchecked, size, size, { lineFitMaxChroma: Infinity });
        assert.ok(strandColors(unchecked).includes(rgb(SHADOW)), `darkRegion=${darkRegion}`);
        // With it, the strand takes the nearest kept color, the strand-tone line (next to the
        // dark region a few pixels snap to the hair as an edge band instead).
        const out = scene(darkRegion);
        cleanEdges(out, size, size);
        const colors = strandColors(out);
        assert.ok(!colors.includes(rgb(SHADOW)), `darkRegion=${darkRegion}`);
        assert.ok(colors.includes(rgb(STRAND_LINE)), `darkRegion=${darkRegion}`);
        if (!darkRegion) assert.deepEqual(colors, [rgb(STRAND_LINE)]);
    }
});

test('a grey strand next to a dark region keeps the ink, not a light highlight line color', () => {
    // Light hair, a dark region right next to the strand, the dark ink line and a second, light
    // yellow highlight line. The strand must not take the yellow line color.
    const HAIR = [237, 217, 207];
    const INK = [23, 17, 24];
    const YELLOW = [245, 245, 120];
    const DARK = [60, 40, 30];
    const size = 400;
    for (const STRAND of [
        [95, 95, 95],
        [85, 80, 80],
        [110, 100, 100],
        [75, 70, 72],
    ]) {
        for (const x0 of [101, 103]) {
            const data = new Uint8ClampedArray(size * size * 4);
            const put = (x: number, y: number, c: number[]) =>
                data.set([...c, 255], (y * size + x) * 4);
            for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) put(x, y, HAIR);
            for (let y = 40; y < 360; y++) {
                put(380, y, INK);
                put(20, y, YELLOW);
            }
            for (let y = 60; y < 180; y++) for (let x = x0; x < 160; x++) put(x, y, DARK);
            for (let y = 100; y < 140; y++) put(100, y, STRAND);
            cleanEdges(data, size, size);
            const img = { data, width: size };
            for (let y = 100; y < 140; y++)
                assert.equal(pixel(img, 100, y), rgb(INK), `${STRAND} x0=${x0} y=${y}`);
        }
    }
});

test('a light highlight strand stays light when the fitted color is rejected', () => {
    // Dark hair with a white region, a dark ink line (the only line color) and short light
    // strands partway toward white, once with hair on both sides and once next to a blue region.
    const HAIR = [70, 45, 35];
    const WHITE = [250, 248, 246];
    const INK = [12, 10, 14];
    const BLUE = [40, 70, 150];
    const size = 400;
    for (const t of [0.5, 0.7]) {
        for (const nextToBlue of [false, true]) {
            const STRAND = HAIR.map((v, i) => Math.round(v + (WHITE[i] - v) * t));
            const data = new Uint8ClampedArray(size * size * 4);
            const put = (x: number, y: number, c: number[]) =>
                data.set([...c, 255], (y * size + x) * 4);
            for (let y = 0; y < size; y++)
                for (let x = 0; x < size; x++)
                    put(x, y, Math.hypot(x - 280, y - 200) < 60 ? WHITE : HAIR);
            if (nextToBlue)
                for (let y = 60; y < 180; y++) for (let x = 103; x < 160; x++) put(x, y, BLUE);
            for (let y = 40; y < 360; y++) put(380, y, INK);
            for (let y = 100; y < 140; y++) put(100, y, STRAND);
            const out = new Uint8ClampedArray(data);
            cleanEdges(out, size, size);
            const img = { data: out, width: size };
            for (let y = 100; y < 140; y++)
                assert.equal(pixel(img, 100, y), rgb(WHITE), `t=${t} nextToBlue=${nextToBlue}`);
        }
    }
});

test('a faint stroke of a colored line keeps the line color though it loses chroma', () => {
    // A thin red stroke on cream, a separate muted fill and a stroke segment at 60% coverage.
    const CREAM = [0xff, 0xf5, 0xe7];
    const RED = [0xaa, 0x18, 0x1e];
    const FILL = [0xc6, 0x8d, 0x80];
    const FAINT = [0xcc, 0x70, 0x6e];
    const size = 400;
    const data = new Uint8ClampedArray(size * size * 4);
    const put = (x: number, y: number, c: number[]) => data.set([...c, 255], (y * size + x) * 4);
    for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) put(x, y, Math.hypot(x - 280, y - 200) < 60 ? FILL : CREAM);
    for (let y = 40; y < 360; y++) put(100, y, y >= 100 && y < 140 ? FAINT : RED);
    cleanEdges(data, size, size);
    const img = { data, width: size };
    for (let y = 100; y < 140; y++) assert.equal(pixel(img, 100, y), rgb(RED), `y=${y}`);
});

test('faint strokes on colored backgrounds or in colored ink keep their line color', () => {
    // A 3 px line in a region-sized share, a second region as a disc and a short faint stroke
    // mixed from the line and the background. The stroke is far from its line in chroma only
    // because of the dilution, which must not send it to the other region.
    const cases: [string, number[], number[], number[], number][] = [
        ['red ink on white, skin region', [250, 250, 250], [240, 200, 176], [192, 0, 0], 0.5],
        [
            'blue ink on white, light blue region',
            [250, 250, 250],
            [150, 180, 230],
            [30, 60, 170],
            0.6,
        ],
        ['ink on sky blue, navy region', [100, 170, 240], [40, 70, 140], [23, 17, 24], 0.6],
        ['ink on red, darker red region', [210, 45, 72], [150, 30, 50], [23, 17, 24], 0.5],
    ];
    const size = 400;
    for (const [name, BG, REGION, LINE, t] of cases) {
        const STRAND = LINE.map((v, i) => Math.round(BG[i] + (v - BG[i]) * t));
        const data = new Uint8ClampedArray(size * size * 4);
        const put = (x: number, y: number, c: number[]) =>
            data.set([...c, 255], (y * size + x) * 4);
        for (let y = 0; y < size; y++)
            for (let x = 0; x < size; x++)
                put(x, y, Math.hypot(x - 280, y - 200) < 60 ? REGION : BG);
        for (let y = 40; y < 360; y++) for (let x = 370; x < 373; x++) put(x, y, LINE);
        for (let y = 100; y < 140; y++) put(100, y, STRAND);
        cleanEdges(data, size, size);
        const img = { data, width: size };
        for (let y = 100; y < 140; y++)
            assert.equal(pixel(img, 100, y), rgb(LINE), `${name} y=${y}`);
    }
});
