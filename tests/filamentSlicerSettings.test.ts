import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import type { Filament, FilamentSlicerSettings } from '../src/types/index.ts';
import { exportObjectTo3MFBlob, type Export3MFOptions } from '../src/lib/export3mf.ts';
import {
    applyLibraryEdit,
    followLibrary,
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

    // The heads' filament ids tell two spools of one color apart.
    const { projectSettings: spools } = await exportLayers(
        ['#ff0000', '#ff0000'],
        {
            extruderCount: 3,
            headFilamentIds: ['pla', 'petg', ''],
            filaments: [
                { ...red, id: 'petg', slicer: { nozzleTemp: 235 } },
                { ...red, id: 'pla', slicer: { nozzleTemp: 205 } },
                // An imported id can be empty, like the unused head's.
                { ...blue, id: '', slicer: { nozzleTemp: 260 } },
            ],
        },
        [1, 2]
    );
    assert.deepEqual(spools.nozzle_temperature, ['205', '235', '200']);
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

test('a filament that names the print profile’s own preset gets it as installed', async () => {
    const colors = ['#ff0000', '#0000ff'];
    const links = async (parent: string | undefined, filaments: Filament[]) => {
        const preset = { name: 'Mine', values: {} };
        const filament = { name: 'PLA', values: { filament_cost: '20' }, parent };
        const { projectSettings } = await exportLayers(colors, {
            printProfile: {
                slicer: { printer: preset, process: preset, filament, nozzles: [0.4] },
            },
            filaments,
        });
        const slots = (key: string) => (projectSettings[key] as string[]).slice(1, 3);
        assert.deepEqual(projectSettings.filament_settings_id, ['PLA', 'PLA']);
        return [slots('inherits_group'), slots('different_settings_to_system')];
    };
    const named = (filament: Filament) => ({ ...filament, slicer: { profile: 'PLA' } });
    for (const parent of [undefined, 'System PLA']) {
        assert.deepEqual(await links(parent, [named(red), blue]), [
            ['PLA', parent ?? ''],
            ['', 'filament_cost'],
        ]);
    }
    // The first slot changes the preset itself, so the second needs a copy.
    assert.deepEqual(await links(undefined, [red, named(blue)]), [
        ['', ''],
        ['filament_cost', 'default_filament_colour'],
    ]);
    // A copy of a user's own preset is filled from its parent, so it lists the changes.
    assert.deepEqual(await links('System PLA', [red, named(blue)]), [
        ['System PLA', 'System PLA'],
        ['filament_cost', 'filament_cost'],
    ]);
});

test('with swaps by hand, the whole print uses its starting filament’s settings', async () => {
    // Imported profiles can have short colors.
    for (const startHex of ['#ff0000', '#f00']) {
        const { projectSettings: settings } = await exportLayers(['#ff0000', '#ffffff'], {
            layerHeight: 0.2,
            firstLayerHeight: 0.2,
            swapPauses: { startHex, swaps: [{ layer: 2, color: '#ffffff' }] },
            filaments: [
                { ...red, color: startHex, slicer: { nozzleTemp: 210 } },
                { ...blue, color: '#ffffff', slicer: { nozzleTemp: 245 } },
            ],
        });
        assert.deepEqual(settings.filament_colour, ['#FF0000']);
        assert.deepEqual(settings.nozzle_temperature, ['210']);
    }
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
    // Uniform Flat Paint keys hold a color, which can also be a filament's id.
    const flat = [{ color: 'FF0000', materialKey: 'flat-paint:color:#FF0000' }];
    const trap = { ...blue, id: '#FF0000', slicer: { nozzleTemp: 260 } };
    assert.deepEqual(slicerSettingsForSlots(flat, [trap, pla]), [pla.slicer]);
    for (const id of ['#FF0000', 'flat-paint:color:#FF0000']) {
        assert.deepEqual(slicerSettingsForSlots(flat, [{ ...petg, id }, pla]), [undefined], id);
    }
    const shared = [{ color: 'FF0000' }, { color: '0000FF' }, { color: undefined }];
    assert.deepEqual(slicerSettingsForSlots(shared, [pla, petg, blue]), Array(3).fill(undefined));
    assert.deepEqual(slicerSettingsForSlots(shared, [pla, { ...pla, id: 'same' }])[0], pla.slicer);
});

test('a built model follows its filaments’ library entries, not the working list’s ids', () => {
    const slicer = { nozzleTemp: 210 };
    const entry: LibraryFilament = { ...red, id: 'lib' };
    // Another profile's filament can have the same row id as the built one.
    const other: LibraryFilament = { ...blue, id: red.id, slicer: { nozzleTemp: 260 } };
    const now = followLibrary([red], [entry, other]);
    assert.deepEqual(now([other, { ...entry, slicer }]), [{ ...red, slicer }]);
    // Renaming and recoloring keep the entry's id; a new Red is another filament.
    const renamed = { ...entry, name: 'Fire', color: '#aa0000', slicer };
    assert.deepEqual(now([{ ...entry, id: 'new' }, renamed]), [{ ...red, slicer }]);
    // Cleared settings are gone; a deleted entry leaves the filament as built.
    const built = { ...red, slicer };
    assert.deepEqual(followLibrary([built], [entry])([entry]), [red]);
    assert.deepEqual(followLibrary([built], [entry])([other]), [built]);
    // Not even another Red takes the place of a deleted entry.
    assert.deepEqual(followLibrary([built], [entry])([{ ...entry, id: 'new' }]), [built]);
    assert.deepEqual(followLibrary([built], [])([entry]), [red]);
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
