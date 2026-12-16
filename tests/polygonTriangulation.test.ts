import test from 'node:test';
import assert from 'node:assert/strict';
import { triangulatePolygon } from '../src/lib/polygonTriangulation.ts';

type Point = [number, number];

/** Outer loop counter-clockwise, holes clockwise (interior on the left). */
function flatten(loops: Point[][]) {
    const xs: number[] = [];
    const ys: number[] = [];
    const loopStarts: number[] = [];
    for (const loop of loops) {
        loopStarts.push(xs.length);
        for (const [x, y] of loop) {
            xs.push(x);
            ys.push(y);
        }
    }
    return { xs, ys, loopStarts };
}

function signedArea(points: Point[]): number {
    let twice = 0;
    for (let i = 0; i < points.length; i++) {
        const [x0, y0] = points[i];
        const [x1, y1] = points[(i + 1) % points.length];
        twice += x0 * y1 - x1 * y0;
    }
    return twice / 2;
}

/**
 * A valid triangulation: n + 2h - 2 counter-clockwise triangles on the input vertices whose
 * areas add up to the polygon's, with every loop edge used once and every diagonal shared by
 * exactly two triangles in opposite directions (a closed, manifold fan with no overlaps).
 */
function assertTriangulates(loops: Point[][]) {
    const { xs, ys, loopStarts } = flatten(loops);
    const triangles = triangulatePolygon(xs, ys, loopStarts);
    assert.ok(triangles, 'expected a triangulation');
    assert.equal(triangles.length, 3 * (xs.length - 2 + 2 * (loops.length - 1)));

    let area = 0;
    const edges = new Map<string, number>();
    for (let t = 0; t < triangles.length; t += 3) {
        const [a, b, c] = [triangles[t], triangles[t + 1], triangles[t + 2]];
        for (const index of [a, b, c]) assert.ok(index >= 0 && index < xs.length);
        const twice = (xs[b] - xs[a]) * (ys[c] - ys[a]) - (ys[b] - ys[a]) * (xs[c] - xs[a]);
        assert.ok(twice > 0, `triangle ${a},${b},${c} is not counter-clockwise`);
        area += twice / 2;
        for (const [from, to] of [
            [a, b],
            [b, c],
            [c, a],
        ]) {
            const key = `${from}>${to}`;
            assert.ok(!edges.has(key), `edge ${key} used twice in the same direction`);
            edges.set(key, 1);
        }
    }
    const expectedArea = loops.reduce((sum, loop) => sum + signedArea(loop), 0);
    assert.equal(area, expectedArea);

    const boundary = new Set<string>();
    for (let loop = 0; loop < loopStarts.length; loop++) {
        const start = loopStarts[loop];
        const end = loop + 1 < loopStarts.length ? loopStarts[loop + 1] : xs.length;
        for (let index = start; index < end; index++) {
            const next = index + 1 < end ? index + 1 : start;
            boundary.add(`${index}>${next}`);
            assert.ok(edges.has(`${index}>${next}`), `boundary edge ${index}>${next} missing`);
            assert.ok(!edges.has(`${next}>${index}`), `boundary edge ${index}>${next} reversed`);
        }
    }
    for (const key of edges.keys()) {
        if (boundary.has(key)) continue;
        const [from, to] = key.split('>');
        assert.ok(edges.has(`${to}>${from}`), `diagonal ${key} is not shared`);
    }
    return triangles;
}

test('convex and concave outlines', () => {
    assertTriangulates([
        [
            [0, 0],
            [4, 0],
            [4, 3],
            [0, 3],
        ],
    ]);
    // L shape: one reflex vertex.
    assertTriangulates([
        [
            [0, 0],
            [6, 0],
            [6, 2],
            [2, 2],
            [2, 6],
            [0, 6],
        ],
    ]);
});

test('a comb splits into several monotone pieces', () => {
    const outline: Point[] = [[0, 0]];
    for (let tooth = 0; tooth < 6; tooth++) {
        const x = tooth * 4;
        outline.push([x + 1, 0], [x + 1, 5], [x + 3, 5], [x + 3, 0]);
    }
    outline.push([24, 0], [24, -3], [0, -3]);
    // Reverse to counter-clockwise: it was traced along the top first.
    const ccw = outline.reverse();
    assert.ok(signedArea(ccw) > 0);
    assertTriangulates([ccw]);
});

test('holes, including several in one outline', () => {
    const outer: Point[] = [
        [0, 0],
        [20, 0],
        [20, 10],
        [0, 10],
    ];
    const hole = (x: number, y: number): Point[] => [
        [x, y],
        [x, y + 2],
        [x + 2, y + 2],
        [x + 2, y],
    ];
    assertTriangulates([outer, hole(2, 2)]);
    assertTriangulates([outer, hole(2, 2), hole(8, 5), hole(14, 3)]);
});

test('collinear vertices on pixel-grid outlines', () => {
    // Every unit step along the edges is its own vertex, as on a traced pixel region.
    const loop: Point[] = [];
    for (let x = 0; x < 5; x++) loop.push([x, 0]);
    for (let y = 0; y < 3; y++) loop.push([5, y]);
    for (let x = 5; x > 0; x--) loop.push([x, 3]);
    for (let y = 3; y > 0; y--) loop.push([0, y]);
    assertTriangulates([loop]);
});

test('large coordinates stay exact', () => {
    const big = 2 ** 26 - 1;
    assertTriangulates([
        [
            [0, 0],
            [big, 0],
            [big, big],
            [big - 1, 1],
            [0, big],
        ],
    ]);
});

test('loops with fewer than three vertices are rejected', () => {
    assert.equal(triangulatePolygon([0, 1], [0, 0], [0]), null);
    const { xs, ys } = flatten([
        [
            [0, 0],
            [4, 0],
            [4, 4],
            [0, 4],
        ],
    ]);
    assert.equal(triangulatePolygon([...xs, 1, 2], [...ys, 1, 1], [0, 4]), null);
});

test('the result is deterministic', () => {
    const loops: Point[][] = [
        [
            [0, 0],
            [9, 0],
            [9, 9],
            [5, 4],
            [0, 9],
        ],
    ];
    const { xs, ys, loopStarts } = flatten(loops);
    assert.deepEqual(
        triangulatePolygon(xs, ys, loopStarts),
        triangulatePolygon(xs, ys, loopStarts)
    );
});
