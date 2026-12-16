import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calibrationArchive } from '../src/lib/calibration3mf.ts';
import { generateCalibration3mf } from '../src/lib/generateCalibrationPrint.ts';
import { read3mfArchive } from './helpers/archive3mf.ts';

const MODEL = '<?xml version="1.0" encoding="UTF-8"?>\n<model/>';
const SETTINGS = '<?xml version="1.0" encoding="UTF-8"?>\n<config/>';

test('single-head calibration 3MF declares one filament_diameter per slot', async () => {
    const colors = ['#111111', '#F4F4F4', '#DD3333'];
    const archive = await read3mfArchive(
        await calibrationArchive(MODEL, SETTINGS, colors, 0.08, 0.2)
    );
    // Orca derives the filament count from this array's length, as for the main export.
    assert.deepEqual(archive.projectSettings.filament_diameter, ['1.75', '1.75', '1.75']);
    assert.equal((archive.projectSettings.filament_colour as string[]).length, colors.length);
});

test('single-head HD calibration print declares every profile filament', async () => {
    const profile = [
        { id: 'black', color: '#111111', name: 'Black' },
        { id: 'white', color: '#F4F4F4', name: 'White' },
        { id: 'red', color: '#DD3333', name: 'Red' },
    ];
    const tile = {
        filamentId: 'red',
        color: '#DD3333',
        baseFilamentId: 'black',
        baseColor: '#111111',
        name: 'Red over Black',
    };
    const archive = await read3mfArchive(
        await generateCalibration3mf(
            [tile],
            {
                layerHeight: 0.08,
                firstLayerHeight: 0.2,
                maxLayers: 10,
                baseLayers: 5,
                patchSize: 12,
                gap: 1.5,
            },
            profile
        )
    );
    const slots = (archive.projectSettings.filament_colour as string[]).length;
    assert.equal((archive.projectSettings.filament_diameter as string[]).length, slots);
});
