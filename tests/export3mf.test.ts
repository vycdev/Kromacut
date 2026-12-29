import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test, { type TestContext } from 'node:test';
import * as THREE from 'three';
import { exportObjectToStlBlob } from '../src/lib/exportStl.ts';
import { exportBuildProgress } from '../src/lib/progress.ts';
import { generateGreedyMesh, generateSmoothMesh, type MeshData } from '../src/lib/meshing.ts';
import {
    largeIssueFixturePath,
    logoFixturePath,
    maskFromJpegLuminance,
    maskFromPngAlpha,
    readPngFixture,
    testAssetsRoot,
    type PngImage,
    type RasterMask,
} from './imageFixtures.ts';
import {
    assertExportLayerHasOutwardNormals,
    assertExportLayerIsManifold as assertStlLayerIsManifold,
    EXPORT_MESHERS as exportTopologyMeshers,
    hasFractionalXY,
    maskFromRows,
    NO_YIELD_OPTIONS,
    type MeshGenerator,
} from './helpers/meshAssertions.ts';
import {
    assertRawExportObjectIsManifold,
    collectVisibleMeshTriangleCounts,
    createMeshDataLayer,
    export3mfArchive as exportArchiveXml,
    load3mfZip,
    parseAssemblyComponentIds,
    parseBaseMaterialColors,
    parseBinaryStlLayers,
    parseBuildItemObjectIds,
    parseMeshObjects,
    parseModelSettingsPartExtruders,
    parseModelSettingsPartIds,
    parseResourceObjects,
    parseSingleBinaryStlMesh,
    type ExportedArchiveXml,
    type ExportedMeshObject,
} from './helpers/archive3mf.ts';
import {
    type Export3MFOptions,
    exportObjectTo3MFBlob,
    KROMACUT_BUILD_EXPORT_MESHES,
    KROMACUT_LOAD_EXPORT_GEOMETRY,
} from '../src/lib/export3mf.ts';
import { createHeightProjector, getLuminance } from '../src/lib/colorHeight.ts';
import { quantizeHeightMap } from '../src/lib/heightDithering.ts';
import {
    autoPaintToSliceHeights,
    generateAutoLayers,
    hexToRgb,
    rgbToLab,
} from '../src/lib/autoPaint.ts';
import {
    applyPreviewRenderMode,
    createPreviewMaterialBaselines,
} from '../src/lib/previewRenderMode.ts';
import { slowTest } from './helpers/slowTest.ts';

interface FixtureLayerSpec {
    mask: RasterMask;
    thickness: number;
    color: number;
    filamentColor: string;
}

interface GeneratedLayerStack {
    root: THREE.Group;
    generatedLayerCount: number;
    filamentColors: string[];
}

interface FilamentProfileFixture {
    name: string;
    filaments: Array<{
        id: string;
        color: string;
        td: number;
    }>;
}

const filamentProfilesRoot = resolve(testAssetsRoot, 'filament-profiles');

function normalizeFixtureHex(value: string, label: string) {
    assert.match(value, /^#[0-9A-Fa-f]{6}$/, `${label} should be a hex color`);
    return value.toUpperCase();
}

function loadFilamentProfileFixture(
    fileName: string,
    expectedFilamentCount: number
): FilamentProfileFixture {
    const raw = JSON.parse(
        readFileSync(resolve(filamentProfilesRoot, fileName), 'utf8')
    ) as Partial<FilamentProfileFixture> & { version?: number };
    const name = raw.name;
    const filaments = raw.filaments;
    // .kapp fixtures are schema-v1 exports: uncalibrated tds are on the legacy
    // backlit scale and convert to hiding distances (×0.1) like live imports.
    const legacyTdScale = (raw.version ?? 1) < 2 ? 0.1 : 1;

    if (typeof name !== 'string') {
        assert.fail(`${fileName} should include a profile name`);
    }
    if (!Array.isArray(filaments)) {
        assert.fail(`${fileName} should include filaments`);
    }
    assert.equal(
        filaments.length,
        expectedFilamentCount,
        `${fileName} should contain the expected filament count`
    );

    return {
        name,
        filaments: filaments.map((filament, index) => {
            assert.equal(typeof filament.id, 'string', `${fileName} filament ${index} id`);
            assert.equal(typeof filament.td, 'number', `${fileName} filament ${index} TD`);
            assert.ok(filament.td > 0, `${fileName} filament ${index} TD should be positive`);

            return {
                id: filament.id,
                color: normalizeFixtureHex(filament.color, `${fileName} filament ${index}`),
                td: filament.td * legacyTdScale,
            };
        }),
    };
}

const bwProfile = loadFilamentProfileFixture('2_Colors.kapp', 2);
const gh27Profile = loadFilamentProfileFixture('4_Colors.kapp', 4);
const current8Profile = loadFilamentProfileFixture('8_Colors.kapp', 8);
const current8NonmanifoldProfile = loadFilamentProfileFixture('8_Colors_nonmanifold.kapp', 8);
const filamentProfileFixtures = [bwProfile, gh27Profile, current8Profile];

function profileColors(profile: FilamentProfileFixture) {
    return profile.filaments.map((filament) => filament.color);
}

function profileMaterialHexes(profile: FilamentProfileFixture) {
    return profileColors(profile).map((color) => color.slice(1));
}

function cycleProfileColors(profile: FilamentProfileFixture, count: number) {
    const colors = profileColors(profile);
    assert.ok(colors.length > 0, `${profile.name} should include at least one color`);

    return Array.from({ length: count }, (_, index) => colors[index % colors.length]);
}

function hexToMaterialColor(hex: string) {
    return Number.parseInt(hex.slice(1), 16);
}

function uniqueMaterialHexes(colors: string[]) {
    const seen = new Set<string>();
    const result: string[] = [];

    for (const color of colors) {
        const hex = normalizeFixtureHex(color, 'layer filament color').slice(1);

        if (!seen.has(hex)) {
            seen.add(hex);
            result.push(hex);
        }
    }

    return result;
}

function pickEvenly<T>(values: T[], count: number) {
    assert.ok(count > 0, 'count should be positive');
    if (count === 1) return [values[0]];

    return Array.from({ length: count }, (_, index) => {
        const sourceIndex = Math.round((index * (values.length - 1)) / (count - 1));
        return values[sourceIndex];
    });
}

function createSharedCubeGeometry() {
    const geometry = new THREE.BufferGeometry();

    geometry.setAttribute(
        'position',
        new THREE.Float32BufferAttribute(
            [-1, -1, -1, 1, -1, -1, 1, 1, -1, -1, 1, -1, -1, -1, 1, 1, -1, 1, 1, 1, 1, -1, 1, 1],
            3
        )
    );

    geometry.setIndex([
        0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3,
        0, 4, 3, 4, 7,
    ]);

    return geometry;
}

function createLayerMesh(geometry: THREE.BufferGeometry, color: number) {
    return new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color }));
}

function createCompactExportLayer(
    mesh: MeshData,
    mask: RasterMask,
    pixelSize: number,
    topZ: number,
    color: number,
    compactHeightfield = true
) {
    const layer = createMeshDataLayer(mesh, color);

    layer.geometry.userData.kromacutExportGeometry = {
        positions: mesh.positions,
        indices: mesh.indices,
        activePixels: mask.activePixels,
        width: mask.width,
        height: mask.height,
        pixelSize,
        topZ,
        compactHeightfield,
    };

    return layer;
}

function createRawExportLayer(mesh: MeshData, color: number) {
    const layer = createMeshDataLayer(mesh, color);
    layer.geometry.userData.kromacutExportGeometry = {
        positions: mesh.positions,
        indices: mesh.indices,
    };

    return layer;
}

function createLargeIndexedProgressGeometry() {
    return new THREE.PlaneGeometry(40, 40, 128, 128);
}

function assertMonotonicProgress(samples: number[], label: string) {
    assert.ok(samples.length > 2, `${label} should emit multiple progress samples`);

    for (let i = 0; i < samples.length; i++) {
        const sample = samples[i];
        assert.ok(Number.isFinite(sample), `${label} sample ${i} should be finite`);
        assert.ok(sample >= 0, `${label} sample ${i} should be >= 0, got ${sample}`);
        assert.ok(sample <= 1, `${label} sample ${i} should be <= 1, got ${sample}`);

        if (i > 0) {
            assert.ok(
                sample >= samples[i - 1],
                `${label} sample ${i} went backwards from ${samples[i - 1]} to ${sample}`
            );
        }
    }

    assert.equal(samples[samples.length - 1], 1, `${label} should finish at 100%`);
}

async function buildLayer(
    mask: RasterMask,
    thickness: number,
    zOffset: number,
    pixelSize: number,
    generate: MeshGenerator
) {
    return await generate(
        mask.activePixels,
        mask.width,
        mask.height,
        thickness,
        zOffset,
        pixelSize,
        1,
        NO_YIELD_OPTIONS
    );
}

async function buildSmoothLayer(
    mask: RasterMask,
    thickness: number,
    zOffset: number,
    pixelSize: number
) {
    return await buildLayer(mask, thickness, zOffset, pixelSize, generateSmoothMesh);
}

async function buildFixtureLayerStack(
    layerSpecs: FixtureLayerSpec[],
    pixelSize: number,
    generate: MeshGenerator
): Promise<GeneratedLayerStack> {
    const root = new THREE.Group();
    const filamentColors: string[] = [];
    let zOffset = 0;
    let generatedLayerCount = 0;

    for (const spec of layerSpecs) {
        const baseZ = zOffset;
        zOffset += spec.thickness;

        if (spec.thickness <= 0.0001 || spec.mask.activeCount === 0) {
            continue;
        }

        const mesh = await buildLayer(spec.mask, spec.thickness, baseZ, pixelSize, generate);
        root.add(createMeshDataLayer(mesh, spec.color));
        filamentColors.push(spec.filamentColor);
        generatedLayerCount++;
    }

    return { root, generatedLayerCount, filamentColors };
}

function rgbToFixtureHex(r: number, g: number, b: number) {
    return `#${[r, g, b]
        .map((value) => Math.round(value).toString(16).padStart(2, '0'))
        .join('')}`.toUpperCase();
}

function cropPngToOpaqueBounds(image: PngImage, maxSide: number): PngImage {
    let minX = image.width;
    let minY = image.height;
    let maxX = 0;
    let maxY = 0;

    for (let y = 0; y < image.height; y++) {
        for (let x = 0; x < image.width; x++) {
            if (image.rgba[(y * image.width + x) * 4 + 3] > 0) {
                minX = Math.min(minX, x);
                minY = Math.min(minY, y);
                maxX = Math.max(maxX, x);
                maxY = Math.max(maxY, y);
            }
        }
    }

    if (maxX < minX || maxY < minY) {
        minX = 0;
        minY = 0;
        maxX = image.width - 1;
        maxY = image.height - 1;
    }

    const cropWidth = maxX - minX + 1;
    const cropHeight = maxY - minY + 1;
    const sampleSize = Math.max(1, Math.ceil(Math.max(cropWidth, cropHeight) / maxSide));
    const width = Math.ceil(cropWidth / sampleSize);
    const height = Math.ceil(cropHeight / sampleSize);
    const rgba = new Uint8Array(width * height * 4);

    for (let y = 0; y < height; y++) {
        const sourceY = Math.min(maxY, minY + y * sampleSize);

        for (let x = 0; x < width; x++) {
            const sourceX = Math.min(maxX, minX + x * sampleSize);
            const sourceOffset = (sourceY * image.width + sourceX) * 4;
            const targetOffset = (y * width + x) * 4;

            rgba[targetOffset] = image.rgba[sourceOffset];
            rgba[targetOffset + 1] = image.rgba[sourceOffset + 1];
            rgba[targetOffset + 2] = image.rgba[sourceOffset + 2];
            rgba[targetOffset + 3] = image.rgba[sourceOffset + 3];
        }
    }

    return { width, height, rgba };
}

function imageSwatchesFromRgba(image: PngImage) {
    const counts = new Map<string, number>();

    for (let i = 0; i < image.rgba.length; i += 4) {
        if (image.rgba[i + 3] === 0) continue;

        const hex = rgbToFixtureHex(image.rgba[i], image.rgba[i + 1], image.rgba[i + 2]);
        counts.set(hex, (counts.get(hex) ?? 0) + 1);
    }

    return Array.from(counts.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([hex, count]) => ({ hex, count }));
}

function buildCumulativeHeights(
    colorSliceHeights: number[],
    colorOrder: number[],
    firstLayerHeight: number
) {
    const cumulativeHeights: number[] = [];
    let running = 0;

    colorOrder.forEach((swatchIndex, position) => {
        const height = colorSliceHeights[swatchIndex] || 0;
        const effectiveHeight = position === 0 ? Math.max(height, firstLayerHeight) : height;
        running += effectiveHeight;
        cumulativeHeights[position] = running;
    });

    return cumulativeHeights;
}

function buildEnhancedHeightMap(
    image: PngImage,
    swatches: Array<{ hex: string; a: number }>,
    cumulativeHeights: number[],
    layerHeight: number,
    firstLayerHeight: number
) {
    const { width, height, rgba } = image;
    const heights = new Float32Array(width * height);
    const entries = swatches.map(({ hex }, index) => ({
        lab: rgbToLab(hexToRgb(hex)),
        height: cumulativeHeights[index],
    }));
    let min = 1,
        max = 0;
    for (let i = 0; i < rgba.length; i += 4) {
        if (!rgba[i + 3]) continue;
        const lum = getLuminance(rgba[i], rgba[i + 1], rgba[i + 2]);
        min = Math.min(min, lum);
        max = Math.max(max, lum);
    }
    const maxModelH = cumulativeHeights.at(-1)!;
    const project = createHeightProjector(
        entries,
        min,
        max > min ? max - min : 0.001,
        cumulativeHeights[0],
        maxModelH
    );
    const cache = new Map<number, number>();
    for (let i = 0; i < rgba.length; i += 4) {
        if (!rgba[i + 3]) continue;
        const key = (rgba[i] << 16) | (rgba[i + 1] << 8) | rgba[i + 2];
        if (!cache.has(key)) cache.set(key, project(rgba[i], rgba[i + 1], rgba[i + 2]));
        heights[i / 4] = cache.get(key)!;
    }
    quantizeHeightMap(heights, width, height, {
        layerHeight,
        slicerFirstLayerHeight: firstLayerHeight,
        minModelH: firstLayerHeight,
        maxModelH,
        heightDithering: false,
        ditherLineWidth: 0.4,
        pixelSize: 0.1,
    });
    return heights;
}

async function buildAutoPaintLogoRegressionStack(
    profile: FilamentProfileFixture,
    maxSide: number,
    seed: number
) {
    const layerHeight = 0.08;
    const firstLayerHeight = 0.16;
    const pixelSize = 0.1;
    const image = cropPngToOpaqueBounds(readPngFixture(logoFixturePath), maxSide);
    const imageSwatches = imageSwatchesFromRgba(image);
    const autoPaintResult = generateAutoLayers(
        profile.filaments,
        imageSwatches,
        layerHeight,
        firstLayerHeight,
        undefined,
        true,
        true,
        {
            algorithm: 'balanced',
            seed,
        }
    );
    const sliceData = autoPaintToSliceHeights(autoPaintResult, layerHeight, firstLayerHeight);
    const cumulativeHeights = buildCumulativeHeights(
        sliceData.colorSliceHeights,
        sliceData.colorOrder,
        firstLayerHeight
    );
    const pixelHeightMap = buildEnhancedHeightMap(
        image,
        sliceData.virtualSwatches,
        cumulativeHeights,
        layerHeight,
        firstLayerHeight
    );
    const root = new THREE.Group();
    const filamentColors: string[] = [];
    let generatedLayerCount = 0;

    assert.ok(imageSwatches.length > 0, 'auto-paint regression image should contain swatches');
    assert.ok(sliceData.colorOrder.length > 0, 'auto-paint should generate layer slices');

    for (let layer = 0; layer < sliceData.colorOrder.length; layer++) {
        const swatchIndex = sliceData.colorOrder[layer];
        const thickness =
            layer === 0
                ? Math.max(sliceData.colorSliceHeights[swatchIndex] || 0, firstLayerHeight)
                : sliceData.colorSliceHeights[swatchIndex] || 0;

        if (thickness <= 0.0001) continue;

        const topZ = cumulativeHeights[layer];
        const baseZ = layer === 0 ? 0 : cumulativeHeights[layer - 1];
        const activePixels = new Uint8Array(image.width * image.height);
        let activeCount = 0;

        for (let y = 0; y < image.height; y++) {
            for (let x = 0; x < image.width; x++) {
                const mapIndex = y * image.width + x;

                if (pixelHeightMap[mapIndex] > 0 && pixelHeightMap[mapIndex] >= topZ - 0.001) {
                    activePixels[(image.height - 1 - y) * image.width + x] = 1;
                    activeCount++;
                }
            }
        }

        if (activeCount === 0) continue;

        const mask = {
            activePixels,
            width: image.width,
            height: image.height,
            activeCount,
        };
        const mesh = await buildSmoothLayer(mask, thickness, baseZ, pixelSize);
        const filamentColor = normalizeFixtureHex(
            sliceData.filamentSwatches[swatchIndex].hex,
            `auto-paint layer ${layer + 1} filament`
        );

        assertStlLayerIsManifold(mesh, `8-color auto-paint source mesh layer ${layer + 1}`);
        assertExportLayerHasOutwardNormals(
            mesh,
            `8-color auto-paint source mesh layer ${layer + 1}`
        );

        root.add(
            createRawExportLayer(
                mesh,
                hexToMaterialColor(sliceData.virtualSwatches[swatchIndex].hex)
            )
        );
        filamentColors.push(filamentColor);
        generatedLayerCount++;
    }

    return {
        root,
        generatedLayerCount,
        filamentColors,
        imageSwatchCount: imageSwatches.length,
        autoPaintLayerCount: sliceData.colorOrder.length,
    };
}

async function exportStlLayerMeshes(root: THREE.Object3D) {
    const triangleCounts = collectVisibleMeshTriangleCounts(root);
    const blob = await exportObjectToStlBlob(root);

    return parseBinaryStlLayers(await blob.arrayBuffer(), triangleCounts);
}

function readProjectSettingsStringArray(
    projectSettings: Record<string, unknown>,
    key: string,
    label: string
) {
    const value = projectSettings[key];

    assert.ok(Array.isArray(value), `${label} project setting ${key} should be an array`);
    for (const item of value) {
        assert.equal(typeof item, 'string', `${label} project setting ${key} should be strings`);
    }

    return value as string[];
}

function assertLayerObjectCounts(
    archive: ExportedArchiveXml,
    expectedGeneratedLayers: number,
    label: string
) {
    const resourceObjects = parseResourceObjects(archive.modelXml);
    const meshObjects = parseMeshObjects(archive.modelXml);
    const assemblyObjects = resourceObjects.filter((object) =>
        object.body.includes('<components>')
    );
    const meshObjectIds = meshObjects.map((object) => object.id);

    assert.equal(
        meshObjects.length,
        expectedGeneratedLayers,
        `${label} should export one mesh object per generated layer`
    );
    assert.equal(assemblyObjects.length, 1, `${label} should contain exactly one assembly object`);
    assert.equal(
        resourceObjects.length,
        expectedGeneratedLayers + 1,
        `${label} should contain generated layer objects plus one assembly object`
    );
    assert.deepEqual(
        parseAssemblyComponentIds(assemblyObjects[0].body),
        meshObjectIds,
        `${label} assembly should reference every generated layer object once`
    );
    assert.deepEqual(
        parseBuildItemObjectIds(archive.modelXml),
        [assemblyObjects[0].id],
        `${label} build item should reference the assembly object`
    );
    assert.deepEqual(
        parseModelSettingsPartIds(archive.modelSettingsXml),
        meshObjectIds,
        `${label} slicer metadata should describe every generated layer object once`
    );
}

function assertPhysicalFilamentColorResources(
    archive: ExportedArchiveXml,
    expectedLayerColors: string[],
    label: string
) {
    const expectedMaterialHexes = uniqueMaterialHexes(expectedLayerColors);
    const expectedMaterialColors = expectedMaterialHexes.map((hex) => `#${hex}`);
    const expectedLayerMaterialIndices = expectedLayerColors.map((color) =>
        expectedMaterialHexes.indexOf(normalizeFixtureHex(color, `${label} layer color`).slice(1))
    );
    const meshObjects = parseMeshObjects(archive.modelXml);
    const partExtruders = parseModelSettingsPartExtruders(archive.modelSettingsXml);

    assert.equal(
        meshObjects.length,
        expectedLayerColors.length,
        `${label} should export one mesh object per layer color`
    );
    assert.deepEqual(
        parseBaseMaterialColors(archive.modelXml),
        expectedMaterialHexes,
        `${label} base materials should match physical filament colors exactly`
    );
    assert.deepEqual(
        readProjectSettingsStringArray(archive.projectSettings, 'filament_colour', label).map(
            (color) => normalizeFixtureHex(color, `${label} project filament color`)
        ),
        expectedMaterialColors,
        `${label} project settings should contain exactly the physical filament colors`
    );

    for (const key of ['filament_type', 'filament_settings_id', 'filament_vendor']) {
        assert.equal(
            readProjectSettingsStringArray(archive.projectSettings, key, label).length,
            expectedMaterialHexes.length,
            `${label} project setting ${key} should match the filament color count`
        );
    }

    assert.deepEqual(
        meshObjects.map((object) => object.materialIndex),
        expectedLayerMaterialIndices,
        `${label} mesh objects should reference the expected physical filament material`
    );
    assert.deepEqual(
        meshObjects.map((object) => partExtruders.get(object.id)),
        expectedLayerMaterialIndices.map((index) => index + 1),
        `${label} slicer metadata extruders should match physical filament material order`
    );
}

async function exportModelXml(root: THREE.Object3D, options?: Export3MFOptions): Promise<string> {
    return (await exportArchiveXml(root, options)).modelXml;
}

async function exportMeshObjects(
    root: THREE.Object3D,
    options?: Export3MFOptions
): Promise<ExportedMeshObject[]> {
    return parseMeshObjects(await exportModelXml(root, options));
}

const exportTopologyImageFixtures = [
    {
        name: '1024px logo PNG',
        pixelSize: 0.42,
        masksForLayerCount: (layerCount: number) => {
            const mask = maskFromPngAlpha(logoFixturePath, 56);

            assert.ok(mask.activeCount > 0, 'logo topology mask should contain active pixels');
            assert.ok(
                mask.activeCount < mask.width * mask.height,
                'logo topology mask should not cover the whole image'
            );

            return Array.from({ length: layerCount }, () => mask);
        },
    },
    {
        name: 'large issue JPG',
        pixelSize: 0.36,
        masksForLayerCount: (layerCount: number) => {
            const thresholds = pickEvenly([144, 150, 156, 162, 168, 174, 180, 184], layerCount);

            return thresholds.map((threshold) => {
                const mask = maskFromJpegLuminance(largeIssueFixturePath, 56, threshold);

                assert.ok(
                    mask.activeCount > 0,
                    `JPG topology mask threshold ${threshold} should contain active pixels`
                );
                assert.ok(
                    mask.activeCount < mask.width * mask.height,
                    `JPG topology mask threshold ${threshold} should not cover the whole image`
                );

                return mask;
            });
        },
    },
];

function buildProfileImageLayerSpecs(
    imageFixture: (typeof exportTopologyImageFixtures)[number],
    profile: FilamentProfileFixture
) {
    const filamentColors = profileColors(profile);
    const masks = imageFixture.masksForLayerCount(filamentColors.length);

    assert.equal(
        masks.length,
        filamentColors.length,
        `${imageFixture.name} should generate one mask per profile filament`
    );

    return filamentColors.map((color, layer) => ({
        mask: masks[layer],
        thickness: layer === 0 ? 0.16 : 0.08,
        color: hexToMaterialColor(color),
        filamentColor: color,
    }));
}

test('3MF export keeps generated meshes as separate layer objects', async () => {
    const root = new THREE.Group();
    root.add(createLayerMesh(createSharedCubeGeometry().toNonIndexed(), 0xff0000));
    root.add(createLayerMesh(createSharedCubeGeometry().toNonIndexed(), 0x00ff00));

    const objects = await exportMeshObjects(root);

    assert.deepEqual(
        objects.map((object) => object.name),
        ['Layer 1 (#FF0000)', 'Layer 2 (#00FF00)']
    );
});

test('preview inspection modes leave STL and 3MF export data unchanged', async () => {
    const root = new THREE.Group();
    root.add(createLayerMesh(createSharedCubeGeometry(), 0x2266aa));
    const carrier = createLayerMesh(createSharedCubeGeometry(), 0xeeddcc);
    carrier.position.z = 1;
    root.add(carrier);

    const snapshot = async () => {
        const archive = await exportArchiveXml(root);
        const meshObjects = parseMeshObjects(archive.modelXml);
        const stl = await parseSingleBinaryStlMesh(await exportObjectToStlBlob(root));
        return {
            materialColors: parseBaseMaterialColors(archive.modelXml),
            objectCount: meshObjects.length,
            objectTriangleCounts: meshObjects.map((object) => object.triangleCount),
            stlTriangleCount: stl.triangleCount,
        };
    };

    const expected = await snapshot();
    const baselines = createPreviewMaterialBaselines();

    const previewModes = [
        { label: 'color accurate', mode: 'color-accurate' },
        { label: 'transparent', mode: 'transparent' },
        { label: 'wireframe overlay', mode: 'wireframe' },
        { label: 'shaded', mode: 'shaded' },
    ] as const;

    for (const { label, mode } of previewModes) {
        applyPreviewRenderMode(root, mode, baselines);
        assert.deepEqual(await snapshot(), expected, `${label} must remain preview-only`);
    }
});

test('3MF export streams generated model XML without FileReader', async () => {
    const previousFileReader = globalThis.FileReader;

    class RejectingFileReader {
        error = new DOMException('Generated blobs must not be re-read', 'NotReadableError');
        onerror: ((event: { target: RejectingFileReader }) => void) | null = null;

        readAsArrayBuffer() {
            this.onerror?.({ target: this });
        }
    }

    globalThis.FileReader = RejectingFileReader as unknown as typeof FileReader;
    try {
        const root = new THREE.Group();
        root.add(createLayerMesh(createSharedCubeGeometry(), 0xff0000));

        const blob = await exportObjectTo3MFBlob(root);
        assert.ok(blob.size > 0);
    } finally {
        globalThis.FileReader = previousFileReader;
    }
});

test('3MF export compresses model XML chunk by chunk instead of keeping it whole', () => {
    const source = ['export3mf', 'exportObject']
        .map((name) => readFileSync(resolve(process.cwd(), `src/lib/${name}.ts`), 'utf8'))
        .join('');

    assert.doesNotMatch(source, /xmlParts/);
    assert.doesNotMatch(source, /jszip/i);
    assert.match(source, /output\.write\(this\.encoder\.encode\(/);
});

test('3MF export keeps a model XML that spans several chunks intact', async () => {
    // A strip of quads big enough for its XML to pass the 8 MB chunk size.
    const quads = 120_000;
    const positions = new Float32Array((quads + 1) * 2 * 3);
    for (let i = 0; i <= quads; i++) {
        positions.set([i * 0.01, 0, 0, i * 0.01, 1, 0], i * 6);
    }
    const indices: number[] = [];
    for (let i = 0; i < quads; i++) {
        const a = i * 2;
        indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setIndex(indices);
    const root = new THREE.Group();
    root.add(createLayerMesh(geometry, 0x336699));

    const blob = await exportObjectTo3MFBlob(root);
    const zip = await load3mfZip(blob, { checkCRC32: true });
    const xml = await zip.file('3D/3dmodel.model')!.async('string');

    assert.ok(xml.length > 8 * 1024 * 1024, 'fixture should span more than one XML chunk');
    assert.ok(xml.startsWith('<?xml'));
    assert.ok(xml.endsWith('</model>'));
    assert.equal(xml.match(/<vertex /g)?.length, (quads + 1) * 2);
    assert.equal(xml.match(/<triangle /g)?.length, quads * 2);
    assert.deepEqual(Object.keys(zip.files), [
        '[Content_Types].xml',
        '_rels/',
        '_rels/.rels',
        '3D/',
        '3D/3dmodel.model',
        'Metadata/',
        'Metadata/model_settings.config',
        'Metadata/kromacut.config',
        'Metadata/project_settings.config',
    ]);
});

test('3MF export reports progress while the model builds its export meshes', async () => {
    const root = new THREE.Group();
    root.add(createLayerMesh(createSharedCubeGeometry(), 0xff0000));
    const samples: number[] = [];
    let samplesAtBuildEnd = -1;
    root.userData[KROMACUT_BUILD_EXPORT_MESHES] = async (onProgress?: (f: number) => void) => {
        onProgress?.(0.25);
        onProgress?.(1);
        samplesAtBuildEnd = samples.length;
        return [createLayerMesh(createSharedCubeGeometry(), 0x00ff00)];
    };

    await exportObjectTo3MFBlob(root, { onProgress: (value) => samples.push(value) });

    const buildEnd = exportBuildProgress(1);
    assert.deepEqual(samples.slice(0, samplesAtBuildEnd), [exportBuildProgress(0.25), buildEnd]);
    for (let i = 1; i < samples.length; i++) {
        assert.ok(samples[i] >= samples[i - 1], `progress went back at sample ${i}`);
    }
    assert.ok(samples.slice(samplesAtBuildEnd).every((value) => value >= buildEnd));
    assert.equal(samples.at(-1), 1);
});

test('3MF export makes deferred export geometry one mesh at a time, with the same files', async () => {
    const colors = ['#FF0000', '#00FF00', '#0000FF'];
    const cube = (index: number) => {
        const geometry = createSharedCubeGeometry();
        geometry.translate(index * 3, 0, 0);
        return {
            positions: geometry.getAttribute('position').array as Float32Array,
            indices: Array.from(geometry.getIndex()!.array),
        };
    };
    const tag = (mesh: THREE.Mesh, index: number) => {
        mesh.userData.kromacutExportGroup = `filament:${index}`;
        mesh.userData.kromacutFilamentHex = colors[index];
        mesh.userData.kromacutMaterialKey = `filament:${index}`;
        mesh.userData.kromacutPartName = `Filament ${index}`;
        mesh.userData.kromacutPreserveVertexIndices = true;
        return mesh;
    };
    const eagerRoot = new THREE.Group();
    eagerRoot.userData[KROMACUT_BUILD_EXPORT_MESHES] = async () =>
        colors.map((_, index) => {
            const { positions, indices } = cube(index);
            const geometry = new THREE.BufferGeometry();
            geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
            geometry.setIndex(indices);
            geometry.userData.kromacutExportGeometry = { positions, indices };
            return tag(new THREE.Mesh(geometry), index);
        });

    const events: string[] = [];
    let building = false;
    const lazyRoot = new THREE.Group();
    lazyRoot.userData[KROMACUT_BUILD_EXPORT_MESHES] = async () => {
        building = true;
        const meshes = colors.map((_, index) => {
            const mesh = tag(new THREE.Mesh(), index);
            mesh.userData[KROMACUT_LOAD_EXPORT_GEOMETRY] = async (
                onProgress?: (fraction: number) => void
            ) => {
                assert.equal(building, false, 'geometry must wait for its object to be written');
                events.push(`load ${index}`);
                onProgress?.(0.5);
                await new Promise((resolve) => setTimeout(resolve, 0));
                onProgress?.(1);
                events.push(`loaded ${index}`);
                return cube(index);
            };
            return mesh;
        });
        building = false;
        return meshes;
    };

    const samples: number[] = [];
    const normalize = async (blob: Blob) => {
        const zip = await load3mfZip(blob);
        const files: Record<string, string> = {};
        for (const [name, entry] of Object.entries(zip.files)) {
            if (!entry.dir)
                files[name] = (await entry.async('string')).replace(/p:UUID="[^"]*"/g, '');
        }
        return files;
    };
    const eager = await normalize(await exportObjectTo3MFBlob(eagerRoot));
    const lazy = await normalize(
        await exportObjectTo3MFBlob(lazyRoot, { onProgress: (value) => samples.push(value) })
    );

    assert.deepEqual(lazy, eager);
    // Each mesh loads only after the previous one finished.
    assert.deepEqual(events, ['load 0', 'loaded 0', 'load 1', 'loaded 1', 'load 2', 'loaded 2']);
    for (let i = 1; i < samples.length; i++) {
        assert.ok(samples[i] >= samples[i - 1], `progress went back at sample ${i}`);
    }
    assert.equal(samples.at(-1), 1);
});

test('3MF export never reads the preview-only color-mode userData tags', () => {
    // The simulated/physical preview color toggle (ThreeDView) tags meshes with
    // kromacutPreview*Hex keys read only by src/lib/previewColorMode.ts. Export
    // must keep sourcing colors from kromacutFilamentHex/layerFilamentColors and
    // the mesh's live material color, never these preview-only tags, so toggling
    // the preview can never change exported geometry or colors.
    const source = readFileSync(resolve(process.cwd(), 'src/lib/export3mf.ts'), 'utf8');

    assert.doesNotMatch(source, /kromacutPreview/);
});

test('exported filament colors are unaffected by the preview color-mode toggle', async () => {
    // Mirrors how App.tsx exports auto-paint models: a plain (non-grouped) mesh
    // plus the per-layer `layerFilamentColors` option, which is how these meshes
    // actually get their exported color (not from mesh.material.color).
    const { applyPreviewColorMode } = await import('../src/lib/previewColorMode.ts');

    const root = new THREE.Group();
    const mesh = createLayerMesh(createSharedCubeGeometry(), 0x3050c0);
    mesh.userData.kromacutPreviewVirtualHex = '#3050c0';
    mesh.userData.kromacutPreviewFilamentHex = '#ff8800';
    root.add(mesh);

    const exportOptions = { layerFilamentColors: ['#112233'] };

    const simulatedBlob = await exportObjectTo3MFBlob(root, exportOptions);

    applyPreviewColorMode(root, 'physical');
    assert.equal((mesh.material as THREE.MeshBasicMaterial).color.getHexString(), 'ff8800');
    const physicalBlob = await exportObjectTo3MFBlob(root, exportOptions);

    const readModel = async (blob: Blob) =>
        (await load3mfZip(blob)).file('3D/3dmodel.model')?.async('string');
    const simulatedModel = await readModel(simulatedBlob);
    const physicalModel = await readModel(physicalBlob);

    // Both exports use layerFilamentColors regardless of the preview toggle or
    // the mesh's live (simulated vs. physical) material color.
    assert.ok(simulatedModel?.includes('112233'));
    assert.ok(physicalModel?.includes('112233'));
    assert.ok(!simulatedModel?.includes('3050C0'));
    assert.ok(!physicalModel?.includes('FF8800'));
});

test('exports include preview-hidden layers with their original filament colors', async () => {
    const root = new THREE.Group();
    const first = createLayerMesh(createSharedCubeGeometry(), 0xff0000);
    const hiddenMiddle = createLayerMesh(createSharedCubeGeometry(), 0x00ff00);
    const last = createLayerMesh(createSharedCubeGeometry(), 0x0000ff);
    const filamentColors = ['#111111', '#222222', '#333333'];

    hiddenMiddle.visible = false;
    root.add(first, hiddenMiddle, last);

    const archive = await exportArchiveXml(root, {
        layerFilamentColors: filamentColors,
    });
    const objects = parseMeshObjects(archive.modelXml);

    assert.equal(objects.length, 3, '3MF should include preview-hidden generated layers');
    assert.deepEqual(parseBaseMaterialColors(archive.modelXml), ['111111', '222222', '333333']);
    assert.deepEqual(
        objects.map((object) => object.materialIndex),
        [0, 1, 2],
        '3MF layer colors should keep original layer indices when some layers are hidden'
    );

    const exportedStl = await parseSingleBinaryStlMesh(await exportObjectToStlBlob(root));
    assert.equal(
        exportedStl.triangleCount,
        36,
        'STL should include all generated cube layers, including the hidden preview layer'
    );
});

test('3MF export progress stays monotonic for large indexed meshes', async () => {
    const root = new THREE.Group();
    const progressSamples: number[] = [];

    root.add(createLayerMesh(createLargeIndexedProgressGeometry(), 0x3366ff));

    await exportObjectTo3MFBlob(root, {
        onProgress: (value) => progressSamples.push(value),
    });

    assertMonotonicProgress(progressSamples, '3MF large indexed export progress');
});

test('STL export progress stays monotonic for large indexed meshes', async () => {
    const root = new THREE.Group();
    const progressSamples: number[] = [];

    root.add(createLayerMesh(createLargeIndexedProgressGeometry(), 0x3366ff));

    await exportObjectToStlBlob(root, (value) => progressSamples.push(value));

    assertMonotonicProgress(progressSamples, 'STL large indexed export progress');
});

test('STL export compacts Kromacut layer metadata into a manifold heightfield', async () => {
    const root = new THREE.Group();
    const mask = maskFromRows(['####', '####', '####', '####']);
    const pixelSize = 0.1;
    const firstLayer = await buildLayer(mask, 0.16, 0, pixelSize, generateGreedyMesh);
    const secondLayer = await buildLayer(mask, 0.08, 0.16, pixelSize, generateGreedyMesh);

    root.add(createCompactExportLayer(firstLayer, mask, pixelSize, 0.16, 0x111111));
    root.add(createCompactExportLayer(secondLayer, mask, pixelSize, 0.24, 0xffffff));

    const sourceTriangles = collectVisibleMeshTriangleCounts(root).reduce(
        (sum, count) => sum + count,
        0
    );
    const exported = await parseSingleBinaryStlMesh(await exportObjectToStlBlob(root));

    assert.equal(sourceTriangles, 24);
    assert.equal(exported.triangleCount, 12);
    assertStlLayerIsManifold(exported.mesh, 'compact STL heightfield');
});

test('STL compact heightfield avoids T-junctions in stepped top surfaces', async () => {
    // At 750 mm the model exceeds the exact triangulation range, forcing the
    // rectangle fallback to preserve the same edge splits as the small model.
    for (const pixelSize of [0.1, 250]) {
        const root = new THREE.Group();
        const lowerMask = maskFromRows(['###', '#..']);
        const upperMask = maskFromRows(['#..', '#..']);
        const firstLayer = await buildLayer(lowerMask, 0.16, 0, pixelSize, generateGreedyMesh);
        const secondLayer = await buildLayer(upperMask, 0.08, 0.16, pixelSize, generateGreedyMesh);

        root.add(createCompactExportLayer(firstLayer, lowerMask, pixelSize, 0.16, 0x111111));
        root.add(createCompactExportLayer(secondLayer, upperMask, pixelSize, 0.24, 0xffffff));

        const exported = await parseSingleBinaryStlMesh(await exportObjectToStlBlob(root));

        assertStlLayerIsManifold(exported.mesh, `stepped compact STL at ${pixelSize} mm per pixel`);
    }
});

test('STL compact heightfield stays manifold for the large JPG 4-color stack', async () => {
    const root = new THREE.Group();
    const pixelSize = 0.1;
    const thresholds = [180, 168, 156, 144];
    const filamentColors = profileColors(gh27Profile);
    let topZ = 0;

    for (let layer = 0; layer < thresholds.length; layer++) {
        const mask = maskFromJpegLuminance(largeIssueFixturePath, 256, thresholds[layer]);
        const thickness = layer === 0 ? 0.16 : 0.08;

        assert.ok(mask.activeCount > 0, `threshold ${thresholds[layer]} should generate pixels`);
        assert.ok(
            mask.activeCount < mask.width * mask.height,
            `threshold ${thresholds[layer]} should not cover the whole fixture`
        );

        topZ += thickness;
        const mesh = await buildLayer(
            mask,
            thickness,
            topZ - thickness,
            pixelSize,
            generateGreedyMesh
        );
        root.add(
            createCompactExportLayer(
                mesh,
                mask,
                pixelSize,
                topZ,
                hexToMaterialColor(filamentColors[layer])
            )
        );
    }

    const exported = await parseSingleBinaryStlMesh(await exportObjectToStlBlob(root));

    assertStlLayerIsManifold(exported.mesh, 'large JPG 4-color compact STL heightfield');
});

test('STL export preserves smooth layer geometry when heightfield compaction is disabled', async () => {
    const root = new THREE.Group();
    const mask = maskFromRows(['#....', '##...', '.##..', '..##.', '...##', '....#']);
    const pixelSize = 0.2;
    const layer = await buildLayer(mask, 0.16, 0, pixelSize, generateSmoothMesh);

    root.add(createCompactExportLayer(layer, mask, pixelSize, 0.16, 0xffffff, false));

    const exported = await parseSingleBinaryStlMesh(await exportObjectToStlBlob(root));

    assert.equal(exported.triangleCount, layer.indices.length / 3);
    assert.equal(hasFractionalXY(exported.mesh, pixelSize), true);
    assertStlLayerIsManifold(exported.mesh, 'raw smooth STL layer');
});

test('3MF export preserves raw edge topology for indexed geometry', async () => {
    const root = new THREE.Group();
    root.add(createLayerMesh(createSharedCubeGeometry(), 0xff0000));

    const [object] = await exportMeshObjects(root);

    assert.equal(object.vertexCount, 8);
    assert.equal(object.triangleCount, 12);
    assert.equal(object.topology.badEdgeCount, 0);
    assert.equal(object.topology.boundaryEdgeCount, 0);
    assert.equal(object.topology.overusedEdgeCount, 0);
});

test('3MF export preserves raw edge topology for non-indexed layer geometry', async () => {
    const root = new THREE.Group();
    root.add(createLayerMesh(createSharedCubeGeometry().toNonIndexed(), 0xff0000));

    const [object] = await exportMeshObjects(root);

    assert.equal(object.triangleCount, 12);
    assert.equal(
        object.topology.badEdgeCount,
        0,
        'non-indexed preview geometry should export with shared 3MF vertex connectivity'
    );
    assert.equal(object.topology.boundaryEdgeCount, 0);
    assert.equal(object.topology.overusedEdgeCount, 0);
});

test('3MF export uses physical filament colors without virtual color explosion', async () => {
    const root = new THREE.Group();
    root.add(createLayerMesh(createSharedCubeGeometry().toNonIndexed(), 0x223344));
    root.add(createLayerMesh(createSharedCubeGeometry().toNonIndexed(), 0x445566));
    root.add(createLayerMesh(createSharedCubeGeometry().toNonIndexed(), 0x667788));
    root.add(createLayerMesh(createSharedCubeGeometry().toNonIndexed(), 0x8899aa));

    const filamentColors = cycleProfileColors(bwProfile, 4);
    const modelXml = await exportModelXml(root, {
        layerFilamentColors: filamentColors,
    });
    const objects = parseMeshObjects(modelXml);

    assert.deepEqual(
        objects.map((object) => object.name),
        filamentColors.map((color, index) => `Layer ${index + 1} (${color})`)
    );
    assert.deepEqual(parseBaseMaterialColors(modelXml), profileMaterialHexes(bwProfile));
    for (const object of objects) {
        assert.equal(object.triangleCount, 12);
        assert.equal(object.topology.badEdgeCount, 0);
        assert.equal(object.topology.boundaryEdgeCount, 0);
        assert.equal(object.topology.overusedEdgeCount, 0);
    }
});

test('3MF export color resources match physical filament count', async (t: TestContext) => {
    await t.test('all 8 profile filaments export as exactly 8 physical colors', async () => {
        const filamentColors = profileColors(current8Profile);
        const root = new THREE.Group();

        for (let layer = 0; layer < filamentColors.length; layer++) {
            root.add(
                createLayerMesh(
                    createSharedCubeGeometry().toNonIndexed(),
                    hexToMaterialColor(filamentColors[(layer + 3) % filamentColors.length])
                )
            );
        }

        const archive = await exportArchiveXml(root, {
            layerFilamentColors: filamentColors,
        });

        assertPhysicalFilamentColorResources(archive, filamentColors, '8-color profile export');
        assert.equal(
            parseBaseMaterialColors(archive.modelXml).length,
            current8Profile.filaments.length
        );
    });

    await t.test('repeated B&W swap layers do not create extra physical colors', async () => {
        const layerCount = 16;
        const filamentColors = cycleProfileColors(bwProfile, layerCount);
        const root = new THREE.Group();

        for (let layer = 0; layer < layerCount; layer++) {
            const previewColor = (0x224466 + layer * 0x10203) & 0xffffff;
            root.add(createLayerMesh(createSharedCubeGeometry().toNonIndexed(), previewColor));
        }

        const archive = await exportArchiveXml(root, {
            layerFilamentColors: filamentColors,
        });

        assertPhysicalFilamentColorResources(archive, filamentColors, 'repeated B&W export');
        assert.equal(parseBaseMaterialColors(archive.modelXml).length, bwProfile.filaments.length);
    });
});

test('3MF export does not collapse meshes by legacy layer tags', async () => {
    const root = new THREE.Group();
    const first = createLayerMesh(createSharedCubeGeometry().toNonIndexed(), 0xff0000);
    const second = createLayerMesh(createSharedCubeGeometry().toNonIndexed(), 0x00ff00);
    first.userData.exportLayerIndex = 0;
    second.userData.exportLayerIndex = 0;
    root.add(first, second);

    const filamentColors = profileColors(bwProfile);
    const objects = await exportMeshObjects(root, {
        layerFilamentColors: filamentColors,
    });

    assert.deepEqual(
        objects.map((object) => object.name),
        filamentColors.map((color, index) => `Layer ${index + 1} (${color})`)
    );
});

test('3MF export keeps smooth stacks to one object per layer', async () => {
    const masks = [
        maskFromRows(['######', '######', '######', '######']),
        maskFromRows(['.#####', '######', '#####.', '.#####']),
        maskFromRows(['..####', '.#####', '#####.', '..###.']),
        maskFromRows(['...###', '..####', '.####.', '...##.']),
    ];
    const thickness = 0.08;
    const pixelSize = 0.4;
    const meshes: MeshData[] = new Array(masks.length);

    for (let layer = 0; layer < masks.length; layer++) {
        meshes[layer] = await buildSmoothLayer(
            masks[layer],
            thickness,
            layer * thickness,
            pixelSize
        );
    }

    const root = new THREE.Group();
    const filamentColors = profileColors(gh27Profile);
    const previewColors = filamentColors.map(hexToMaterialColor);
    for (let layer = 0; layer < meshes.length; layer++) {
        root.add(createMeshDataLayer(meshes[layer], previewColors[layer]));
    }

    const modelXml = await exportModelXml(root, {
        layerFilamentColors: filamentColors,
    });
    const objects = parseMeshObjects(modelXml);

    assert.equal(objects.length, masks.length, 'smooth stack should export one object per layer');
    assert.deepEqual(parseBaseMaterialColors(modelXml), profileMaterialHexes(gh27Profile));

    for (const object of objects) {
        assert.equal(object.topology.badEdgeCount, 0, `${object.name} should be manifold`);
        assert.equal(object.topology.boundaryEdgeCount, 0, `${object.name} should be closed`);
        assert.equal(
            object.topology.overusedEdgeCount,
            0,
            `${object.name} should not overuse edges`
        );
    }
});

test('3MF export keeps image fixture smooth meshes manifold', async () => {
    const profileFixtureColors = profileColors(current8Profile);
    const fixtures = [
        {
            name: '1024px logo',
            mask: maskFromPngAlpha(logoFixturePath, 80),
            color: hexToMaterialColor(profileFixtureColors[6]),
            filamentColor: profileFixtureColors[6],
        },
        {
            name: 'large issue JPG',
            mask: maskFromJpegLuminance(largeIssueFixturePath, 80, 176),
            color: hexToMaterialColor(profileFixtureColors[2]),
            filamentColor: profileFixtureColors[2],
        },
    ];
    const thickness = 0.08;
    const pixelSize = 0.4;
    const root = new THREE.Group();

    for (let layer = 0; layer < fixtures.length; layer++) {
        const fixture = fixtures[layer];
        assert.ok(fixture.mask.activeCount > 0, `${fixture.name} should contain active pixels`);
        assert.ok(
            fixture.mask.activeCount < fixture.mask.width * fixture.mask.height,
            `${fixture.name} should not collapse to a full mask`
        );

        const mesh = await buildSmoothLayer(fixture.mask, thickness, layer * thickness, pixelSize);
        root.add(createMeshDataLayer(mesh, fixture.color));
    }

    const modelXml = await exportModelXml(root, {
        layerFilamentColors: fixtures.map((fixture) => fixture.filamentColor),
    });
    const objects = parseMeshObjects(modelXml);

    assert.equal(objects.length, fixtures.length, 'image fixtures should export one object each');
    assert.deepEqual(
        parseBaseMaterialColors(modelXml),
        fixtures.map((fixture) => fixture.filamentColor.slice(1))
    );

    for (const object of objects) {
        assert.equal(object.topology.badEdgeCount, 0, `${object.name} should be manifold`);
        assert.equal(object.topology.boundaryEdgeCount, 0, `${object.name} should be closed`);
        assert.equal(
            object.topology.overusedEdgeCount,
            0,
            `${object.name} should not overuse edges`
        );
    }
});

test('3MF export keeps the 8-color auto-paint logo regression manifold', slowTest, async () => {
    const stack = await buildAutoPaintLogoRegressionStack(
        current8NonmanifoldProfile,
        1024,
        1778927544702
    );

    assert.ok(
        stack.generatedLayerCount >= current8NonmanifoldProfile.filaments.length,
        'auto-paint regression should generate a repeated-swap layer stack'
    );
    assert.equal(
        stack.generatedLayerCount,
        stack.filamentColors.length,
        'auto-paint regression should track one physical filament color per mesh'
    );

    const archive = await exportArchiveXml(stack.root, {
        firstLayerHeight: 0.16,
        layerHeight: 0.08,
        layerFilamentColors: stack.filamentColors,
    });
    const objects = parseMeshObjects(archive.modelXml);

    assertLayerObjectCounts(
        archive,
        stack.generatedLayerCount,
        '8-color auto-paint logo regression'
    );
    assertPhysicalFilamentColorResources(
        archive,
        stack.filamentColors,
        '8-color auto-paint logo regression'
    );

    for (const [index, object] of objects.entries()) {
        assertRawExportObjectIsManifold(
            object,
            `8-color auto-paint logo regression 3MF layer ${index + 1}`
        );
        assertExportLayerHasOutwardNormals(
            object.mesh,
            `8-color auto-paint logo regression 3MF layer ${index + 1}`
        );
    }
});

test('3MF export object counts match generated fixture layers', async (t: TestContext) => {
    await t.test('8-color profile logo stack exports every generated layer', async () => {
        const logoMask = maskFromPngAlpha(logoFixturePath, 72);
        assert.ok(logoMask.activeCount > 0, 'logo fixture should contain active pixels');

        const profileFixtureColors = profileColors(current8Profile);
        const layerSpecs: FixtureLayerSpec[] = profileFixtureColors.map((color, layer) => ({
            mask: logoMask,
            thickness: layer === 0 ? 0.16 : 0.08,
            color: hexToMaterialColor(color),
            filamentColor: color,
        }));
        const stack = await buildFixtureLayerStack(layerSpecs, 0.42, generateGreedyMesh);

        assert.equal(stack.generatedLayerCount, current8Profile.filaments.length);

        const archive = await exportArchiveXml(stack.root, {
            firstLayerHeight: 0.16,
            layerHeight: 0.08,
            layerFilamentColors: stack.filamentColors,
        });

        assertLayerObjectCounts(archive, stack.generatedLayerCount, '8-color profile logo stack');
        assert.deepEqual(
            parseBaseMaterialColors(archive.modelXml),
            profileMaterialHexes(current8Profile)
        );
    });

    await t.test(
        'large JPG threshold stack keeps one object per generated smooth layer',
        async () => {
            const thresholds = [96, 112, 128, 144];
            const filamentColors = profileColors(gh27Profile);
            const layerSpecs: FixtureLayerSpec[] = thresholds.map((threshold, layer) => {
                const mask = maskFromJpegLuminance(largeIssueFixturePath, 64, threshold);

                assert.ok(mask.activeCount > 0, `threshold ${threshold} should generate pixels`);
                assert.ok(
                    mask.activeCount < mask.width * mask.height,
                    `threshold ${threshold} should not cover the whole fixture`
                );

                return {
                    mask,
                    thickness: layer === 0 ? 0.12 : 0.08,
                    color: hexToMaterialColor(filamentColors[layer]),
                    filamentColor: filamentColors[layer],
                };
            });
            const stack = await buildFixtureLayerStack(layerSpecs, 0.36, generateSmoothMesh);

            assert.equal(stack.generatedLayerCount, layerSpecs.length);

            const archive = await exportArchiveXml(stack.root, {
                firstLayerHeight: 0.12,
                layerHeight: 0.08,
                layerFilamentColors: stack.filamentColors,
            });

            assertLayerObjectCounts(
                archive,
                stack.generatedLayerCount,
                'large JPG threshold stack'
            );
            assert.deepEqual(
                parseBaseMaterialColors(archive.modelXml),
                profileMaterialHexes(gh27Profile)
            );
        }
    );
});

test('3MF and STL exports stay manifold across image fixtures and filament profiles', async (t: TestContext) => {
    for (const imageFixture of exportTopologyImageFixtures) {
        for (const profile of filamentProfileFixtures) {
            for (const mesher of exportTopologyMeshers) {
                await t.test(
                    `${imageFixture.name} / ${profile.name} / ${mesher.name}`,
                    async () => {
                        const layerSpecs = buildProfileImageLayerSpecs(imageFixture, profile);
                        const stack = await buildFixtureLayerStack(
                            layerSpecs,
                            imageFixture.pixelSize,
                            mesher.generate
                        );

                        assert.equal(
                            stack.generatedLayerCount,
                            profile.filaments.length,
                            `${imageFixture.name} ${profile.name} should generate one layer per filament`
                        );

                        const archive = await exportArchiveXml(stack.root, {
                            firstLayerHeight: 0.16,
                            layerHeight: 0.08,
                            layerFilamentColors: stack.filamentColors,
                        });
                        const objects = parseMeshObjects(archive.modelXml);

                        assertLayerObjectCounts(
                            archive,
                            stack.generatedLayerCount,
                            `${imageFixture.name} ${profile.name} ${mesher.name} 3MF`
                        );
                        assertPhysicalFilamentColorResources(
                            archive,
                            stack.filamentColors,
                            `${imageFixture.name} ${profile.name} ${mesher.name} 3MF`
                        );

                        for (const [index, object] of objects.entries()) {
                            assertRawExportObjectIsManifold(
                                object,
                                `${imageFixture.name} ${profile.name} ${mesher.name} 3MF layer ${
                                    index + 1
                                }`
                            );
                            assertExportLayerHasOutwardNormals(
                                object.mesh,
                                `${imageFixture.name} ${profile.name} ${mesher.name} 3MF layer ${
                                    index + 1
                                }`
                            );
                        }

                        const stlLayerMeshes = await exportStlLayerMeshes(stack.root);
                        assert.equal(
                            stlLayerMeshes.length,
                            stack.generatedLayerCount,
                            `${imageFixture.name} ${profile.name} ${mesher.name} STL should include every generated layer`
                        );

                        for (const [index, mesh] of stlLayerMeshes.entries()) {
                            assertStlLayerIsManifold(
                                mesh,
                                `${imageFixture.name} ${profile.name} ${mesher.name} STL layer ${
                                    index + 1
                                }`
                            );
                            assertExportLayerHasOutwardNormals(
                                mesh,
                                `${imageFixture.name} ${profile.name} ${mesher.name} STL layer ${
                                    index + 1
                                }`
                            );
                        }
                    }
                );
            }
        }
    }
});

test('3MF export keeps many smooth layers bounded to layer count', async () => {
    const layerCount = 16;
    const width = 32;
    const height = 24;
    const thickness = 0.08;
    const pixelSize = 0.35;
    const masks = Array.from({ length: layerCount }, (_, layer) => {
        const activePixels = new Uint8Array(width * height);
        let activeCount = 0;
        const left = Math.floor(layer * 0.45);
        const right = width - 1 - Math.floor(layer * 0.55);
        const top = Math.floor(layer * 0.25);
        const bottom = height - 1 - Math.floor(layer * 0.35);

        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                const diagonalKeepsPixel = x + Math.floor(y / 2) >= left + Math.floor(layer / 3);
                const notchRemovesPixel = x > width - 8 && y < 4 + Math.floor(layer / 2);

                if (
                    x >= left &&
                    x <= right &&
                    y >= top &&
                    y <= bottom &&
                    diagonalKeepsPixel &&
                    !notchRemovesPixel
                ) {
                    activePixels[y * width + x] = 1;
                    activeCount++;
                }
            }
        }

        return { activePixels, width, height, activeCount };
    });

    const meshes: MeshData[] = new Array(masks.length);

    for (let layer = 0; layer < masks.length; layer++) {
        meshes[layer] = await buildSmoothLayer(
            masks[layer],
            thickness,
            layer * thickness,
            pixelSize
        );
    }

    const root = new THREE.Group();
    const filamentColors = cycleProfileColors(bwProfile, layerCount);
    for (let layer = 0; layer < meshes.length; layer++) {
        root.add(createMeshDataLayer(meshes[layer], hexToMaterialColor(filamentColors[layer])));
    }

    const modelXml = await exportModelXml(root, {
        layerFilamentColors: filamentColors,
    });
    const objects = parseMeshObjects(modelXml);

    assert.equal(objects.length, layerCount, 'smooth export should not create support sub-objects');
    assert.ok(objects.length < 100, 'smooth export should stay bounded to the layer count');
    assert.deepEqual(parseBaseMaterialColors(modelXml), profileMaterialHexes(bwProfile));

    for (const object of objects) {
        assert.equal(object.topology.badEdgeCount, 0, `${object.name} should be manifold`);
        assert.equal(object.topology.boundaryEdgeCount, 0, `${object.name} should be closed`);
        assert.equal(
            object.topology.overusedEdgeCount,
            0,
            `${object.name} should not overuse edges`
        );
    }
});

// ---------------------------------------------------------------------------
// Multi-head (toolchanger) export — regression tests for the OrcaSlicer import
// crash chain. Each assertion maps to a real SIGABRT we fixed. See
// REBASE-NOTES.md §A.
// ---------------------------------------------------------------------------

interface MultiHeadArchive {
    projectSettings: Record<string, unknown>;
    modelSettingsXml: string;
    customGcodeXml: string | null;
    contentTypesXml: string;
}

async function createNozzleLayer(rows: string[], nozzle: number, baseZ = 0, topZ = 1) {
    const mask = maskFromRows(rows);
    const data = await generateGreedyMesh(
        mask.activePixels,
        mask.width,
        mask.height,
        topZ - baseZ,
        baseZ,
        1,
        1,
        { yieldIntervalMs: Infinity, onYield: async () => undefined }
    );
    // Match multi-head preview meshes, which carry only their tessellation.
    const mesh = createMeshDataLayer(data, 0x0000ff);
    mesh.geometry.userData.kromacutExportGeometry = {
        positions: data.positions,
        indices: data.indices,
    };
    mesh.userData = { nozzleIndex: nozzle, baseZ, topZ };
    return mesh;
}

test('multi-head export preserves mesh and parent transforms', async () => {
    for (const transform of ['translate', 'rotate', 'scale', 'parent'] as const) {
        const root = new THREE.Group();
        const mesh = await createNozzleLayer(['#'], 1);
        if (transform === 'translate') mesh.position.set(7, 8, 0);
        if (transform === 'rotate') mesh.rotation.set(0.3, 0.5, 0.7);
        if (transform === 'scale') mesh.scale.set(2, 3, 4);
        if (transform === 'parent') root.position.set(7, 8, 9);
        root.add(mesh);
        const [normal] = await exportMeshObjects(root);
        const [multiHead] = await exportMeshObjects(root, { extruderCount: 2 });
        assert.deepEqual(multiHead.mesh, normal.mesh, `${transform} must match ordinary export`);
    }
});

test('multi-head export preserves every source smoothing strength', async () => {
    const mask = maskFromRows(['#']);
    for (const strength of ['minimal', 'medium', 'aggressive'] as const) {
        const data = await generateSmoothMesh(mask.activePixels, 1, 1, 1, 0, 1, 1, {
            strength,
            yieldIntervalMs: Infinity,
            onYield: async () => undefined,
        });
        const mesh = createCompactExportLayer(data, mask, 1, 1, 0x0000ff, false);
        mesh.userData = { nozzleIndex: 1, baseZ: 0, topZ: 1 };
        const root = new THREE.Group();
        root.add(mesh);
        const [normal] = await exportMeshObjects(root, { smoothMeshingStrength: strength });
        for (const metadataStrength of [undefined, strength]) {
            const archive = await exportArchiveXml(root, {
                extruderCount: 2,
                smoothMeshingStrength: metadataStrength,
            });
            const [multiHead] = parseMeshObjects(archive.modelXml);
            assert.deepEqual(
                multiHead.mesh,
                normal.mesh,
                `${strength} source shape must be preserved`
            );
            assertRawExportObjectIsManifold(multiHead, `${strength} multi-head source`);
            if (metadataStrength) {
                assert.ok(
                    archive.modelXml.includes(
                        `<metadata name="Kromacut:SmoothMeshingStrength">${strength}</metadata>`
                    )
                );
            }
        }
    }
});

test('multi-head export reports the same progress as single-head export', async () => {
    const root = new THREE.Group();
    root.add(await createNozzleLayer(['##', '#.'], 1), await createNozzleLayer(['#.'], 2, 1, 2));
    const progressFor = async (extruderCount?: number) => {
        const samples: number[] = [];
        await exportObjectTo3MFBlob(root, {
            extruderCount,
            onProgress: (value) => samples.push(value),
        });
        return samples;
    };
    const meshPhase = (samples: number[]) => samples.filter((value) => value < 0.8);
    const multiHead = await progressFor(2);
    assertMonotonicProgress(multiHead, 'multi-head export');
    assert.equal(multiHead.at(-1), 1);
    assert.deepEqual(meshPhase(multiHead), meshPhase(await progressFor()));
});

async function exportMultiHead(
    nozzleIndices: number[],
    options: Export3MFOptions
): Promise<MultiHeadArchive> {
    const root = new THREE.Group();
    nozzleIndices.forEach((nozzle, i) => {
        const geometry = new THREE.BoxGeometry(1, 1, 1);
        geometry.translate(0, 0, i);
        const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: 0xff0000 }));
        mesh.userData.nozzleIndex = nozzle;
        root.add(mesh);
    });

    const archive = await exportArchiveXml(root, options);
    return {
        projectSettings: archive.projectSettings,
        modelSettingsXml: archive.modelSettingsXml,
        customGcodeXml: await archive.readText('Metadata/custom_gcode_per_layer.xml'),
        contentTypesXml: await archive.readRequiredText('[Content_Types].xml'),
    };
}

function projectArray(ps: Record<string, unknown>, key: string): unknown[] {
    const value = ps[key];
    assert.ok(Array.isArray(value), `${key} should be an array`);
    return value as unknown[];
}

test('multi-head export: filament + per-extruder arrays are all length N', async () => {
    const N = 4;
    const { projectSettings: ps } = await exportMultiHead([1, 2, 3, 4], { extruderCount: N });

    for (const key of [
        'nozzle_diameter',
        'filament_colour',
        'filament_type',
        'filament_settings_id',
        'filament_vendor',
        'filament_diameter',
        'filament_map',
        'extruder_type',
        'z_hop_types',
        'retract_lift_enforce',
        'nozzle_flush_dataset',
        'wipe',
        'retract_when_changing_layer',
        'long_retractions_when_cut',
        'extruder_offset',
        'extruder_colour',
        'retraction_length',
        'z_hop',
        'flush_multiplier',
    ]) {
        assert.equal(projectArray(ps, key).length, N, `${key} should be length ${N}`);
    }

    // Serialization Orca expects: enums as labels, bools as "1"/"0", points as "0x0".
    assert.deepEqual(ps.extruder_type, [
        'Direct Drive',
        'Direct Drive',
        'Direct Drive',
        'Direct Drive',
    ]);
    assert.deepEqual(ps.wipe, ['1', '1', '1', '1']);
    assert.deepEqual(ps.extruder_offset, ['0x0', '0x0', '0x0', '0x0']);
});

test('multi-head export: leaves out keys Orca-family slicers spell differently', async () => {
    // Snapmaker Orca 2.4 reads nozzle_volume_type as "standard", OrcaSlicer as "Standard",
    // and OrcaSlicer 2.3 reads nozzle_type as one value; any of them stops the import with
    // a "values have been replaced" dialog.
    const { projectSettings: ps } = await exportMultiHead([1, 2, 3, 4], { extruderCount: 4 });
    assert.equal('nozzle_volume_type' in ps, false);
    assert.equal('nozzle_type' in ps, false);
});

test('multi-head export: flush_volumes_matrix is nozzleCount * filamentCount^2 zeros', async () => {
    const N = 4;
    const { projectSettings: ps } = await exportMultiHead([1, 2, 3, 4], { extruderCount: N });
    const matrix = projectArray(ps, 'flush_volumes_matrix');
    assert.equal(matrix.length, N * N * N);
    assert.ok(matrix.every((v) => v === '0'));
});

test('multi-head export: filament_map identity + Manual, G92 reset, pause gcode', async () => {
    const { projectSettings: ps } = await exportMultiHead([1, 2, 3], { extruderCount: 3 });
    assert.deepEqual(ps.filament_map, ['1', '2', '3']);
    assert.equal(ps.filament_map_mode, 'Manual');
    assert.match(String(ps.before_layer_change_gcode), /G92 E0/);
    assert.equal(ps.layer_gcode, undefined, 'must not use the non-Orca layer_gcode key');
    assert.equal(ps.machine_pause_gcode, 'M600');
});

test('multi-head export: part extruder matches mesh nozzle index, clamped to [1,N]', async () => {
    const N = 3;
    // 5 clamps down to 3.
    const { modelSettingsXml } = await exportMultiHead([2, 3, 1, 5], { extruderCount: N });
    const extruders = parseModelSettingsPartExtruders(modelSettingsXml);
    assert.deepEqual([...extruders.values()], [2, 3, 1, 3]);
});

test('multi-head export: swapLayers become PausePrint markers at the right print_z', async () => {
    const { customGcodeXml, contentTypesXml } = await exportMultiHead([1, 2, 3, 4], {
        extruderCount: 4,
        layerHeight: 0.08,
        firstLayerHeight: 0.2,
        swapLayers: [
            { layer: 9, color: '#63646b' },
            { layer: 17, color: '#cacccb' },
        ],
    });

    assert.ok(customGcodeXml, 'custom_gcode_per_layer.xml should be present');
    assert.match(contentTypesXml, /Extension="xml"/);
    // print_z = firstLayerHeight + (layer - 1) * layerHeight
    const tops = [...customGcodeXml!.matchAll(/top_z="([^"]+)"/g)].map((m) => Number(m[1]));
    assert.deepEqual(tops, [0.84, 1.48]);
    assert.equal(
        (customGcodeXml!.match(/type="1"/g) ?? []).length,
        2,
        'both markers should be PausePrint (type=1)'
    );
});

test('single-head export omits toolchanger settings and pauses', async () => {
    const { projectSettings: ps, customGcodeXml } = await exportMultiHead([1, 1], {});
    assert.equal(ps.filament_map, undefined);
    assert.equal(ps.flush_volumes_matrix, undefined);
    assert.equal(ps.machine_pause_gcode, undefined);
    assert.equal(customGcodeXml, null);
});

test('multi-head export: filament_colour uses real per-nozzle colours (not all white)', async () => {
    // Regression for the "white object" symptom: nozzleRepColor must be populated
    // from the tagged meshes, not fall back to #FFFFFF for every slot.
    const { projectSettings: ps } = await exportMultiHead([1, 2, 3, 4], { extruderCount: 4 });
    const colours = projectArray(ps, 'filament_colour') as string[];
    assert.ok(
        colours.every((c) => c.toUpperCase() !== '#FFFFFF'),
        `filament_colour should reflect the tagged mesh colours, got ${JSON.stringify(colours)}`
    );
});
