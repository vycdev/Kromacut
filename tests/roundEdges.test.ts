import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';

import {
    clampRoundEdgesRadius,
    DEFAULT_ROUND_EDGES_PREFS,
    nearestSites,
    parseRoundEdgesPrefs,
    roundEdges,
    type RoundEdgesOptions,
} from '../src/lib/roundEdges.ts';
import { squaredDistance } from '../src/lib/distanceTransform.ts';
import { runShapeEdgesJob, type ShapeEdgesJobResponse } from '../src/lib/shapeEdgesJob.ts';
import { randomShape, seededRandom } from './helpers/randomShapes.ts';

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

test('distances and nearest sites match brute force', () => {
    const random = seededRandom(7);
    for (let t = 0; t < 150; t++) {
        const w = 1 + random.below(13);
        const h = 1 + random.below(13);
        const site = new Uint8Array(w * h).map(() => (random.next() < 0.15 ? 1 : 0));
        const cap = 1 + random.below(90);
        const dist2 = squaredDistance(site, w, h, cap);
        const nearest = nearestSites(site, w);
        for (let p = 0; p < w * h; p++) {
            let best = Infinity;
            let bestSite = -1;
            // Column by column from the top, so ties keep the leftmost site, then the one above.
            for (let x = 0; x < w; x++) {
                for (let y = 0; y < h; y++) {
                    if (!site[y * w + x]) continue;
                    const d2 = (x - (p % w)) ** 2 + (y - Math.floor(p / w)) ** 2;
                    if (d2 >= best) continue;
                    best = d2;
                    bestSite = y * w + x;
                }
            }
            assert.equal(dist2[p], Math.min(best, cap));
            assert.equal(nearest(p), bestSite);
        }
    }
});

test('nearest sites stay exact on rows whose sites are far away or missing', () => {
    // Looked up from end to end, each row searches enough columns to be solved at once.
    const w = 90;
    const h = 7;
    for (const sites of [[], [4], [3 * w + 89], [2, 6 * w + 2, 80, 5 * w + 41]]) {
        const site = new Uint8Array(w * h);
        for (const s of sites) site[s] = 1;
        const nearest = nearestSites(site, w);
        // Leftmost first, then from the top, as ties go.
        sites.sort((a, b) => (a % w) - (b % w) || a - b);
        for (let p = 0; p < w * h; p++) {
            const d2 = (s: number) =>
                ((s % w) - (p % w)) ** 2 + (Math.floor(s / w) - Math.floor(p / w)) ** 2;
            const best = Math.min(...sites.map(d2));
            assert.equal(nearest(p), sites.find((s) => d2(s) === best) ?? -1, `pixel ${p}`);
        }
    }
});

test('random shapes round to the pinned result, with any settings', () => {
    // Taken from the first version of the tool, before its passes were made faster.
    const random = seededRandom(68);
    const hash = createHash('sha256');
    for (let i = 0; i < 600; i++) {
        const { width, height, data } = randomShape(random, 60);
        const { removed, added } = roundEdges(data, width, height, {
            radius: random.next() < 0.6 ? random.below(9) : random.below(65),
            fillInner: random.next() < 0.7,
            holes: random.next() < 0.6,
            protectThin: random.next() < 0.8,
        });
        hash.update(data);
        hash.update(`${removed},${added};`);
    }
    assert.equal(hash.digest('hex').slice(0, 16), 'fb0f892a3dcbe3d4');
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

/** Removed pixels in the (r + 1)×(r + 1) box at each image corner: top-left, top-right, bottom-left, bottom-right. */
function cornerCounts(data: Uint8ClampedArray, width: number, height: number, r: number) {
    return [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
    ].map(([right, bottom]) => {
        let k = 0;
        for (let y = 0; y <= r; y++)
            for (let x = 0; x <= r; x++) {
                const X = right ? width - 1 - x : x;
                const Y = bottom ? height - 1 - y : y;
                if (alpha(data, width, X, Y) === 0) k++;
            }
        return k;
    });
}

/** Pixels outside the disk of radius r centered r px in from a corner pixel, in its r×r box. */
function cornerChip(r: number) {
    let k = 0;
    for (let y = 0; y < r; y++)
        for (let x = 0; x < r; x++) if ((r - x) ** 2 + (r - y) ** 2 > r * r) k++;
    return k;
}

test('a fully opaque image gets its four corners rounded: beyond the image is transparent', () => {
    for (const r of [1, 2, 4, 8, 16, 42, 64]) {
        const s = 4 * r + 8;
        const img = image(s, s, () => RED);
        for (const options of [
            {},
            { fillInner: false },
            { holes: false },
            { protectThin: false },
        ] as Partial<RoundEdgesOptions>[]) {
            const { data, stats } = run(img, { radius: r, ...options });
            const chip = cornerChip(r);
            assert.deepEqual(cornerCounts(data, s, s, r), [chip, chip, chip, chip], `r=${r}`);
            assert.deepEqual(stats, { removed: 4 * chip, added: 0 }, `r=${r}`);
            // Removed pixels are fully transparent; the middles of the sides stay.
            for (const [x, y] of [
                [0, 0],
                [s - 1, s - 1],
            ])
                assert.deepEqual(
                    Array.from(data.subarray((y * s + x) * 4, (y * s + x) * 4 + 4)),
                    [0, 0, 0, 0]
                );
            for (const [x, y] of [
                [s >> 1, 0],
                [0, s >> 1],
                [s - 1, s >> 1],
                [s >> 1, s - 1],
            ])
                assert.equal(alpha(data, s, x, y), 255, `r=${r} side at ${x},${y}`);
        }
    }
    // The corner chip of a known radius: 8 pixels at radius 4, 425 at radius 42.
    assert.equal(cornerChip(4), 8);
    assert.equal(cornerChip(42), 425);
    // And exactly those pixels: outside the disk of radius r centered r px in, mirrored at
    // every corner.
    for (const r of [4, 16]) {
        const s = 4 * r + 8;
        const { data } = run(
            image(s, s, () => RED),
            { radius: r }
        );
        for (let y = 0; y < s; y++) {
            for (let x = 0; x < s; x++) {
                const dx = Math.max(0, r - Math.min(x, s - 1 - x));
                const dy = Math.max(0, r - Math.min(y, s - 1 - y));
                const out = dx > 0 && dy > 0 && dx * dx + dy * dy > r * r;
                assert.equal(alpha(data, s, x, y), out ? 0 : 255, `r=${r} at ${x},${y}`);
            }
        }
    }
});

test('an image is rounded as if it lay inside a transparent margin, never adding outside it', () => {
    // Seeded smooth blobs that touch the image border on many sides.
    const all = blobs(12);
    for (const img of all) {
        for (const radius of [2, 4, 8, 16]) {
            for (const options of [
                {},
                { fillInner: false },
                { holes: false },
                { protectThin: false },
            ]) {
                const direct = run(img, { radius, ...options }).data;
                const m = 2 * radius + 5;
                const W = 64 + 2 * m;
                const framed = image(W, W, (x, y) => {
                    if (x < m || y < m || x >= m + 64 || y >= m + 64) return null;
                    const i = ((y - m) * 64 + x - m) * 4;
                    return Array.from(img.data.subarray(i, i + 4));
                });
                const margin = run(framed, { radius, ...options }).data;
                for (let y = 0; y < W; y++) {
                    for (let x = 0; x < W; x++) {
                        const inside = x >= m && y >= m && x < m + 64 && y < m + 64;
                        const a = alpha(margin, W, x, y);
                        if (!inside) {
                            assert.equal(a, 0, 'no fill reaches past the image');
                            continue;
                        }
                        assert.equal(
                            a > 0,
                            alpha(direct, 64, x - m, y - m) > 0,
                            `${x - m},${y - m}`
                        );
                    }
                }
            }
        }
    }
});

test('an opaque image with inner color boundaries changes only at its corners', () => {
    // Four colored quadrants and a stripe: the color boundaries are not edges.
    const s = 60;
    const img = image(s, s, (x, y) => {
        if (y >= 28 && y < 32) return GREEN;
        return x < 30 === y < 30 ? RED : BLUE;
    });
    for (const r of [4, 12]) {
        const { data, stats } = run(img, { radius: r });
        assert.equal(stats.added, 0);
        assert.equal(stats.removed, 4 * cornerChip(r));
        for (let y = 0; y < s; y++) {
            for (let x = 0; x < s; x++) {
                const i = (y * s + x) * 4;
                const before = Array.from(img.data.subarray(i, i + 4));
                const after = Array.from(data.subarray(i, i + 4));
                if (before.join() === after.join()) continue;
                const nearX = x < r || x >= s - r;
                const nearY = y < r || y >= s - r;
                assert.ok(nearX && nearY, `r=${r}: ${x},${y} changed away from a corner`);
                assert.deepEqual(after, [0, 0, 0, 0]);
            }
        }
        for (const c of colors(data)) assert.ok(colors(img.data).has(c));
    }
});

test('a shape touching the image border rounds where it meets it', () => {
    // A bar along the left border: its two corners on the border round like its two others.
    const r = 5;
    const bar = image(24, 16, (x, y) => (x < 12 && y >= 2 && y < 14 ? RED : null));
    const { data, stats } = run(bar, { radius: r });
    assert.equal(stats.added, 0);
    const chip = cornerChip(r);
    assert.equal(stats.removed, 4 * chip);
    for (const [x, y] of [
        [0, 2],
        [0, 13],
        [11, 2],
        [11, 13],
    ])
        assert.equal(alpha(data, 24, x, y), 0, `corner ${x},${y}`);
    // The left side, on the border, stays straight between the corners.
    for (let y = 2 + r; y < 14 - r; y++) assert.equal(alpha(data, 24, 0, y), 255, `left side ${y}`);
    // A white region filling the top-left corner of the image rounds all four of its corners.
    const WHITE = [255, 255, 255, 255];
    const corner = image(40, 40, (x, y) => (x < 20 && y < 20 ? WHITE : null));
    const rounded = run(corner, { radius: 6 });
    assert.equal(rounded.stats.removed, 4 * cornerChip(6));
    for (const [x, y] of [
        [0, 0],
        [19, 0],
        [0, 19],
        [19, 19],
    ])
        assert.equal(alpha(rounded.data, 40, x, y), 0, `corner ${x},${y}`);
    // A shape spanning the image from side to side: its four corners on the borders round.
    const band = image(30, 20, (_x, y) => (y >= 4 && y < 16 ? BLUE : null));
    const banded = run(band, { radius: 4 });
    assert.deepEqual(banded.stats, { removed: 4 * cornerChip(4), added: 0 });
    // A piece of a few pixels cut off at the image border is a speck like any other: here the
    // trimmed bottom corners leave 3 pixels of a hole's wall on the bottom row, and they go.
    const walled = image(11, 25, (x, y) =>
        (y >= 8 && y <= 12 && x >= 4) ||
        (y === 13 && x >= 3) ||
        (y >= 20 && y <= 23 && x >= 1 && x <= 7)
            ? null
            : RED
    );
    const unwalled = run(walled, { radius: 4, holes: false });
    for (let x = 0; x < 11; x++)
        assert.equal(alpha(unwalled.data, 11, x, 24), 0, `bottom row ${x}`);
    // A blank image has no edge.
    const blank = image(8, 8, () => null);
    assert.deepEqual(run(blank, { radius: 3 }).stats, { removed: 0, added: 0 });
});

test('a radius larger than half the image rounds an opaque image to its own size', () => {
    // Protected, the whole image is a thin part: it rounds with its own half-width, like a CSS
    // border radius that shrinks to fit, and no new colors appear.
    for (const [w, h, r] of [
        [20, 20, 42],
        [30, 10, 16],
        [5, 5, 64],
        [85, 60, 42],
    ]) {
        const img = image(w, h, (x) => (x < w / 2 ? RED : BLUE));
        const { data, stats } = run(img, { radius: r });
        assert.equal(stats.added, 0);
        assert.ok(stats.removed > 0, `${w}×${h} r=${r}`);
        for (const [x, y] of [
            [0, 0],
            [w - 1, 0],
            [0, h - 1],
            [w - 1, h - 1],
        ])
            assert.equal(alpha(data, w, x, y), 0, `${w}×${h} r=${r} corner ${x},${y}`);
        // The middle of the image stays, and the result is symmetric.
        assert.equal(alpha(data, w, w >> 1, h >> 1), 255);
        for (let y = 0; y < h; y++)
            for (let x = 0; x < w; x++) {
                assert.equal(
                    alpha(data, w, x, y),
                    alpha(data, w, w - 1 - x, y),
                    `mirror ${x},${y}`
                );
                assert.equal(alpha(data, w, x, y), alpha(data, w, x, h - 1 - y), `flip ${x},${y}`);
            }
        for (const c of colors(data)) assert.ok(colors(img.data).has(c));
    }
    // A 20×20 image at radius 42 becomes a disk about 10 px in radius.
    const { data } = run(
        image(20, 20, () => GREEN),
        { radius: 42 }
    );
    assert.equal(alpha(data, 20, 10, 0), 255);
    assert.equal(alpha(data, 20, 2, 2), 0);
    // Unprotected, a plain opening erases what the disk does not fit in.
    assert.equal(
        run(
            image(20, 20, () => GREEN),
            { radius: 42, protectThin: false }
        ).stats.removed,
        400
    );
});

test('no new colors appear, and removed pixels are fully transparent', () => {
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

/** Connected components of opaque (8-connected) or transparent (4-connected) pixels. */
function components(data: Uint8ClampedArray, width: number, height: number, opaque: boolean) {
    const n = width * height;
    const is = (p: number) => data[p * 4 + 3] > 0 === opaque;
    const seen = new Uint8Array(n);
    const out: { pixels: number[]; border: boolean }[] = [];
    for (let s = 0; s < n; s++) {
        if (seen[s] || !is(s)) continue;
        seen[s] = 1;
        const pixels: number[] = [];
        const stack = [s];
        let border = false;
        while (stack.length) {
            const p = stack.pop()!;
            pixels.push(p);
            const x = p % width;
            const y = (p - x) / width;
            if (x === 0 || y === 0 || x === width - 1 || y === height - 1) border = true;
            for (let dy = -1; dy <= 1; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                    if ((!dx && !dy) || (!opaque && dx && dy)) continue;
                    const xx = x + dx;
                    const yy = y + dy;
                    if (xx < 0 || yy < 0 || xx >= width || yy >= height) continue;
                    const q = yy * width + xx;
                    if (!seen[q] && is(q)) {
                        seen[q] = 1;
                        stack.push(q);
                    }
                }
            }
        }
        out.push({ pixels: pixels.sort((a, b) => a - b), border });
    }
    return out;
}

/** Seeded smooth 64×64 blobs: bilinear noise over an 8×8 grid, thresholded. */
function blobs(count: number) {
    let seed = 99;
    const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const out: ReturnType<typeof image>[] = [];
    for (let t = 0; t < count; t++) {
        const g = 8;
        const grid = Array.from({ length: (g + 1) ** 2 }, random);
        const value = (x: number, y: number) => {
            const fx = (x / 64) * g;
            const fy = (y / 64) * g;
            const ix = Math.floor(fx);
            const iy = Math.floor(fy);
            const tx = fx - ix;
            const ty = fy - iy;
            const at = (i: number, j: number) => grid[j * (g + 1) + i];
            return (
                at(ix, iy) * (1 - tx) * (1 - ty) +
                at(ix + 1, iy) * tx * (1 - ty) +
                at(ix, iy + 1) * (1 - tx) * ty +
                at(ix + 1, iy + 1) * tx * ty
            );
        };
        out.push(image(64, 64, (x, y) => (value(x, y) > 0.5 ? GREEN : null)));
    }
    return out;
}

test('smooth blobs get no new specks or pinholes, with any switches', () => {
    const all = blobs(40);
    const combos: RoundEdgesOptions[] = [];
    for (const fillInner of [true, false])
        for (const holes of [true, false])
            for (const protectThin of [true, false])
                combos.push({ radius: 0, fillInner, holes, protectThin });
    all.forEach((img, t) => {
        const before = [true, false].map(
            (opaque) => new Set(components(img.data, 64, 64, opaque).map((c) => c.pixels.join(',')))
        );
        // The defaults on every blob; the other switch combinations on every fourth.
        for (const options of t % 4 === 0 ? combos : [combos[0]]) {
            for (const radius of [2, 4, 8, 16]) {
                const { data } = run(img, { ...options, radius });
                [true, false].forEach((opaque, i) => {
                    for (const c of components(data, 64, 64, opaque)) {
                        // Beyond the image is transparent, so a piece at the border can be a
                        // speck too. A transparent piece at the border is part of the outside.
                        if (
                            (!opaque && c.border) ||
                            c.pixels.length > 3 ||
                            before[i].has(c.pixels.join(','))
                        )
                            continue;
                        assert.fail(
                            `blob ${t}, radius ${radius}, ${JSON.stringify(options)}: new ${
                                opaque ? 'speck' : 'pinhole'
                            }`
                        );
                    }
                });
            }
        }
    });
});

test('protection keeps an irregular thin lobe instead of erasing it', () => {
    // Blob 15 has a lacy region about 20 px wide, thinner than the 33 px disk of radius 16.
    const img = blobs(16)[15];
    const protectedRun = run(img, { radius: 16, fillInner: false });
    const plain = run(img, { radius: 16, fillInner: false, protectThin: false });
    assert.ok(
        protectedRun.stats.removed < 0.2 * plain.stats.removed,
        `${protectedRun.stats.removed} of ${plain.stats.removed}`
    );
});

test('corners of 80° and more round fully at any turn from radius 3; 40° spikes keep their points', () => {
    /** A wedge with its tip near the middle, pointing along `turn` degrees, `length` long. */
    const wedge = (degrees: number, turn: number, r: number) => {
        const size = 8 * r + 20;
        const c = size / 2 + 0.37;
        const ux = Math.cos((turn * Math.PI) / 180);
        const uy = Math.sin((turn * Math.PI) / 180);
        const half = Math.cos(((degrees / 2) * Math.PI) / 180);
        const img = image(size, size, (x, y) => {
            const dx = c - (x + 0.5);
            const dy = c - (y + 0.5);
            const d = Math.hypot(dx, dy);
            return d === 0 || (d <= 3.5 * r && (dx * ux + dy * uy) / d >= half) ? RED : null;
        });
        // Pixels removed near the tip only; the far end of the wedge rounds too.
        const nearTip = (data: Uint8ClampedArray) => {
            let k = 0;
            for (let y = 0; y < size; y++)
                for (let x = 0; x < size; x++) {
                    const i = (y * size + x) * 4 + 3;
                    if (Math.hypot(x + 0.5 - c, y + 0.5 - c) <= 2.2 * r && img.data[i] && !data[i])
                        k++;
                }
            return k;
        };
        return { img, nearTip };
    };
    for (const r of [3, 5, 8, 12, 32]) {
        for (const degrees of [80, 90, 135]) {
            for (let turn = 0; turn < 90; turn += 7.5) {
                const { img, nearTip } = wedge(degrees, turn, r);
                const kept = nearTip(run(img, { radius: r, fillInner: false }).data);
                const plain = nearTip(
                    run(img, { radius: r, fillInner: false, protectThin: false }).data
                );
                assert.equal(kept, plain, `r=${r} ${degrees}° turned ${turn}°`);
            }
        }
        for (const turn of [0, 30, 60]) {
            const spike = wedge(40, turn, r);
            const kept = spike.nearTip(run(spike.img, { radius: r }).data);
            const plain = spike.nearTip(run(spike.img, { radius: r, protectThin: false }).data);
            assert.ok(kept < 0.1 * plain, `r=${r} 40° spike turned ${turn}°: ${kept} of ${plain}`);
        }
    }
});

test('protection never cuts a short neck between two parts', () => {
    for (const r of [4, 8, 16]) {
        for (const [bar, gap] of [
            [3, 4],
            [3, r],
            [r, r],
            [1, 2],
        ]) {
            const s = 4 * r + 4;
            const w = 2 * s + gap + 8;
            const h = s + 8;
            const y0 = 4 + Math.floor((s - bar) / 2);
            const img = image(w, h, (x, y) =>
                (y >= 4 &&
                    y < 4 + s &&
                    ((x >= 4 && x < 4 + s) || (x >= 4 + s + gap && x < 4 + 2 * s + gap))) ||
                (x >= 4 + s && x < 4 + s + gap && y >= y0 && y < y0 + bar)
                    ? RED
                    : null
            );
            for (const fillInner of [true, false]) {
                const { data } = run(img, { radius: r, fillInner });
                assert.equal(components(data, w, h, true).length, 1, `r=${r} bar ${bar}×${gap}`);
            }
        }
    }
});

test('protection keeps the narrow gaps of a dot grid open and a chunky tab whole', () => {
    // 3×3 dots every 9 px: the 6 px gaps are narrower than the radius 4 disk.
    const dots = image(51, 42, (x, y) =>
        x >= 6 && y >= 6 && (x - 6) % 9 < 3 && (y - 6) % 9 < 3 && x < 45 && y < 36 ? RED : null
    );
    assert.equal(run(dots, { radius: 4 }).stats.added, 0);
    // A tab 2r − 2 wide and r long on a body: protected, it keeps its body and rounds its end.
    for (const r of [4, 8, 16]) {
        const tabWidth = 2 * r - 2;
        const h = 4 * r + 6;
        const w = 4 * r + r + 6;
        const y0 = Math.floor((h - tabWidth) / 2);
        const isTab = (x: number, y: number) =>
            x >= 3 + 4 * r && x < 3 + 4 * r + r && y >= y0 && y < y0 + tabWidth;
        const img = image(w, h, (x, y) => (x < 3 + 4 * r || isTab(x, y) ? RED : null));
        const { data } = run(img, { radius: r, fillInner: false });
        let tab = 0;
        let kept = 0;
        for (let y = 0; y < h; y++)
            for (let x = 0; x < w; x++)
                if (isTab(x, y)) {
                    tab++;
                    if (alpha(data, w, x, y)) kept++;
                }
        assert.ok(kept >= 0.8 * tab, `r=${r}: kept ${kept} of ${tab}`);
    }
});

test('a 1-pixel spur at a corner is trimmed with the corner, not left as a speck', () => {
    const img = image(40, 40, (x, y) =>
        (x >= 8 && x < 36 && y >= 8 && y < 36) || (x === 7 && y === 8) ? RED : null
    );
    const { data } = run(img, { radius: 8 });
    assert.equal(alpha(data, 40, 7, 8), 0);
    assert.equal(alpha(data, 40, 8, 8), 0);
});

test('with holes left alone, a hole changes neither itself nor the rounding around it', () => {
    const plain = image(24, 24, (x, y) => (x >= 2 && x < 22 && y >= 2 && y < 22 ? BLUE : null));
    const holed = image(24, 24, (x, y) =>
        x >= 2 && x < 22 && y >= 2 && y < 22 && !(x >= 4 && x < 6 && y >= 4 && y < 6) ? BLUE : null
    );
    for (const protectThin of [true, false]) {
        const a = run(plain, { radius: 6, protectThin });
        const b = run(holed, { radius: 6, protectThin, holes: false });
        for (let p = 0; p < 24 * 24; p++) {
            const inHole = [4, 5].includes(p % 24) && [4, 5].includes(Math.floor(p / 24));
            const expected = inHole ? 0 : a.data[p * 4 + 3];
            assert.equal(b.data[p * 4 + 3], expected, `pixel ${p}, protectThin ${protectThin}`);
        }
    }
});

test('without protection, filling inner corners closes narrow gaps', () => {
    // Two 8 px bars, thick enough for the radius, with a 3 px gap between them.
    const img = image(40, 22, (x, y) =>
        x >= 2 && x < 38 && ((y >= 1 && y < 9) || (y >= 12 && y < 20)) ? RED : null
    );
    const gap = (data: Uint8ClampedArray) => alpha(data, 40, 20, 10);
    assert.equal(gap(run(img, { radius: 3 }).data), 0, 'protected: the gap stays open');
    assert.equal(gap(run(img, { radius: 3, protectThin: false }).data), 255);
    assert.equal(gap(run(img, { radius: 3, protectThin: false, fillInner: false }).data), 0);
});

test('tiny and fully bordered images work at the largest radius', () => {
    for (const [w, h] of [
        [1, 1],
        [1, 9],
        [9, 1],
        [3, 3],
    ]) {
        const img = image(w, h, (x, y) => ((x + y) % 2 === 0 ? RED : null));
        const { data } = run(img, { radius: 64 });
        for (const c of colors(data)) assert.ok(colors(img.data).has(c));
    }
    // A shape covering the image around a hole: the image corners and the hole both round.
    const framed = image(30, 30, (x, y) => (x >= 10 && x < 20 && y >= 10 && y < 20 ? null : GREEN));
    const rounded = run(framed, { radius: 4 });
    assert.ok(rounded.stats.added > 0);
    assert.equal(rounded.stats.removed, 4 * cornerChip(4));
    assert.equal(alpha(rounded.data, 30, 10, 10), 255);
    assert.equal(alpha(rounded.data, 30, 0, 0), 0);
    // With holes left alone, only the image corners round.
    assert.deepEqual(run(framed, { radius: 4, holes: false }).stats, {
        removed: 4 * cornerChip(4),
        added: 0,
    });
    // A transparent area that touches the border is outside, not a hole: with holes left alone
    // it still rounds. A notch cut into the top border fills its inner corners.
    const notched = image(30, 30, (x, y) => (x >= 10 && x < 20 && y < 12 ? null : GREEN));
    for (const holes of [true, false]) {
        const notch = run(notched, { radius: 4, holes });
        assert.ok(notch.stats.added > 0, `holes ${holes}`);
        assert.equal(notch.stats.removed, 6 * cornerChip(4), `holes ${holes}`);
        assert.equal(alpha(notch.data, 30, 10, 11), 255, `holes ${holes}`);
        // The notch's outer corners on the top border round.
        assert.equal(alpha(notch.data, 30, 9, 0), 0, `holes ${holes}`);
        assert.equal(alpha(notch.data, 30, 20, 0), 0, `holes ${holes}`);
    }
});

test('the progress label is catalogued for translation', async () => {
    const { readFileSync } = await import('node:fs');
    const en = JSON.parse(readFileSync('src/locales/en/messages.json', 'utf8'));
    const de = JSON.parse(readFileSync('src/locales/de/messages.json', 'utf8'));
    assert.equal(en.progress.roundEdges, 'Rounding edges');
    assert.ok(
        readFileSync('src/hooks/useRoundEdgesTool.ts', 'utf8').includes(
            "messageCode('messages:progress.roundEdges')"
        )
    );
    const { translateMessage } = await import('../src/lib/runtimeMessages.ts');
    const { i18n } = await import('../src/lib/i18n.ts');
    i18n.addResourceBundle('de', 'messages', de, true, true);
    await i18n.changeLanguage('de');
    try {
        assert.equal(
            translateMessage({ key: 'messages:progress.roundEdges' }),
            de.progress.roundEdges
        );
    } finally {
        await i18n.changeLanguage('en');
    }
});

test('a pinhole or speck near a corner does not stop it from rounding', () => {
    for (const r of [8, 16, 32]) {
        const s = 4 * r + 10;
        const square = (x: number, y: number) => x >= 5 && y >= 5 && x < s - 5 && y < s - 5;
        const cornerRemoved = (data: Uint8ClampedArray, img: ReturnType<typeof image>) => {
            let k = 0;
            for (let y = 5; y < 5 + r; y++)
                for (let x = 5; x < 5 + r; x++) {
                    const i = (y * s + x) * 4 + 3;
                    if (img.data[i] && !data[i]) k++;
                }
            return k;
        };
        const plain = image(s, s, (x, y) => (square(x, y) ? RED : null));
        const expected = cornerRemoved(run(plain, { radius: r }).data, plain);
        for (const [hx, hy] of [
            [5 + r, 6],
            [5 + Math.floor(r / 2), 5 + Math.floor(r / 4)],
            [6, 5 + 2 * r],
        ]) {
            const holed = image(s, s, (x, y) =>
                square(x, y) && !(x === hx && y === hy) ? RED : null
            );
            const { data } = run(holed, { radius: r });
            assert.ok(
                cornerRemoved(data, holed) >= 0.9 * expected,
                `r=${r} pinhole at ${hx},${hy}: ${cornerRemoved(data, holed)} of ${expected}`
            );
            assert.equal(alpha(data, s, hx, hy), 0, 'the pinhole stays transparent');
        }
    }
    // An L-shape's inner corner fills past an opaque speck beside it; the speck stays.
    const L = (x: number, y: number) =>
        (x < 60 || y < 60) && x >= 4 && y >= 4 && x < 136 && y < 136;
    const base = image(140, 140, (x, y) => (L(x, y) ? BLUE : null));
    const filled = run(base, { radius: 16 }).stats.added;
    const specked = image(140, 140, (x, y) => (L(x, y) || (x === 62 && y === 78) ? BLUE : null));
    const result = run(specked, { radius: 16 });
    assert.ok(result.stats.added >= 0.9 * filled, `${result.stats.added} of ${filled}`);
    assert.equal(alpha(result.data, 140, 62, 78), 255);
});

test('holes and islands near a straight edge leave it straight and stay as they are', () => {
    for (const [r, size] of [
        [16, 4],
        [16, 6],
        [32, 10],
    ]) {
        const w = 8 * r;
        const h = 4 * r;
        const top = 4;
        const x0 = Math.floor(w / 2) - Math.floor(size / 2);
        for (const gap of [1, 6, 10]) {
            // A hole `gap` px below the top edge of a wide bar.
            const inHole = (x: number, y: number) =>
                x >= x0 && x < x0 + size && y >= top + gap && y < top + gap + size;
            const holed = image(w, h, (x, y) => (y >= top && !inHole(x, y) ? RED : null));
            const a = run(holed, { radius: r });
            for (let x = 2 * r; x < w - 2 * r; x++)
                assert.equal(
                    alpha(a.data, w, x, top),
                    255,
                    `r=${r} hole ${size} gap ${gap} x=${x}`
                );
            // The hole stays (its corners may round, as holes do).
            const middle = Math.floor(size / 2);
            assert.equal(alpha(a.data, w, x0 + middle, top + gap + middle), 0, 'the hole stays');
            // An island `gap` px above the top edge.
            const inIsland = (x: number, y: number) =>
                x >= x0 && x < x0 + size && y >= 2 && y < 2 + size;
            const islandTop = 2 + size + gap;
            const island = image(w, h, (x, y) => (y >= islandTop || inIsland(x, y) ? RED : null));
            const islandRun = run(island, { radius: r });
            assert.equal(islandRun.stats.added, 0, `r=${r} island ${size} gap ${gap}`);
            // The island stays (its corners may round).
            const middle2 = Math.floor(size / 2);
            assert.equal(alpha(islandRun.data, w, x0 + middle2, 2 + middle2), 255);
        }
    }
    // A letter i: the dot stays apart from the stem.
    const i = image(60, 80, (x, y) =>
        (x >= 26 && x < 34 && y >= 30 && y < 70) || (x >= 26 && x < 34 && y >= 16 && y < 24)
            ? RED
            : null
    );
    const { data } = run(i, { radius: 24 });
    for (let y = 24; y < 30; y++) assert.equal(alpha(data, 60, 30, y), 0, `gap row ${y}`);
});

test('a pinhole inside the trimmed corner, and the size cut-off for pinholes', () => {
    for (const r of [16, 32]) {
        const s = 4 * r + 10;
        const square = (x: number, y: number) => x >= 5 && y >= 5 && x < s - 5 && y < s - 5;
        const plain = run(
            image(s, s, (x, y) => (square(x, y) ? RED : null)),
            { radius: r }
        ).data;
        const holed = run(
            image(s, s, (x, y) => (square(x, y) && !(x === 6 && y === 6) ? RED : null)),
            { radius: r }
        ).data;
        // Every pixel the plain square trims stays trimmed.
        for (let p = 3; p < plain.length; p += 4) if (!plain[p]) assert.equal(holed[p], 0);
    }
    // With protection off, a 15 px pinhole is looked past and stays; a 4×4 hole closes.
    const bar = (hole: (x: number, y: number) => boolean) =>
        image(120, 120, (x, y) =>
            x >= 4 && y >= 4 && x < 116 && y < 116 && !hole(x, y) ? RED : null
        );
    const small = bar((x, y) => x >= 50 && x < 55 && y >= 50 && y < 53);
    const big = bar((x, y) => x >= 50 && x < 54 && y >= 50 && y < 54);
    assert.equal(alpha(run(small, { radius: 32, protectThin: false }).data, 120, 52, 51), 0);
    assert.equal(alpha(run(big, { radius: 32, protectThin: false }).data, 120, 52, 51), 255);
});

test('holes that touch the outside only at a diagonal keep their counters', () => {
    // A pixel-font O, scaled 1×: its counter meets the outside only at the diagonal corners.
    const glyph = ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'];
    const o = image(15, 17, (x, y) => (glyph[y - 5]?.[x - 5] === '#' ? RED : null));
    const rounded = run(o, { radius: 4 });
    for (let y = 6; y < 11; y++)
        for (let x = 6; x < 9; x++) assert.equal(alpha(rounded.data, 15, x, y), 0, `${x},${y}`);
    // A strap with a 6×6 hole.
    const strap = image(52, 22, (x, y) =>
        x >= 6 && x < 46 && y >= 6 && y < 16 && !(x >= 23 && x < 29 && y >= 8 && y < 14)
            ? RED
            : null
    );
    const { data } = run(strap, { radius: 8 });
    assert.equal(alpha(data, 52, 26, 11), 0, 'the strap keeps its hole');
});

test('a hole close to a corner keeps its wall, unless holes are left alone', () => {
    const s = 40;
    const square = (x: number, y: number) => x >= 4 && y >= 4 && x < s - 4 && y < s - 4;
    const hole = (x: number, y: number) => x >= 7 && x < 12 && y >= 7 && y < 12;
    const plain = image(s, s, (x, y) => (square(x, y) ? RED : null));
    const holed = image(s, s, (x, y) => (square(x, y) && !hole(x, y) ? RED : null));
    const cornerRemoved = (data: Uint8ClampedArray, img: ReturnType<typeof image>) => {
        let k = 0;
        for (let y = 4; y < 12; y++)
            for (let x = 4; x < 12; x++) {
                const i = (y * s + x) * 4 + 3;
                if (img.data[i] && !data[i]) k++;
            }
        return k;
    };
    const plainRemoved = cornerRemoved(run(plain, { radius: 8 }).data, plain);
    const kept = run(holed, { radius: 8 });
    assert.ok(cornerRemoved(kept.data, holed) < plainRemoved);
    assert.equal(alpha(kept.data, s, 6, 9), 255, 'the wall beside the hole stays');
    const left = run(holed, { radius: 8, holes: false });
    assert.equal(cornerRemoved(left.data, holed), plainRemoved);
});
