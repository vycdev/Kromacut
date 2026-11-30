import { execFileSync } from 'node:child_process';
import { unlinkSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as THREE from 'three';
import { generateGreedyMesh, generateSmoothMesh, type MeshData } from '../../src/lib/meshing.ts';
import { exportObjectToStlBlob } from '../../src/lib/exportStl.ts';
import type { SmoothMeshingStrength } from '../../src/types/index.ts';
import { loadViteModule } from '../helpers/viteModule.ts';
import {
    largeIssueFixturePath,
    logoFixturePath,
    maskFromJpegLuminance,
    maskFromPngAlpha,
    type RasterMask,
} from '../imageFixtures.ts';

/**
 * Triangle, file-size and time budget of every Standard-mode mesher on the
 * repository's image fixtures, plus the printed shape of each layer (volume,
 * surface area, bounds) so a mesher change can prove it only re-triangulates.
 *
 *   npm run benchmark:mesh-budget [-- <git-ref>]
 *
 * With a Git ref, the ref's meshers and STL exporter run in the same process
 * and every layer's shape is compared with theirs. Times are medians of five.
 */
const baselineRef = process.argv[2];
const noYield = { yieldIntervalMs: Infinity, onYield: async () => undefined };
const export3mf =
    await loadViteModule<typeof import('../../src/lib/export3mf.ts')>('/src/lib/export3mf.ts');

type Generate = typeof generateGreedyMesh;
interface Implementation {
    greedy: Generate;
    smooth: typeof generateSmoothMesh;
    stl: typeof exportObjectToStlBlob;
}

const modes: Array<{ name: string; strength: SmoothMeshingStrength | 'greedy' }> = [
    { name: 'greedy', strength: 'greedy' },
    { name: 'smooth minimal', strength: 'minimal' },
    { name: 'smooth medium', strength: 'medium' },
    { name: 'smooth aggressive', strength: 'aggressive' },
];

/** Nested masks, widest first, the way Standard mode activates layers. */
const fixtures: Array<{ name: string; pixelSize: number; masks: () => RasterMask[] }> = [
    {
        name: 'logo 256px x4',
        pixelSize: 0.4,
        masks: () => Array.from({ length: 4 }, () => maskFromPngAlpha(logoFixturePath, 256)),
    },
    {
        name: 'logo 1024px x2',
        pixelSize: 0.1,
        masks: () => Array.from({ length: 2 }, () => maskFromPngAlpha(logoFixturePath, 1024)),
    },
    {
        name: 'photo 256px 6 layers',
        pixelSize: 0.4,
        masks: () =>
            [224, 192, 160, 128, 96, 64].map((t) =>
                maskFromJpegLuminance(largeIssueFixturePath, 256, t)
            ),
    },
    {
        name: 'photo 512px 4 layers',
        pixelSize: 0.2,
        masks: () =>
            [192, 144, 112, 80].map((t) => maskFromJpegLuminance(largeIssueFixturePath, 512, t)),
    },
];

async function loadBaseline(ref: string): Promise<{ impl: Implementation; cleanup: () => void }> {
    const dir = fileURLToPath(new URL('.', import.meta.url));
    const files = {
        meshing: `${dir}.budget-baseline-meshing.ts`,
        stl: `${dir}.budget-baseline-exportStl.ts`,
    };
    const source = (path: string) =>
        execFileSync('git', ['show', `${ref}:${path}`], { encoding: 'utf8' }).replace(
            "'../types/index.ts'",
            "'../../src/types/index.ts'"
        );
    writeFileSync(files.meshing, source('src/lib/meshing.ts'), { flag: 'wx' });
    writeFileSync(files.stl, source('src/lib/exportStl.ts'), { flag: 'wx' });
    const cleanup = () => Object.values(files).forEach((file) => unlinkSync(file));
    try {
        const meshing = await import(pathToFileURL(files.meshing).href);
        const stl = await import(pathToFileURL(files.stl).href);
        return {
            impl: {
                greedy: meshing.generateGreedyMesh,
                smooth: meshing.generateSmoothMesh,
                stl: stl.exportObjectToStlBlob,
            },
            cleanup,
        };
    } catch (error) {
        cleanup();
        throw error;
    }
}

interface Shape {
    volume: number;
    area: number;
    bounds: number[];
}

function shapeOf(positions: ArrayLike<number>, indices: ArrayLike<number> | null): Shape {
    let volume = 0;
    let area = 0;
    const bounds = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    const count = indices ? indices.length : positions.length / 3;
    const p = (i: number, axis: number) => positions[(indices ? indices[i] : i) * 3 + axis];
    for (let i = 0; i < count; i += 3) {
        const [ax, ay, az] = [p(i, 0), p(i, 1), p(i, 2)];
        const [bx, by, bz] = [p(i + 1, 0), p(i + 1, 1), p(i + 1, 2)];
        const [cx, cy, cz] = [p(i + 2, 0), p(i + 2, 1), p(i + 2, 2)];
        volume +=
            (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
        const ux = bx - ax,
            uy = by - ay,
            uz = bz - az;
        const vx = cx - ax,
            vy = cy - ay,
            vz = cz - az;
        area += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
        for (const [x, y, z] of [
            [ax, ay, az],
            [bx, by, bz],
            [cx, cy, cz],
        ]) {
            bounds[0] = Math.min(bounds[0], x);
            bounds[1] = Math.min(bounds[1], y);
            bounds[2] = Math.min(bounds[2], z);
            bounds[3] = Math.max(bounds[3], x);
            bounds[4] = Math.max(bounds[4], y);
            bounds[5] = Math.max(bounds[5], z);
        }
    }
    return { volume, area, bounds };
}

function stlShape(buffer: ArrayBuffer): Shape & { triangles: number } {
    const view = new DataView(buffer);
    const triangles = view.getUint32(80, true);
    const positions = new Float32Array(triangles * 9);
    for (let t = 0; t < triangles; t++) {
        for (let k = 0; k < 9; k++) {
            positions[t * 9 + k] = view.getFloat32(84 + t * 50 + 12 + k * 4, true);
        }
    }
    return { ...shapeOf(positions, null), triangles };
}

function layerObject(
    mesh: MeshData,
    mask: RasterMask,
    pixelSize: number,
    topZ: number,
    greedy: boolean
) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3));
    geometry.setIndex(mesh.indices);
    geometry.userData.kromacutExportGeometry = {
        positions: mesh.positions,
        indices: mesh.indices,
        activePixels: mask.activePixels,
        width: mask.width,
        height: mask.height,
        pixelSize,
        topZ,
        compactHeightfield: greedy,
    };
    return new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: 0x888888 }));
}

/** Runs `work` five times; returns the last result and the median time. */
async function timed<T>(work: () => Promise<T>) {
    const times: number[] = [];
    let result: T | undefined;
    for (let round = 0; round < 5; round++) {
        const started = performance.now();
        result = await work();
        times.push(performance.now() - started);
    }
    times.sort((a, b) => a - b);
    return { result: result!, ms: +times[2].toFixed(1) };
}

async function run(
    impl: Implementation,
    fixture: (typeof fixtures)[number],
    masks: RasterMask[],
    mode: (typeof modes)[number]
) {
    const thicknessAt = (index: number) => (index === 0 ? 0.16 : 0.08);
    const meshed = await timed(async () => {
        const meshes: MeshData[] = [];
        let z = 0;
        for (const [index, mask] of masks.entries()) {
            const args = [
                mask.activePixels,
                mask.width,
                mask.height,
                thicknessAt(index),
                z,
                fixture.pixelSize,
                1,
            ] as const;
            meshes.push(
                mode.strength === 'greedy'
                    ? await impl.greedy(...args, noYield)
                    : await impl.smooth(...args, { ...noYield, strength: mode.strength })
            );
            z += thicknessAt(index);
        }
        return meshes;
    });

    const root = new THREE.Group();
    let z = 0;
    const layers = meshed.result.map((mesh, index) => {
        z += thicknessAt(index);
        root.add(layerObject(mesh, masks[index], fixture.pixelSize, z, mode.strength === 'greedy'));
        return {
            ...shapeOf(mesh.positions, mesh.indices),
            triangles: mesh.indices.length / 3,
            vertices: mesh.positions.length / 3,
        };
    });
    root.updateMatrixWorld(true);

    const threeMf = await timed(() =>
        export3mf.exportObjectTo3MFBlob(root, { layerHeight: 0.08, firstLayerHeight: 0.16 })
    );
    const stl = await timed(async () => (await impl.stl(root)).arrayBuffer());

    return {
        meshTriangles: layers.reduce((sum, layer) => sum + layer.triangles, 0),
        meshVertices: layers.reduce((sum, layer) => sum + layer.vertices, 0),
        meshMs: meshed.ms,
        threeMfBytes: threeMf.result.size,
        threeMfMs: threeMf.ms,
        stlBytes: stl.result.byteLength,
        stlMs: stl.ms,
        stl: stlShape(stl.result),
        layers,
    };
}

const relativeGap = (a: number, b: number) =>
    Math.abs(a - b) / Math.max(1e-12, Math.abs(a), Math.abs(b));

function compareShapes(label: string, current: Shape, baseline: Shape, failures: string[]) {
    const volumeGap = relativeGap(current.volume, baseline.volume);
    const areaGap = relativeGap(current.area, baseline.area);
    const boundsGap = Math.max(
        ...current.bounds.map((value, i) => Math.abs(value - baseline.bounds[i]))
    );
    // Float32 vertices summed over many triangles: allow summation noise only.
    if (volumeGap > 1e-6 || areaGap > 1e-6 || boundsGap > 0) {
        failures.push(
            `${label}: volume gap ${volumeGap}, area gap ${areaGap}, bounds gap ${boundsGap}`
        );
    }
    return { volumeGap, areaGap, boundsGap };
}

const baseline = baselineRef ? await loadBaseline(baselineRef) : null;
const current: Implementation = {
    greedy: generateGreedyMesh,
    smooth: generateSmoothMesh,
    stl: exportObjectToStlBlob,
};
const results = [];
const failures: string[] = [];
try {
    for (const fixture of fixtures) {
        const masks = fixture.masks();
        for (const mode of modes) {
            const now = await run(current, fixture, masks, mode);
            const row: Record<string, unknown> = {
                fixture: fixture.name,
                mode: mode.name,
                activePixels: masks.reduce((sum, mask) => sum + mask.activeCount, 0),
                current: { ...now, layers: undefined, stl: { ...now.stl } },
            };
            if (baseline) {
                const before = await run(baseline.impl, fixture, masks, mode);
                row.baseline = { ...before, layers: undefined, stl: { ...before.stl } };
                const label = `${fixture.name} / ${mode.name}`;
                row.shape = {
                    layers: now.layers.map((layer, i) =>
                        compareShapes(`${label} layer ${i + 1}`, layer, before.layers[i], failures)
                    ),
                    stl: compareShapes(`${label} STL`, now.stl, before.stl, failures),
                };
                row.reduction = {
                    meshTriangles: 1 - now.meshTriangles / before.meshTriangles,
                    threeMfBytes: 1 - now.threeMfBytes / before.threeMfBytes,
                    stlTriangles: 1 - now.stl.triangles / before.stl.triangles,
                    stlBytes: 1 - now.stlBytes / before.stlBytes,
                };
            }
            results.push(row);
            process.stderr.write(
                `${fixture.name} / ${mode.name}: ${now.meshTriangles} triangles\n`
            );
        }
    }
} finally {
    baseline?.cleanup();
}
process.stdout.write(JSON.stringify({ baselineRef, results, failures }, null, 2) + '\n');
if (failures.length > 0) process.exitCode = 1;
