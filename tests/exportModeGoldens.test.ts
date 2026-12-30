import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import test, { after } from 'node:test';
import * as THREE from 'three';
import { createFlatPaintMesher, createFlatPaintSolidMesher } from '../src/lib/flatPaintMeshing.ts';
import {
    buildFlatPaintLayout,
    heightMapToFlatPaintLayerCounts,
    layoutFilamentColumns,
    orientFlatPaintLayerCounts,
    type FlatPaintLayout,
} from '../src/lib/flatPaint.ts';
import { generateSmoothMesh, type MeshData } from '../src/lib/meshing.ts';
import type { RegionStack, RegionStackPlan, SmoothMeshingStrength } from '../src/types/index.ts';
import { multiHeadFixture } from './helpers/multiHeadFixture.ts';
import {
    exportObjectTo3MFBlob,
    KROMACUT_BUILD_EXPORT_MESHES,
    type Export3MFOptions,
} from '../src/lib/export3mf.ts';
import { exportObjectToStlBlob } from '../src/lib/exportStl.ts';
import { buildRegionStackLayout, regionStackLabels } from '../src/lib/regionStacks.ts';
import {
    getMultiHeadRoutingPlan,
    multiHeadBuildSnapshot,
    multiHeadExportOptions,
} from '../src/lib/multiHeadBuild.ts';
import { generateMultiHeadMeshes } from '../src/lib/multiHeadGeometry.ts';
import {
    createBufferGeometryFromMeshData,
    load3mfZip,
    tagPartExportUserData,
} from './helpers/archive3mf.ts';
import { NO_YIELD_OPTIONS as noYield } from './helpers/meshAssertions.ts';
import type { RgbaImage } from '../src/lib/png.ts';

/**
 * Every export mode's files, pinned to what the exporter wrote before it
 * streamed the model XML into the package (JSZip, whole XML in memory). The
 * ZIP bytes may change; the files inside it must not. Open in Slicer and the
 * desktop save hand on the same Blob as a download. Regenerate with
 * KROMACUT_UPDATE_EXPORT_GOLDENS=1 only for an intended geometry change.
 */
const GOLDENS_PATH = new URL('./assets/export-mode-goldens.json', import.meta.url);
const UPDATE = process.env.KROMACUT_UPDATE_EXPORT_GOLDENS === '1';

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

function meshFrom(positions: Float32Array, indices: MeshData['indices'], hex: string) {
    return new THREE.Mesh(
        createBufferGeometryFromMeshData({ positions, indices }, true),
        new THREE.MeshStandardMaterial({ color: hex })
    );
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
        root.add(tagPartExportUserData(meshFrom(positions, mesh.indices, part.previewHex), part));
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
            meshes.push(
                tagPartExportUserData(
                    meshFrom(data.positions, data.indices, filament.filamentHex),
                    filament,
                    { preserveVertexIndices: true }
                )
            );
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
        regionStackLabels({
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
    const layout = buildRegionStackLayout({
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
            ...multiHeadExportOptions(plan),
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
    const zip = await load3mfZip(blob, { checkCRC32: true });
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

/** Options a case adds to its export, such as a source image. */
type ExtraOptions = Pick<Export3MFOptions, 'sourceImage'>;

const cases: Array<[string, (extra?: ExtraOptions) => Promise<Golden>]> = [
    [
        'STL (Standard, medium)',
        async () => {
            const bytes = new Uint8Array(
                await (await exportObjectToStlBlob(await standardRoot('medium'))).arrayBuffer()
            );
            return {
                order: ['model.stl'],
                files: { 'model.stl': { bytes: bytes.length, sha256: sha256(bytes) } },
            };
        },
    ],
    ...(['none', 'aggressive'] as const).map(
        (strength): [string, (extra?: ExtraOptions) => Promise<Golden>] => [
            `3MF Standard (${strength})`,
            async (extra) =>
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
                        ...extra,
                    })
                ),
        ]
    ),
    ...(['relief', 'face-down'] as const).map(
        (orientation): [string, (extra?: ExtraOptions) => Promise<Golden>] => [
            `3MF Per-region stacks (${orientation})`,
            async (extra) => {
                const { root, options } = await regionStackRoot(orientation);
                return describe3mf(await exportObjectTo3MFBlob(root, { ...options, ...extra }));
            },
        ]
    ),
    [
        '3MF Flat Paint (face-down)',
        async (extra) => {
            const { root, options } = await flatPaintRoot();
            return describe3mf(await exportObjectTo3MFBlob(root, { ...options, ...extra }));
        },
    ],
    [
        '3MF Standard (model XML over several chunks)',
        async (extra) => {
            const golden = await describe3mf(await exportObjectTo3MFBlob(stripRoot(), extra));
            assert.ok(golden.files['3D/3dmodel.model'].bytes! > 8 * 1024 * 1024);
            return golden;
        },
    ],
    [
        '3MF multi-head',
        async (extra) => {
            const { root, options } = await multiHeadRoot();
            return describe3mf(await exportObjectTo3MFBlob(root, { ...options, ...extra }));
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

/** A 2D build image: color bands with a transparent cut-out corner. */
function buildImage(): RgbaImage {
    const width = WIDTH * 3;
    const height = HEIGHT * 3;
    const data = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const p = (y * width + x) * 4;
            const hex = COLORS[Math.floor((x * COLORS.length) / width)];
            data[p] = parseInt(hex.slice(1, 3), 16);
            data[p + 1] = parseInt(hex.slice(3, 5), 16);
            data[p + 2] = parseInt(hex.slice(5, 7), 16);
            data[p + 3] = x < 6 && y < 6 ? 0 : 255;
        }
    }
    return { width, height, data };
}

const IMAGE_FILES = [
    'Metadata/thumbnail.png',
    'Metadata/plate_1.png',
    'Metadata/plate_1_small.png',
    'Metadata/kromacut-source.png',
];

for (const [name, run] of cases) {
    // Images do not depend on chunking, and the strip case is slow to rebuild.
    if (name.startsWith('STL') || name.includes('several chunks')) continue;
    test(`${name} export with its 2D image adds only the images`, async () => {
        if (UPDATE) return;
        const golden = goldens[name];
        assert.ok(golden, `missing golden for ${name}`);
        const actual = await run({ sourceImage: buildImage() });

        assert.deepEqual(
            actual.order.filter((file) => !IMAGE_FILES.includes(file)),
            golden.order,
            'every other file keeps its place'
        );
        for (const file of IMAGE_FILES) assert.ok(actual.files[file]?.bytes, `missing ${file}`);
        // Only the thumbnail references differ; the model and settings are unchanged.
        const referencesThumbnails = new Set(['_rels/.rels', 'Metadata/model_settings.config']);
        for (const [file, digest] of Object.entries(golden.files)) {
            if (referencesThumbnails.has(file)) continue;
            assert.deepEqual(actual.files[file], digest, file);
        }
        for (const file of referencesThumbnails) {
            assert.notDeepEqual(actual.files[file], golden.files[file], `${file} links thumbnails`);
        }
    });
}

if (UPDATE) {
    after(() => {
        writeFileSync(GOLDENS_PATH, `${JSON.stringify(goldens, null, 4)}\n`);
    });
}
