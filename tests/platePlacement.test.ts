import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { exportObjectTo3MFBlob } from '../src/lib/export3mf.ts';
import {
    DEFAULT_CALIBRATION_PRINT_OPTIONS,
    generateCalibration3mf,
} from '../src/lib/generateCalibrationPrint.ts';
import { platePlacement } from '../src/lib/package3mf.ts';
import { generateStackMatrix3mf } from '../src/lib/stackMatrixExport.ts';
import { buildStackMatrixCalibration } from '../src/lib/stackMatrixCalibration.ts';
import * as proof from '../src/lib/paletteProof.ts';
import * as proofExport from '../src/lib/paletteProofExport.ts';
import {
    parseAssemblyComponentIds,
    parseMeshObjects,
    parseResourceObjects,
    read3mfArchive,
} from './helpers/archive3mf.ts';
import { makeFilament } from './helpers/appearanceFixtures.ts';
import { buildPaletteProofSnapshot } from './helpers/paletteProofFixture.ts';

/**
 * Slicers keep a project's build positions instead of arranging it. A model left at
 * the origin slices on no printer whose printable area starts above 0: Snapmaker Orca
 * with the U1 profile (printable from 0.5, 1) reported "Nothing to be sliced".
 */

interface PlacedBounds {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    minZ: number;
}

/** XY(Z) extent of every build item's meshes after the item's transform. */
async function placedBounds(blob: Blob): Promise<PlacedBounds> {
    const { modelXml } = await read3mfArchive(blob);
    const meshes = new Map(parseMeshObjects(modelXml).map((mesh) => [mesh.id, mesh]));
    const resources = new Map(parseResourceObjects(modelXml).map((o) => [o.id, o]));
    const bounds = {
        minX: Infinity,
        maxX: -Infinity,
        minY: Infinity,
        maxY: -Infinity,
        minZ: Infinity,
    };
    const items = [...modelXml.matchAll(/<item\b([^>]*)\/>/g)];
    assert.ok(items.length > 0, 'build items');
    for (const [, attributes] of items) {
        const id = /objectid="(\d+)"/.exec(attributes)![1];
        const transform = /transform="([^"]+)"/.exec(attributes);
        assert.ok(transform, `build item ${id} has a transform`);
        const matrix = transform[1].split(' ').map(Number);
        assert.deepEqual(matrix.slice(0, 9), [1, 0, 0, 0, 1, 0, 0, 0, 1], 'translation only');
        assert.equal(matrix[11], 0, 'Z is not moved');
        const meshIds = meshes.has(id) ? [id] : parseAssemblyComponentIds(resources.get(id)!.body);
        for (const meshId of meshIds) {
            const positions = meshes.get(meshId)!.mesh.positions;
            for (let i = 0; i < positions.length; i += 3) {
                const x = positions[i] + matrix[9];
                const y = positions[i + 1] + matrix[10];
                bounds.minX = Math.min(bounds.minX, x);
                bounds.maxX = Math.max(bounds.maxX, x);
                bounds.minY = Math.min(bounds.minY, y);
                bounds.maxY = Math.max(bounds.maxY, y);
                bounds.minZ = Math.min(bounds.minZ, positions[i + 2]);
            }
        }
    }
    return bounds;
}

function assertCenteredOnPlate(bounds: PlacedBounds, label: string) {
    const near = (a: number, b: number, what: string) =>
        assert.ok(Math.abs(a - b) < 1e-3, `${label}: ${what} ${a} should be ${b}`);
    near((bounds.minX + bounds.maxX) / 2, 110, 'X center');
    near((bounds.minY + bounds.maxY) / 2, 110, 'Y center');
    // Inside the U1's printable area (0.5..270.5, 1..271).
    assert.ok(bounds.minX >= 0.5 && bounds.minY >= 1, `${label} starts on the plate`);
    assert.ok(bounds.maxX <= 270.5 && bounds.maxY <= 271, `${label} ends on the plate`);
    assert.ok(bounds.minZ >= 0, `${label} sits on the bed`);
}

function box(width: number, depth: number, x: number, y: number): THREE.Mesh {
    const geometry = new THREE.BoxGeometry(width, depth, 0.2);
    geometry.translate(x + width / 2, y + depth / 2, 0.1);
    return new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: 0xff0000 }));
}

test('an image 3MF lands on the plate instead of at the origin', async () => {
    const root = new THREE.Group();
    root.add(box(20, 10, 0, 0));
    const blob = await exportObjectTo3MFBlob(root, { layerHeight: 0.08, firstLayerHeight: 0.2 });
    assertCenteredOnPlate(await placedBounds(blob), 'image');
});

test('a model too wide to center keeps a margin from the plate origin', async () => {
    const root = new THREE.Group();
    root.add(box(250, 40, -30, 5));
    const bounds = await placedBounds(await exportObjectTo3MFBlob(root));
    assert.ok(Math.abs(bounds.minX - 10) < 1e-3, `minX ${bounds.minX}`);
    assert.ok(Math.abs((bounds.minY + bounds.maxY) / 2 - 110) < 1e-3);
    assert.deepEqual(platePlacement({ minX: 0, maxX: 250, minY: 0, maxY: 40 }), {
        x: 10,
        y: 90,
    });
});

test('near-bed-size 3MFs fit the U1 on both axes without resizing or moving Z', async () => {
    for (const [width, depth] of [
        [265, 40],
        [40, 265],
        [270, 270],
        [260.5, 269.5],
    ]) {
        const root = new THREE.Group();
        root.add(box(width, depth, -30, 5));
        const bounds = await placedBounds(await exportObjectTo3MFBlob(root));
        assert.ok(bounds.minX >= 0.5 && bounds.maxX <= 270.5, JSON.stringify(bounds));
        assert.ok(bounds.minY >= 1 && bounds.maxY <= 271, JSON.stringify(bounds));
        assert.equal(bounds.maxX - bounds.minX, width);
        assert.equal(bounds.maxY - bounds.minY, depth);
        assert.equal(bounds.minZ, 0);
        assert.equal((bounds.minX + bounds.maxX) / 2, width === 40 ? 110 : 135.5);
        assert.equal((bounds.minY + bounds.maxY) / 2, depth === 40 ? 110 : 136);
    }
    // At exactly 270 mm there is no clearance for rounding the translation.
    // Subtracting these Y coordinates gives 270.00000000000006 in binary.
    assert.deepEqual(
        platePlacement({ minX: 0.12345, maxX: 270.12345, minY: -781.9998, maxY: -511.9998 }),
        { x: 0.37655, y: 782.9998 }
    );
});

test('larger printers keep the original margin for models beyond the U1 bed', () => {
    assert.deepEqual(platePlacement({ minX: -5, maxX: 275, minY: 0, maxY: 310 }), {
        x: 15,
        y: 10,
    });
});

test('calibration 3MFs land on the plate, single-nozzle and multi-head', async () => {
    const tiles = ['red', 'blue', 'green'].map((id) => ({
        filamentId: id,
        color: '#FF0000',
        baseFilamentId: 'black',
        baseColor: '#000000',
        name: `${id} over black`,
    }));
    const profile = [
        { id: 'black', color: '#000000', name: 'Black' },
        ...tiles.map((t) => ({ id: t.filamentId, color: t.color, name: t.filamentId })),
    ];
    for (const heads of [undefined, 4]) {
        const blob = await generateCalibration3mf(
            tiles,
            DEFAULT_CALIBRATION_PRINT_OPTIONS,
            profile,
            heads ? { heads } : undefined
        );
        assertCenteredOnPlate(await placedBounds(blob), `HD wedges, heads ${heads}`);
    }

    const record = buildStackMatrixCalibration(
        [
            makeFilament('w', '#ffffff', 0.7, 'White'),
            makeFilament('k', '#000000', 0.05, 'Black'),
            makeFilament('y', '#f7c100', 0.5, 'Yellow'),
            makeFilament('r', '#ff0000', 0.2, 'Red'),
        ],
        {
            layerHeight: 0.08,
            firstLayerHeight: 0.2,
            stackLayerCount: 2,
            maximumSamples: 16,
            backingFilamentId: 'w',
        }
    );
    for (const heads of [undefined, 4]) {
        assertCenteredOnPlate(
            await placedBounds(await generateStackMatrix3mf(record, { heads })),
            `Stack Matrix, heads ${heads}`
        );
    }

    const snapshot = buildPaletteProofSnapshot(8, 8);
    const spec = proof.buildPaletteProofSpec(snapshot);
    assertCenteredOnPlate(
        await placedBounds(await proofExport.exportPaletteProof3MF(snapshot, spec, { heads: 4 })),
        'Palette Proof'
    );
});

test('every 3MF keeps 100% infill on a pattern the slicer accepts at 100%', async () => {
    const root = new THREE.Group();
    root.add(box(20, 10, 0, 0));
    const { projectSettings } = await read3mfArchive(await exportObjectTo3MFBlob(root));
    assert.equal(projectSettings.sparse_infill_density, '100%');
    // Bambu Studio, OrcaSlicer and Snapmaker Orca all allow it at 100%; the U1's
    // default Cross Hatch makes the slicer ask whether to drop the density.
    assert.equal(projectSettings.sparse_infill_pattern, 'alignedrectilinear');
});
