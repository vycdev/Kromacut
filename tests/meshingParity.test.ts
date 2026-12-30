import assert from 'node:assert/strict';
import test from 'node:test';
import { ShapeUtils } from 'three';

import { generateGreedyMesh, generateSmoothMesh } from '../src/lib/meshing.ts';
import { seededRandom } from './helpers/randomShapes.ts';
import { referenceMesh, type ReferenceOptions } from './helpers/referenceMesher.ts';
import { slowTest } from './helpers/slowTest.ts';

const noYield = { yieldIntervalMs: Infinity, onYield: async () => undefined };
type Random = ReturnType<typeof seededRandom>;
type Mask = Uint8Array | Uint8ClampedArray | boolean[];

/** Masks by pixel, for a random generator and a size. */
const PATTERNS: Record<
    string,
    (random: Random, w: number, h: number) => (x: number, y: number) => unknown
> = {
    full: () => () => true,
    empty: () => () => false,
    noise: (random) => {
        const density = random.next();
        return () => random.next() < density;
    },
    checkerboard: () => (x, y) => (x + y) % 2,
    diagonals: (random) => {
        const [step, on, slope] = [2 + random.below(6), 1 + random.below(3), random.below(2)];
        return (x, y) => (slope ? x + y : x - y + 1000 * step) % step < on;
    },
    comb: () => (x, y) => y === 0 || x % 2 === 0,
    sideComb: () => (x, y) => x === 0 || y % 2 === 0,
    lattice: () => (x, y) => x % 2 === 0 || y % 2 === 0,
    dots: () => (x, y) => x % 2 === 0 && y % 2 === 0,
    holes: () => (x, y) => x % 3 !== 1 || y % 3 !== 1,
    zigzag: () => (x, y) => x % 4 === (y % 2 ? 2 : 0),
    // Rings in rings, square and round.
    squares: (_random, w, h) => (x, y) =>
        Math.max(Math.abs(2 * x - w), Math.abs(2 * y - h)) % 6 < 3,
    rings: (random, w, h) => {
        const wide = 1 + random.below(4);
        return (x, y) => Math.floor(Math.hypot(x - w / 2, y - h / 2) / wide) % 2;
    },
    blobs: (random, w, h) => {
        const circles = Array.from({ length: 8 }, () => [
            random.next() * w,
            random.next() * h,
            (random.next() * Math.min(w, h)) / 2,
        ]);
        const noise = random.next() < 0.5 ? random.next() * 0.1 : 0;
        return (x, y) =>
            circles.filter(([cx, cy, r]) => Math.hypot(x - cx, y - cy) < r).length % 2 !==
            (random.next() < noise ? 1 : 0);
    },
    // Runs along a row, and down the columns.
    runs: (random) => {
        const change = random.next() * 0.4;
        let on = false;
        return () => (random.next() < change ? (on = !on) : on);
    },
    columnRuns: (random, w) => {
        const change = random.next() * 0.4;
        const on = new Array<boolean>(w).fill(false);
        return (x) => (random.next() < change ? (on[x] = !on[x]) : on[x]);
    },
    // A one-pixel path that winds inward.
    spiral: (_random, w, h) => {
        const on = new Uint8Array(w * h);
        const at = (x: number, y: number) =>
            x >= 0 && y >= 0 && x < w && y < h ? on[y * w + x] : 2;
        let [x, y, dx, dy] = [0, 0, 1, 0];
        const isFree = () => at(x + dx, y + dy) === 0 && at(x + 2 * dx, y + 2 * dy) !== 1;
        on[0] = 1;
        for (;;) {
            if (!isFree()) [dx, dy] = [-dy, dx];
            if (!isFree()) return at;
            x += dx;
            y += dy;
            on[y * w + x] = 1;
        }
    },
};
const PATTERN_NAMES = Object.keys(PATTERNS);

function patternMask(random: Random, name: string, w: number, h: number) {
    const isOn = PATTERNS[name](random, w, h);
    return Uint8Array.from({ length: w * h }, (_, i) => (isOn(i % w, Math.floor(i / w)) ? 1 : 0));
}

const hasSameBytes = (a: Float32Array | Uint32Array, b: Float32Array | Uint32Array) =>
    Buffer.from(a.buffer, a.byteOffset, a.byteLength).equals(
        Buffer.from(b.buffer, b.byteOffset, b.byteLength)
    );

async function assertSameMesh(label: string, mask: Mask, options: ReferenceOptions) {
    const { width, height, thickness, zOffset, pixelSize, heightScale, smooth, caps } = options;
    const generate = smooth ? generateSmoothMesh : generateGreedyMesh;
    const before = mask.slice();
    const outcome = async <T>(run: () => T | Promise<T>) => {
        try {
            return { mesh: await run(), error: '' };
        } catch (error) {
            return { mesh: null, error: String(error) };
        }
    };
    const actual = await outcome(() =>
        generate(mask, width, height, thickness, zOffset, pixelSize, heightScale, {
            ...noYield,
            caps,
            ...(smooth ? { strength: smooth } : {}),
        })
    );
    const expected = await outcome(() => referenceMesh(mask, options));
    const about = `${label} ${JSON.stringify(options)}`;
    assert.ok(
        mask.every((value, i) => value === before[i]),
        `${about}: the mask stays as it was`
    );
    assert.equal(actual.error, expected.error, about);
    if (!actual.mesh || !expected.mesh) return false;
    const { positions, indices } = actual.mesh;
    assert.ok(indices instanceof Uint32Array);
    assert.ok(hasSameBytes(positions, expected.mesh.positions), `${about}: positions`);
    assert.ok(hasSameBytes(indices, expected.mesh.indices), `${about}: indices`);
    return true;
}

const layer = { thickness: 0.12, zOffset: 0.24, pixelSize: 0.1, heightScale: 1 };

test('every tiny mask gets the same mesh as the plain mesher', async () => {
    for (let width = 1; width <= 4; width++) {
        for (let height = 1; height <= 4; height++) {
            const count = width * height;
            // All masks of up to 9 pixels, and a spread of the larger ones.
            for (let bits = 0; bits < 1 << count; bits += count > 9 ? 37 : 1) {
                const mask = Uint8Array.from({ length: count }, (_, i) => (bits >> i) & 1);
                const label = `mask ${bits}`;
                await assertSameMesh(label, mask, { ...layer, width, height });
                await assertSameMesh(label, mask, { ...layer, width, height, smooth: 'medium' });
            }
        }
    }
});

test('random masks get the same mesh as the plain mesher', async () => {
    const random = seededRandom(825);
    const pick = <T>(values: readonly T[]) => values[random.below(values.length)];
    let failed = 0;
    for (let sample = 0; sample < 4000; sample++) {
        const name = pick(PATTERN_NAMES);
        const kind = random.next();
        // Single rows and columns, sides around a multiple of 32, and others.
        let width = 1 + random.below(kind < 0.02 ? 150 : 32);
        let height = 1 + random.below(kind < 0.02 ? 150 : 32);
        if (kind > 0.9) width = pick([31, 32, 33, 63, 64, 65]);
        else if (kind > 0.85) width = 1;
        else if (kind > 0.8) height = 1;
        const ones = patternMask(random, name, width, height);
        // Any value but 0 is set.
        const mask: Mask = pick([
            () => ones,
            () => ones.map((on) => on && 1 + random.below(255)),
            () => Uint8ClampedArray.from(ones),
            () => Array.from(ones, Boolean),
        ])();
        const isSound = await assertSameMesh(`${name} ${sample}`, mask, {
            width,
            height,
            thickness: 0.04 + random.next() * 0.3,
            zOffset: pick([0, 0.2, random.next() * 30]),
            // Down to where neighbors share a 3MF coordinate, and up to where it is not exact.
            pixelSize: pick([0.1, 0.0625, 0.42, 0.123456, 1, 0.01, 1e-5, 1e-6, 300]),
            heightScale: pick([1, 1, 2.5]),
            smooth: pick([undefined, undefined, 'minimal', 'medium', 'aggressive']),
            caps: pick(['regions', 'regions', 'rectangles']),
        });
        if (!isSound) failed++;
    }
    assert.ok(failed > 0 && failed < 400, `${failed} without a sound cap`);
});

test('masks with too many rectangles to trace get the same mesh', slowTest, async () => {
    const random = seededRandom(65_536);
    const noise = patternMask(random, 'noise', 620, 610).map(() => (random.next() < 0.45 ? 1 : 0));
    const size = { width: 620, height: 610 };
    await assertSameMesh('noise', noise, { ...layer, ...size });
    await assertSameMesh('noise', noise, { ...layer, ...size, smooth: 'medium' });
});

test('flat caps need no Earcut, and smooth ones one call for each shape', async (t) => {
    const earcut = t.mock.method(ShapeUtils, 'triangulateShape');
    const clock = t.mock.method(performance, 'now');
    // Rows with a point at every other pixel, whose cap Earcut makes in quadratic time.
    const size = 601;
    const mask = Uint8Array.from({ length: size * size }, (_, i) =>
        (i % size) % 2 === 0 || Math.floor(i / size) % 2 === 0 ? 1 : 0
    );
    const build = async (generate: typeof generateSmoothMesh) => {
        earcut.mock.resetCalls();
        clock.mock.resetCalls();
        const mesh = await generate(mask, size, size, 0.12, 0, 0.1, 1, {
            yieldIntervalMs: 1e9,
            onYield: async () => undefined,
            caps: 'rectangles',
        });
        assert.ok(mesh.indices.length > 5_000_000);
        // About 90,000 rectangles.
        assert.ok(clock.mock.callCount() < 5_000, `${clock.mock.callCount()} looks at the clock`);
        return earcut.mock.callCount();
    };
    assert.equal(await build(generateGreedyMesh), 0);
    const calls = await build(generateSmoothMesh);
    assert.ok(calls > 0 && calls < 5_000, `${calls} Earcut calls`);
});
