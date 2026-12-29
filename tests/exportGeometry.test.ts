import assert from 'node:assert/strict';
import test from 'node:test';
import { ExportGeometry } from '../src/lib/exportGeometry.ts';
import { IDENTITY_MATRIX } from '../src/lib/exportMesh.ts';
import { VertexWelder } from '../src/lib/vertexWelder.ts';
import { seededRandom } from './helpers/randomShapes.ts';

type Point = [number, number, number];
type Hash = (x: number, y: number, z: number) => number;

/** The vertex each point gets when they are told apart by their text, as the export once did. */
function weldByName(points: Point[]): number[] {
    const vertices = new Map<string, number>();
    return points.map(([x, y, z]) => {
        const name = `${x},${y},${z}`;
        if (!vertices.has(name)) vertices.set(name, vertices.size);
        return vertices.get(name)!;
    });
}

function weld(points: Point[], expected?: number, hash?: Hash): number[] {
    const welder = new VertexWelder(expected, hash);
    const coords = new Float64Array(3 * points.length);
    let count = 0;
    return points.map(([x, y, z]) => {
        const same = welder.find(coords, x, y, z, count);
        if (same >= 0) return same;
        coords.set([x, y, z], 3 * count);
        return count++;
    });
}

test('points weld as when compared by their text', () => {
    const random = seededRandom(5);
    const odd = [0, -0, NaN, Infinity, -Infinity, 1, -1, 2 ** 31, 2 ** 32, 2 ** 53, 1e15, 1e21];
    const kinds: (() => number)[] = [
        () => random.below(6) * 10_000,
        // Neighbours, and numbers that are the same in their low 32 bits.
        () => 4_000_000 + random.below(4),
        () => random.below(3) * 2 ** 32 + random.below(3),
        () => -random.below(40),
        () => odd[random.below(odd.length)],
        () => Math.round((random.next() - 0.5) * 10 ** random.below(18)),
        () => random.next(),
    ];
    for (let run = 0; run < 200; run++) {
        const axis = () => kinds[random.below(kinds.length)];
        const [x, y, z] = [axis(), axis(), axis()];
        const points = Array.from({ length: random.below(6000) }, (): Point => [x(), y(), z()]);
        const expected = weldByName(points);
        assert.deepEqual(weld(points), expected, `run ${run}`);
        assert.deepEqual(weld(points, points.length), expected, `run ${run}, room for all`);
        const few = 1 + random.below(300);
        const colliding = weld(points, 0, (x) => (Math.abs(x) % few) | 0);
        assert.deepEqual(colliding, expected, `run ${run}, ${few} hashes`);
    }
});

test('points made to collide do not take a time that grows with their square', () => {
    // Every point has the same hash: y undoes what x does to it. Comparing each with all before it
    // would take 80 billion steps.
    const inverse = (value: number) => {
        let result = value;
        for (let i = 0; i < 5; i++) result = Math.imul(result, 2 - Math.imul(value, result));
        return result;
    };
    const undo = inverse(0x85ebca77);
    const points = Array.from(
        { length: 400_000 },
        (_, x): Point => [x, Math.imul(Math.imul(x, 0x9e3779b1), undo), 0]
    );
    const hashes = new Set(
        points
            .slice(0, 1000)
            .map(([x, y]) => (Math.imul(x, 0x9e3779b1) ^ Math.imul(y, 0x85ebca77)) | 0)
    );
    assert.equal(hashes.size, 1);
    assert.deepEqual(
        weld([...points, ...points]),
        [...points, ...points].map(([x]) => x)
    );
    // The same when only a larger table is asked for, or all points share one slot.
    assert.deepEqual(
        weld(points, points.length, () => 7),
        points.map(([x]) => x)
    );
});

interface Mesh {
    positions: ArrayLike<number>;
    indices: ArrayLike<number>;
    itemSize: number;
    matrix: ArrayLike<number>;
    keep: boolean;
}

const toUnits = (value: number) => Math.round(value * 100_000);

/** What the export wrote before: straight from the definition, one triangle at a time. */
function reference(meshes: Mesh[]) {
    const vertices: Point[] = [];
    const triangles: number[] = [];
    for (const { positions, indices, itemSize, matrix: m, keep } of meshes) {
        const names = new Map<string, number>();
        const known = new Map<number, number>();
        const count = Math.floor(positions.length / itemSize);
        const vertex = (index: number) => {
            if (!Number.isInteger(index) || index < 0 || index >= count) return -1;
            if (known.has(index)) return known.get(index)!;
            const p = [0, 1, 2].map((k) => positions[index * itemSize + k]);
            let result = -1;
            if (p.every(Number.isFinite)) {
                const point = [0, 1, 2].map((k) =>
                    toUnits(m[k] * p[0] + m[k + 4] * p[1] + m[k + 8] * p[2] + m[k + 12])
                ) as Point;
                const name = point.join();
                result = (keep ? undefined : names.get(name)) ?? vertices.length;
                if (result === vertices.length) vertices.push(point);
                names.set(name, result);
            }
            known.set(index, result);
            return result;
        };
        for (let i = 0; i + 2 < indices.length; i += 3) {
            const t = [vertex(indices[i]), vertex(indices[i + 1]), vertex(indices[i + 2])];
            if (Math.min(...t) < 0 || new Set(t).size < 3) continue;
            const [a, b, c] = t.map((v) => vertices[v]);
            const u = b.map((v, k) => v - a[k]);
            const v = c.map((v, k) => v - a[k]);
            const area = [1, 2, 0].map((k) => u[k] * v[(k + 1) % 3] - u[(k + 1) % 3] * v[k]);
            if (area.some((value) => value !== 0)) triangles.push(...t);
        }
    }
    return { vertices: vertices.flat().map((value) => `${value}`), triangles };
}

test('collected meshes have the vertices and triangles their definition gives', () => {
    const random = seededRandom(11);
    for (let run = 0; run < 300; run++) {
        const meshes = Array.from({ length: 1 + random.below(4) }, (): Mesh => {
            const itemSize = 3 + random.below(2);
            const count = random.below(run % 10 === 0 ? 3000 : 40);
            const step = [0.1, 0.00001, 0.000004, 1 / 3, 1e9][random.below(5)];
            const values = Array.from({ length: count * itemSize + random.below(3) }, () =>
                random.next() < 0.005
                    ? [NaN, Infinity][random.below(2)]
                    : (random.below(12) - 4) * step
            );
            // Vertices used in any order, or one after the other with a few jumps.
            const inOrder = random.next() < 0.5;
            let next = 0;
            const indices = Array.from({ length: random.below(6 * count + 3) }, () => {
                if (random.next() < 0.01) return [-1, count, 0.5, NaN, 2 ** 32][random.below(5)];
                if (!inOrder || random.next() < 0.01) next = random.below(count);
                else next = Math.max(0, next + random.below(4) - 1) % count;
                return next;
            });
            return {
                positions: random.next() < 0.5 ? Float32Array.from(values) : values,
                indices: random.next() < 0.5 ? Uint32Array.from(indices) : indices,
                itemSize,
                matrix:
                    random.next() < 0.5
                        ? IDENTITY_MATRIX
                        : Array.from({ length: 16 }, () =>
                              random.next() < 0.01 ? Infinity : random.next() * 4 - 2
                          ),
                keep: random.next() < 0.4,
            };
        });
        const geometry = new ExportGeometry(toUnits);
        for (const { positions, indices, itemSize, matrix, keep } of meshes) {
            const source = geometry.source(positions, indices, itemSize, matrix, keep);
            const triangles = Math.floor(indices.length / 3);
            const step = 1 + random.below(500);
            for (let from = 0; from < triangles; from += step) {
                geometry.addIndexed(source, from, Math.min(triangles, from + step));
            }
        }
        const expected = reference(meshes);
        const coords = Array.from(geometry.coords.subarray(0, geometry.length), (v) => `${v}`);
        assert.deepEqual(coords, expected.vertices, `run ${run}`);
        const triangles = geometry.triangleChunks().flatMap((chunk) => Array.from(chunk));
        assert.deepEqual(triangles, expected.triangles, `run ${run}`);
        assert.equal(geometry.triangleCount, triangles.length / 3);
    }
});

test('points used in order are looked up together', (t) => {
    const expect = t.mock.method(VertexWelder.prototype, 'expect');
    const positions = Float32Array.from({ length: 3 * 1000 }, (_, i) => (i * i) % 1013);
    const collect = (indices: number[]) => {
        expect.mock.resetCalls();
        const geometry = new ExportGeometry(toUnits);
        geometry.addIndexed(geometry.source(positions, indices, 3, IDENTITY_MATRIX, false), 0, 333);
        return expect.mock.calls.map(({ arguments: [, , count] }) => count);
    };
    const inOrder = Array.from({ length: 999 }, (_, i) => i);
    assert.deepEqual(collect(inOrder), [256, 256, 256, 232]);
    // Backwards, or jumping about: never one twice.
    assert.deepEqual(collect(inOrder.reverse()), [256]);
    const jumping = inOrder.map((i) => (i * 499) % 1000);
    assert.ok(collect(jumping).reduce((sum, count) => sum + count, 0) <= 1000);
});

test('triangles fill more than one chunk in order', () => {
    const cells = 400;
    const side = cells + 1;
    const positions = Float32Array.from({ length: 3 * side * side }, (_, i) => {
        const at = Math.floor(i / 3);
        return [at % side, Math.floor(at / side), 0][i % 3];
    });
    const indices = new Uint32Array(6 * cells * cells);
    for (let i = 0; i < cells * cells; i++) {
        const at = i + Math.floor(i / cells);
        indices.set([at, at + 1, at + side, at + 1, at + side + 1, at + side], 6 * i);
    }
    const mesh = { positions, indices, itemSize: 3, matrix: IDENTITY_MATRIX, keep: false };
    const geometry = new ExportGeometry(toUnits);
    const source = geometry.source(positions, indices, 3, IDENTITY_MATRIX, false);
    geometry.addIndexed(source, 0, indices.length / 3);
    const chunks = geometry.triangleChunks();
    assert.ok(chunks.length > 1);
    assert.deepEqual(
        chunks.flatMap((chunk) => Array.from(chunk)),
        reference([mesh]).triangles
    );
});
