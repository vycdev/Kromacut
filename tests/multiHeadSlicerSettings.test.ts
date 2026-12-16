import test from 'node:test';
import assert from 'node:assert/strict';
import {
    applyMultiHeadProjectSettings,
    customGcodePerLayerXml,
} from '../src/lib/multiHeadSlicerSettings.ts';

const PER_EXTRUDER_KEYS = [
    'nozzle_diameter',
    'filament_diameter',
    'filament_type',
    'filament_settings_id',
    'filament_vendor',
    'extruder_type',
    'nozzle_volume_type',
    'default_nozzle_volume_type',
    'retraction_length',
    'z_hop',
    'extruder_offset',
    'extruder_printable_height',
    'flush_multiplier',
];

test('every per-head array is declared at exactly N entries', () => {
    for (const heads of [1, 2, 4]) {
        const settings: Record<string, unknown> = { printable_height: '270' };
        applyMultiHeadProjectSettings(settings, heads, ['FF0000', '00FF00']);
        for (const key of PER_EXTRUDER_KEYS) {
            assert.equal((settings[key] as unknown[]).length, heads, `${key} with ${heads} heads`);
        }
        // Orca reads the flush matrix as nozzles × filaments².
        assert.equal((settings.flush_volumes_matrix as unknown[]).length, heads ** 3);
        assert.ok((settings.flush_volumes_matrix as string[]).every((value) => value === '0'));
        assert.deepEqual(settings.extruder_printable_height, Array(heads).fill('270'));
    }
});

test('head colors fill in order, missing heads show white', () => {
    const settings: Record<string, unknown> = {};
    applyMultiHeadProjectSettings(settings, 3, ['FF0000', undefined]);
    assert.deepEqual(settings.filament_colour, ['#FF0000', '#FFFFFF', '#FFFFFF']);
    assert.deepEqual(settings.extruder_printable_height, ['300', '300', '300']);
});

test('heads are pinned to their own nozzle and can pause between layers', () => {
    const settings: Record<string, unknown> = {};
    applyMultiHeadProjectSettings(settings, 4, []);
    assert.deepEqual(settings.filament_map, ['1', '2', '3', '4']);
    assert.equal(settings.filament_map_mode, 'Manual');
    assert.equal(settings.machine_pause_gcode, 'M600');
    assert.match(
        String(settings.before_layer_change_gcode),
        /^;BEFORE_LAYER_CHANGE\n.*\nG92 E0\n$/s
    );
    assert.equal('layer_gcode' in settings, false);
});

test('pause markers sit at each layer top, and layer 1 cannot pause', () => {
    const xml = customGcodePerLayerXml(
        [{ layer: 1, color: '#123456' }, { layer: 2, color: 'abcdef' }, { layer: 11 }],
        0.08,
        0.2
    );
    assert.ok(xml);
    const layers = [...xml.matchAll(/<layer top_z="([^"]+)"[^>]*color="([^"]+)"[^>]*\/>/g)];
    assert.deepEqual(
        layers.map((match) => [match[1], match[2]]),
        [
            ['0.28', '#ABCDEF'],
            ['1', '#888888'],
        ]
    );
    assert.match(xml, /extra="Swap heads \(layer 2\)" gcode="M600"/);
    assert.match(xml, /<mode value="MultiExtruder"\/>/);
    assert.ok(xml.startsWith('<?xml version="1.0" encoding="utf-8"?>\n<custom_gcodes_per_layer>'));
});

test('no pause file when nothing can pause', () => {
    assert.equal(customGcodePerLayerXml([], 0.2, 0.2), null);
    assert.equal(customGcodePerLayerXml([{ layer: 1 }, { layer: 0 }], 0.2, 0.2), null);
});
