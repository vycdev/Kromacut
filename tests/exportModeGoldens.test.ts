import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import test, { after } from 'node:test';
import JSZip from 'jszip';
import * as THREE from 'three';
import { createFlatPaintMesher, createFlatPaintSolidMesher } from '../src/lib/flatPaintMeshing.ts';
import {
    buildFlatPaintLayout,
    heightMapToFlatPaintLayerCounts,
    layoutFilamentColumns,
    orientFlatPaintLayerCounts,
    type FlatPaintLayout,
} from '../src/lib/flatPaint.ts';
import { generateSmoothMesh } from '../src/lib/meshing.ts';
import type { RegionStack, RegionStackPlan, SmoothMeshingStrength } from '../src/types/index.ts';
import { multiHeadFixture } from './helpers/multiHeadFixture.ts';
import { withViteTestServer } from './helpers/viteModule.ts';

/**
 * Every export mode's files, pinned to what the exporter wrote before it
 * streamed the model XML into the package (JSZip, whole XML in memory). The
 * ZIP bytes may change; the files inside it must not. Open in Slicer and the
 * desktop save hand on the same Blob as a download. Regenerate with
 * KROMACUT_UPDATE_EXPORT_GOLDENS=1 only for an intended geometry change.
 */
const GOLDENS_PATH = new URL('./assets/export-mode-goldens.json', import.meta.url);
const UPDATE = process.env.KROMACUT_UPDATE_EXPORT_GOLDENS === '1';

const modules = await withViteTestServer(async (server) => ({
    export3mf: (await server.ssrLoadModule(
        '/src/lib/export3mf.ts'
    )) as typeof import('../src/lib/export3mf.ts'),
    exportStl: (await server.ssrLoadModule(
        '/src/lib/exportStl.ts'
    )) as typeof import('../src/lib/exportStl.ts'),
    regionStacks: (await server.ssrLoadModule(
        '/src/lib/regionStacks.ts'
    )) as typeof import('../src/lib/regionStacks.ts'),
    multiHeadBuild: (await server.ssrLoadModule(
        '/src/lib/multiHeadBuild.ts'
    )) as typeof import('../src/lib/multiHeadBuild.ts'),
    multiHeadGeometry: (await server.ssrLoadModule(
        '/src/lib/multiHeadGeometry.ts'
    )) as typeof import('../src/lib/multiHeadGeometry.ts'),
}));
const { exportObjectTo3MFBlob, KROMACUT_BUILD_EXPORT_MESHES } = modules.export3mf;

const noYield = { yieldIntervalMs: Infinity, onYield: async () => undefined };
const PIXEL = 0.4;
const LAYER = 0.08;
const FIRST_LAYER = 0.16;
const WIDTH = 18;
const HEIGHT = 13;
const COLORS = ['#F4F4F4', '#C02020', '#2040C0', '#E0C020', '#202020'];
const FILAMENTS = ['#FFFFFF', '#111111', '#00A0E0', '#E0007A', '#FFE000'];

function random(seed: number) {
    return () => {
        seed = (seed + 0x6d2b79f5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** Blobby regions of five colors with a transparent corner. */
function fixtureLabels() {
    const next = random(228);
    const seeds = Array.from({ length: 9 }, () => ({
        x: next() * WIDTH,
        y: next() * HEIGHT,
        label: Math.floor(next() * COLORS.length),
    }));
    const labels = new Int8Array(WIDTH * HEIGHT);
    for (let y = 0; y < HEIGHT; y++) {
        for (let x = 0; x < WIDTH; x++) {
            if (x + y < 3) {
                labels[y * WIDTH + x] = -1;
                continue;
            }
            const nearest = seeds.reduce((best, seed) =>
                Math.hypot(seed.x - x, seed.y - y) < Math.hypot(best.x - x, best.y - y)
                    ? seed
                    : best
            );
            labels[y * WIDTH + x] = nearest.label;
        }
    }
    return labels;
}

function fixtureImage(labels: Int8Array) {
    const data = new Uint8ClampedArray(labels.length * 4);
    labels.forEach((label, i) => {
        if (label < 0) return;
        const hex = parseInt(COLORS[label].slice(1), 16);
        data.set([hex >> 16, (hex >> 8) & 255, hex & 255, 255], i * 4);
    });
    return data;
}

function meshFrom(positions: Float32Array, indices: number[], hex: string) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setIndex(indices);
    geometry.userData.kromacutExportGeometry = { positions, indices };
    return new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: hex }));
}

/** Standard mode: each color layer covers its pixels and every later color's. */
async function standardRoot(strength: SmoothMeshingStrength) {
    const labels = fixtureLabels();
    const root = new THREE.Group();
    let baseZ = 0;
    for (let layer = 0; layer < COLORS.length; layer++) {
        const thickness = layer === 0 ? FIRST_LAYER : 2 * LAYER;
        const active = new Uint8Array(labels.length);
        for (let y = 0; y < HEIGHT; y++) {
            for (let x = 0; x < WIDTH; x++) {
                if (labels[y * WIDTH + x] >= layer) active[(HEIGHT - 1 - y) * WIDTH + x] = 1;
            }
        }
        const mesh = await generateSmoothMesh(active, WIDTH, HEIGHT, thickness, baseZ, PIXEL, 1, {
            ...noYield,
            strength,
        });
        const part = meshFrom(mesh.positions, mesh.indices, COLORS[layer]);
        if (strength !== 'none') {
            // As ThreeDView tags smoothed relief layers, so the STL is one solid (#111).
            Object.assign(part.geometry.userData.kromacutExportGeometry, {
                activePixels: active,
                width: WIDTH,
                height: HEIGHT,
                pixelSize: PIXEL,
                topZ: baseZ + thickness,
                baseZ,
                compactHeightfield: false,
                smoothReliefStrength: strength,
            });
        }
        root.add(part);
        baseZ += thickness;
    }
    return root;
}

/**
 * A slab layout as ThreeDView builds it: one preview part per class, and the
 * export builder that meshes each filament as one stepped solid.
 */
async function slabRoot(
    layout: FlatPaintLayout,
    labelGrid: Uint16Array,
    strength: SmoothMeshingStrength
) {
    const root = new THREE.Group();
    root.position.set(-3, 2, 0);
    const meshMask = await createFlatPaintMesher(
        labelGrid,
        WIDTH,
        HEIGHT,
        PIXEL,
        strength,
        noYield
    );
    for (const part of layout.parts) {
        if (part.activeCount === 0) continue;
        const mesh = await meshMask(part.mask, noYield);
        let minZ = Infinity;
        let maxZ = -Infinity;
        for (let i = 2; i < mesh.positions.length; i += 3) {
            minZ = Math.min(minZ, mesh.positions[i]);
            maxZ = Math.max(maxZ, mesh.positions[i]);
        }
        const positions = Float32Array.from(mesh.positions, (value, i) =>
            i % 3 === 2
                ? part.baseZ + ((value - minZ) / (maxZ - minZ || 1)) * (part.topZ - part.baseZ)
                : value
        );
        const preview = meshFrom(positions, mesh.indices, part.previewHex);
        preview.userData.kromacutExportGroup = part.exportGroup;
        preview.userData.kromacutFilamentHex = part.filamentHex;
        preview.userData.kromacutMaterialKey = part.exportGroup;
        preview.userData.kromacutPartName = part.partName;
        root.add(preview);
    }
    root.userData[KROMACUT_BUILD_EXPORT_MESHES] = async (
        onProgress?: (fraction: number) => void
    ) => {
        const meshSolid = await createFlatPaintSolidMesher(
            labelGrid,
            WIDTH,
            HEIGHT,
            PIXEL,
            strength,
            noYield
        );
        const columns = layoutFilamentColumns(layout.parts, WIDTH * HEIGHT);
        const meshes: THREE.Mesh[] = [];
        for (const [index, filament] of columns.filaments.entries()) {
            const data = await meshSolid(
                { levels: columns.heights, profiles: columns.profiles, runs: filament.runs },
                {
                    ...noYield,
                    onProgress: (progress) =>
                        onProgress?.((index + progress.progress) / columns.filaments.length),
                }
            );
            const mesh = meshFrom(data.positions, data.indices, filament.filamentHex);
            mesh.userData.kromacutExportGroup = filament.exportGroup;
            mesh.userData.kromacutFilamentHex = filament.filamentHex;
            mesh.userData.kromacutMaterialKey = filament.exportGroup;
            mesh.userData.kromacutPartName = filament.partName;
            mesh.userData.kromacutPreserveVertexIndices = true;
            meshes.push(mesh);
        }
        return meshes;
    };
    return root;
}

function regionPlan(): Pick<RegionStackPlan, 'stacks' | 'layerHeight' | 'firstLayerHeight'> {
    const next = random(7);
    const stacks: RegionStack[] = COLORS.map((targetHex) => {
        const runs = [{ filamentId: 'f0', filamentColor: FILAMENTS[0], layerCount: 2 }];
        for (let run = 0; run < 1 + Math.floor(next() * 3); run++) {
            const filament = 1 + ((run + Math.floor(next() * 4)) % (FILAMENTS.length - 1));
            runs.push({
                filamentId: `f${filament}`,
                filamentColor: FILAMENTS[filament],
                layerCount: 1 + Math.floor(next() * 4),
            });
        }
        return {
            targetHex,
            usageWeight: 1,
            runs,
            layerCount: runs.reduce((sum, run) => sum + run.layerCount, 0),
            predictedHex: targetHex,
            deltaE: 0,
            shared: false,
        };
    });
    return { layerHeight: LAYER, firstLayerHeight: FIRST_LAYER, stacks };
}

async function regionStackRoot(orientation: 'relief' | 'face-down') {
    const plan = regionPlan();
    const labelGrid = orientFlatPaintLayerCounts(
        modules.regionStacks.regionStackLabels({
            plan,
            data: fixtureImage(fixtureLabels()),
            imageWidth: WIDTH,
            minX: 0,
            minY: 0,
            width: WIDTH,
            height: HEIGHT,
        }),
        WIDTH,
        HEIGHT,
        orientation === 'face-down' ? 'face-down' : 'face-up'
    );
    const layout = modules.regionStacks.buildRegionStackLayout({
        plan,
        labels: labelGrid,
        orientation,
        carrierThickness: FIRST_LAYER,
    });
    return {
        root: await slabRoot(layout, labelGrid, 'aggressive'),
        options: { layerHeight: LAYER, firstLayerHeight: FIRST_LAYER },
    };
}

async function flatPaintRoot() {
    const labels = fixtureLabels();
    const cumulative = COLORS.map((_, i) => FIRST_LAYER + i * 0.24);
    const heights = Float32Array.from(labels, (label) => (label < 0 ? 0 : cumulative[label]));
    const counts = heightMapToFlatPaintLayerCounts(heights, cumulative, LAYER);
    const labelGrid = orientFlatPaintLayerCounts(counts, WIDTH, HEIGHT, 'face-down');
    const layout = buildFlatPaintLayout({
        layerCounts: labelGrid,
        width: WIDTH,
        height: HEIGHT,
        layerCount: COLORS.length,
        layerHeight: LAYER,
        carrierThickness: FIRST_LAYER,
        orientation: 'face-down',
        firstLayerThickness: FIRST_LAYER,
        layerVirtualHexes: COLORS,
        layerFilamentHexes: FILAMENTS,
    });
    return {
        root: await slabRoot(layout, labelGrid, 'medium'),
        options: { layerHeight: LAYER, firstLayerHeight: FIRST_LAYER },
    };
}

async function multiHeadRoot() {
    const { generateMultiHeadMeshes, getMultiHeadRoutingPlan, multiHeadBuildSnapshot } = {
        ...modules.multiHeadBuild,
        ...modules.multiHeadGeometry,
    };
    const { state, result, colors, layers } = multiHeadFixture();
    const built = multiHeadBuildSnapshot(state, result);
    const plan = getMultiHeadRoutingPlan(built)!;
    const rows = ['0101', '1010', '01.1', '10.0'];
    const data = new Uint8ClampedArray(16 * 4);
    [...rows.join('')].forEach((value, i) => {
        if (value === '.') return;
        const hex = parseInt(colors[Number(value)].slice(1), 16);
        data.set([hex >> 16, (hex >> 8) & 255, hex & 255, 255], i * 4);
    });
    const pixelHeights = Float32Array.from([...rows.join('')], (value, i) =>
        value === '.'
            ? 0
            : layers[i % 5 === 0 ? 2 : 7].startZ + layers[i % 5 === 0 ? 2 : 7].thickness
    );
    const root = new THREE.Group();
    for await (const part of generateMultiHeadMeshes({
        plan,
        data,
        imageWidth: 4,
        minX: 0,
        minY: 0,
        width: 4,
        height: 4,
        pixelHeights,
        pixelSize: PIXEL,
        heightScale: 1,
        strength: 'medium',
        yieldIntervalMs: Infinity,
        onYield: async () => {},
    }))
        root.add(part.mesh);
    return {
        root,
        options: {
            ...modules.multiHeadBuild.multiHeadExportOptions(plan),
            layerHeight: built.layerHeight,
            firstLayerHeight: built.slicerFirstLayerHeight,
            smoothMeshingStrength: 'medium' as const,
            layerFilamentColors: built.autoPaintFilamentSwatches?.map((swatch) => swatch.hex),
        },
    };
}

type Golden = {
    /** Entries in archive order. */
    order: string[];
    files: Record<string, { dir?: true; bytes?: number; sha256?: string; counts?: string }>;
};

function sha256(bytes: Uint8Array) {
    return createHash('sha256').update(bytes).digest('hex');
}

/** Each file's digest, with the random object UUIDs and the export date blanked out. */
async function describe3mf(blob: Blob): Promise<Golden> {
    const zip = await JSZip.loadAsync(await blob.arrayBuffer(), { checkCRC32: true });
    const files: Golden['files'] = {};
    for (const [name, entry] of Object.entries(zip.files)) {
        if (entry.dir) {
            files[name] = { dir: true };
            continue;
        }
        const text = (await entry.async('string'))
            .replace(/p:UUID="[^"]*"/g, 'p:UUID=""')
            .replace(/key="CreationDate" value="[^"]*"/g, 'key="CreationDate" value=""');
        const bytes = new TextEncoder().encode(text);
        files[name] = { bytes: bytes.length, sha256: sha256(bytes) };
        if (name === '3D/3dmodel.model') {
            files[name].counts = [
                `objects ${text.match(/<object /g)?.length ?? 0}`,
                `vertices ${text.match(/<vertex /g)?.length ?? 0}`,
                `triangles ${text.match(/<triangle /g)?.length ?? 0}`,
            ].join(', ');
        }
    }
    return { order: Object.keys(zip.files), files };
}

/** A strip of quads whose model XML spans several 8 MB chunks. */
function stripRoot() {
    const quads = 120_000;
    const positions = new Float32Array((quads + 1) * 2 * 3);
    for (let i = 0; i <= quads; i++) positions.set([i * 0.01, 0, 0, i * 0.01, 1, 0], i * 6);
    const indices: number[] = [];
    for (let i = 0; i < quads; i++) {
        const a = i * 2;
        indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
    const root = new THREE.Group();
    root.add(meshFrom(positions, indices, COLORS[1]));
    return root;
}

const goldens: Record<string, Golden> = UPDATE
    ? {}
    : JSON.parse(readFileSync(GOLDENS_PATH, 'utf8'));

const cases: Array<[string, () => Promise<Golden>]> = [
    [
        'STL (Standard, medium)',
        async () => {
            const bytes = new Uint8Array(
                await (
                    await modules.exportStl.exportObjectToStlBlob(await standardRoot('medium'))
                ).arrayBuffer()
            );
            return {
                order: ['model.stl'],
                files: { 'model.stl': { bytes: bytes.length, sha256: sha256(bytes) } },
            };
        },
    ],
    ...(['none', 'aggressive'] as const).map((strength): [string, () => Promise<Golden>] => [
        `3MF Standard (${strength})`,
        async () =>
            describe3mf(
                await exportObjectTo3MFBlob(await standardRoot(strength), {
                    layerHeight: LAYER,
                    firstLayerHeight: FIRST_LAYER,
                    smoothMeshingStrength: strength,
                    layerFilamentColors: FILAMENTS,
                    metadataFiles: [
                        {
                            name: 'kromacut-note.json',
                            content: '{"a":1}',
                            contentType: 'application/json',
                        },
                    ],
                })
            ),
    ]),
    ...(['relief', 'face-down'] as const).map((orientation): [string, () => Promise<Golden>] => [
        `3MF Per-region stacks (${orientation})`,
        async () => {
            const { root, options } = await regionStackRoot(orientation);
            return describe3mf(await exportObjectTo3MFBlob(root, options));
        },
    ]),
    [
        '3MF Flat Paint (face-down)',
        async () => {
            const { root, options } = await flatPaintRoot();
            return describe3mf(await exportObjectTo3MFBlob(root, options));
        },
    ],
    [
        '3MF Standard (model XML over several chunks)',
        async () => {
            const golden = await describe3mf(await exportObjectTo3MFBlob(stripRoot()));
            assert.ok(golden.files['3D/3dmodel.model'].bytes! > 8 * 1024 * 1024);
            return golden;
        },
    ],
    [
        '3MF multi-head',
        async () => {
            const { root, options } = await multiHeadRoot();
            return describe3mf(await exportObjectTo3MFBlob(root, options));
        },
    ],
];

for (const [name, run] of cases) {
    test(`${name} export matches the pre-streaming files`, async () => {
        const actual = await run();
        if (UPDATE) {
            goldens[name] = actual;
            return;
        }
        assert.ok(goldens[name], `missing golden for ${name}`);
        assert.deepEqual(actual, goldens[name]);
    });
}

if (UPDATE) {
    after(() => {
        writeFileSync(GOLDENS_PATH, `${JSON.stringify(goldens, null, 4)}\n`);
    });
}
