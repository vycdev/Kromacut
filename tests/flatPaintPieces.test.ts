import assert from 'node:assert/strict';
import test from 'node:test';
import { createFlatPaintMesher, createFlatPaintSolidMesher } from '../src/lib/flatPaintMeshing.ts';
import { mergePieces } from '../src/lib/flatPaintPieces.ts';
import {
    createFlatPaintTessellation,
    Outline,
    type FlatPaintTessellation,
} from '../src/lib/flatPaintTessellation.ts';
import type { MeshData } from '../src/lib/meshing.ts';
import type { SmoothMeshingStrength } from '../src/types/index.ts';
import { seededRandom } from './helpers/randomShapes.ts';

const noYield = { yieldIntervalMs: Infinity, onYield: async () => undefined };
const strengths = ['none', 'minimal', 'medium', 'aggressive'] as const;

/**
 * The outline of an area, whatever pieces it is put together from: sides that two pieces share
 * cancel out, and what is left along a grid line only remembers where it starts and ends.
 */
class AreaOutline {
    private readonly slanted = new Map<string, number>();
    private readonly lines = new Map<string, number>();

    private static add(counts: Map<string, number>, key: string, value: number) {
        const total = (counts.get(key) ?? 0) + value;
        if (total === 0) counts.delete(key);
        else counts.set(key, total);
    }

    addSide(ax: number, ay: number, bx: number, by: number) {
        if (ax === bx || ay === by) {
            const line = ax === bx ? `x ${ax}` : `y ${ay}`;
            AreaOutline.add(this.lines, `${line} at ${ax === bx ? ay : ax}`, 1);
            AreaOutline.add(this.lines, `${line} at ${ax === bx ? by : bx}`, -1);
            return;
        }
        const a = `${ax} ${ay}`;
        const b = `${bx} ${by}`;
        AreaOutline.add(this.slanted, a < b ? `${a} ${b}` : `${b} ${a}`, a < b ? 1 : -1);
    }

    sides() {
        return [...this.slanted, ...this.lines].map(([key, count]) => `${key}: ${count}`).sort();
    }
}

/** The outline of the faces that look up, or down, at each height, after checking every face. */
function capOutlines({ positions, indices }: MeshData) {
    const outlines = new Map<string, AreaOutline>();
    for (let i = 0; i < indices.length; i += 3) {
        const corners = [0, 1, 2].map((k) => {
            const at = indices[i + k] * 3;
            return [positions[at], positions[at + 1], positions[at + 2]];
        });
        const [[ax, ay, az], [bx, by, bz], [cx, cy, cz]] = corners;
        const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
        if (az !== bz || az !== cz) {
            const distinct = new Set(corners.map(([x, y]) => `${x} ${y}`));
            assert.equal(distinct.size, 2, 'every other face is an upright wall');
            continue;
        }
        assert.notEqual(area, 0, 'no flat face is empty');
        const key = `${az} ${area > 0 ? 'up' : 'down'}`;
        let outline = outlines.get(key);
        if (!outline) outlines.set(key, (outline = new AreaOutline()));
        outline.addSide(ax, ay, bx, by);
        outline.addSide(bx, by, cx, cy);
        outline.addSide(cx, cy, ax, ay);
    }
    return new Map([...outlines].sort().map(([key, outline]) => [key, outline.sides()] as const));
}

/** Every edge joins two faces that run along it in opposite directions, by vertex index. */
function assertClosed({ positions, indices }: MeshData, message: string) {
    const count = positions.length / 3;
    const edges = new Set<number>();
    for (let i = 0; i < indices.length; i++) {
        const next = indices[i % 3 === 2 ? i - 2 : i + 1];
        const edge = indices[i] * count + next;
        assert.ok(!edges.has(edge), `an edge repeats: ${message}`);
        edges.add(edge);
    }
    for (const edge of edges) {
        const back = (edge % count) * count + Math.floor(edge / count);
        assert.ok(edges.has(back), `an edge is open: ${message}`);
    }
}

/** No vertex of any part lies inside an upright or grid-aligned edge of any part. */
function assertNoTJunctions(meshes: MeshData[], message: string) {
    const lineOf = (positions: ArrayLike<number>, at: number, axis: number) =>
        `${axis} ${positions[at + ((axis + 1) % 3)]} ${positions[at + ((axis + 2) % 3)]}`;
    const points = new Map<string, Set<number>>();
    for (const { positions } of meshes) {
        for (let at = 0; at < positions.length; at += 3) {
            for (let axis = 0; axis < 3; axis++) {
                const key = lineOf(positions, at, axis);
                const line = points.get(key);
                if (line) line.add(positions[at + axis]);
                else points.set(key, new Set([positions[at + axis]]));
            }
        }
    }
    /** Per line, the vertex after each one. */
    const nexts = new Map<string, Map<number, number>>();
    for (const [key, line] of points) {
        const sorted = [...line].sort((a, b) => a - b);
        nexts.set(key, new Map(sorted.slice(1).map((next, k) => [sorted[k], next])));
    }
    for (const { positions, indices } of meshes) {
        for (let i = 0; i < indices.length; i++) {
            const a = indices[i] * 3;
            const b = indices[i % 3 === 2 ? i - 2 : i + 1] * 3;
            const axes = [0, 1, 2].filter((axis) => positions[a + axis] !== positions[b + axis]);
            if (axes.length !== 1) continue;
            const [axis] = axes;
            const low = Math.min(positions[a + axis], positions[b + axis]);
            const high = Math.max(positions[a + axis], positions[b + axis]);
            const next = nexts.get(lineOf(positions, a, axis))!.get(low);
            assert.equal(next, high, `a vertex lies inside an edge: ${message}`);
        }
    }
}

interface Layout {
    labels: Uint16Array;
    width: number;
    height: number;
    pixelSize: number;
    strength: SmoothMeshingStrength;
}

/** The faces the cells themselves ask for, as if each were capped on its own. */
async function expectedCaps(
    { labels, width, height, pixelSize, strength }: Layout,
    levels: readonly number[],
    runsOf: (cell: number) => readonly number[]
) {
    const { outlineCell } = await createFlatPaintTessellation(
        labels,
        width,
        height,
        pixelSize,
        strength,
        noYield
    );
    const outlines = new Map<string, AreaOutline>();
    const outline = new Outline();
    for (let cell = 0; cell < labels.length; cell++) {
        runsOf(cell).forEach((level, i) => {
            const up = i % 2 === 1;
            const key = `${Math.fround(levels[level])} ${up ? 'up' : 'down'}`;
            let caps = outlines.get(key);
            if (!caps) outlines.set(key, (caps = new AreaOutline()));
            outlineCell(outline, cell % width, Math.floor(cell / width), true);
            const { count } = outline;
            const xs = Float32Array.from(outline.xs.subarray(0, count));
            const ys = Float32Array.from(outline.ys.subarray(0, count));
            for (let k = 0; k < count; k++) {
                const next = (k + 1) % count;
                if (up) caps.addSide(xs[k], ys[k], xs[next], ys[next]);
                else caps.addSide(xs[next], ys[next], xs[k], ys[k]);
            }
        });
    }
    return new Map([...outlines].sort().map(([key, caps]) => [key, caps.sides()] as const));
}

/** Checks each class, all of them together, and stepped solids over them against the cells. */
async function checkLayout(layout: Layout, random: ReturnType<typeof seededRandom>, name: string) {
    const { labels, width, height, pixelSize, strength } = layout;
    const classes = [...new Set(labels)].filter((label) => label > 0);
    if (classes.length === 0) return 0;
    const input = [labels, width, height, pixelSize, strength, noYield] as const;
    const meshMask = await createFlatPaintMesher(...input);
    const parts: MeshData[] = [];
    let triangles = 0;
    for (const members of [...classes.map((label) => [label]), classes]) {
        const covered = (cell: number) => members.includes(labels[cell]);
        const mesh = await meshMask(
            Uint8Array.from(labels, (_, cell) => (covered(cell) ? 1 : 0)),
            noYield
        );
        const expected = await expectedCaps(layout, [0, 1], (cell) =>
            covered(cell) ? [0, 1] : []
        );
        assert.deepEqual(capOutlines(mesh), expected, name);
        assertClosed(mesh, name);
        triangles += mesh.indices.length / 3;
        if (members !== classes) parts.push(mesh);
    }
    assertNoTJunctions(parts, name);

    const levels = [0, 0.2, 0.28, 0.36, 0.44];
    const runs = [[], ...classes].map(() => {
        const start = random.below(3);
        const end = start + 1 + random.below(2);
        return end < 3 && random.next() < 0.5 ? [start, end, end + 1, 4] : [start, end];
    });
    const profiles = Int32Array.from(labels, (label) => (label ? classes.indexOf(label) : -1));
    const meshSolid = await createFlatPaintSolidMesher(...input);
    const solid = await meshSolid({ levels, profiles, runs }, noYield);
    const expected = await expectedCaps(layout, levels, (cell) =>
        profiles[cell] < 0 ? [] : runs[profiles[cell]]
    );
    assert.deepEqual(capOutlines(solid), expected, name);
    assertClosed(solid, name);
    assertNoTJunctions([solid], name);
    return triangles + solid.indices.length / 3;
}

const patterns: Record<string, (x: number, y: number) => number> = {
    'one class': () => 1,
    'large areas': (x, y) => (Math.hypot(x - 40, y - 30) < 25 ? 2 : x > 90 ? 3 : 1),
    'holes in holes': (x, y) => 1 + (Math.floor(Math.hypot(x - 60, y - 35) / 9) % 3),
    'with empty space': (x, y) => Math.floor(Math.hypot(x - 60, y - 35) / 11) % 3,
    'one-pixel lines': (x, y) => (x % 23 === 5 || y % 17 === 3 ? 2 : 1),
    'a diagonal line': (x, y) => (x === y + 20 ? 2 : 1),
    'corners that touch': (x, y) => 1 + ((Math.floor(x / 16) + Math.floor(y / 16)) % 2),
    'corners between four classes': (x, y) =>
        1 + (Math.floor(x / 16) % 2) + 2 * (Math.floor(y / 16) % 2),
    'a dither beside a flat area': (x, y) => (x < 120 ? 3 : 1 + ((x + y) % 2)),
};

for (const [name, pattern] of Object.entries(patterns)) {
    test(`merged slab faces keep the exact shape: ${name}`, async () => {
        const [width, height] = [135, 70];
        const labels = Uint16Array.from({ length: width * height }, (_, cell) =>
            pattern(cell % width, Math.floor(cell / width))
        );
        for (const strength of strengths) {
            const layout = { labels, width, height, pixelSize: 0.1, strength };
            await checkLayout(layout, seededRandom(1), `${name}, ${strength}`);
        }
    });
}

/** How many faces a cap takes from its largest rectangles whatever their classes, as before merging. */
function rectangleFaces(
    { labels, width }: Layout,
    { specialCells, outlineCell }: FlatPaintTessellation,
    covered: (cell: number) => boolean
) {
    const outline = new Outline();
    const open = Uint8Array.from(labels, (_, cell) => (covered(cell) ? 1 : 0));
    const free = (cell: number) => open[cell] === 1 && specialCells[cell] === 0;
    let faces = 0;
    for (let cell = 0; cell < labels.length; cell++) {
        if (!open[cell]) continue;
        const x = cell % width;
        if (specialCells[cell]) {
            outlineCell(outline, x, Math.floor(cell / width), true);
            faces += outline.count - 2;
            continue;
        }
        let w = 1;
        while (x + w < width && free(cell + w)) w++;
        let h = 0;
        for (let row = cell; row < labels.length; row += width, h++) {
            const cells = Array.from({ length: w }, (_, dx) => row + dx);
            if (!cells.every(free)) break;
            open.fill(0, row, row + w);
        }
        faces += 2 * (w + h) - 2;
    }
    return faces;
}

/** Counts the triangles that lie flat, per height and side. */
function flatFaces({ positions, indices }: MeshData) {
    const counts = new Map<string, number>();
    for (let i = 0; i < indices.length; i += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => indices[i + k] * 3);
        const z = positions[a + 2];
        if (z !== positions[b + 2] || z !== positions[c + 2]) continue;
        const area =
            (positions[b] - positions[a]) * (positions[c + 1] - positions[a + 1]) -
            (positions[b + 1] - positions[a + 1]) * (positions[c] - positions[a]);
        const key = `${z} ${area > 0 ? 'up' : 'down'}`;
        counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
}

const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const noise = seededRandom(12);
const noisy = Float64Array.from({ length: 200 * 130 }, () => noise.next());
const dots = (pitch: number, size: number) => (x: number, y: number) =>
    x % pitch < size && y % pitch < size ? 2 + ((Math.floor(x / pitch) * 7 + y) % 2) : 1;
/** Small shapes on one color, which cut up its pieces, and layouts that merge well. */
const busyPatterns: Record<string, (x: number, y: number) => number> = {
    ...Object.fromEntries(
        [
            [2, 1],
            [3, 1],
            [4, 1],
            [5, 1],
            [5, 2],
            [7, 3],
            [8, 2],
            [12, 5],
            [16, 1],
            [16, 3],
        ].map(([pitch, size]) => [`${size}-pixel dots every ${pitch}`, dots(pitch, size)])
    ),
    'holes every 9': (x, y) => (x % 9 < 2 && y % 9 < 2 ? 0 : 1),
    'a light ordered dither': (x, y) => (bayer[(y % 4) * 4 + (x % 4)] < 1 ? 2 : 1),
    'a half ordered dither': (x, y) => (bayer[(y % 4) * 4 + (x % 4)] < 8 ? 2 : 1),
    '2% noise': (x, y) => (noisy[y * 200 + x] < 0.02 ? 2 : 1),
    '12% noise': (x, y) => (noisy[y * 200 + x] < 0.12 ? 2 : 1),
    '50% noise': (x, y) => (noisy[y * 200 + x] < 0.5 ? 2 : 1),
    'a checkerboard': (x, y) => 1 + ((x + y) % 2),
    'large checks': (x, y) => 1 + ((Math.floor(x / 5) + Math.floor(y / 5)) % 2),
    lines: (_, y) => (y % 5 === 0 ? 2 : 1),
    'a grid': (x, y) => (x % 8 === 0 || y % 8 === 0 ? 2 : 1),
    // Around each pair of holes, the raised colors touch themselves at a corner.
    'holes that touch': (x, y) => {
        const [column, row] = [x % 32, y % 32];
        if (column === row && (row === 15 || row === 16)) return row - 15;
        return column % 5 === 3 && row % 5 === 3 ? 4 : row < 16 ? 2 : 3;
    },
    rings: (x, y) => 1 + (Math.floor(Math.hypot(x - 90, y - 60) / 6) % 3),
    'flat areas': (x, y) => (x < 70 ? 1 : y < 50 ? 2 : 3),
};

test('merged slab faces keep the exact shape under small shapes', async () => {
    const [width, height] = [200, 130];
    for (const name of [
        '1-pixel dots every 5',
        '3-pixel dots every 16',
        '2% noise',
        'a grid',
        'holes that touch',
    ]) {
        const labels = Uint16Array.from({ length: width * height }, (_, cell) =>
            busyPatterns[name](cell % width, Math.floor(cell / width))
        );
        for (const strength of ['none', 'medium'] as const) {
            const layout = { labels, width, height, pixelSize: 0.1, strength };
            await checkLayout(layout, seededRandom(1), `${name}, ${strength}`);
        }
    }
});

test('no layer takes more triangles than its largest rectangles would', async () => {
    const [width, height] = [200, 130];
    let mergedLayouts = 0;
    for (const [name, pattern] of Object.entries(busyPatterns)) {
        const labels = Uint16Array.from({ length: width * height }, (_, cell) =>
            pattern(cell % width, Math.floor(cell / width))
        );
        const classes = [...new Set(labels)].filter((label) => label > 0).sort();
        for (const strength of ['none', 'medium'] as const) {
            const layout = { labels, width, height, pixelSize: 0.1, strength };
            const input = [labels, width, height, 0.1, strength, noYield] as const;
            const tessellation = await createFlatPaintTessellation(...input);
            const limit = (members: readonly number[]) =>
                rectangleFaces(layout, tessellation, (cell) => members.includes(labels[cell]));
            let fewer = false;
            const check = (mesh: MeshData, caps: Record<string, readonly number[]>) => {
                const faces = flatFaces(mesh);
                assert.deepEqual([...faces.keys()].sort(), Object.keys(caps).sort());
                for (const [key, members] of Object.entries(caps)) {
                    const [count, most] = [faces.get(key)!, limit(members)];
                    assert.ok(count <= most, `${count} > ${most}: ${name}, ${strength}, ${key}`);
                    if (count < most) fewer = true;
                }
            };
            const meshMask = await createFlatPaintMesher(...input);
            for (const members of [...classes.map((label) => [label]), classes]) {
                const mask = Uint8Array.from(labels, (label) => (members.includes(label) ? 1 : 0));
                check(await meshMask(mask, noYield), { '0 down': members, '1 up': members });
            }
            // A solid base, then one class ends at each level.
            const meshSolid = await createFlatPaintSolidMesher(...input);
            const solid = await meshSolid(
                {
                    levels: [0, 1, 2, 3, 4, 5],
                    profiles: Int32Array.from(labels, (label) => label - 1),
                    runs: classes.map((label) => (label > 1 ? [0, 1, 2, label + 1] : [0, 1])),
                },
                noYield
            );
            const raised = classes.filter((label) => label > 1);
            check(solid, {
                '0 down': classes,
                '1 up': classes,
                ...(raised.length > 0 && { '2 down': raised }),
                ...Object.fromEntries(raised.map((label) => [`${label + 1} up`, [label]])),
            });
            if (fewer) mergedLayouts++;
        }
    }
    assert.ok(mergedLayouts >= 20, `${mergedLayouts} layouts take fewer`);
});

test('merged slab faces keep the exact shape of random layouts', async () => {
    const random = seededRandom(2026);
    for (let sample = 0; sample < 120; sample++) {
        // Small layouts are only merged when they hold next to nothing.
        const width = 1 + random.below(180);
        const height = 1 + random.below(90);
        const colors = 1 + random.below(4);
        // Rectangles over each other, from single pixels to most of the image, and some noise.
        const labels = new Uint16Array(width * height).fill(random.below(2));
        for (let k = random.below(25); k > 0; k--) {
            const label = random.below(colors + 1);
            const [x0, y0] = [random.below(width), random.below(height)];
            const x1 = Math.min(width, x0 + 1 + random.below(random.next() < 0.5 ? 3 : 40));
            const y1 = Math.min(height, y0 + 1 + random.below(random.next() < 0.5 ? 3 : 20));
            for (let y = y0; y < y1; y++) labels.fill(label, y * width + x0, y * width + x1);
        }
        for (let k = random.below(12); k > 0; k--)
            labels[random.below(labels.length)] = random.below(colors + 1);
        const strength = strengths[random.below(4)];
        const pixelSize = [0.01, 0.1, 0.4][random.below(3)];
        const layout = { labels, width, height, pixelSize, strength };
        await checkLayout(layout, random, `sample ${sample}, ${width}x${height}, ${strength}`);
    }
});

test('large flat areas take a few triangles, not one per pixel edge', async () => {
    const [width, height] = [256, 256];
    const labels = Uint16Array.from({ length: width * height }, (_, cell) =>
        cell % width < 100 ? 1 : 2
    );
    const layout = { labels, width, height, pixelSize: 0.1, strength: 'none' } as const;
    // Six tiles hold one class and four hold both: each class piece is a rectangle.
    const triangles = await checkLayout(layout, seededRandom(3), 'two halves');
    assert.ok(triangles < 1000, `${triangles} triangles`);
});

test('layouts with little to merge, or that cannot be, keep every grid vertex', async () => {
    const isMerged = async ({ labels, width, height, pixelSize, strength }: Layout) => {
        const input = [labels, width, height, pixelSize, strength] as const;
        const { pieces, dropped } = await mergePieces(
            await createFlatPaintTessellation(...input, noYield),
            labels,
            undefined,
            width,
            height,
            pixelSize,
            async () => undefined
        );
        assert.equal(dropped.includes(1), pieces.count > 0);
        return pieces.count > 0;
    };
    for (const [name, merged] of [
        ['a half ordered dither', false],
        ['a checkerboard', false],
        ['rings', true],
        ['1-pixel dots every 16', true],
    ] as const) {
        const labels = Uint16Array.from({ length: 200 * 130 }, (_, cell) =>
            busyPatterns[name](cell % 200, Math.floor(cell / 200))
        );
        const size = { width: 200, height: 130, pixelSize: 0.1 };
        assert.equal(await isMerged({ labels, ...size, strength: 'none' }), merged, name);
    }

    // Smoothing leaves runs of points that are straight but for rounding. One piece here has a face
    // with no area at stored precision until many of its edges are flipped.
    const large = { width: 640, height: 480, pixelSize: 0.1, strength: 'medium' } as const;
    const ringed = Uint16Array.from({ length: 640 * 480 }, (_, cell) => {
        const distance = Math.hypot((cell % 640) - 320, Math.floor(cell / 640) - 240);
        return 1 + (Math.floor(distance / 9) % 6);
    });
    assert.ok(await isMerged({ labels: ringed, ...large }));

    // Past 671 mm the triangulation cannot be proven exact.
    const [width, height] = [200, 64];
    const labels = Uint16Array.from({ length: width * height }, (_, cell) =>
        Math.hypot((cell % width) - 60, Math.floor(cell / width) - 30) < 20 ? 2 : 1
    );
    for (const strength of strengths) {
        const layout = { labels, width, height, strength };
        assert.ok(await isMerged({ ...layout, pixelSize: 3 }));
        assert.ok(!(await isMerged({ ...layout, pixelSize: 7 })));
        await checkLayout({ ...layout, pixelSize: 7 }, seededRandom(4), `past 671 mm, ${strength}`);
    }
});
