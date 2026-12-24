import assert from 'node:assert/strict';
import test from 'node:test';

import {
    calibrationBaseHeight,
    calibrationStripSize,
    DEFAULT_CALIBRATION_PRINT_OPTIONS,
    generateCalibration3mf,
    generateCalibrationStl,
} from '../src/lib/generateCalibrationPrint.ts';
import { load3mfZip, read3mfArchive } from './helpers/archive3mf.ts';
import { assertValidXml10Members } from './helpers/xml.ts';

const baseOptions = {
    layerHeight: 0.08,
    firstLayerHeight: 0.2,
    maxLayers: 10,
    baseLayers: 5,
    patchSize: 12,
    gap: 1.5,
};

// Contract: the STL is a set of independently watertight shells (one per box)
// that touch/overlap; slicers union them into one printable part on import.
test('generateCalibrationStl writes one closed shell per base/wedge/reference patch', async () => {
    const blob = generateCalibrationStl(baseOptions);
    const buffer = await blob.arrayBuffer();
    const view = new DataView(buffer);

    // Base slab + orientation tab + (maxLayers wedge patches) + 1 rail, each a
    // rounded prism (some corners squared), so per-box triangle counts vary. Every
    // prism contributes caps + walls in multiples of 4; check structural integrity.
    const triangleCount = view.getUint32(80, true);
    assert.ok(triangleCount > (2 + baseOptions.maxLayers + 1) * 12, 'non-trivial mesh');
    assert.equal(triangleCount % 4, 0, 'prisms contribute triangles in multiples of 4');
    assert.equal(buffer.byteLength, 84 + triangleCount * 50);
});

test('the calibration dialog states the size the strip really prints at', async () => {
    const buffer = await generateCalibrationStl(DEFAULT_CALIBRATION_PRINT_OPTIONS).arrayBuffer();
    const view = new DataView(buffer);
    const min = [Infinity, Infinity];
    const max = [-Infinity, -Infinity];
    for (let triangle = 0; triangle < view.getUint32(80, true); triangle++) {
        for (let vertex = 0; vertex < 3; vertex++) {
            for (const axis of [0, 1]) {
                const offset = 84 + triangle * 50 + 12 + vertex * 12 + axis * 4;
                const value = view.getFloat32(offset, true);
                min[axis] = Math.min(min[axis], value);
                max[axis] = Math.max(max[axis], value);
            }
        }
    }
    const size = calibrationStripSize(DEFAULT_CALIBRATION_PRINT_OPTIONS);
    assert.ok(Math.abs(size.width - (max[0] - min[0])) < 1e-3);
    assert.ok(Math.abs(size.height - (max[1] - min[1])) < 1e-3);
    assert.deepEqual([Math.round(size.width), Math.round(size.height)], [130, 15]);
});

test('calibration base and patch tops align to the first-layer-aware slicer grid', () => {
    const baseH = calibrationBaseHeight(baseOptions);
    const firstLayerTop = Math.max(baseOptions.layerHeight, baseOptions.firstLayerHeight);

    assert.equal(baseH, 0.52);
    for (let layers = 0; layers <= baseOptions.maxLayers; layers++) {
        const top = baseH + layers * baseOptions.layerHeight;
        const gridSteps = (top - firstLayerTop) / baseOptions.layerHeight;
        assert.ok(
            Math.abs(gridSteps - Math.round(gridSteps)) < 1e-9,
            `top ${top} must land on the slicer grid`
        );
    }
});

test('generateCalibration3mf builds slots in profile order and colors the parts', async () => {
    // Profile order matches the user's machine: white in slot 1, black in slot 2.
    const profileFilaments = [
        { id: 'w', color: '#ffffff', name: 'White' },
        { id: 'k', color: '#000000', name: 'Black' },
        { id: 'a', color: '#ff0000', name: 'Red' },
        { id: 'b', color: '#00aa55', name: 'Green' },
    ];
    // Calibrate red + green over a black base (white is uncalibrated but still a slot).
    const tiles = [
        {
            filamentId: 'a',
            color: '#ff0000',
            baseFilamentId: 'k',
            baseColor: '#000000',
            name: 'Red',
        },
        {
            filamentId: 'b',
            color: '#00aa55',
            baseFilamentId: 'k',
            baseColor: '#000000',
            name: 'Green',
        },
    ];
    const blob = await generateCalibration3mf(tiles, baseOptions, profileFilaments);
    const {
        zip,
        modelXml: model,
        modelSettingsXml: modelSettings,
        projectSettings: project,
    } = await read3mfArchive(blob);

    assert.ok(zip.file('[Content_Types].xml'), 'content types present');
    assert.ok(zip.file('_rels/.rels'), 'relationships present');

    // One material per profile filament (no invented phantom base).
    const baseCount = (model.match(/<base /g) ?? []).length;
    assert.equal(baseCount, profileFilaments.length);

    // Each filament tile = base object + color object + grouping object.
    const objectCount = (model.match(/<object /g) ?? []).length;
    assert.equal(objectCount, tiles.length * 3);

    // One arrangeable build item per filament (so auto-arrange / print-by-color
    // work), each grouping its base + color as two components.
    const itemCount = (model.match(/<item /g) ?? []).length;
    assert.equal(itemCount, tiles.length);
    const componentCount = (model.match(/<component /g) ?? []).length;
    assert.equal(componentCount, tiles.length * 2);

    // Embedded slicer project provides the colors (extruder assignment + filament
    // list), which is what actually colors the parts in Bambu/Orca/Creality.
    const partCount = (modelSettings.match(/<part /g) ?? []).length;
    assert.equal(partCount, tiles.length * 2); // base + color part per filament
    assert.ok(modelSettings.includes('key="extruder" value="2"'));
    // No assemble block — tiles must remain independent, arrangeable objects.
    assert.ok(!modelSettings.includes('<assemble'));
    // Every tile keeps its layer height when the user picks a printer.
    assert.equal(
        modelSettings.split(`key="layer_height" value="${baseOptions.layerHeight}"`).length - 1,
        tiles.length
    );

    // Slots follow profile order, so slot 1 is white (not the base) — keeping the
    // black base off the machine's reserved slot 1.
    assert.deepEqual(project.filament_colour, ['#FFFFFF', '#000000', '#FF0000', '#00AA55']);
    assert.equal((project.filament_colour as string[])[0], '#FFFFFF');
    assert.equal((project.filament_type as unknown[]).length, profileFilaments.length);
});

test('generateCalibration3mf sanitizes arbitrary names in every XML member', async () => {
    const unsafeName = `Red\u0001 & < > " ' \ud800 \u{1f308}`;
    const safeName = `Red\uFFFD &amp; &lt; &gt; &quot; &apos; \uFFFD \u{1f308}`;
    const profileFilaments = [
        { id: 'base', color: '#000000', name: 'Black' },
        { id: 'red', color: '#ff0000', name: unsafeName },
    ];
    const tiles = [
        {
            filamentId: 'red',
            color: '#ff0000',
            baseFilamentId: 'base',
            baseColor: '#000000',
            name: unsafeName,
        },
    ];

    const blob = await generateCalibration3mf(tiles, baseOptions, profileFilaments);
    const members = await assertValidXml10Members(await load3mfZip(blob));

    assert.ok(members['3D/3dmodel.model'].includes(safeName));
    assert.ok(members['Metadata/model_settings.config'].includes(safeName));
});
