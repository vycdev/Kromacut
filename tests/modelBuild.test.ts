import test from 'node:test';
import assert from 'node:assert/strict';
import type * as THREE from 'three';
import { generateGreedyMesh, generateSmoothMesh } from '../src/lib/meshing.ts';
import {
    buildModelMeshes,
    buildModelParts,
    modelStlUnavailable,
    opaqueBounds,
    type ModelBuildImage,
    type ModelBuildSettings,
    type ModelBuildStep,
} from '../src/lib/modelBuild.ts';
import { inspectMeshIntegrity } from './meshDiagnostics.ts';

const BLACK = [0, 0, 0, 255];
const GRAY = [128, 128, 128, 255];
const WHITE = [255, 255, 255, 255];
const CLEAR = [0, 0, 0, 0];

/** Rows of RGBA pixels → image. */
function image(rows: number[][][]): ModelBuildImage {
    const height = rows.length;
    const width = rows[0].length;
    const data = new Uint8ClampedArray(width * height * 4);
    rows.flat().forEach((pixel, index) => data.set(pixel, index * 4));
    return { data, width, height };
}

// A transparent border around a 4 × 3 picture: black everywhere, a gray patch, one white pixel.
const picture = image([
    [CLEAR, CLEAR, CLEAR, CLEAR, CLEAR, CLEAR],
    [CLEAR, BLACK, BLACK, GRAY, GRAY, CLEAR],
    [CLEAR, BLACK, GRAY, GRAY, WHITE, CLEAR],
    [CLEAR, BLACK, BLACK, BLACK, BLACK, CLEAR],
    [CLEAR, CLEAR, CLEAR, CLEAR, CLEAR, CLEAR],
]);

const settings: ModelBuildSettings = {
    layerHeight: 0.2,
    slicerFirstLayerHeight: 0.3,
    // Swatch order: white, black, gray; printed black → gray → white.
    swatches: [
        { hex: '#ffffff', a: 255 },
        { hex: '#000000', a: 255 },
        { hex: '#808080', a: 255 },
    ],
    colorOrder: [1, 2, 0],
    colorSliceHeights: [0.4, 0.2, 0.6],
    pixelSize: 0.5,
};

// Node has no animation frames; run without yielding, as the command line does.
const noYield = { onYield: async () => {} };
const callbacks = { yieldFrame: async () => {}, meshYield: noYield, exportYield: noYield };

function meshData(mesh: THREE.Mesh) {
    const positions = mesh.geometry.getAttribute('position').array as Float32Array;
    const indices = Array.from(mesh.geometry.index?.array ?? []);
    return { positions, indices };
}

test('opaque bounds crop transparent margins, and keep the whole image when nothing is opaque', () => {
    assert.deepEqual(opaqueBounds(picture), { minX: 1, minY: 1, boxW: 4, boxH: 3 });
    const clear = image([
        [CLEAR, CLEAR, CLEAR],
        [CLEAR, CLEAR, CLEAR],
    ]);
    assert.deepEqual(opaqueBounds(clear), { minX: 0, minY: 0, boxW: 3, boxH: 2 });
    // Any alpha counts as opaque for the crop.
    const faint = image([[CLEAR, [9, 9, 9, 1]]]);
    assert.deepEqual(opaqueBounds(faint), { minX: 1, minY: 0, boxW: 1, boxH: 1 });
});

test('STL is unavailable only for builds that put several filaments on one layer', () => {
    assert.equal(modelStlUnavailable({}), false);
    assert.equal(modelStlUnavailable({ flatPaint: true }), true);
    assert.equal(modelStlUnavailable({ multiHeadPlan: {} as never }), true);
    assert.equal(modelStlUnavailable({ regionStackPlan: {} as never }), true);
});

test('a standard build stacks one closed solid per color on the printable grid', async () => {
    const steps: ModelBuildStep[] = [];
    const progress: number[] = [];
    const added: THREE.Mesh[] = [];
    const result = await buildModelMeshes(picture, opaqueBounds(picture), settings, {
        ...callbacks,
        onStep: (step) => steps.push(step),
        onProgress: (value) => progress.push(value),
        onMesh: (mesh) => added.push(mesh),
    });
    assert.ok(result);
    assert.equal(result.meshes.length, 3);
    assert.deepEqual(added, result.meshes);
    assert.equal(result.buildExportMeshes, undefined);
    assert.equal(result.slabHeight, undefined);
    assert.equal(result.fillerSummary, null);

    // The first color is at least one printable first layer; the others add their own heights.
    assert.deepEqual(
        result.meshes.map((mesh) => [
            Number(mesh.userData.baseZ.toFixed(6)),
            Number(mesh.userData.topZ.toFixed(6)),
        ]),
        [
            [0, 0.3],
            [0.3, 0.9],
            [0.9, 1.3],
        ]
    );
    // Each layer covers its own color and every color printed above it.
    assert.deepEqual(
        result.layerMetrics.map((metrics) => [metrics.swatchIndex, metrics.activePixelCount]),
        [
            [1, 12],
            [2, 5],
            [0, 1],
        ]
    );

    for (const [index, mesh] of result.meshes.entries()) {
        const report = inspectMeshIntegrity(meshData(mesh));
        assert.ok(report.isValid, `layer ${index} is not a valid closed solid`);
        assert.ok(report.bounds);
        assert.ok(Math.abs(report.bounds.minZ - mesh.userData.baseZ) < 1e-6);
        assert.ok(Math.abs(report.bounds.maxZ - mesh.userData.topZ) < 1e-6);
        // The model covers the 4 × 3 crop at 0.5 mm per pixel.
        assert.ok(report.bounds.maxX - report.bounds.minX <= 2 + 1e-6);
        assert.ok(report.bounds.maxY - report.bounds.minY <= 1.5 + 1e-6);
        const exported = mesh.geometry.userData.kromacutExportGeometry;
        assert.equal(exported.width, 4);
        assert.equal(exported.height, 3);
        assert.equal(exported.pixelSize, 0.5);
    }
    assert.ok(steps.every((step) => step.stepCount === 4));
    assert.ok(progress.every((value) => value >= 0 && value <= 1));
});

test('height scale scales the layer geometry', async () => {
    const result = await buildModelMeshes(
        picture,
        opaqueBounds(picture),
        { ...settings, heightScale: 2 },
        callbacks
    );
    assert.ok(result);
    assert.deepEqual(
        result.meshes.map((mesh) => {
            const { bounds } = inspectMeshIntegrity(meshData(mesh));
            return [Number(bounds!.minZ.toFixed(6)), Number(bounds!.maxZ.toFixed(6))];
        }),
        [
            [0, 0.6],
            [0.6, 1.8],
            [1.8, 2.6],
        ]
    );
});

test('colors without height or pixels add no layer; smooth meshing stays closed', async () => {
    const result = await buildModelMeshes(
        picture,
        opaqueBounds(picture),
        {
            ...settings,
            colorSliceHeights: [0.4, 0.2, 0],
            smoothMeshingStrength: 'medium',
        },
        callbacks
    );
    assert.ok(result);
    assert.deepEqual(
        result.layerMetrics.map((metrics) => metrics.swatchIndex),
        [1, 0]
    );
    for (const mesh of result.meshes) {
        assert.ok(inspectMeshIntegrity(meshData(mesh)).isValid);
    }
});

test('a build that is no longer current returns null', async () => {
    let checks = 0;
    const result = await buildModelMeshes(picture, opaqueBounds(picture), settings, {
        ...callbacks,
        isCurrent: () => ++checks < 3,
        onMesh: () => assert.fail('a cancelled build must not add meshes'),
    });
    assert.equal(result, null);
    assert.equal(
        await buildModelMeshes(picture, opaqueBounds(picture), settings, {
            isCurrent: () => false,
        }),
        null
    );
});

test('Auto-paint layers with the same outline are meshed once and moved to their own height', async () => {
    // Columns end on the first, fourth and last of eight layers; the gap is clear.
    const gray = (value: number) => [value, value, value, 255];
    const row = (...values: number[]) =>
        values.map((value) => (value < 0 ? CLEAR : gray(value * 32)));
    const steps = image([
        row(0, 0, 3, 3, 7, 0),
        row(0, 3, 3, 7, 7, 0),
        row(0, 3, 7, 7, 3, 3),
        row(0, 0, -1, 0, 0, 0),
    ]);
    for (const smoothMeshingStrength of ['none', 'medium'] as const) {
        for (const heightScale of [1, 2.5]) {
            const layered: ModelBuildSettings = {
                layerHeight: 0.08,
                slicerFirstLayerHeight: 0.2,
                swatches: Array.from({ length: 8 }, (_, i) => ({
                    hex: `#${(i * 32).toString(16).padStart(2, '0').repeat(3)}`,
                    a: 255,
                })),
                colorOrder: [0, 1, 2, 3, 4, 5, 6, 7],
                colorSliceHeights: [0.2, ...new Array(7).fill(0.08)],
                pixelSize: 0.42,
                heightScale,
                smoothMeshingStrength,
                autoPaintEnabled: true,
                autoPaintTotalHeight: 0.76,
                enhancedColorMatch: true,
            };
            const result = await buildModelParts(steps, opaqueBounds(steps), layered, callbacks);
            assert.ok(result);
            assert.deepEqual(
                result.layerMetrics.map((metrics) => metrics.activePixelCount),
                [23, 12, 12, 12, 5, 5, 5, 5]
            );
            // Three outlines, so three meshes and three masks.
            assert.equal(new Set(result.parts.map((part) => part.indices)).size, 3);
            assert.equal(
                new Set(result.parts.map((part) => part.exportLayer?.activePixels)).size,
                3
            );
            assert.equal(new Set(result.parts.map((part) => part.positions)).size, 8);

            const mesher =
                smoothMeshingStrength === 'none' ? generateGreedyMesh : generateSmoothMesh;
            let baseZ = 0;
            for (const [layer, part] of result.parts.entries()) {
                const thickness = layered.colorSliceHeights[layer];
                const alone = await mesher(
                    part.exportLayer?.activePixels as Uint8Array,
                    6,
                    4,
                    thickness,
                    baseZ,
                    0.42,
                    heightScale,
                    { ...noYield, strength: smoothMeshingStrength }
                );
                assert.deepEqual(part.positions, alone.positions, `layer ${layer} positions`);
                assert.deepEqual(part.indices, alone.indices, `layer ${layer} indices`);
                baseZ += thickness;
            }
        }
    }
});
