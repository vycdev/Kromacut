import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { sameBuildRequest } from '../src/lib/buildFreshness.ts';
import { createBuildSettings } from '../src/lib/buildSettings.ts';
import { exportObjectTo3MFBlob, type Export3MFOptions } from '../src/lib/export3mf.ts';
import { swapPausesFromPlan } from '../src/lib/swapPauses.ts';
import type { SwapEntry } from '../src/lib/swapPlan.ts';
import { read3mfArchive } from './helpers/archive3mf.ts';

const start = (hex: string): SwapEntry => ({ type: 'start', swatch: { hex, a: 255 } });
const swap = (hex: string, layer: number): SwapEntry => ({
    type: 'swap',
    swatch: { hex, a: 255 },
    layer,
    height: 0,
});

test('a plan gives one stop per swap; the starting filament needs none', () => {
    const plan = [start('#000000'), swap('#ff0000', 3), swap('#000000', 5), swap('#ff0000', 9)];
    assert.deepEqual(swapPausesFromPlan(plan), {
        startHex: '#000000',
        swaps: [
            { layer: 3, color: '#ff0000' },
            { layer: 5, color: '#000000' },
            { layer: 9, color: '#ff0000' },
        ],
    });
    assert.equal(swapPausesFromPlan([start('#000000')]), undefined);
    assert.equal(swapPausesFromPlan([]), undefined);
});

test('two swaps before one layer are one stop, for the filament that prints it', () => {
    const plan = [start('#000000'), swap('#ff0000', 3), swap('#00ff00', 3)];
    assert.deepEqual(swapPausesFromPlan(plan)?.swaps, [{ layer: 3, color: '#00ff00' }]);
});

/** A 1 mm tall box: a 0.2 mm first layer and eight of 0.1 mm. */
async function exportBox(options: Export3MFOptions) {
    const geometry = new THREE.BoxGeometry(4, 4, 1);
    geometry.translate(0, 0, 0.5);
    const box = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: 0x123456 }));
    const root = new THREE.Group().add(box);
    root.updateMatrixWorld(true);
    return read3mfArchive(
        await exportObjectTo3MFBlob(root, { layerHeight: 0.1, firstLayerHeight: 0.2, ...options })
    );
}

test('a swap above the model is left out: slicers would stop at its top layer', async () => {
    const { readRequiredText } = await exportBox({
        swapPauses: {
            startHex: '#000000',
            swaps: [
                { layer: 9, color: '#FF0000' },
                { layer: 10, color: '#00FF00' },
            ],
        },
    });
    for (const file of [
        'custom_gcode_per_layer.xml',
        'Prusa_Slicer_custom_gcode_per_print_z.xml',
    ]) {
        const xml = await readRequiredText(`Metadata/${file}`);
        assert.match(xml, /#FF0000/);
        assert.doesNotMatch(xml, /#00FF00/);
    }
});

test('several heads never get swap pauses', async () => {
    const heads = { extruderCount: 2, extruderColors: ['000000', 'FF0000'] };
    const swapPauses = { startHex: '#000000', swaps: [{ layer: 3, color: '#FF0000' }] };
    const plain = await exportBox(heads);
    const paused = await exportBox({ ...heads, swapPauses });
    assert.deepEqual(Object.keys(paused.zip.files), Object.keys(plain.zip.files));
    const withoutIds = (xml: string) => xml.replace(/UUID="[^"]*"/g, '');
    assert.equal(withoutIds(paused.modelXml), withoutIds(plain.modelXml));
    assert.equal(paused.modelSettingsXml, plain.modelSettingsXml);
    assert.deepEqual(paused.projectSettings, plain.projectSettings);
});

test('changing how filament is swapped does not make a build outdated', () => {
    const settings = createBuildSettings();
    assert.equal(sameBuildRequest(settings, { ...settings, filamentSwaps: 'by-hand' }), true);
});
