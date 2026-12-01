import assert from 'node:assert/strict';
import test from 'node:test';

import {
    clampRoundEdgesRadius,
    DEFAULT_ROUND_EDGES_PREFS,
    distanceTransform,
    parseRoundEdgesPrefs,
    roundEdges,
    type RoundEdgesOptions,
} from '../src/lib/roundEdges.ts';
import { runShapeEdgesJob, type ShapeEdgesJobResponse } from '../src/lib/shapeEdgesJob.ts';

const RED = [214, 69, 65, 255];
const BLUE = [52, 101, 164, 255];
const GREEN = [76, 150, 90, 255];

type Paint = (x: number, y: number) => number[] | null;

function image(width: number, height: number, paint: Paint) {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const c = paint(x, y);
            if (c) data.set(c, (y * width + x) * 4);
        }
    }
    return { width, height, data };
}

function run(img: ReturnType<typeof image>, options: RoundEdgesOptions) {
    const data = new Uint8ClampedArray(img.data);
    const stats = roundEdges(data, img.width, img.height, options);
    return { data, stats };
}

const alpha = (data: Uint8ClampedArray, width: number, x: number, y: number) =>
    data[(y * width + x) * 4 + 3];

/** Every RGBA value in the image, as a set of strings. */
function colors(data: Uint8ClampedArray) {
    const set = new Set<string>();
    for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] > 0) set.add(Array.from(data.subarray(i, i + 4)).join(','));
    }
    return set;
}

/** Changed pixels as "x,y" strings. */
function changed(before: Uint8ClampedArray, after: Uint8ClampedArray, width: number) {
    const out: string[] = [];
    for (let p = 0; p < before.length / 4; p++) {
        if (before[p * 4 + 3] !== after[p * 4 + 3])
            out.push(`${p % width},${Math.floor(p / width)}`);
    }
    return out;
}

test('distance transform matches brute force, with nearest sites', () => {
    let seed = 7;
    const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let t = 0; t < 150; t++) {
        const w = 1 + Math.floor(random() * 13);
        const h = 1 + Math.floor(random() * 13);
        const site = new Uint8Array(w * h).map(() => (random() < 0.15 ? 1 : 0));
        const { dist2, feature } = distanceTransform(site, w, h, true);
        for (let p = 0; p < w * h; p++) {
            let best = 1 << 30;
            for (let q = 0; q < w * h; q++) {
                if (!site[q]) continue;
                const dx = (p % w) - (q % w);
                const dy = Math.floor(p / w) - Math.floor(q / w);
                best = Math.min(best, dx * dx + dy * dy);
            }
            assert.equal(dist2[p], best);
            if (best === 1 << 30) {
                assert.equal(feature![p], -1);
                continue;
            }
            const q = feature![p];
            assert.equal(site[q], 1);
            const dx = (p % w) - (q % w);
            const dy = Math.floor(p / w) - Math.floor(q / w);
            assert.equal(dx * dx + dy * dy, best);
        }
    }
});

test('a square gets four equal rounded corners and keeps its straight sides', () => {
    const img = image(20, 20, (x, y) => (x >= 2 && x < 18 && y >= 2 && y < 18 ? RED : null));
    const { data, stats } = run(img, { radius: 4 });
    assert.equal(stats.added, 0);
    assert.equal(stats.removed, 32);
    // The corner pixel goes, and the corner is symmetric under every flip.
    for (const [x, y] of [
        [2, 2],
        [17, 2],
        [2, 17],
        [17, 17],
    ]) {
        assert.equal(alpha(data, 20, x, y), 0);
    }
    const removed = changed(img.data, data, 20);
    for (const key of removed) {
        const [x, y] = key.split(',').map(Number);
        assert.ok(removed.includes(`${19 - x},${y}`));
        assert.ok(removed.includes(`${x},${19 - y}`));
        assert.ok(removed.includes(`${y},${x}`));
    }
    // The middle of every side stays.
    for (const [x, y] of [
        [10, 2],
        [2, 10],
        [17, 10],
        [10, 17],
    ]) {
        assert.equal(alpha(data, 20, x, y), 255);
    }
});

test('a bigger radius rounds more, and radius 0 changes nothing', () => {
    const img = image(30, 30, (x, y) => (x >= 2 && x < 28 && y >= 2 && y < 28 ? RED : null));
    const small = run(img, { radius: 3 }).stats.removed;
    const large = run(img, { radius: 8 }).stats.removed;
    assert.ok(small > 0 && large > small, `${small} < ${large}`);
    const none = run(img, { radius: 0 });
    assert.deepEqual(none.stats, { removed: 0, added: 0 });
    assert.deepEqual(none.data, img.data);
    assert.throws(() => run(img, { radius: 65 }), RangeError);
    assert.throws(() => run(img, { radius: 1.5 }), RangeError);
});

test('an L-shape fills its inner corner only when asked', () => {
    // A 20×20 block with the top-right 10×10 quarter cut away: one inner corner at (10, 10).
    const img = image(24, 24, (x, y) =>
        x >= 2 && x < 22 && y >= 2 && y < 22 && !(x >= 12 && y < 12) ? BLUE : null
    );
    const both = run(img, { radius: 4 });
    assert.ok(both.stats.added > 0);
    // The pixel diagonally inside the inner corner is filled, with the shape's color.
    assert.equal(alpha(both.data, 24, 12, 11), 255);
    assert.deepEqual([...both.data.subarray((11 * 24 + 12) * 4, (11 * 24 + 12) * 4 + 4)], BLUE);
    // Every filled pixel sits next to the inner corner, not along a straight side.
    for (const key of changed(img.data, both.data, 24)) {
        const [x, y] = key.split(',').map(Number);
        if (alpha(both.data, 24, x, y) === 0) continue;
        assert.ok(Math.abs(x - 12) <= 4 && Math.abs(y - 11) <= 4, key);
    }
    const outer = run(img, { radius: 4, fillInner: false });
    assert.equal(outer.stats.added, 0);
    assert.equal(outer.stats.removed, both.stats.removed);
    assert.equal(alpha(outer.data, 24, 12, 11), 0);
});

test('holes round with the outline, or stay as they are', () => {
    // A 24×24 frame with a 12×12 hole.
    const hole = (x: number, y: number) => x >= 8 && x < 20 && y >= 8 && y < 20;
    const img = image(28, 28, (x, y) =>
        x >= 2 && x < 26 && y >= 2 && y < 26 && !hole(x, y) ? GREEN : null
    );
    const nearHole = (key: string) => {
        const [x, y] = key.split(',').map(Number);
        return x >= 7 && x < 21 && y >= 7 && y < 21;
    };
    const rounded = run(img, { radius: 4 });
    const roundedChanges = changed(img.data, rounded.data, 28);
    assert.ok(roundedChanges.some(nearHole), 'the hole corners are filled');
    assert.equal(alpha(rounded.data, 28, 8, 8), 255);
    const kept = run(img, { radius: 4, holes: false });
    const keptChanges = changed(img.data, kept.data, 28);
    assert.ok(!keptChanges.some(nearHole), 'nothing next to the hole changes');
    // The outer corners still round.
    assert.equal(alpha(kept.data, 28, 2, 2), 0);
    assert.ok(keptChanges.length > 0);
});

test('thin parts keep their width unless protection is off', () => {
    // A 3 px line, a 5 px line and a single dot, far thinner than twice the radius.
    const img = image(40, 20, (x, y) => {
        if (y >= 3 && y < 6 && x >= 2 && x < 38) return RED;
        if (y >= 9 && y < 14 && x >= 2 && x < 38) return BLUE;
        if (x === 20 && y === 17) return GREEN;
        return null;
    });
    const protectedRun = run(img, { radius: 8 });
    // Every row of both lines keeps its full width away from the ends, and the dot stays.
    for (let x = 6; x < 34; x++) {
        for (let y = 3; y < 6; y++) assert.equal(alpha(protectedRun.data, 40, x, y), 255);
        for (let y = 9; y < 14; y++) assert.equal(alpha(protectedRun.data, 40, x, y), 255);
    }
    assert.equal(alpha(protectedRun.data, 40, 20, 17), 255);
    // The 5 px line's square ends round with its own half-width.
    assert.equal(alpha(protectedRun.data, 40, 2, 9), 0);
    assert.equal(alpha(protectedRun.data, 40, 37, 13), 0);

    // Gaps are protected the same way: the 3 px gap between the lines stays open.
    for (let x = 6; x < 34; x++) {
        for (let y = 6; y < 9; y++) assert.equal(alpha(protectedRun.data, 40, x, y), 0);
    }

    const plain = run(img, { radius: 8, protectThin: false, fillInner: false });
    let left = 0;
    for (let i = 3; i < plain.data.length; i += 4) if (plain.data[i]) left++;
    assert.equal(left, 0, 'a plain opening erases everything thinner than the disk');
});

test('a thin part joined flush with a wide part is not notched at the joint', () => {
    // A 3 px pole whose left side continues the left side of a 20×14 flag.
    const img = image(32, 32, (x, y) =>
        (x >= 4 && x < 7 && y >= 2 && y < 30) || (x >= 7 && x < 27 && y >= 2 && y < 16) ? RED : null
    );
    const { data } = run(img, { radius: 6 });
    for (let y = 9; y < 30; y++) assert.equal(alpha(data, 32, 4, y), 255, `left side at y=${y}`);
});

test('a shape running off the canvas keeps its straight cut at the image border', () => {
    // Touches the left, bottom and top borders; only the right side has an edge.
    const img = image(20, 16, (x) => (x < 12 ? RED : null));
    const { data, stats } = run(img, { radius: 5 });
    assert.deepEqual(stats, { removed: 0, added: 0 });
    assert.deepEqual(data, img.data);
    // Touching left and bottom: the top-right corner rounds, the corners on the border do not.
    const corner = image(20, 16, (x, y) => (x < 12 && y >= 4 ? BLUE : null));
    const rounded = run(corner, { radius: 5 });
    assert.equal(alpha(rounded.data, 20, 11, 4), 0);
    assert.equal(alpha(rounded.data, 20, 0, 4), 255);
    assert.equal(alpha(rounded.data, 20, 11, 15), 255);
    assert.equal(alpha(rounded.data, 20, 0, 15), 255);
    // A blank or fully covered image has no edge.
    const full = image(8, 8, () => RED);
    assert.deepEqual(run(full, { radius: 3 }).stats, { removed: 0, added: 0 });
    const blank = image(8, 8, () => null);
    assert.deepEqual(run(blank, { radius: 3 }).stats, { removed: 0, added: 0 });
});

test('no new colors appear and alpha stays binary for each pixel it had', () => {
    // A two-color cross with a half-transparent stripe: the cross has four inner corners.
    const HALF = [200, 200, 40, 128];
    const img = image(34, 34, (x, y) => {
        const on =
            (x >= 12 && x < 22 && y >= 2 && y < 32) || (y >= 12 && y < 22 && x >= 2 && x < 32);
        if (!on) return null;
        if (y === 16) return HALF;
        return x < 17 ? RED : BLUE;
    });
    const before = colors(img.data);
    for (const radius of [1, 3, 6, 12]) {
        for (const fillInner of [true, false]) {
            const { data, stats } = run(img, { radius, fillInner });
            if (fillInner && radius >= 3) assert.ok(stats.added > 0);
            for (const c of colors(data)) assert.ok(before.has(c), `new color ${c}`);
            // Removed pixels are fully transparent.
            for (let i = 3; i < data.length; i += 4) {
                if (img.data[i] > 0 && data[i] === 0) {
                    assert.deepEqual([...data.subarray(i - 3, i + 1)], [0, 0, 0, 0]);
                }
            }
        }
    }
});

test('the result is deterministic', () => {
    const img = image(48, 40, (x, y) =>
        Math.hypot(x - 20, y - 20) < 14 || (x > 30 && y > 6 && y < 10) ? GREEN : null
    );
    const a = run(img, { radius: 5 });
    const b = run(img, { radius: 5 });
    assert.deepEqual(a.data, b.data);
    assert.deepEqual(a.stats, b.stats);
});

test('saved settings parse defensively', () => {
    assert.deepEqual(parseRoundEdgesPrefs(null), DEFAULT_ROUND_EDGES_PREFS);
    assert.deepEqual(parseRoundEdgesPrefs('not json'), DEFAULT_ROUND_EDGES_PREFS);
    assert.deepEqual(
        parseRoundEdgesPrefs(
            JSON.stringify({ radius: 200, fillInner: false, holes: 'no', protectThin: false })
        ),
        { radius: 64, fillInner: false, holes: true, protectThin: false }
    );
    assert.equal(clampRoundEdgesRadius(0), 1);
    assert.equal(clampRoundEdgesRadius(Number.NaN), DEFAULT_ROUND_EDGES_PREFS.radius);
    assert.equal(DEFAULT_ROUND_EDGES_PREFS.radius, 4);
});

test('the worker job returns the rounded pixels and counts', () => {
    const img = image(12, 12, (x, y) => (x >= 1 && x < 11 && y >= 1 && y < 11 ? RED : null));
    const pixels = new Uint8ClampedArray(img.data).buffer;
    const responses: ShapeEdgesJobResponse[] = [];
    runShapeEdgesJob(
        { id: 3, kind: 'roundEdges', width: 12, height: 12, pixels, options: { radius: 3 } },
        (response) => responses.push(response)
    );
    const last = responses.at(-1)!;
    assert.equal(last.type, 'roundEdges');
    if (last.type !== 'roundEdges') return;
    assert.equal(last.id, 3);
    const expected = run(img, { radius: 3 });
    assert.deepEqual(new Uint8ClampedArray(last.pixels), expected.data);
    assert.equal(last.removed, expected.stats.removed);
    const failed: ShapeEdgesJobResponse[] = [];
    runShapeEdgesJob(
        {
            id: 4,
            kind: 'roundEdges',
            width: 5,
            height: 5,
            pixels: new ArrayBuffer(8),
            options: { radius: 3 },
        },
        (response) => failed.push(response)
    );
    assert.equal(failed.at(-1)!.type, 'error');
});

test('trimmed and filled corners never leave a 1-pixel sliver between them', () => {
    // A plus whose short arm's rounded corners meet the inner corners' fill, and a staircase
    // whose steps have both kinds of corner next to each other.
    const plus = image(60, 52, (x, y) =>
        (x >= 18 && x < 42 && y >= 2 && y < 48) || (y >= 14 && y < 36 && x >= 4 && x < 56)
            ? RED
            : null
    );
    const stairs = image(56, 56, (x, y) =>
        x >= 2 && x < 52 && y >= 2 && y < 52 && x - 2 >= Math.floor((y - 2) / 6) * 6 ? BLUE : null
    );
    for (const img of [plus, stairs]) {
        for (const radius of [4, 8, 12]) {
            const { data, stats } = run(img, { radius });
            assert.ok(stats.removed > 0 && stats.added > 0);
            const w = img.width;
            const was = (x: number, y: number) => img.data[(y * w + x) * 4 + 3] > 0;
            const now = (x: number, y: number) => data[(y * w + x) * 4 + 3] > 0;
            for (let y = 1; y < img.height - 1; y++) {
                for (let x = 1; x < w - 1; x++) {
                    if (was(x, y) || !now(x, y)) continue;
                    for (const [nx, ny] of [
                        [x - 1, y],
                        [x + 1, y],
                        [x, y - 1],
                        [x, y + 1],
                    ]) {
                        assert.ok(!(was(nx, ny) && !now(nx, ny)), `filled ${x},${y} next to a gap`);
                    }
                }
            }
        }
    }
});
