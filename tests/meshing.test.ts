import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import {
    generateGreedyMesh,
    generateSmoothMesh,
    repairBinaryCornerContacts,
    type MeshData,
} from '../src/lib/meshing.ts';
import {
    largeIssueFixturePath,
    logoFixturePath,
    maskFromJpegLuminance,
    maskFromPngAlpha,
    type RasterMask,
} from './imageFixtures.ts';
import {
    assertHealthyMesh,
    EXPORT_MESHERS as meshers,
    hasFractionalXY,
    maskFromRows,
    NO_YIELD_OPTIONS as noYieldOptions,
    reportForMessage,
} from './helpers/meshAssertions.ts';
import { printedShape } from './helpers/printedShape.ts';
import { seededRandom } from './helpers/randomShapes.ts';
import { inspectMeshIntegrity, type MeshIntegrityReport } from './meshDiagnostics.ts';

interface RoundedExportTopologyReport {
    boundaryEdgeCount: number;
    overusedEdgeCount: number;
    skippedTriangleCount: number;
}

test('None matches greedy geometry and Medium preserves the original smooth default', async () => {
    const mask = maskFromRows(['##..', '###.', '####', '..##']);
    for (const [strength, generate] of [
        ['none', generateGreedyMesh],
        ['medium', generateSmoothMesh],
    ] as const) {
        const expected = await generate(mask.activePixels, 4, 4, 0.08, 0.2, 0.1, 1, noYieldOptions);
        const actual = await generateSmoothMesh(mask.activePixels, 4, 4, 0.08, 0.2, 0.1, 1, {
            ...noYieldOptions,
            strength,
        });
        assert.deepEqual(actual.positions, expected.positions);
        assert.deepEqual(actual.indices, expected.indices);
        assert.equal(actual.metrics?.mesher, expected.metrics?.mesher);
    }
});

test('ordinary smooth presets keep the shape they printed before region caps', async () => {
    const mask = Uint8Array.from([1, 1, 0, 0, 1, 1, 1, 0, 1, 1, 1, 1, 0, 0, 1, 1]);
    // printedShape() of develop 8e0a4f47, whose meshes matched develop from
    // before Flat Paint support byte for byte.
    const before = {
        minimal: {
            outline: 'a07fb84848270ad2',
            volume: 0.007894334245543564,
            topArea: 0.09867918027494609,
            bounds: [
                0.01414213515818119, 0.01414213515818119, 0.20000000298023224, 0.38585785031318665,
                0.39292892813682556, 0.2800000011920929,
            ],
        },
        medium: {
            outline: '948352d7b8990348',
            volume: 0.00624771526905193,
            topArea: 0.07809644260874063,
            bounds: [
                0.03253522515296936, 0.036639582365751266, 0.20000000298023224, 0.3652917444705963,
                0.3654119074344635, 0.2800000011920929,
            ],
        },
        aggressive: {
            outline: 'fed3f192c6057a2f',
            volume: 0.006243343915166447,
            topArea: 0.07804180068395078,
            bounds: [
                0.0326061025261879, 0.0365765243768692, 0.20000000298023224, 0.36528199911117554,
                0.36542168259620667, 0.2800000011920929,
            ],
        },
    };
    for (const strength of ['minimal', 'medium', 'aggressive'] as const) {
        for (const caps of ['regions', 'rectangles'] as const) {
            const mesh = await generateSmoothMesh(mask, 4, 4, 0.08, 0.2, 0.1, 1, {
                ...noYieldOptions,
                strength,
                caps,
            });
            const shape = printedShape(mesh);
            const label = `${strength} ${caps}`;
            assertHealthyMesh(label, mesh, { capWinding: true });
            assert.equal(shape.outline, before[strength].outline, label);
            assert.deepEqual(shape.bounds, before[strength].bounds, label);
            assert.ok(Math.abs(shape.volume - before[strength].volume) < 1e-15, label);
            assert.ok(Math.abs(shape.topArea - before[strength].topArea) < 1e-15, label);
        }
    }
});

test('Aggressive removes diagonal oscillation beyond Medium in every orientation', async (t: TestContext) => {
    const size = 64;
    for (const pixelSize of [0.01, 0.4]) {
        for (let orientation = 0; orientation < 8; orientation++) {
            await t.test(`orientation ${orientation}, pixel size ${pixelSize}`, async () => {
                const rotations = orientation % 4;
                const reflected = orientation >= 4;
                const pixels = new Uint8Array(size * size);
                for (let y = 0; y < size; y++) {
                    for (let x = 0; x <= y; x++) {
                        let targetX = reflected ? size - 1 - x : x;
                        let targetY = y;
                        for (let rotation = 0; rotation < rotations; rotation++) {
                            [targetX, targetY] = [size - 1 - targetY, targetX];
                        }
                        pixels[targetY * size + targetX] = 1;
                    }
                }
                const deviations: number[] = [];
                for (const strength of ['minimal', 'medium', 'aggressive'] as const) {
                    const mesh = await generateSmoothMesh(
                        pixels,
                        size,
                        size,
                        0.08,
                        0.2,
                        pixelSize,
                        1,
                        { ...noYieldOptions, strength }
                    );
                    assertHealthyMesh(`${strength} diagonal orientation ${orientation}`, mesh, {
                        capWinding: true,
                    });
                    assert.deepEqual(inspectRoundedExportTopology(mesh), {
                        boundaryEdgeCount: 0,
                        overusedEdgeCount: 0,
                        skippedTriangleCount: 0,
                    });
                    const distances: number[] = [];
                    for (let i = 0; i < mesh.positions.length; i += 3) {
                        let x = mesh.positions[i] / pixelSize;
                        let y = mesh.positions[i + 1] / pixelSize;
                        // Undo rotations/reflection on grid corners, then inspect
                        // the central diagonal away from the triangle's endpoints.
                        for (let rotation = 0; rotation < rotations; rotation++) {
                            [x, y] = [y, size - x];
                        }
                        if (reflected) x = size - x;
                        const originX = Math.round(x),
                            originY = Math.round(y);
                        if (
                            originX >= 20 &&
                            originX <= 40 &&
                            originY >= 20 &&
                            originY <= 40 &&
                            (originX - originY === 0 || originX - originY === 1)
                        ) {
                            distances.push(Math.abs(x - y - 0.5) / Math.SQRT2);
                        }
                    }
                    assert.ok(
                        distances.length > 20,
                        'expected vertices on both sides of the staircase'
                    );
                    deviations.push(Math.max(...distances));
                }
                const [minimal, medium, aggressive] = deviations;
                assert.ok(medium < minimal, 'Medium should soften the staircase more than Minimal');
                assert.ok(
                    aggressive < medium * 0.1,
                    `Aggressive should remove residual diagonal steps: ${JSON.stringify({ minimal, medium, aggressive })}`
                );
            });
        }
    }
});

test('all smoothing strengths keep every 3x3 footprint manifold after export rounding', async () => {
    for (let bits = 1; bits < 512; bits++) {
        const pixels = Uint8Array.from({ length: 9 }, (_, i) => (bits >>> i) & 1);
        for (const strength of ['minimal', 'medium', 'aggressive'] as const) {
            const mesh = await generateSmoothMesh(
                pixels,
                3,
                3,
                0.08,
                0.2,
                bits % 2 ? 0.01 : 0.4,
                1,
                { ...noYieldOptions, strength }
            );
            assertHealthyMesh(`${strength} footprint ${bits}`, mesh, { capWinding: true });
            const pixelSize = bits % 2 ? 0.01 : 0.4;
            const maxMove = strength === 'minimal' ? 0.2 : 0.49;
            for (let i = 0; i < mesh.positions.length; i += 3) {
                const x = mesh.positions[i] / pixelSize;
                const y = mesh.positions[i + 1] / pixelSize;
                assert.ok(
                    Math.hypot(x - Math.round(x), y - Math.round(y)) <= maxMove + 1e-6,
                    `${strength} exceeded its movement envelope`
                );
            }
            assert.deepEqual(inspectRoundedExportTopology(mesh), {
                boundaryEdgeCount: 0,
                overusedEdgeCount: 0,
                skippedTriangleCount: 0,
            });
        }
    }
});

test('aggressive smoothing triangulates a thin photo strip with nearly collinear cap vertices', async () => {
    // Reduced from a 30-color photo layer that failed with "Unable to triangulate
    // a smoothed cap". The float32 and 3MF-rounded cap points only disagree at
    // this absolute position, so the strip keeps its original offset.
    const strip = maskFromRows([
        '...#........',
        '....#.#.....',
        '.....#......',
        '.....#......',
        '......##....',
        '.....#......',
        '.......#...#',
        '....#.#.####',
        '.....#.#....',
        '......#.#...',
        '.......#....',
        '......#.#...',
        '.......#....',
        '......#.#...',
        ...Array.from({ length: 44 }, () => '......#.....'),
        '..####......',
        '.#....#.....',
        '#...###.....',
        '.###........',
    ]);
    const offsetX = 488;
    const offsetY = 666;
    const width = offsetX + strip.width;
    const height = offsetY + strip.height;
    const activePixels = new Uint8Array(width * height);
    for (let y = 0; y < strip.height; y++) {
        for (let x = 0; x < strip.width; x++) {
            activePixels[(offsetY + y) * width + offsetX + x] =
                strip.activePixels[y * strip.width + x];
        }
    }

    const mesh = await generateSmoothMesh(activePixels, width, height, 0.16, 0, 0.1, 1, {
        ...noYieldOptions,
        strength: 'aggressive',
    });

    assertHealthyMesh('thin photo strip', mesh, { capWinding: true });
    assert.deepEqual(inspectRoundedExportTopology(mesh), {
        boundaryEdgeCount: 0,
        overusedEdgeCount: 0,
        skippedTriangleCount: 0,
    });
});

function inspectRoundedExportTopology(mesh: MeshData): RoundedExportTopologyReport {
    const vertexMap = new Map<string, number>();
    const exportVertices: Array<[number, number, number]> = [];
    const edges = new Map<string, number>();
    let skippedTriangleCount = 0;

    const getExportVertex = (sourceIndex: number) => {
        const offset = sourceIndex * 3;
        // Integer 3MF coordinate units, exactly like export3mf's toCoordUnits:
        // degeneracy below must be tested with exact integer arithmetic, or
        // faces the exporter drops would pass this simulation unnoticed.
        const point = [
            Math.round(mesh.positions[offset] * 100000),
            Math.round(mesh.positions[offset + 1] * 100000),
            Math.round(mesh.positions[offset + 2] * 100000),
        ] as [number, number, number];
        const key = point.join(',');
        const existing = vertexMap.get(key);

        if (existing !== undefined) {
            return existing;
        }

        const index = exportVertices.length;
        vertexMap.set(key, index);
        exportVertices.push(point);
        return index;
    };

    const addEdge = (a: number, b: number) => {
        const key = a < b ? `${a}|${b}` : `${b}|${a}`;
        edges.set(key, (edges.get(key) ?? 0) + 1);
    };

    for (let i = 0; i + 2 < mesh.indices.length; i += 3) {
        const a = getExportVertex(mesh.indices[i]);
        const b = getExportVertex(mesh.indices[i + 1]);
        const c = getExportVertex(mesh.indices[i + 2]);
        const pointA = exportVertices[a];
        const pointB = exportVertices[b];
        const pointC = exportVertices[c];
        const abx = pointB[0] - pointA[0];
        const aby = pointB[1] - pointA[1];
        const abz = pointB[2] - pointA[2];
        const acx = pointC[0] - pointA[0];
        const acy = pointC[1] - pointA[1];
        const acz = pointC[2] - pointA[2];
        const crossX = aby * acz - abz * acy;
        const crossY = abz * acx - abx * acz;
        const crossZ = abx * acy - aby * acx;

        if (a === b || b === c || a === c || (crossX === 0 && crossY === 0 && crossZ === 0)) {
            skippedTriangleCount++;
            continue;
        }

        addEdge(a, b);
        addEdge(b, c);
        addEdge(c, a);
    }

    let boundaryEdgeCount = 0;
    let overusedEdgeCount = 0;

    for (const count of edges.values()) {
        if (count === 1) {
            boundaryEdgeCount++;
        } else if (count > 2) {
            overusedEdgeCount++;
        }
    }

    return {
        boundaryEdgeCount,
        overusedEdgeCount,
        skippedTriangleCount,
    };
}

function pointInsideMask(mask: RasterMask, x: number, y: number) {
    const epsilon = 1e-5;
    const minX = Math.max(0, Math.floor(x - epsilon));
    const maxX = Math.min(mask.width - 1, Math.floor(x + epsilon));
    const minY = Math.max(0, Math.floor(y - epsilon));
    const maxY = Math.min(mask.height - 1, Math.floor(y + epsilon));

    for (let yy = minY; yy <= maxY; yy++) {
        for (let xx = minX; xx <= maxX; xx++) {
            if (mask.activePixels[yy * mask.width + xx]) {
                return true;
            }
        }
    }

    return false;
}

function pointInsideExpandedMask(mask: RasterMask, x: number, y: number, margin: number) {
    const minX = Math.max(0, Math.floor(x - margin));
    const maxX = Math.min(mask.width - 1, Math.floor(x + margin));
    const minY = Math.max(0, Math.floor(y - margin));
    const maxY = Math.min(mask.height - 1, Math.floor(y + margin));

    for (let yy = minY; yy <= maxY; yy++) {
        for (let xx = minX; xx <= maxX; xx++) {
            if (!mask.activePixels[yy * mask.width + xx]) continue;

            if (
                x >= xx - margin &&
                x <= xx + 1 + margin &&
                y >= yy - margin &&
                y <= yy + 1 + margin
            ) {
                return true;
            }
        }
    }

    return false;
}

/** Cap points outside the mask: each cap triangle's centroid and a point near each corner. */
function countCapPointsOutsideMask(mesh: MeshData, mask: RasterMask, pixelSize: number) {
    let outsideCount = 0;

    for (let i = 0; i + 2 < mesh.indices.length; i += 3) {
        const corners = [0, 1, 2].map((k) => mesh.indices[i + k] * 3);
        const zs = corners.map((offset) => mesh.positions[offset + 2]);
        if (Math.abs(zs[0] - zs[1]) > 1e-6 || Math.abs(zs[1] - zs[2]) > 1e-6) continue;

        for (const weights of [
            [1 / 3, 1 / 3, 1 / 3],
            [0.8, 0.1, 0.1],
            [0.1, 0.8, 0.1],
            [0.1, 0.1, 0.8],
        ]) {
            let x = 0;
            let y = 0;
            for (let k = 0; k < 3; k++) {
                x += (weights[k] * mesh.positions[corners[k]]) / pixelSize;
                y += (weights[k] * mesh.positions[corners[k] + 1]) / pixelSize;
            }
            if (!pointInsideMask(mask, x, y)) outsideCount++;
        }
    }

    return outsideCount;
}

function countCapCentroidsOutsideExpandedMask(
    mesh: MeshData,
    mask: RasterMask,
    pixelSize: number,
    margin: number
) {
    let outsideCount = 0;

    for (let i = 0; i + 2 < mesh.indices.length; i += 3) {
        const a = mesh.indices[i] * 3;
        const b = mesh.indices[i + 1] * 3;
        const c = mesh.indices[i + 2] * 3;
        const az = mesh.positions[a + 2];
        const bz = mesh.positions[b + 2];
        const cz = mesh.positions[c + 2];

        if (Math.abs(az - bz) > 1e-6 || Math.abs(bz - cz) > 1e-6) {
            continue;
        }

        const cx =
            (mesh.positions[a] / pixelSize +
                mesh.positions[b] / pixelSize +
                mesh.positions[c] / pixelSize) /
            3;
        const cy =
            (mesh.positions[a + 1] / pixelSize +
                mesh.positions[b + 1] / pixelSize +
                mesh.positions[c + 1] / pixelSize) /
            3;

        if (!pointInsideExpandedMask(mask, cx, cy, margin)) {
            outsideCount++;
        }
    }

    return outsideCount;
}

function assertZBounds(
    label: string,
    report: MeshIntegrityReport,
    thickness: number,
    zOffset: number,
    heightScale: number
) {
    const bounds = report.bounds;
    assert.ok(bounds, `${label} should have bounds`);

    const expectedMinZ = zOffset * heightScale;
    const expectedMaxZ = (zOffset + thickness) * heightScale;

    assert.ok(
        Math.abs(bounds.minZ - expectedMinZ) <= 1e-6,
        `${label} minZ expected ${expectedMinZ}, got ${bounds.minZ}`
    );
    assert.ok(
        Math.abs(bounds.maxZ - expectedMaxZ) <= 1e-6,
        `${label} maxZ expected ${expectedMaxZ}, got ${bounds.maxZ}`
    );
}

test('meshers produce valid closed meshes for topology-heavy masks', async (t: TestContext) => {
    const cases = [
        {
            name: 'single pixel',
            mask: maskFromRows(['#']),
        },
        {
            name: 'stair-step T-junction regression',
            mask: maskFromRows(['#..', '##.', '.##', '..#']),
        },
        {
            name: 'ring with a hole',
            mask: maskFromRows(['#####', '#...#', '#...#', '#...#', '#####']),
        },
        {
            name: 'separate island and concave block',
            mask: maskFromRows(['##...##', '##...##', '.......', '..###..', '..#....', '..####.']),
        },
        {
            name: 'repeated diagonal islands',
            mask: maskFromRows(['#.#.#.', '.#.#.#', '#.#.#.', '.#.#.#', '#.#.#.', '.#.#.#']),
        },
    ];

    for (const { name: caseName, mask } of cases) {
        for (const { name: mesherName, generate } of meshers) {
            await t.test(`${mesherName}: ${caseName}`, async () => {
                const mesh = await generate(
                    mask.activePixels,
                    mask.width,
                    mask.height,
                    0.24,
                    0,
                    0.5,
                    1,
                    noYieldOptions
                );

                assertHealthyMesh(`${mesherName} ${caseName}`, mesh, { capWinding: true });
            });
        }
    }
});

test('region caps print the same shape as rectangle caps with fewer triangles', async (t: TestContext) => {
    let state = 11;
    const random = () => {
        state = (Math.imul(state, 1103515245) + 12345) >>> 0;
        return state / 4294967296;
    };
    const speckled = new Uint8Array(48 * 48).map(() => (random() < 0.06 ? 0 : 1));
    const cases = [
        { name: 'ring with a hole', mask: maskFromRows(['#####', '#...#', '#...#', '#####']) },
        {
            name: 'island inside a hole',
            mask: maskFromRows(['#######', '#.....#', '#.###.#', '#.###.#', '#.....#', '#######']),
        },
        {
            name: 'separate island and concave block',
            mask: maskFromRows(['##...##', '##...##', '.......', '..###..', '..#....', '..####.']),
        },
        { name: 'speckled 48px', mask: { activePixels: speckled, width: 48, height: 48 } },
        { name: 'logo 96px', mask: maskFromPngAlpha(logoFixturePath, 96) },
        { name: 'photo 96px', mask: maskFromJpegLuminance(largeIssueFixturePath, 96, 144) },
    ];

    for (const { name: caseName, mask } of cases) {
        for (const { name: mesherName, generate } of meshers) {
            await t.test(`${mesherName}: ${caseName}`, async () => {
                const build = (caps: 'regions' | 'rectangles') =>
                    generate(mask.activePixels, mask.width, mask.height, 0.08, 0.16, 0.4, 1, {
                        ...noYieldOptions,
                        caps,
                    });
                const regions = await build('regions');
                const rectangles = await build('rectangles');
                const label = `${mesherName} ${caseName}`;
                assertHealthyMesh(`${label} regions`, regions, { capWinding: true });
                assertHealthyMesh(`${label} rectangles`, rectangles, { capWinding: true });

                const shape = printedShape(regions);
                const reference = printedShape(rectangles);
                assert.equal(shape.outline, reference.outline, `${label} outline`);
                assert.equal(shape.loopCount, reference.loopCount, `${label} loops`);
                assert.deepEqual(shape.bounds, reference.bounds, `${label} bounds`);
                assert.ok(
                    Math.abs(shape.volume - reference.volume) <= 1e-12 * reference.volume,
                    `${label} volume ${shape.volume} vs ${reference.volume}`
                );
                assert.ok(
                    Math.abs(shape.topArea - reference.topArea) <= 1e-12 * reference.topArea,
                    `${label} top area ${shape.topArea} vs ${reference.topArea}`
                );
                assert.ok(regions.indices.length <= rectangles.indices.length, label);
                assert.deepEqual(inspectRoundedExportTopology(regions), {
                    boundaryEdgeCount: 0,
                    overusedEdgeCount: 0,
                    skippedTriangleCount: 0,
                });
                if (mesherName === 'greedy') {
                    // Every cap vertex is an outline turn: nothing left to merge.
                    assert.equal(shape.capVertexCount, shape.outlineVertexCount, label);
                }
            });
        }
    }
});

test('regions too large to cap at once keep rectangle caps and keep yielding', async () => {
    // A lattice of single-pixel holes: one region with about 66,000 outline vertices.
    const size = 256;
    const mask = new Uint8Array(size * size);
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) if (y % 2 === 0 || x % 2 === 0) mask[y * size + x] = 1;
    }
    let yields = 0;
    const options = { yieldIntervalMs: 0, onYield: async () => void yields++ };
    const regions = await generateGreedyMesh(mask, size, size, 0.08, 0, 0.4, 1, options);
    const regionYields = yields;
    const rectangles = await generateGreedyMesh(mask, size, size, 0.08, 0, 0.4, 1, {
        ...options,
        caps: 'rectangles',
    });
    assertHealthyMesh('oversized region', regions, { capWinding: true });
    assert.equal(regions.indices.length, rectangles.indices.length);
    // The rectangle caps yield one by one, not once for the whole region.
    assert.ok(regionYields > 10_000, `${regionYields} yields`);
});

test('masks with more rectangles than the tracing limit mesh as before', async () => {
    // Separate L shapes, each two greedy rectangles, one per 3 x 3 tile.
    const lShapes = (tiles: number) => {
        const size = tiles * 3;
        const mask = new Uint8Array(size * size);
        for (let ty = 0; ty < tiles; ty++) {
            for (let tx = 0; tx < tiles; tx++) {
                for (const [x, y] of [
                    [0, 0],
                    [0, 1],
                    [1, 1],
                ]) {
                    mask[(ty * 3 + y) * size + tx * 3 + x] = 1;
                }
            }
        }
        return { mask, size };
    };
    const build = async (tiles: number, caps: 'regions' | 'rectangles') => {
        const { mask, size } = lShapes(tiles);
        return generateGreedyMesh(mask, size, size, 0.08, 0, 0.4, 1, { ...noYieldOptions, caps });
    };

    // Below the limit, region caps save four triangles on every L.
    const few = await build(10, 'regions');
    assert.equal((await build(10, 'rectangles')).indices.length / 3 - few.indices.length / 3, 400);

    // 182 x 182 Ls make 66,248 rectangles: past the limit, nothing is traced.
    const many = await build(182, 'regions');
    assertHealthyMesh('rectangle-heavy mask', many, { capWinding: true });
    assert.equal(many.indices.length, (await build(182, 'rectangles')).indices.length);
});

test('region caps cut the logo fixture to the fewest triangles each mesher allows', async () => {
    const mask = maskFromPngAlpha(logoFixturePath, 256);
    const expected: Record<string, number> = {
        greedy: 2692,
        smooth: 2788,
        'smooth minimal': 2724,
        'smooth aggressive': 2796,
    };
    for (const { name, generate } of meshers) {
        const build = (caps: 'regions' | 'rectangles') =>
            generate(mask.activePixels, mask.width, mask.height, 0.08, 0, 0.4, 1, {
                ...noYieldOptions,
                caps,
            });
        assert.equal((await build('regions')).indices.length / 3, expected[name], name);
        assert.equal((await build('rectangles')).indices.length / 3, 3128, name);
    }
});

test('1024px logo fixture mask stays slicer-safe across meshers and layer settings', async (t: TestContext) => {
    const logoMask = maskFromPngAlpha(logoFixturePath, 96);
    assert.ok(logoMask.activeCount > 0, 'default logo mask should contain active pixels');

    const settings = [
        { thickness: 0.08, zOffset: 0, pixelSize: 0.18, heightScale: 1 },
        { thickness: 0.28, zOffset: 0.2, pixelSize: 0.42, heightScale: 1.5 },
    ];

    for (const setting of settings) {
        for (const { name: mesherName, generate } of meshers) {
            await t.test(`${mesherName}: ${JSON.stringify(setting)}`, async () => {
                const mesh = await generate(
                    logoMask.activePixels,
                    logoMask.width,
                    logoMask.height,
                    setting.thickness,
                    setting.zOffset,
                    setting.pixelSize,
                    setting.heightScale,
                    noYieldOptions
                );
                const report = assertHealthyMesh(`${mesherName} logo`, mesh, { capWinding: true });

                assertZBounds(
                    `${mesherName} logo`,
                    report,
                    setting.thickness,
                    setting.zOffset,
                    setting.heightScale
                );
            });
        }
    }
});

test('large issue JPG fixture masks stay slicer-safe across meshers', async (t: TestContext) => {
    const fixtureMasks = [
        { name: 'midtone threshold', mask: maskFromJpegLuminance(largeIssueFixturePath, 128, 144) },
        {
            name: 'upper-midtone threshold',
            mask: maskFromJpegLuminance(largeIssueFixturePath, 128, 176),
        },
        {
            name: 'highlight threshold',
            mask: maskFromJpegLuminance(largeIssueFixturePath, 128, 192),
        },
    ];

    for (const { name: fixtureName, mask } of fixtureMasks) {
        assert.ok(mask.activeCount > 0, `${fixtureName} should contain active pixels`);
        assert.ok(
            mask.activeCount < mask.width * mask.height,
            `${fixtureName} should not collapse to a full mask`
        );

        for (const { name: mesherName, generate } of meshers) {
            await t.test(`${mesherName}: ${fixtureName}`, async () => {
                const mesh = await generate(
                    mask.activePixels,
                    mask.width,
                    mask.height,
                    0.12,
                    0.04,
                    0.32,
                    1,
                    noYieldOptions
                );
                const report = assertHealthyMesh(`${mesherName} large JPG ${fixtureName}`, mesh, {
                    capWinding: true,
                });

                assertZBounds(`${mesherName} large JPG ${fixtureName}`, report, 0.12, 0.04, 1);
                assert.ok(
                    report.triangleCount < 200_000,
                    `${mesherName} large JPG ${fixtureName} should stay within a practical test mesh size`
                );
            });
        }
    }
});

test('smooth 1024px logo stays slicer-safe after 3MF export rounding', async (t: TestContext) => {
    for (const strength of ['minimal', 'medium', 'aggressive'] as const) {
        await t.test(strength, async () => {
            const logoMask = maskFromPngAlpha(logoFixturePath, 128);
            const mesh = await generateSmoothMesh(
                logoMask.activePixels,
                logoMask.width,
                logoMask.height,
                0.08,
                0,
                0.4,
                1,
                { ...noYieldOptions, strength }
            );

            assertHealthyMesh('smooth export-rounded logo source mesh', mesh, { capWinding: true });
            assert.equal(
                hasFractionalXY(mesh, 0.4),
                true,
                'smooth logo should contain smoothed vertices'
            );

            const report = inspectRoundedExportTopology(mesh);
            assert.deepEqual(report, {
                boundaryEdgeCount: 0,
                overusedEdgeCount: 0,
                skippedTriangleCount: 0,
            });
        });
    }
});

test('smooth caps stay inside the bounded smoothing envelope', async (t: TestContext) => {
    for (const strength of ['minimal', 'medium', 'aggressive'] as const) {
        await t.test(strength, async () => {
            const mask = maskFromRows(['######', '#....#', '#.##.#', '#.##.#', '#....#', '######']);
            const mesh = await generateSmoothMesh(
                mask.activePixels,
                mask.width,
                mask.height,
                0.08,
                0,
                0.4,
                1,
                { ...noYieldOptions, strength }
            );

            assertHealthyMesh('smooth concave footprint mesh', mesh, { capWinding: true });
            assert.equal(
                hasFractionalXY(mesh, 0.4),
                true,
                'concave footprint should still be smoothed'
            );
            assert.ok(
                countCapPointsOutsideMask(mesh, mask, 0.4) > 0,
                'smooth boundaries should be able to fill source-pixel stair notches'
            );
            assert.equal(countCapCentroidsOutsideExpandedMask(mesh, mask, 0.4, 0.5), 0);
        });
    }
});

test('smooth caps avoid reversed center-fan triangles after boundary movement', async (t: TestContext) => {
    for (const strength of ['minimal', 'medium', 'aggressive'] as const) {
        await t.test(strength, async () => {
            const mask = maskFromRows([
                '#...',
                '##.#',
                '#.#.',
                '.#..',
                '#...',
                '#...',
                '#...',
                '#...',
            ]);
            const mesh = await generateSmoothMesh(
                mask.activePixels,
                mask.width,
                mask.height,
                0.2,
                0,
                1,
                1,
                { ...noYieldOptions, strength }
            );

            assertHealthyMesh('smooth moved-boundary cap mesh', mesh, { capWinding: true });
        });
    }
});

test('smooth caps avoid export-degenerate final ears after boundary movement', async (t: TestContext) => {
    for (const strength of ['minimal', 'medium', 'aggressive'] as const) {
        await t.test(strength, async () => {
            const mask = maskFromRows([
                '...#..',
                '..#.#.',
                '.#.#.#',
                '.#.#..',
                '..#.#.',
                '.###..',
                '#...#.',
                '#..#..',
                '####..',
            ]);
            const mesh = await generateSmoothMesh(
                mask.activePixels,
                mask.width,
                mask.height,
                0.2,
                0,
                0.4,
                1,
                { ...noYieldOptions, strength }
            );

            assertHealthyMesh('smooth rounded-boundary cap mesh', mesh, { capWinding: true });
            assert.deepEqual(inspectRoundedExportTopology(mesh), {
                boundaryEdgeCount: 0,
                overusedEdgeCount: 0,
                skippedTriangleCount: 0,
            });
        });
    }
});

test('smooth caps survive 3MF integer-precision export without dropped faces', async (t: TestContext) => {
    for (const strength of ['minimal', 'medium', 'aggressive'] as const) {
        await t.test(strength, async () => {
            // Regression: cap degeneracy used to be checked on quantized-back floats
            // against Number.EPSILON, while the 3MF exporter tests exact integer
            // coordinate units. Faces with integer area exactly 0 but float area
            // ~1e-12 passed the mesher and were then dropped by the exporter, leaving
            // pinholes that slicers report as non-manifold/open edges. This noisy
            // blob mask (mulberry32 seed 33 at 96px, pixel size 0.1) produced two
            // such faces before the mesher switched to the exporter's integer grid.
            const seed = 33;
            const size = 96;
            let state = seed >>> 0;
            const rand = () => {
                state |= 0;
                state = (state + 0x6d2b79f5) | 0;
                let t = Math.imul(state ^ (state >>> 15), 1 | state);
                t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
                return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
            };

            const activePixels = new Uint8Array(size * size);
            const blobs = 3 + Math.floor(rand() * 5);
            const centers = Array.from({ length: blobs }, () => ({
                x: rand() * size,
                y: rand() * size,
                r: size * (0.1 + rand() * 0.25),
            }));
            for (let y = 0; y < size; y++) {
                for (let x = 0; x < size; x++) {
                    for (const center of centers) {
                        if (
                            Math.hypot(x - center.x, y - center.y) <
                            center.r + (rand() - 0.5) * 3
                        ) {
                            activePixels[y * size + x] = 1;
                            break;
                        }
                    }
                }
            }
            for (let i = 0; i < activePixels.length; i++) {
                if (rand() < 0.02) activePixels[i] = activePixels[i] ? 0 : 1;
            }

            const mesh = await generateSmoothMesh(activePixels, size, size, 0.12, 0.2, 0.1, 1, {
                ...noYieldOptions,
                strength,
            });

            assertHealthyMesh('smooth noisy-blob mesh', mesh, { capWinding: true });
            assert.deepEqual(inspectRoundedExportTopology(mesh), {
                boundaryEdgeCount: 0,
                overusedEdgeCount: 0,
                skippedTriangleCount: 0,
            });
        });
    }
});

test('smooth metrics stay on the smooth algorithm without mesher substitution state', async () => {
    const smoothMask = maskFromRows(['##', '##']);
    const smoothMesh = await generateSmoothMesh(
        smoothMask.activePixels,
        smoothMask.width,
        smoothMask.height,
        0.08,
        0,
        0.4,
        1,
        noYieldOptions
    );

    assert.equal(smoothMesh.metrics?.mesher, 'smooth');
    assert.equal(hasFractionalXY(smoothMesh, 0.4), true);

    const exportRoundedMesh = await generateSmoothMesh(
        smoothMask.activePixels,
        smoothMask.width,
        smoothMask.height,
        0.08,
        0,
        0.00005,
        1,
        noYieldOptions
    );

    assert.equal(exportRoundedMesh.metrics?.mesher, 'smooth');
    assert.equal(hasFractionalXY(exportRoundedMesh, 0.00005), true);
});

test('smooth meshing uses the fast smooth grid algorithm for complex image layers', async () => {
    const masks = [
        maskFromJpegLuminance(largeIssueFixturePath, 56, 96),
        maskFromJpegLuminance(largeIssueFixturePath, 56, 112),
        maskFromJpegLuminance(largeIssueFixturePath, 56, 128),
    ];

    for (const [index, mask] of masks.entries()) {
        const mesh = await generateSmoothMesh(
            mask.activePixels,
            mask.width,
            mask.height,
            0.08,
            0,
            0.36,
            1,
            noYieldOptions
        );

        assert.equal(mesh.metrics?.mesher, 'smooth');
        assert.equal(hasFractionalXY(mesh, 0.36), true);
        assert.ok(
            mesh.indices.length / 3 < 10_000,
            `complex smooth layer ${index + 1} should stay compact`
        );
    }
});

test('yield options do not compromise mesh integrity', async () => {
    const mask = maskFromRows(['####.', '#..#.', '####.', '..###', '..#.#', '..###']);
    let yieldCount = 0;

    const mesh = await generateGreedyMesh(
        mask.activePixels,
        mask.width,
        mask.height,
        0.2,
        0,
        0.35,
        1,
        {
            yieldIntervalMs: -1,
            onYield: async () => {
                yieldCount++;
            },
        }
    );

    assert.ok(yieldCount > 0, 'expected the mesher to call the provided yield hook');
    assertHealthyMesh('yielding greedy mesh', mesh, { capWinding: true });
});

test('mesh diagnostics detect inverted winding', async () => {
    const mask = maskFromRows(['##', '##']);
    const mesh = await generateGreedyMesh(
        mask.activePixels,
        mask.width,
        mask.height,
        0.2,
        0,
        1,
        1,
        noYieldOptions
    );

    const indices: number[] = [];
    const inverted: MeshData = { positions: mesh.positions, indices };

    for (let i = 0; i < mesh.indices.length; i += 3) {
        indices.push(mesh.indices[i], mesh.indices[i + 2], mesh.indices[i + 1]);
    }

    const report = inspectMeshIntegrity(inverted);
    assert.equal(report.isWatertight, true, reportForMessage(report));
    assert.equal(report.isConsistentlyOriented, true, reportForMessage(report));
    assert.equal(report.isOutwardFacing, false, reportForMessage(report));
    assert.ok(report.signedVolume < 0, reportForMessage(report));
});

/** The corner repair as first written, eight passes at most, or null where those fall short. */
function repairWholeMask(mask: Uint8Array, width: number, height: number) {
    const pixels = Uint8Array.from(mask, (on) => (on ? 1 : 0));
    for (let pass = 0, changed = true; changed && pass < 8; pass++) {
        changed = false;
        for (let y = 0; y < height - 1; y++) {
            for (let x = 0; x < width - 1; x++) {
                const i = y * width + x;
                const [nw, ne] = [pixels[i], pixels[i + 1]];
                const [sw, se] = [pixels[i + width], pixels[i + width + 1]];
                if (nw === ne || nw !== se || ne !== sw) continue;
                pixels[nw ? i + 1 : i] = 1;
                changed = true;
            }
        }
    }
    return hasCornerContact(pixels, width, height) ? null : pixels;
}

function hasCornerContact(pixels: ArrayLike<number | boolean>, width: number, height: number) {
    for (let y = 0; y < height - 1; y++) {
        for (let i = y * width; i < y * width + width - 1; i++) {
            const [nw, ne] = [!!pixels[i], !!pixels[i + 1]];
            const [sw, se] = [!!pixels[i + width], !!pixels[i + width + 1]];
            if (nw !== ne && nw === se && ne === sw) return true;
        }
    }
    return false;
}

test('corner repair fills the same pixels as whole-mask passes', () => {
    const random = seededRandom(68);
    for (let sample = 0; sample < 20_000; sample++) {
        const width = 1 + random.below(12);
        const height = 1 + random.below(12);
        const density = random.next();
        const checkered = random.next() < 0.3;
        // Any value but 0 is set.
        const mask = Uint8Array.from({ length: width * height }, (_, i) =>
            checkered
                ? ((i % width) + Math.floor(i / width)) % 2 && random.next() < 0.95
                    ? 200
                    : 0
                : random.next() < density
                  ? 1
                  : 0
        );
        const before = mask.slice();
        const repaired = repairBinaryCornerContacts(mask, width, height);
        assert.deepEqual(mask, before, 'the mask itself stays as it was');
        const filled = Array.from(repaired, (on: number | boolean) => (on ? 1 : 0));
        const passes = repairWholeMask(mask, width, height);
        if (passes) assert.deepEqual(filled, Array.from(passes));
        assert.ok(!hasCornerContact(filled, width, height));
    }
});

/** Pixels that alternate sides, so the contact at the bottom climbs one row per filled pixel. */
function zigzagRows(height: number) {
    return Array.from({ length: height }, (_, y) =>
        y === height - 1 ? '.#.' : y % 2 ? '..#' : '#..'
    );
}

test('corner repair follows a zigzag past eight rows', async () => {
    const random = seededRandom(471);
    for (const height of [9, 10, 11, 60]) {
        const zigzag = maskFromRows(zigzagRows(height));
        const mask = Uint8Array.from(zigzag.activePixels, (on) => (on ? 1 : 0));
        assert.equal(repairWholeMask(mask, 3, height) === null, height > 9);
        const repaired = repairBinaryCornerContacts(mask, 3, height);
        assert.ok(!hasCornerContact(repaired, 3, height), `${height} rows`);
        for (const [mesher, generate] of [
            ['greedy', generateGreedyMesh],
            ['smooth', generateSmoothMesh],
        ] as const) {
            const mesh = await generate(mask, 3, height, 0.1, 0.1, 0.1, 1, noYieldOptions);
            assertHealthyMesh(`${mesher} zigzag of ${height} rows`, mesh, { capWinding: true });
        }
    }
    // Many zigzags that meet, with some of their pixels missing or added.
    let unfinished = 0;
    for (let sample = 0; sample < 500; sample++) {
        const width = 3 + random.below(20);
        const height = 10 + random.below(30);
        const rows = zigzagRows(height);
        const noise = random.next() * 0.1;
        const mask = Uint8Array.from({ length: width * height }, (_, i) => {
            const on = rows[Math.floor(i / width)][(i % width) % 4] === '#';
            return on !== random.next() < noise ? 1 : 0;
        });
        const passes = repairWholeMask(mask, width, height);
        const repaired = repairBinaryCornerContacts(mask, width, height);
        assert.ok(!hasCornerContact(repaired, width, height));
        if (passes) assert.deepEqual(Array.from(repaired, Number), Array.from(passes));
        else unfinished++;
    }
    assert.ok(unfinished > 50, `${unfinished} masks need more than eight passes`);
});
