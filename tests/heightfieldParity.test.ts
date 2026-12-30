import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import {
    buildHeightfieldTriangles,
    repairHeightfieldCornerContacts,
} from '../src/lib/heightfieldMesh.ts';
import { exportModelToStlBlob } from '../src/lib/exportStl.ts';
import { PolygonTriangulator } from '../src/lib/polygonTriangulation.ts';

function seeded(seed: number) {
    let state = seed >>> 0;
    return (below: number) => {
        state = (Math.imul(state, 1103515245) + 12345) >>> 0;
        return Math.floor((state / 2 ** 32) * below);
    };
}

type Below = ReturnType<typeof seeded>;

/** The level of each pixel, 0 for empty, up to `levels`. */
const PATTERNS: Record<
    string,
    (below: Below, levels: number, width: number) => (x: number, y: number) => number
> = {
    noise: (below, levels) => () => below(levels + 1),
    'solid noise': (below, levels) => () => 1 + below(levels),
    specks: (below, levels) => () => (below(20) === 0 ? below(levels + 1) : levels),
    runs: (below, levels) => {
        let level = 0;
        return () => (below(5) === 0 ? (level = below(levels + 1)) : level);
    },
    islands: (below, levels) => (x, y) => (x % 2 && y % 2 ? 1 + below(levels) : 0),
    holes: (_below, levels) => (x, y) => (x % 3 === 1 && y % 3 === 1 ? 0 : levels),
    diagonals: (_below, levels) => (x, y) => (x + y) % (levels + 1),
    comb: (_below, levels) => (x, y) => (y < 2 || x % 2 ? levels : 0),
    squares: (_below, levels, width) => (x, y) =>
        Math.max(Math.abs(2 * x - width), Math.abs(2 * y - width)) % (levels + 1),
    blobs: (below, levels, width) => {
        const blobs = Array.from({ length: 8 }, () => ({
            x: below(width),
            y: below(width),
            size: 2 + below(width),
            level: below(levels + 1),
        }));
        return (x, y) =>
            blobs.findLast((blob) => (x - blob.x) ** 2 + (y - blob.y) ** 2 < blob.size)?.level ?? 0;
    },
};

/** Fields of one pattern in many sizes, with heights in 1e-5 mm. */
function* fields(pattern: string, seed: number) {
    const below = seeded(seed);
    const pixelSizes = [0.1, 0.0625, 0.4, 0.123456, 1, 1e-5, 12.7];
    for (let field = 0; field < 70; field++) {
        const width = 1 + below(field % 10 === 0 ? 3 : 34);
        const height = 1 + below(field % 10 === 1 ? 3 : 34);
        const levels = 1 + below(field % 3 === 0 ? 14 : 4);
        const levelAt = PATTERNS[pattern](below, levels, width);
        const heights = Int32Array.from({ length: width * height }, (_, index) => {
            const x = index % width;
            const level = levelAt(x, (index - x) / width);
            return level === 0 ? 0 : 20_000 + 8_000 * level;
        });
        yield { heights, width, height, levels, pixelSize: pixelSizes[field % 7] };
    }
}

// Computed with the mesher of v4.6.0. The solid must keep its triangles, their order and every bit
// of their corners, so these only change when the printed geometry is meant to.
const DIGESTS: Record<string, string> = {
    noise: '0d3e58f2359467f5',
    'solid noise': '1d95d4bb55d0e7ec',
    specks: '307b9dea3d325bc6',
    runs: '3a450eb0f7e6e610',
    islands: '0c66775d4ea7c5e7',
    holes: 'bb8cb0de8ba0baf0',
    diagonals: '619c3eebbcc6f6ad',
    comb: '300b1de4522c059d',
    squares: '2533588d0f320e42',
    blobs: '18dd071ca3db7b90',
};

for (const [index, pattern] of Object.keys(PATTERNS).entries()) {
    test(`heightfield solids stay the same to the bit: ${pattern}`, async () => {
        const solids = createHash('sha256');
        for (const field of fields(pattern, index + 1)) {
            const { heights, width, height, pixelSize, levels } = field;
            const layers = Array.from({ length: levels }, (_, layer) => ({
                positions: [],
                indices: [],
                layer: {
                    activePixels: heights.map((units) => (units >= 28_000 + 8_000 * layer ? 1 : 0)),
                    width,
                    height,
                    pixelSize,
                    topZ: 0.28 + 0.08 * layer,
                },
            }));
            const repaired = heights.slice();
            repairHeightfieldCornerContacts(repaired, width, height);
            const built = buildHeightfieldTriangles(repaired, width, height, pixelSize);
            solids.update(JSON.stringify(built?.stats ?? null));
            for (const values of built?.triangles.filled() ?? []) {
                solids.update(new Uint8Array(values.buffer, values.byteOffset, values.byteLength));
            }
            if (heights.every((units) => units === 0)) continue;
            // The whole file, also where the solid falls back to rectangles.
            const file = await exportModelToStlBlob({ meshes: layers as never }, undefined, {
                onStats: (stats) => solids.update(JSON.stringify(stats)),
            });
            solids.update(new Uint8Array(await file.arrayBuffer()));
        }
        assert.equal(solids.digest('hex').slice(0, 16), DIGESTS[pattern]);
    });
}

test('rectangular faces skip the polygon sweep', (t) => {
    // Separate one-pixel towers: six rectangles each, and the empty ground between them.
    const size = 60;
    const heights = Int32Array.from({ length: size * size }, (_, index) =>
        index % 2 && Math.floor(index / size) % 2 ? 20_000 + 8_000 * (index % 5) : 0
    );
    const sweep = t.mock.method(PolygonTriangulator.prototype, 'triangulate');
    const built = buildHeightfieldTriangles(heights, size, size, 0.1);
    assert.equal(built?.triangles.length, ((size * size) / 4) * 6 * 2 * 9);
    assert.equal(sweep.mock.callCount(), 0);
});
