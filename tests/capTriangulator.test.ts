import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector2 } from 'three';

import {
    createCapTriangulator,
    triangulateBoundaryPreservingVertices,
} from '../src/lib/meshing.ts';
import { seededRandom } from './helpers/randomShapes.ts';

/** An outline as grid units: a rectangle with every grid vertex, some moved off the grid. */
function outline(random: ReturnType<typeof seededRandom>): [number, number][] {
    // Some are long enough for Earcut's spatial index, from 80 points up.
    const w = 1 + random.below(random.next() < 0.1 ? 60 : 6);
    const h = 1 + random.below(6);
    const points: [number, number][] = [];
    for (let x = 0; x < w; x++) points.push([x, 0]);
    for (let y = 0; y < h; y++) points.push([w, y]);
    for (let x = w; x > 0; x--) points.push([x, h]);
    for (let y = h; y > 0; y--) points.push([0, y]);
    const jitter = [0, 0.1, 0.45, 1.2][random.below(4)];
    return points.map(([x, y]) =>
        random.next() < 0.3
            ? [x + (random.next() - 0.5) * jitter, y + (random.next() - 0.5) * jitter]
            : [x, y]
    );
}

/** The faces without anything remembered. */
function fresh(xs: Float32Array, ys: Float32Array, areaEpsilon: number) {
    const rounded = (value: number) => Math.round(value * 100_000);
    return triangulateBoundaryPreservingVertices(
        Array.from(xs, (x, i) => new Vector2(x, ys[i])),
        Array.from(xs, (x, i) => new Vector2(rounded(x), rounded(ys[i]))),
        areaEpsilon
    );
}

test('remembered cap outlines get the faces a fresh triangulation gives', () => {
    const random = seededRandom(462);
    const outlines = Array.from({ length: 400 }, () => outline(random));
    // An outline without area, and one that crosses itself.
    outlines.push(
        [
            [0, 0],
            [1, 0],
            [2, 0],
        ],
        [
            [0, 0],
            [2, 2],
            [2, 0],
            [0, 2],
        ]
    );
    let refused = 0;
    for (const pixelSize of [0.01, 0.1, 0.4]) {
        const areaEpsilon = Math.max(Number.EPSILON, 1e-8 * pixelSize * pixelSize);
        const triangulate = createCapTriangulator(areaEpsilon);
        // Each outline many times, near the origin and as far out as the largest models go.
        for (let i = 0; i < 12_000; i++) {
            const shape = outlines[random.below(outlines.length)];
            const reach = [1, 60, 4096, 65535][random.below(4)];
            const [dx, dy] = [random.below(reach), random.below(reach)];
            const xs = Float32Array.from(shape, ([x]) => (x + dx) * pixelSize);
            const ys = Float32Array.from(shape, ([, y]) => (y + dy) * pixelSize);
            const expected = fresh(xs, ys, areaEpsilon);
            if (!expected) refused++;
            assert.deepEqual(triangulate(xs, ys, shape.length), expected);
        }
    }
    assert.ok(refused > 100, 'some outlines have no sound cap');
});

test('an outline too long for exact arithmetic is triangulated where it is', () => {
    // Very thin: rounding in Earcut's direction check turns it around when it moves.
    const step = 3 / 1024;
    const place = (y: number): [number, number][] => [
        [0.00002, y + 2 * step],
        [0.00001, y + 2 * step],
        [16005, y + step],
        [32010, y],
    ];
    const areaEpsilon = 1e-8;
    const triangulate = createCapTriangulator(areaEpsilon);
    const both = [0, 8192].map((y) => {
        const xs = Float32Array.from(place(y), ([x]) => x);
        const ys = Float32Array.from(place(y), ([, value]) => value);
        const expected = fresh(xs, ys, areaEpsilon);
        assert.deepEqual(triangulate(xs, ys, xs.length), expected);
        return expected;
    });
    assert.notDeepEqual(both[0], both[1], 'the place matters here');
});
