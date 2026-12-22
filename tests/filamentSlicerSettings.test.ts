import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import type {
    Filament,
    FilamentSlicerSettings,
    ThreeDControlsStateShape,
} from '../src/types/index.ts';
import { exportObjectTo3MFBlob, type Export3MFOptions } from '../src/lib/export3mf.ts';
import {
    applyLibraryEdit,
    withFilaments,
    withLibrarySlicerSettings,
    type LibraryFilament,
} from '../src/lib/filamentLibrary.ts';
import {
    sanitizeFilamentSlicerSettings,
    slicerSettingsForSlots,
} from '../src/lib/filamentSlicerSettings.ts';
import { buildProfileExportSnapshot, sanitizeProfileFilament } from '../src/lib/profileManager.ts';
import { readProjectState } from '../src/lib/projectFile.ts';
import { export3mfOptionsFromState } from '../src/lib/headlessBuild.ts';
import { read3mfArchive } from './helpers/archive3mf.ts';

const red: Filament = { id: 'r', name: 'Red', color: '#ff0000', td: 0.2 };
const blue: Filament = { id: 'b', name: 'Blue', color: '#0000ff', td: 0.3 };

function exportLayers(colors: string[], options: Export3MFOptions = {}, heads?: number[]) {
    const root = new THREE.Group();
    colors.forEach((_, index) => {
        const mesh = new THREE.Mesh(
            new THREE.BoxGeometry(1, 1, 0.2),
            new THREE.MeshBasicMaterial({ color: colors[index] })
        );
        mesh.position.z = index * 0.2;
        if (heads) mesh.userData.nozzleIndex = heads[index];
        root.add(mesh);
    });
    return exportObjectTo3MFBlob(root, { layerFilamentColors: colors, ...options }).then(
        read3mfArchive
    );
}

test('settings keep only what the slicers accept', () => {
    assert.deepEqual(
        sanitizeFilamentSlicerSettings({
            material: 'PETG',
            nozzleTemp: 245.4,
            bedTemp: -5,
            flowRatio: 0.98765,
            maxFlow: '12',
            fanMax: Infinity,
            startGcode: 'M104 S400',
        }),
        { material: 'PETG', nozzleTemp: 245, flowRatio: 0.988 }
    );
    // A named profile brings its own values, and its name stays on one line.
    assert.deepEqual(sanitizeFilamentSlicerSettings({ profile: ' My\nPLA ', nozzleTemp: 200 }), {
        profile: 'My PLA',
    });
    for (const empty of [undefined, null, 'PLA', {}, { profile: ' ' }, { material: 'Cheese' }]) {
        assert.equal(sanitizeFilamentSlicerSettings(empty), undefined);
    }
});

test('a 3MF without filament settings has the same project settings as before', async () => {
    for (const heads of [undefined, [1, 2]]) {
        const options = heads ? { extruderCount: 2 } : {};
        const plain = await exportLayers(['#ff0000', '#0000ff'], options, heads);
        const same = await exportLayers(
            ['#ff0000', '#0000ff'],
            { ...options, filaments: [red, blue] },
            heads
        );
        assert.deepEqual(same.projectSettings, plain.projectSettings);
        assert.ok(!('inherits_group' in plain.projectSettings));
        assert.ok(!('nozzle_temperature' in plain.projectSettings));
    }
});

test('values reach the filament slot of their color, and other slots keep the defaults', async () => {
    const slicer: FilamentSlicerSettings = {
        material: 'PETG',
        nozzleTemp: 245,
        bedTemp: 70,
        bedTempFirst: 75,
        flowRatio: 0.97,
        pressureAdvance: 0.03,
        retraction: 0.6,
        fanMin: 0,
    };
    const { projectSettings: settings } = await exportLayers(['#ff0000', '#0000ff'], {
        filaments: [red, { ...blue, slicer }],
    });
    assert.deepEqual(settings.filament_type, ['PLA', 'PETG']);
    assert.deepEqual(settings.nozzle_temperature, ['200', '245']);
    // An empty first layer prints like the others.
    assert.deepEqual(settings.nozzle_temperature_initial_layer, ['200', '245']);
    // OrcaSlicer checks temperatures against the recommended range, which defaults to 240 °C.
    assert.deepEqual(settings.nozzle_temperature_range_high, ['240', '245']);
    assert.ok(!('nozzle_temperature_range_low' in settings));
    for (const plate of ['cool', 'textured_cool', 'eng', 'hot', 'textured', 'supertack']) {
        const [other, bed] = settings[`${plate}_plate_temp`] as string[];
        assert.equal(bed, '70');
        assert.ok(['35', '40', '45'].includes(other));
        assert.equal((settings[`${plate}_plate_temp_initial_layer`] as string[])[1], '75');
    }
    assert.deepEqual(settings.filament_flow_ratio, ['1', '0.97']);
    assert.deepEqual(settings.enable_pressure_advance, ['0', '1']);
    assert.deepEqual(settings.pressure_advance, ['0.02', '0.03']);
    assert.deepEqual(settings.filament_retraction_length, ['nil', '0.6']);
    assert.deepEqual(settings.fan_min_speed, ['20', '0']);
    for (const unset of [
        'filament_max_volumetric_speed',
        'filament_retraction_speed',
        'fan_max_speed',
        'inherits_group',
        'different_settings_to_system',
    ]) {
        assert.ok(!(unset in settings), unset);
    }
    // Slicers count filaments by these arrays, so each has one value per slot.
    for (const [key, value] of Object.entries(settings)) {
        if (Array.isArray(value) && key !== 'nozzle_diameter') assert.equal(value.length, 2, key);
    }
});

test('on a multi-head printer each head gets its starting filament’s settings', async () => {
    const { projectSettings: settings } = await exportLayers(
        ['#ff0000', '#0000ff', '#00ff00'],
        {
            extruderCount: 2,
            filaments: [
                { ...red, slicer: { nozzleTemp: 215 } },
                blue,
                { id: 'g', color: '#00FF00', td: 1, slicer: { nozzleTemp: 230 } },
            ],
        },
        [1, 2, 1]
    );
    assert.deepEqual(settings.nozzle_temperature, ['215', '200']);
});

test('a slicer profile is linked by name alone, next to slots without one', async () => {
    const { projectSettings: settings } = await exportLayers(['#ff0000', '#0000ff'], {
        filaments: [{ ...red, slicer: { profile: 'My PLA' } }, blue],
    });
    const plain = await exportLayers(['#ff0000', '#0000ff']);
    assert.deepEqual(settings, {
        ...plain.projectSettings,
        filament_settings_id: ['My PLA', 'Generic PLA @Kromacut 0.4 nozzle'],
        // [process, filament 1, filament 2, printer]. Naming the preset itself makes slicers
        // take its settings; an empty parent would reset a user's own preset to defaults.
        inherits_group: ['', 'My PLA', '', ''],
        different_settings_to_system: ['', '', '', ''],
    });
});

test('a print profile’s filament preset is the base for filaments without their own', async () => {
    const preset = (name: string, values = {}) => ({ name, values });
    const printProfile = {
        slicer: {
            printer: preset('My printer'),
            process: preset('My process'),
            filament: {
                ...preset('Mine', { filament_cost: '20', nozzle_temperature_range_high: '210' }),
                parent: 'System PLA',
            },
            nozzles: [0.4],
        },
    };
    const colors = ['#ff0000', '#0000ff', '#00ff00', '#ffffff'];
    const green: Filament = { id: 'g', color: '#00ff00', td: 1, slicer: { profile: 'Other' } };
    const { projectSettings: settings } = await exportLayers(colors, {
        printProfile,
        filaments: [{ ...red, slicer: { nozzleTemp: 215 } }, blue, green],
    });
    assert.deepEqual(settings.filament_settings_id, ['Mine', 'Mine', 'Other', 'Mine']);
    assert.deepEqual((settings.inherits_group as string[]).slice(1, 5), [
        'System PLA',
        'System PLA',
        'Other',
        'System PLA',
    ]);
    // The first slot's changes go to the preset itself, so the others that use it get a copy.
    const copy = 'default_filament_colour;filament_cost;nozzle_temperature_range_high';
    assert.deepEqual((settings.different_settings_to_system as string[]).slice(1, 5), [
        'filament_cost;nozzle_temperature;nozzle_temperature_initial_layer;nozzle_temperature_range_high',
        copy,
        '',
        copy,
    ]);
    assert.deepEqual(settings.default_filament_colour, settings.filament_colour);

    // Its range widens to the filament's own temperature.
    assert.deepEqual(settings.nozzle_temperature_range_high, ['215', '210', '210', '210']);

    // Without values on the first slot, nothing needs a copy.
    const linked = await exportLayers(colors, { printProfile, filaments: [blue, green] });
    assert.ok(!('default_filament_colour' in linked.projectSettings));
});

test('filaments of one color each keep their settings, or none where they share a slot', async () => {
    const pla = { ...red, id: 'pla', slicer: { nozzleTemp: 205 } };
    const petg = { ...red, id: 'petg', slicer: { nozzleTemp: 235 } };
    const slots = [
        { color: 'FF0000', materialKey: 'region-stacks:filament:petg' },
        { color: 'FF0000', materialKey: 'region-stacks:filament:acme:pla' },
    ];
    // An id can end in another one.
    const acme = { ...pla, id: 'acme:pla', slicer: { nozzleTemp: 215 } };
    assert.deepEqual(slicerSettingsForSlots(slots, [pla, petg, acme]), [petg.slicer, acme.slicer]);
    // Uniform Flat Paint keys hold a color, which is not the filament that has it as its id.
    const flat = [{ color: 'FF0000', materialKey: 'flat-paint:filament:#FF0000' }];
    const trap = { ...blue, id: '#FF0000', slicer: { nozzleTemp: 260 } };
    assert.deepEqual(slicerSettingsForSlots(flat, [trap, pla]), [pla.slicer]);
    const shared = [{ color: 'FF0000' }, { color: '0000FF' }, { color: undefined }];
    assert.deepEqual(slicerSettingsForSlots(shared, [pla, petg, blue]), Array(3).fill(undefined));
    assert.deepEqual(slicerSettingsForSlots(shared, [pla, { ...pla, id: 'same' }])[0], pla.slicer);

    // Settings can change without a rebuild, but the parts keep the filaments they were built with.
    const state = {
        paintMode: 'autopaint',
        filaments: [pla],
        layerHeight: 0.2,
        slicerFirstLayerHeight: 0.2,
    } as unknown as ThreeDControlsStateShape;
    const settingsNow = (...current: Filament[]) =>
        export3mfOptionsFromState(state, current).filaments?.map(({ slicer }) => slicer);
    assert.deepEqual(settingsNow({ ...pla, color: '#aa0000', slicer: { nozzleTemp: 210 } }), [
        { nozzleTemp: 210 },
    ]);
    assert.deepEqual(settingsNow({ ...red, id: 'pla' }), [undefined]);
    assert.deepEqual(settingsNow(petg), [pla.slicer]);
});

test('profiles, projects and the library carry the settings', () => {
    const slicer: FilamentSlicerSettings = { nozzleTemp: 215 };
    const saved = sanitizeProfileFilament({ ...red, slicer: { ...slicer, bogus: 1 } })!;
    assert.deepEqual(saved, { ...red, slicer });
    assert.ok(!('slicer' in sanitizeProfileFilament(red)!));
    assert.deepEqual(buildProfileExportSnapshot(undefined, [saved], false).filaments, [saved]);
    assert.deepEqual(
        readProjectState({ working3D: { filaments: [saved] } }).working3D.filaments?.[0].slicer,
        slicer
    );

    // A library entry without settings takes a downloaded profile's.
    const entry: LibraryFilament = { ...red, id: 'lib' };
    assert.deepEqual(withFilaments([entry], [[red], [saved]]), [{ ...entry, slicer }]);
    // An opened project never does that: its copy can be from before they were cleared.
    assert.deepEqual(withFilaments([entry], [[saved]], false), [entry]);
    assert.deepEqual(withFilaments([], [[saved]], false)[0].slicer, slicer);
    // Its own settings win over an older copy's, in every list.
    const library = [{ ...entry, slicer: { nozzleTemp: 220 } }];
    assert.equal(withFilaments(library, [[saved]]), library);
    assert.deepEqual(withLibrarySlicerSettings([saved, blue], library), [
        { ...red, slicer: { nozzleTemp: 220 } },
        blue,
    ]);
    const current = [{ ...red, slicer: { nozzleTemp: 220 } }];
    assert.equal(withLibrarySlicerSettings(current, library), current);
    // Clearing them in the library clears every copy.
    assert.deepEqual(applyLibraryEdit([saved, blue], library[0], entry), [red, blue]);
});
