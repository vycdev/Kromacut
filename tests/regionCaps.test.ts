import assert from 'node:assert/strict';
import test from 'node:test';
import {
    labelRegions,
    tilesCapExactly,
    traceLabelBoundaries,
    traceMaskBoundary,
    traceMaskBoundarySteps,
    triangulateCapRegion,
    type CapPolygon,
} from '../src/lib/capRegions.ts';
import {
    buildHeightfieldTriangles,
    repairHeightfieldCornerContacts,
} from '../src/lib/heightfieldMesh.ts';
import { largeIssueFixturePath, maskFromJpegLuminance } from './imageFixtures.ts';
import { inspectMeshIntegrity } from './meshDiagnostics.ts';

function seeded(seed: number) {
    let state = seed >>> 0;
    return () => {
        state = (Math.imul(state, 1103515245) + 12345) >>> 0;
        return state / 4294967296;
    };
}

/** Random blobs with holes, with diagonal-only contacts filled like the mesher does. */
function blobMask(seed: number, size: number) {
    const random = seeded(seed);
    const mask = new Uint8Array(size * size);
    for (let blob = 0; blob < 6; blob++) {
        const cx = random() * size;
        const cy = random() * size;
        const radius = 2 + random() * size * 0.3;
        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                if (Math.hypot(x - cx, y - cy) < radius) mask[y * size + x] ^= 1;
            }
        }
    }
    for (let index = 0; index < mask.length; index++) {
        if (random() < 0.08) mask[index] ^= 1;
    }
    for (let changed = true; changed; ) {
        changed = false;
        for (let y = 0; y + 1 < size; y++) {
            for (let x = 0; x + 1 < size; x++) {
                const a = mask[y * size + x];
                const b = mask[y * size + x + 1];
                const c = mask[(y + 1) * size + x];
                const d = mask[(y + 1) * size + x + 1];
                if (a === d && b === c && a !== b) {
                    mask[y * size + x + (a ? 1 : 0)] = 1;
                    changed = true;
                }
            }
        }
    }
    return mask;
}

/** Region caps of a mask as polygons, optionally with every vertex nudged. */
function regionPolygons(mask: Uint8Array, size: number, jitter: number, seed: number) {
    const boundary = traceMaskBoundary(mask, size, size, () => false);
    assert.ok(boundary, 'repaired masks trace without pinches');
    const random = seeded(seed);
    const polygons: Array<{ polygon: CapPolygon; pixels: number }> = [];
    const regionLoops = Array.from(
        { length: boundary.regionCount },
        () => [] as typeof boundary.loops
    );
    for (const loop of boundary.loops) {
        if (loop.area2 > 0) regionLoops[loop.region].unshift(loop);
        else regionLoops[loop.region].push(loop);
    }
    const pixels = new Array(boundary.regionCount).fill(0);
    for (const label of boundary.labels) if (label >= 0) pixels[label]++;
    for (let region = 0; region < boundary.regionCount; region++) {
        const xs: number[] = [];
        const ys: number[] = [];
        const loopStarts: number[] = [];
        for (const loop of regionLoops[region]) {
            loopStarts.push(xs.length);
            for (let index = 0; index < loop.xs.length; index++) {
                // Grid spacing 1000; nudges stay under 0.4 pixel, like smoothing.
                xs.push((loop.xs[index] + 1) * 1000 + Math.round((random() - 0.5) * 2 * jitter));
                ys.push((loop.ys[index] + 1) * 1000 + Math.round((random() - 0.5) * 2 * jitter));
            }
        }
        polygons.push({
            polygon: { xs, ys, floatXs: xs, floatYs: ys, loopStarts },
            pixels: pixels[region],
        });
    }
    return polygons;
}

test('region caps tile noisy masks exactly with n + 2h - 2 triangles', () => {
    for (let seed = 1; seed <= 24; seed++) {
        const size = 40;
        const mask = blobMask(seed, size);
        for (const jitter of [0, 400]) {
            for (const { polygon, pixels } of regionPolygons(mask, size, jitter, seed)) {
                const label = `seed ${seed}, jitter ${jitter}`;
                const triangles = triangulateCapRegion(polygon, 0);
                assert.ok(triangles, `${label}: region with ${polygon.xs.length} vertices`);
                assert.equal(
                    triangles.length / 3,
                    polygon.xs.length + 2 * (polygon.loopStarts.length - 1) - 2,
                    label
                );
                assert.ok(tilesCapExactly(polygon, triangles, 0), label);
                if (jitter === 0) {
                    let area2 = 0;
                    for (let offset = 0; offset < triangles.length; offset += 3) {
                        const [a, b, c] = [
                            triangles[offset],
                            triangles[offset + 1],
                            triangles[offset + 2],
                        ];
                        area2 +=
                            (polygon.xs[b] - polygon.xs[a]) * (polygon.ys[c] - polygon.ys[a]) -
                            (polygon.ys[b] - polygon.ys[a]) * (polygon.xs[c] - polygon.xs[a]);
                    }
                    assert.equal(area2, 2 * pixels * 1000 * 1000, label);
                }
            }
        }
    }
});

test('the exactness check rejects gaps, overlaps, T-junctions and flipped triangles', () => {
    // A 4 x 4 square with an extra outline vertex halfway along its bottom edge.
    const xs = [0, 2, 4, 4, 0];
    const ys = [0, 0, 0, 4, 4];
    const polygon: CapPolygon = { xs, ys, floatXs: xs, floatYs: ys, loopStarts: [0] };
    const check = (triangles: number[]) => tilesCapExactly(polygon, Int32Array.from(triangles), 0);

    assert.equal(check([0, 1, 4, 1, 3, 4, 1, 2, 3]), true);
    assert.equal(check([0, 2, 3, 0, 3, 4]), false, 'skips the edge vertex: a T-junction');
    assert.equal(check([0, 1, 4, 1, 3, 4]), false, 'leaves a gap');
    assert.equal(check([0, 1, 4, 1, 3, 4, 1, 2, 3, 1, 2, 3]), false, 'overlaps');
    assert.equal(check([0, 4, 1, 1, 4, 3, 1, 3, 2]), false, 'winds the wrong way');
    assert.equal(check([0, 1, 2, 0, 2, 3, 0, 3, 4]), false, 'has a zero-area triangle');
    assert.equal(
        tilesCapExactly(
            { ...polygon, floatYs: [0, 0, 0, 4e-9, 4e-9] },
            Int32Array.from([0, 1, 4, 1, 3, 4, 1, 2, 3]),
            1e-7
        ),
        false,
        'is too thin at stored precision'
    );
    const far = xs.map((x) => x + 2 ** 26);
    assert.equal(
        tilesCapExactly(
            { xs: far, ys, floatXs: far, floatYs: ys, loopStarts: [0] },
            Int32Array.from([0, 1, 4, 1, 3, 4, 1, 2, 3]),
            0
        ),
        false,
        'lies past the range where orientation is exact'
    );
});

test('outline tracing keeps diagonal neighbors apart', () => {
    // A ring closed only by a diagonal contact is open: one outline, passing
    // the pinch corner twice, around 7 pixels.
    const keys = Int32Array.from([0, 0, 0, 0, -1, 0, 0, 0, -1]);
    const { labels, regionCount } = labelRegions(keys, 3, 3);
    assert.equal(regionCount, 1);
    assert.equal(
        traceLabelBoundaries(labels, 3, 3, () => false, true),
        null
    );
    const loops = traceLabelBoundaries(labels, 3, 3, () => false);
    assert.ok(loops);
    assert.deepEqual(
        loops.map((loop) => loop.area2),
        [14]
    );
    const pinch = loops[0].xs.filter((x, index) => x === 2 && loops[0].ys[index] === 2);
    assert.equal(pinch.length, 2);

    // Two regions that only touch diagonally stay separate L shapes.
    const split = labelRegions(Int32Array.from([0, 0, -1, 0, -1, 0, -1, 0, 0]), 3, 3);
    assert.equal(split.regionCount, 2);
    const shapes = traceLabelBoundaries(split.labels, 3, 3, () => false)!;
    assert.deepEqual(
        shapes.map((loop) => [loop.xs.length, loop.area2]),
        [
            [6, 6],
            [6, 6],
        ]
    );
});

test('tracing pauses partway through one long outline', () => {
    // A one-pixel spiral corridor: one region whose outline is far longer than its area.
    const size = 256;
    const spiral = new Uint8Array(size * size);
    let [x, y, dx, dy] = [1, 1, 1, 0];
    let leg = size - 3;
    for (let turn = 0; leg > 0; turn++) {
        for (let step = 0; step < leg; step++) {
            spiral[y * size + x] = 1;
            x += dx;
            y += dy;
        }
        [dx, dy] = [-dy, dx];
        if (turn % 2 === 1) leg -= 2;
    }
    const square = new Uint8Array(size * size).fill(1);
    let perimeter = 0;
    for (let index = 0; index < spiral.length; index++) {
        if (!spiral[index]) continue;
        const px = index % size;
        const py = (index - px) / size;
        for (const [nx, ny] of [
            [px - 1, py],
            [px + 1, py],
            [px, py - 1],
            [px, py + 1],
        ]) {
            if (nx < 0 || ny < 0 || nx >= size || ny >= size || !spiral[ny * size + nx])
                perimeter++;
        }
    }
    const pauseWork = 256;
    const run = (mask: Uint8Array) => {
        const steps = traceMaskBoundarySteps(mask, size, size, () => false, pauseWork);
        let pauses = 0;
        let step = steps.next();
        while (!step.done) {
            pauses++;
            step = steps.next();
        }
        return { boundary: step.value, pauses };
    };

    const traced = run(spiral);
    assert.deepEqual(
        traced.boundary,
        traceMaskBoundary(spiral, size, size, () => false)
    );
    assert.equal(traced.boundary!.loops.length, 1);
    // A filled square does the same full-grid work but has almost no outline.
    const extra = traced.pauses - run(square).pauses;
    assert.ok(extra >= 0.8 * (perimeter / pauseWork), `${extra} extra pauses, ${perimeter} steps`);
});

test('the unsmoothed STL stays closed along a zigzag of corner contacts', () => {
    const height = 40;
    const heightUnits = new Int32Array(3 * height);
    for (let y = 0; y < height; y++) {
        heightUnits[y * 3 + (y === height - 1 ? 1 : y % 2 ? 2 : 0)] = 8000 * (1 + (y % 3));
    }
    repairHeightfieldCornerContacts(heightUnits, 3, height);
    const built = buildHeightfieldTriangles(heightUnits, 3, height, 0.1);
    assert.ok(built, 'every face triangulates');
    const positions = built.triangles.toFloat32Array();
    const indices = Array.from({ length: positions.length / 3 }, (_, i) => i);
    const report = inspectMeshIntegrity({ positions, indices }, { edgeEpsilon: 1e-5 });
    assert.equal(report.isValid, true, JSON.stringify(report));
});

test('heightfield faces mesh a stacked photo with the same solid and fewer triangles', () => {
    const pixelSize = 0.1;
    const masks = [180, 168, 156, 144].map((threshold) =>
        maskFromJpegLuminance(largeIssueFixturePath, 256, threshold)
    );
    const { width, height } = masks[0];
    const heightUnits = new Int32Array(width * height);
    let top = 0;
    for (const [layer, mask] of masks.entries()) {
        top += layer === 0 ? 16000 : 8000;
        for (let index = 0; index < heightUnits.length; index++) {
            if (mask.activePixels[index]) heightUnits[index] = top;
        }
    }
    repairHeightfieldCornerContacts(heightUnits, width, height);

    const built = buildHeightfieldTriangles(heightUnits, width, height, pixelSize);
    assert.ok(built, 'every face triangulates');
    const positions = built.triangles.toFloat32Array();
    const mesh = { positions, indices: Array.from({ length: positions.length / 3 }, (_, i) => i) };
    const report = inspectMeshIntegrity(mesh, { edgeEpsilon: 1e-5 });
    assert.equal(report.isValid, true, JSON.stringify(report));

    // The solid the pixel columns describe, computed straight from the heights.
    const at = (x: number, y: number) =>
        x >= 0 && y >= 0 && x < width && y < height ? heightUnits[y * width + x] : 0;
    let volume = 0;
    let area = 0;
    for (let y = 0; y <= height; y++) {
        for (let x = 0; x <= width; x++) {
            const own = at(x, y) / 100000;
            if (x < width && y < height && own > 0) {
                volume += own * pixelSize * pixelSize;
                area += 2 * pixelSize * pixelSize;
            }
            if (y < height) area += Math.abs(own - at(x - 1, y) / 100000) * pixelSize;
            if (x < width) area += Math.abs(own - at(x, y - 1) / 100000) * pixelSize;
        }
    }
    let meshArea = 0;
    for (let offset = 0; offset < positions.length; offset += 9) {
        const u = [0, 1, 2].map((k) => positions[offset + 3 + k] - positions[offset + k]);
        const v = [0, 1, 2].map((k) => positions[offset + 6 + k] - positions[offset + k]);
        meshArea +=
            Math.hypot(
                u[1] * v[2] - u[2] * v[1],
                u[2] * v[0] - u[0] * v[2],
                u[0] * v[1] - u[1] * v[0]
            ) / 2;
    }
    assert.ok(
        Math.abs(report.signedVolume - volume) < 1e-6 * volume,
        `${report.signedVolume} vs ${volume}`
    );
    assert.ok(Math.abs(meshArea - area) < 1e-6 * area, `${meshArea} vs ${area}`);
    assert.deepEqual([report.bounds!.minX, report.bounds!.minY, report.bounds!.minZ], [0, 0, 0]);
    assert.ok(Math.abs(report.bounds!.maxZ - top / 100000) < 1e-6);
    // Develop's rectangle faces needed 4,042 triangles for this stack.
    assert.equal(positions.length / 9, 3218);
});
