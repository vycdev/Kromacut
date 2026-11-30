import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
    buildSmoothReliefSolid,
    reliefLevelCounts,
    repairReliefCornerContacts,
} from '../src/lib/smoothRelief.ts';
import { createFlatPaintMesher } from '../src/lib/flatPaintMeshing.ts';
import { generateSmoothMesh, type MeshData } from '../src/lib/meshing.ts';
import type { SmoothMeshingStrength } from '../src/types/index.ts';
import { inspectMeshIntegrity } from './meshDiagnostics.ts';
import { withViteTestServer } from './helpers/viteModule.ts';

const { exportObjectToStlBlob } = await withViteTestServer(
    async (server) =>
        (await server.ssrLoadModule(
            '/src/lib/exportStl.ts'
        )) as typeof import('../src/lib/exportStl.ts')
);

const noYield = { yieldIntervalMs: Infinity, onYield: async () => undefined };
const strengths = ['minimal', 'medium', 'aggressive'] as const;

type Relief = { width: number; height: number; counts: Uint16Array; thicknesses: number[] };

/** The issue's image: nested rectangles, four colors, 0.1 mm pixels. */
function nestedRectangles(): Relief {
    const width = 32;
    const height = 24;
    const counts = new Uint16Array(width * height);
    const boxes = [
        [2, 2, 29, 21],
        [6, 5, 24, 18],
        [10, 8, 20, 15],
        [13, 10, 17, 13],
    ];
    boxes.forEach(([x0, y0, x1, y1], layer) => {
        for (let y = y0; y <= y1; y++) {
            for (let x = x0; x <= x1; x++) counts[(height - 1 - y) * width + x] = layer + 1;
        }
    });
    // Black .20, white .48, yellow .36, green .24 mm from the issue, bottom first.
    return { width, height, counts, thicknesses: [0.2, 0.48, 0.36, 0.24] };
}

/** Blobby seeded relief with cliffs, saddles, corner contacts and holes. */
function seededRelief(seed: number): Relief {
    const width = 14;
    const height = 11;
    let state = seed;
    const next = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32;
    const counts = new Uint16Array(width * height);
    for (let i = 0; i < counts.length; i++) {
        const left = i % width ? counts[i - 1] : 0;
        const up = i >= width ? counts[i - width] : 0;
        const roll = next();
        counts[i] = roll < 0.45 ? (roll < 0.2 ? left : up) : Math.floor(next() * 5);
    }
    return { width, height, counts, thicknesses: [0.2, 0.12, 0.24, 0.12] };
}

/** Smoothed relief layers as ThreeDView builds and tags them. */
async function reliefRoot(
    { width, height, counts, thicknesses }: Relief,
    strength: SmoothMeshingStrength,
    pixelSize = 0.1
) {
    const root = new THREE.Group();
    const layers: MeshData[] = [];
    let baseZ = 0;
    for (let layer = 0; layer < thicknesses.length; layer++) {
        const mask = Uint8Array.from(counts, (count) => (count > layer ? 1 : 0));
        const topZ = baseZ + thicknesses[layer];
        if (mask.some(Boolean)) {
            const mesh = await generateSmoothMesh(
                mask,
                width,
                height,
                thicknesses[layer],
                baseZ,
                pixelSize,
                1,
                { ...noYield, strength }
            );
            layers.push(mesh);
            const geometry = new THREE.BufferGeometry();
            geometry.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3));
            geometry.setIndex(mesh.indices);
            geometry.userData.kromacutExportGeometry = {
                positions: mesh.positions,
                indices: mesh.indices,
                activePixels: mask,
                width,
                height,
                pixelSize,
                topZ,
                baseZ,
                compactHeightfield: false,
                smoothReliefStrength: strength,
            };
            root.add(new THREE.Mesh(geometry));
        }
        baseZ = topZ;
    }
    return { root, layers };
}

async function readStl(blob: Blob): Promise<MeshData> {
    const view = new DataView(await blob.arrayBuffer());
    const count = view.getUint32(80, true);
    const positions = new Float32Array(count * 9);
    for (let t = 0; t < count; t++) {
        for (let i = 0; i < 9; i++) {
            positions[t * 9 + i] = view.getFloat32(84 + t * 50 + 12 + i * 4, true);
        }
    }
    return { positions, indices: Array.from({ length: count * 3 }, (_, i) => i) };
}

/** Area of the faces lying in the plane `z`, facing up and facing down. */
function horizontalArea(mesh: MeshData, z: number) {
    const area = { up: 0, down: 0 };
    const p = mesh.positions;
    for (let i = 0; i < mesh.indices.length; i += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => mesh.indices[i + k] * 3);
        if ([a, b, c].some((v) => Math.abs(p[v + 2] - z) > 1e-6)) continue;
        const cross =
            ((p[b] - p[a]) * (p[c + 1] - p[a + 1]) - (p[b + 1] - p[a + 1]) * (p[c] - p[a])) / 2;
        if (cross > 0) area.up += cross;
        else area.down -= cross;
    }
    return area;
}

function assertPrintable(mesh: MeshData, context: string) {
    const report = inspectMeshIntegrity(mesh);
    assert.equal(report.isValid, true, `${context}: ${JSON.stringify(report)}`);
    assert.equal(report.duplicateTriangleCount, 0, `${context}: coincident faces`);
    return report;
}

const layerVolume = (layers: MeshData[]) =>
    layers.reduce((sum, layer) => sum + inspectMeshIntegrity(layer).signedVolume, 0);

/** Volume of the relief's layers as closed slabs over the solid's own tessellation. */
async function tessellatedLayerVolume(
    { width, height, counts, thicknesses }: Relief,
    strength: SmoothMeshingStrength,
    pixelSize = 0.1
) {
    const repaired = Uint16Array.from(counts);
    repairReliefCornerContacts(repaired, width, height);
    const meshMask = await createFlatPaintMesher(
        repaired,
        width,
        height,
        pixelSize,
        strength,
        noYield
    );
    let volume = 0;
    let baseZ = 0;
    for (let layer = 0; layer < thicknesses.length; layer++) {
        const topZ = baseZ + thicknesses[layer];
        const mask = Uint8Array.from(repaired, (count) => (count > layer ? 1 : 0));
        if (mask.some(Boolean)) {
            const mesh = await meshMask(mask, noYield);
            for (let i = 2; i < mesh.positions.length; i += 3) {
                mesh.positions[i] = mesh.positions[i] ? topZ : baseZ;
            }
            volume += assertPrintable(mesh, `layer ${layer}`).signedVolume;
        }
        baseZ = topZ;
    }
    return volume;
}

test('a smoothed relief STL is one closed solid without internal layer caps (#111)', async () => {
    const fixture = nestedRectangles();
    const interfaces = [0.2, 0.68, 1.04];
    for (const strength of strengths) {
        const { root, layers } = await reliefRoot(fixture, strength);
        const stl = await readStl(await exportObjectToStlBlob(root));
        const report = assertPrintable(stl, `${strength} STL`);
        assert.ok(Math.abs(report.bounds!.maxZ - 1.28) < 1e-6, `${strength}: 1.28 mm tall`);
        // Placed like the preview: same corner, not flipped or shifted.
        const footprint = inspectMeshIntegrity(layers[0]).bounds!;
        assert.ok(Math.abs(report.bounds!.minX - footprint.minX) < 0.05, `${strength}: x`);
        assert.ok(Math.abs(report.bounds!.minY - footprint.minY) < 0.05, `${strength}: y`);
        assert.equal(report.bounds!.minZ, 0);
        // Exactly the union of the layers over the solid's tessellation.
        const union = await tessellatedLayerVolume(fixture, strength);
        assert.ok(Math.abs(report.signedVolume - union) < 1e-6, `${strength}: union`);
        // Close to the preview, whose layers cap rectangles corner to corner and so cut smoothed
        // corners with longer chords: up to 6% of this small model at Medium.
        const preview = layerVolume(layers);
        assert.ok(
            Math.abs(report.signedVolume - preview) < preview * 0.08,
            `${strength}: ${report.signedVolume} vs ${preview}`
        );
        for (const z of interfaces) {
            const caps = horizontalArea(stl, z);
            // Only the exposed ring of the lower layer faces up; nothing faces down inside.
            assert.ok(caps.down < 1e-9, `${strength} ${z}: inner cap facing down`);
            assert.ok(caps.up > 0.1, `${strength} ${z}: exposed step`);
            // The old STL wrote both caps over the upper layer's whole footprint.
            const old = layers.reduce(
                (sum, layer) => {
                    const area = horizontalArea(layer, z);
                    return { up: sum.up + area.up, down: sum.down + area.down };
                },
                { up: 0, down: 0 }
            );
            assert.ok(old.down > 0.1 && old.up > caps.up, `${strength} ${z}: fixture shows #111`);
        }
    }
});

test('seeded smoothed reliefs export manifold STL solids at every strength', async () => {
    for (let seed = 1; seed <= 12; seed++) {
        const fixture = seededRelief(seed);
        const strength = strengths[seed % strengths.length];
        const pixelSize = seed % 2 ? 0.1 : 0.4;
        const { root } = await reliefRoot(fixture, strength, pixelSize);
        const stl = await readStl(await exportObjectToStlBlob(root));
        const report = assertPrintable(stl, `seed ${seed} ${strength}`);
        const union = await tessellatedLayerVolume(fixture, strength, pixelSize);
        assert.ok(Math.abs(report.signedVolume - union) < 1e-6, `seed ${seed}: union`);
    }
});

test('STL export keeps writing layers that are not one smoothed relief stack', async () => {
    const fixture = nestedRectangles();
    const { root, layers } = await reliefRoot(fixture, 'medium');
    // A mask that is not nested in the layer below: not a relief stack.
    const top = root.children[3] as THREE.Mesh;
    const source = top.geometry.userData.kromacutExportGeometry;
    source.activePixels = Uint8Array.from(source.activePixels, (value: number, i: number) =>
        i === 0 ? 1 : value
    );
    const stl = await readStl(await exportObjectToStlBlob(root));
    const triangles = layers.reduce((sum, layer) => sum + layer.indices.length / 3, 0);
    assert.equal(stl.indices.length / 3, triangles);
    // Layers placed differently are not one stack either.
    const moved = await reliefRoot(fixture, 'medium');
    moved.root.children[1].position.x = 1;
    const shifted = await readStl(await exportObjectToStlBlob(moved.root));
    assert.equal(shifted.indices.length / 3, triangles);
    // One layer is already a closed slab without inner caps: it is written as built.
    const single = await reliefRoot({ ...fixture, thicknesses: [0.2] }, 'medium');
    const slab = await readStl(await exportObjectToStlBlob(single.root));
    assert.equal(slab.indices.length / 3, single.layers[0].indices.length / 3);
});

test('a moved smoothed relief keeps its place in the STL', async () => {
    const fixture = nestedRectangles();
    const { root } = await reliefRoot(fixture, 'medium');
    const before = inspectMeshIntegrity(await readStl(await exportObjectToStlBlob(root))).bounds!;
    root.position.set(5, -2, 1);
    const after = assertPrintable(
        await readStl(await exportObjectToStlBlob(root)),
        'moved'
    ).bounds!;
    assert.ok(Math.abs(after.minX - before.minX - 5) < 1e-5);
    assert.ok(Math.abs(after.minY - before.minY + 2) < 1e-5);
    assert.ok(Math.abs(after.minZ - before.minZ - 1) < 1e-5);
});

test('diagonal pixel contacts keep their full-pixel bridges, as the layers had', async () => {
    // A checkerboard over a solid base: every top pixel touches the next only at a corner.
    const width = 16;
    const height = 12;
    const counts = Uint16Array.from({ length: width * height }, (_, i) =>
        ((i % width) + Math.floor(i / width)) % 2 ? 2 : 1
    );
    for (const strength of strengths) {
        const { root, layers } = await reliefRoot(
            { width, height, counts, thicknesses: [0.2, 0.2] },
            strength,
            0.4
        );
        const report = assertPrintable(
            await readStl(await exportObjectToStlBlob(root)),
            `checkerboard ${strength}`
        );
        const preview = layerVolume(layers);
        assert.ok(
            Math.abs(report.signedVolume - preview) < preview * 0.08,
            `${strength}: ${report.signedVolume} vs ${preview}`
        );
    }
});

test('relief level counts accept nested masks only, and corner contacts are bridged', async () => {
    assert.deepEqual(
        reliefLevelCounts(
            [
                [1, 1, 0],
                [0, 1, 0],
            ],
            3
        ),
        Uint16Array.from([1, 2, 0])
    );
    assert.equal(
        reliefLevelCounts(
            [
                [1, 0, 0],
                [0, 1, 0],
            ],
            3
        ),
        null
    );
    // Diagonal pixels standing above both others: the solid would touch itself at the corner,
    // so the higher of the lower pair is raised to the lower diagonal, as the unsmoothed STL does.
    for (const [contact, bridged] of [
        [
            [3, 1, 0, 2],
            [3, 2, 0, 2],
        ],
        [
            [2, 1, 1, 2],
            [2, 2, 1, 2],
        ],
        [
            [3, 0, 0, 1],
            [3, 1, 0, 1],
        ],
        [
            [0, 2, 3, 0],
            [2, 2, 3, 0],
        ],
    ]) {
        const counts = Uint16Array.from(contact);
        assert.equal(repairReliefCornerContacts(counts, 2, 2), true);
        assert.deepEqual([...counts], bridged);
        assert.equal(repairReliefCornerContacts(counts, 2, 2), false);
    }
    const flat = Uint16Array.from([2, 1, 2, 0]);
    assert.equal(repairReliefCornerContacts(flat, 2, 2), false);
    for (const strength of strengths) {
        const levels = [0, 0.2, 0.4, 0.6];
        const solid = await buildSmoothReliefSolid(
            Uint16Array.from([3, 1, 0, 2]),
            levels,
            2,
            2,
            0.1,
            strength,
            noYield
        );
        const report = assertPrintable(solid, `saddle ${strength}`);
        // The solid is the union of the bridged layers over the same tessellation.
        const repaired = Uint16Array.from([3, 2, 0, 2]);
        const meshMask = await createFlatPaintMesher(repaired, 2, 2, 0.1, strength, noYield);
        let union = 0;
        for (let layer = 0; layer < 3; layer++) {
            const mesh = await meshMask(
                Uint8Array.from(repaired, (count) => (count > layer ? 1 : 0)),
                noYield
            );
            for (let i = 2; i < mesh.positions.length; i += 3) {
                mesh.positions[i] = mesh.positions[i] ? levels[layer + 1] : levels[layer];
            }
            union += assertPrintable(mesh, `saddle layer ${layer}`).signedVolume;
        }
        assert.ok(Math.abs(report.signedVolume - union) < 1e-9, `${strength}: union`);
    }
});

test('corner repair leaves no diagonal-only contact, however far a bridge spreads', () => {
    const contacts = (counts: Uint16Array, width: number, height: number) => {
        let found = 0;
        for (let y = 1; y < height; y++) {
            for (let x = 1; x < width; x++) {
                const nw = counts[(y - 1) * width + x - 1];
                const ne = counts[(y - 1) * width + x];
                const sw = counts[y * width + x - 1];
                const se = counts[y * width + x];
                if (Math.min(nw, se) > Math.max(ne, sw)) found++;
                if (Math.min(ne, sw) > Math.max(nw, se)) found++;
            }
        }
        return found;
    };
    let state = 111;
    const next = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32;
    const size = 256;
    const patterns = [
        // A checkerboard: every corner is a contact, and each bridge makes the next.
        Uint16Array.from(
            { length: size * size },
            (_, i) => 1 + (((i % size) + ((i / size) | 0)) % 2)
        ),
        Uint16Array.from({ length: size * size }, () => Math.floor(next() * 5)),
    ];
    for (const counts of patterns) {
        const before = Uint16Array.from(counts);
        assert.ok(contacts(counts, size, size) > 0);
        repairReliefCornerContacts(counts, size, size);
        assert.equal(contacts(counts, size, size), 0);
        // Only raised, never lowered.
        assert.ok(counts.every((count, i) => count >= before[i]));
    }
});
