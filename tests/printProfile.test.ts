import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { strToU8, unzipSync, zipSync, strFromU8 } from 'fflate';
import type { PrintProfile, PrintProfileSettings } from '../src/types/index.ts';
import {
    buildSettingsReducer,
    createBuildSettings,
    sameBuildSettings,
} from '../src/lib/buildSettings.ts';
import { exportObjectTo3MFBlob, type Export3MFOptions } from '../src/lib/export3mf.ts';
import {
    currentProfileSettings,
    parsePrintProfileFile,
    printProfileFile,
    readPrintProfile,
    readPrintProfileSettings,
    recommendedStrength,
    samePrintProfile,
} from '../src/lib/printProfile.ts';
import { applyPrintProfile, profileFitsHeads } from '../src/lib/printProfileSlicerSettings.ts';
import { loadPrintProfiles, savePrintProfiles } from '../src/lib/printProfileStorage.ts';
import {
    loadPrintSettingsFromStorage,
    PRINT_SETTINGS_STORAGE_KEY,
    printSettingsRecord,
} from '../src/lib/printSettingsStorage.ts';
import { readProjectState } from '../src/lib/projectFile.ts';
import { applySlicerPresetLinks } from '../src/lib/slicerPresetLinks.ts';
import { readSlicerProject, slicerProjectPresets } from '../src/lib/slicerProjectPresets.ts';
import { STORAGE_KEYS } from '../src/lib/storageKeys.ts';

const U1 = 'Snapmaker U1 (0.4 nozzle)';
const U1_FINE = '0.08mm Standard @Snapmaker U1 (0.4 nozzle)';

/** The keys that matter, as Snapmaker Orca 2.4.2 saves them for a preset based on a system one. */
const savedConfig = {
    printer_settings_id: U1,
    print_settings_id: 'My U1 fine',
    filament_settings_id: ['Generic PLA @U1 0.4 nozzle', 'Generic PLA @U1 0.4 nozzle'],
    inherits_group: [U1_FINE, '', '', ''],
    different_settings_to_system: ['outer_wall_speed;seam_position', '', '', 'print_host'],
    nozzle_diameter: ['0.4', '0.4', '0.4', '0.4'],
    layer_height: '0.08',
    initial_layer_print_height: '0.2',
    outer_wall_speed: ['77'],
    seam_position: 'back',
    print_host: '192.168.1.20',
};

const linked: PrintProfileSettings = slicerProjectPresets(savedConfig).settings;

function cubes(colors: readonly string[]) {
    const group = new THREE.Group();
    colors.forEach((color, index) => {
        const mesh = new THREE.Mesh(
            new THREE.BoxGeometry(10, 10, 1),
            new THREE.MeshBasicMaterial({ color })
        );
        mesh.position.z = index;
        mesh.userData.nozzleIndex = index + 1;
        group.add(mesh);
    });
    return group;
}

async function exported(options: Export3MFOptions, colors: readonly string[] = ['#ff0000']) {
    const blob = await exportObjectTo3MFBlob(cubes(colors), options);
    const files = unzipSync(new Uint8Array(await blob.arrayBuffer()));
    return {
        settings: JSON.parse(strFromU8(files['Metadata/project_settings.config'])) as Record<
            string,
            unknown
        >,
        application: /name="Application">([^<]*)</.exec(strFromU8(files['3D/3dmodel.model']))?.[1],
        objectLayerHeight: /key="layer_height" value="([^"]*)"/.exec(
            strFromU8(files['Metadata/model_settings.config'])
        )?.[1],
    };
}

test('without a print profile a 3MF brings only its own settings', async () => {
    const plain = await exported({ layerHeight: 0.12, firstLayerHeight: 0.2 });
    assert.deepEqual(plain.settings, {
        layer_height: '0.12',
        initial_layer_print_height: '0.2',
        wall_loops: '1',
        sparse_infill_density: '100%',
        sparse_infill_pattern: 'alignedrectilinear',
        printer_model: 'Kromacut',
        printer_settings_id: 'Kromacut 0.4 nozzle',
        nozzle_diameter: ['0.4'],
        printable_height: '300',
        filament_colour: ['#FF0000'],
        filament_type: ['PLA'],
        filament_settings_id: ['Generic PLA @Kromacut 0.4 nozzle'],
        filament_vendor: ['Generic'],
        filament_diameter: ['1.75'],
        printer_variant: '0.4',
        before_layer_change_gcode: ';BEFORE_LAYER_CHANGE\n;[layer_z]\nG92 E0\n',
        filament_is_support: ['0'],
    });
    assert.equal(plain.application, 'Kromacut_Print');
    assert.deepEqual(
        await exported({ layerHeight: 0.12, firstLayerHeight: 0.2, printProfile: null }),
        plain
    );
});

// Snapmaker Orca 2.4.2 refused to slice these files, and picking the U1 for them loaded its 0.2
// nozzle and that nozzle's layer heights, which can skip a whole filament.
test('a 3MF without linked presets slices as it is and keeps its nozzle and layer height', async () => {
    const heights = { layerHeight: 0.12, firstLayerHeight: 0.2 };
    const colors = ['#000000', '#c81e1e', '#f0c828', '#ffffff'];
    for (const options of [
        heights,
        { ...heights, printProfile: { nozzle: 0.6 } },
        { ...heights, extruderCount: 4 },
    ] as Export3MFOptions[]) {
        const { settings, objectLayerHeight } = await exported(options, colors);
        const nozzle = options.printProfile ? '0.6' : '0.4';
        assert.match(String(settings.before_layer_change_gcode), /^G92 E0$/m);
        assert.equal(settings.printer_variant, nozzle);
        assert.equal((settings.nozzle_diameter as string[])[0], nozzle);
        assert.equal((settings.filament_colour as string[]).length, 4);
        assert.deepEqual(
            settings.filament_is_support,
            options.extruderCount ? undefined : ['0', '0', '0', '0']
        );
        assert.equal(objectLayerHeight, '0.12');
    }
});

test('a 3MF with linked presets leaves those settings to the presets', async () => {
    for (const extruderCount of [undefined, 4]) {
        const { settings, objectLayerHeight } = await exported(
            { layerHeight: 0.12, firstLayerHeight: 0.2, printProfile: linked, extruderCount },
            ['#000000', '#c81e1e', '#f0c828', '#ffffff']
        );
        assert.equal(settings.printer_settings_id, U1);
        assert.equal('printer_variant' in settings, false);
        assert.equal('filament_is_support' in settings, false);
        // Multi-head files have always written the reset.
        assert.equal('before_layer_change_gcode' in settings, extruderCount !== undefined);
        assert.equal(objectLayerHeight, undefined);
    }
});

test('settings a profile leaves unset are left out of the 3MF', async () => {
    const { settings, application } = await exported({
        layerHeight: 0.12,
        firstLayerHeight: 0.2,
        printProfile: {},
    });
    for (const key of ['wall_loops', 'sparse_infill_density', 'sparse_infill_pattern']) {
        assert.equal(key in settings, false, key);
    }
    for (const key of ['brim_type', 'brim_width', 'enable_prime_tower', 'line_width']) {
        assert.equal(key in settings, false, key);
    }
    // The geometry is built on these, so the slicer always gets them.
    assert.equal(settings.layer_height, '0.12');
    assert.equal(settings.initial_layer_print_height, '0.2');
    // Settings without the user's presets would replace them in Bambu Studio.
    assert.equal(application, 'Kromacut_Print');
});

test('a profile writes the settings it has, and the layer heights stay the model’s', async () => {
    const { settings } = await exported({
        layerHeight: 0.1,
        firstLayerHeight: 0.24,
        printProfile: {
            nozzle: 0.6,
            layerHeight: 0.3,
            firstLayerHeight: 0.3,
            lineWidth: 0.62,
            walls: 2,
            infill: 80,
            brim: 'outer_only',
            brimWidth: 4.5,
            primeTower: false,
        },
    });
    assert.equal(settings.layer_height, '0.1');
    assert.equal(settings.initial_layer_print_height, '0.24');
    assert.equal(settings.wall_loops, '2');
    assert.equal(settings.sparse_infill_density, '80%');
    assert.equal('sparse_infill_pattern' in settings, false);
    assert.equal(settings.brim_type, 'outer_only');
    assert.equal(settings.brim_width, '4.5');
    assert.equal(settings.enable_prime_tower, '0');
    assert.equal(settings.line_width, '0.62');
    assert.equal(settings.outer_wall_line_width, '0.62');
    // The first layer keeps the slicer's width.
    assert.equal('initial_layer_line_width' in settings, false);
    assert.deepEqual(settings.nozzle_diameter, ['0.6']);
    assert.equal(settings.printer_settings_id, 'Kromacut 0.6 nozzle');
    assert.equal('different_settings_to_system' in settings, false);
});

test('linked presets list every changed setting, so the slicer keeps the rest', async () => {
    const { settings, application } = await exported({
        layerHeight: 0.08,
        firstLayerHeight: 0.2,
        printProfile: { ...linked, walls: 1, infill: 100, brim: 'no_brim' },
    });
    assert.equal(settings.printer_settings_id, U1);
    assert.equal(settings.print_settings_id, 'My U1 fine');
    assert.deepEqual(settings.filament_settings_id, ['Generic PLA @U1 0.4 nozzle']);
    // [process, filament, printer]: the user's own preset links to the system one below it.
    assert.deepEqual(settings.inherits_group, [U1_FINE, '', '']);
    assert.deepEqual(settings.different_settings_to_system, [
        'brim_type;initial_layer_print_height;layer_height;outer_wall_speed;seam_position;' +
            'sparse_infill_density;sparse_infill_pattern;wall_loops',
        '',
        '',
    ]);
    assert.deepEqual(settings.outer_wall_speed, ['77']);
    assert.equal(settings.seam_position, 'back');
    // Bambu Studio reads settings only from files that carry its name.
    assert.match(application ?? '', /^BambuStudio-02\./);
});

test('pauses for swaps by hand keep the linked presets and their pause G-code (#450)', async () => {
    const swapPauses = { startHex: '#ff0000', swaps: [] };
    const byHand = await exported({ printProfile: linked, swapPauses });
    // By hand, the object itself carries the layer height too.
    assert.deepEqual(byHand, {
        ...(await exported({ printProfile: linked })),
        objectLayerHeight: byHand.settings.layer_height,
    });
    const unlinked = await exported({ printProfile: { walls: 2 }, swapPauses });
    assert.equal(unlinked.settings.machine_pause_gcode, 'M600');
    assert.equal(unlinked.settings.wall_loops, '2');
    assert.match(unlinked.application ?? '', /^BambuStudio-02\./);
});

test('another nozzle than the linked printer’s is written for each of its nozzles', () => {
    const settings: Record<string, unknown> = { nozzle_diameter: ['0.4'], filament_colour: ['#1'] };
    const same = applyPrintProfile(settings, { ...linked, nozzle: 0.4 });
    assert.deepEqual(same.printer?.changedKeys, []);
    const other = applyPrintProfile(settings, { ...linked, nozzle: 0.6 });
    assert.deepEqual(other.printer?.changedKeys, ['nozzle_diameter']);
    assert.deepEqual(settings.nozzle_diameter, ['0.6', '0.6', '0.6', '0.6']);
});

test('a printer with fewer nozzles than heads is not linked, the rest still applies', async () => {
    const oneNozzle = {
        ...linked,
        slicer: { ...linked.slicer!, nozzles: [0.4] },
        brim: 'no_brim' as const,
    };
    assert.equal(profileFitsHeads(oneNozzle, 4), false);
    assert.equal(profileFitsHeads(oneNozzle, 0), true);
    assert.equal(profileFitsHeads(linked, 4), true);
    const { settings, application } = await exported({
        extruderCount: 4,
        layerHeight: 0.08,
        firstLayerHeight: 0.2,
        printProfile: oneNozzle,
    });
    assert.equal(settings.printer_settings_id, 'Kromacut 0.4 nozzle');
    assert.equal('print_settings_id' in settings, false);
    assert.equal(settings.brim_type, 'no_brim');
    assert.equal((settings.nozzle_diameter as string[]).length, 4);
    assert.equal(application, 'Kromacut_Print');
});

test('preset links write nothing without a link and never name a preset as its own parent', () => {
    const settings: Record<string, unknown> = {
        printer_settings_id: 'p',
        filament_settings_id: ['a', 'b'],
    };
    applySlicerPresetLinks(settings, { filaments: [undefined, undefined] });
    assert.deepEqual(settings, { printer_settings_id: 'p', filament_settings_id: ['a', 'b'] });
    applySlicerPresetLinks(settings, {
        filaments: [
            undefined,
            { preset: 'Mine', parent: 'Mine', changedKeys: ['temp', 'fan', 'temp'] },
        ],
    });
    assert.deepEqual(settings, {
        printer_settings_id: 'p',
        filament_settings_id: ['a', 'Mine'],
        inherits_group: ['', '', '', ''],
        different_settings_to_system: ['', '', 'fan;temp', ''],
    });
});

test('a slicer project gives its presets, nozzles and layer heights', async () => {
    const file = new Blob([
        zipSync({
            'Metadata/project_settings.config': strToU8(JSON.stringify(savedConfig)),
            '3D/3dmodel.model': strToU8('<model/>'),
        }) as Uint8Array<ArrayBuffer>,
    ]);
    assert.deepEqual(await readSlicerProject(file), {
        name: 'My U1 fine',
        settings: {
            slicer: {
                // The printer's network address stays out of the profile.
                printer: { name: U1, values: {} },
                process: {
                    name: 'My U1 fine',
                    parent: U1_FINE,
                    values: { outer_wall_speed: ['77'], seam_position: 'back' },
                },
                filament: { name: 'Generic PLA @U1 0.4 nozzle', values: {} },
                nozzles: [0.4, 0.4, 0.4, 0.4],
            },
            nozzle: 0.4,
            layerHeight: 0.08,
            firstLayerHeight: 0.2,
        },
    });
    await assert.rejects(readSlicerProject(new Blob(['not a zip'])), /invalid/);
    await assert.rejects(
        readSlicerProject(
            new Blob([zipSync({ 'a.txt': strToU8('a') }) as Uint8Array<ArrayBuffer>])
        ),
        /invalid/
    );
});

test('a preset saved inside a project links the system preset below it', () => {
    const { slicer } = slicerProjectPresets({
        ...savedConfig,
        print_settings_id: `${U1_FINE}(fox.3mf)`,
    }).settings;
    assert.deepEqual(slicer?.process, {
        name: U1_FINE,
        values: { outer_wall_speed: ['77'], seam_position: 'back' },
    });
    for (const printer of ['Kromacut 0.4 nozzle', 'Kromacut 0.4 nozzle(fox.3mf)', '']) {
        assert.throws(
            () => slicerProjectPresets({ ...savedConfig, printer_settings_id: printer }),
            /noPreset/
        );
    }
    // The user's own preset may well be named after Kromacut.
    const own = slicerProjectPresets({ ...savedConfig, print_settings_id: 'My Kromacut 0.08' });
    assert.equal(own.settings.slicer?.process.name, 'My Kromacut 0.08');
    assert.throws(
        () => slicerProjectPresets({ ...savedConfig, different_settings_to_system: undefined }),
        /noPreset/
    );
});

test('a profile keeps the print bed for the preview and never writes it into a 3MF', async () => {
    const printable_area = ['0x0', '250x0', '250x210', '0x210'];
    const { settings } = slicerProjectPresets({ ...savedConfig, printable_area });
    assert.deepEqual(settings, { ...linked, bed: { width: 250, depth: 210 } });
    assert.deepEqual(readPrintProfileSettings(settings), settings);
    assert.deepEqual(
        readPrintProfileSettings({ ...linked, bed: { width: 250, depth: 5 } }),
        readPrintProfileSettings(linked)
    );
    const [withBed, without] = await Promise.all(
        [settings, linked].map((printProfile) =>
            exported({ layerHeight: 0.12, firstLayerHeight: 0.2, printProfile })
        )
    );
    assert.deepEqual(withBed, without);
});

test('a printer with different nozzles keeps them', () => {
    const nozzle_diameter = ['0.4', '0.6', '0.4', '0.6'];
    const { settings } = slicerProjectPresets({ ...savedConfig, nozzle_diameter });
    assert.equal(settings.nozzle, undefined);
    // Not listed as changed, so the slicer takes them from the printer's preset.
    const written: Record<string, unknown> = {
        filament_colour: ['#1'],
        nozzle_diameter: ['0.4'],
    };
    const { printer } = applyPrintProfile(written, settings);
    assert.equal(printer?.changedKeys.includes('nozzle_diameter'), false);
    assert.deepEqual(written.nozzle_diameter, ['0.4']);
});

test('the filament preset keeps its changes only when there is one value per filament', () => {
    const config = {
        ...savedConfig,
        filament_settings_id: ['My PLA', 'Other'],
        inherits_group: [U1_FINE, 'Generic PLA', '', ''],
        different_settings_to_system: ['', 'nozzle_temperature', '', ''],
        nozzle_temperature: ['213', '220'],
    };
    assert.deepEqual(slicerProjectPresets(config).settings.slicer?.filament, {
        name: 'My PLA',
        parent: 'Generic PLA',
        values: { nozzle_temperature: '213' },
    });
    assert.deepEqual(
        slicerProjectPresets({ ...config, nozzle_temperature: ['213', '213', '220', '220'] })
            .settings.slicer?.filament,
        { name: 'Generic PLA', values: {} }
    );
    const settings: Record<string, unknown> = { filament_colour: ['#1', '#2', '#3'] };
    const links = applyPrintProfile(settings, slicerProjectPresets(config).settings);
    assert.deepEqual(settings.nozzle_temperature, ['213', '213', '213']);
    assert.deepEqual(links.filament, {
        preset: 'My PLA',
        parent: 'Generic PLA',
        changedKeys: ['nozzle_temperature'],
    });
});

test('unusable saved settings are left out one by one', () => {
    assert.deepEqual(
        readPrintProfileSettings({
            nozzle: 99,
            layerHeight: '0.2',
            firstLayerHeight: 0.2,
            walls: 1.6,
            infill: -1,
            brim: 'spiral',
            primeTower: 'yes',
            slicer: { printer: { name: 'P' }, nozzles: [0.4] },
            later: 1,
        }),
        { firstLayerHeight: 0.2, walls: 2 }
    );
    const values = readPrintProfileSettings({
        slicer: {
            printer: {
                name: 'P',
                values: {
                    printhost_apikey: 'secret',
                    printhost_password: 'secret',
                    printer_settings_id: 'x',
                    'bad key;': '1',
                    machine_start_gcode: 'G28',
                    post_process: ['/me/x.sh'],
                    nested: { a: 1 },
                },
            },
            process: { name: 'Q', values: { huge: 'x'.repeat(300_000), z_small: '1' } },
            filament: {
                name: 'F',
                values: {
                    filament_colour: '#123456',
                    fan: ['1', '2'],
                    nozzle_diameter: '5',
                    nozzle_temperature: '213',
                },
            },
            nozzles: [0.4],
        },
    }).slicer;
    assert.deepEqual(values?.printer.values, { machine_start_gcode: 'G28' });
    assert.deepEqual(values?.process.values, {});
    assert.deepEqual(values?.filament?.values, { nozzle_temperature: '213' });
    assert.equal(readPrintProfile({ id: 'a', name: '  ' }), null);
    assert.equal(readPrintProfile(null), null);
});

const profile: PrintProfile = {
    id: 'one',
    name: 'U1 fine',
    settings: readPrintProfileSettings({ ...linked, walls: 1, brimWidth: 5 }),
};

test('.kprint files round-trip and refuse other files', () => {
    const text = printProfileFile([profile]);
    assert.deepEqual(parsePrintProfileFile(text), [
        { name: profile.name, settings: profile.settings },
    ]);
    const file = JSON.parse(text) as Record<string, unknown>;
    assert.throws(() => parsePrintProfileFile(JSON.stringify({ ...file, version: 2 })), /version/);
    for (const bad of ['', '[]', '{}', JSON.stringify({ ...file, profiles: [] })]) {
        assert.throws(() => parsePrintProfileFile(bad), /invalid/);
    }
});

test('the panel’s values win over the profile’s, but only where the profile sets them', () => {
    const panel = { layerHeight: 0.1, slicerFirstLayerHeight: 0.3, ditherLineWidth: 0.5 };
    assert.deepEqual(currentProfileSettings({ layerHeight: 0.08, walls: 2 }, panel), {
        layerHeight: 0.1,
        walls: 2,
    });
    assert.deepEqual(currentProfileSettings({ firstLayerHeight: 0.2, lineWidth: 0.42 }, panel), {
        firstLayerHeight: 0.3,
        lineWidth: 0.5,
    });
    assert.deepEqual(recommendedStrength(), { walls: 1, infill: 100 });
    assert.deepEqual(recommendedStrength({ walls: 3 }), { walls: 3, infill: 100 });
});

function withStorage(run: (data: Map<string, string>) => void) {
    const names = ['localStorage', 'window'] as const;
    const before = names.map((name) => Object.getOwnPropertyDescriptor(globalThis, name));
    const data = new Map<string, string>();
    const localStorage = {
        getItem: (key: string) => data.get(key) ?? null,
        setItem: (key: string, value: string) => data.set(key, value),
        removeItem: (key: string) => data.delete(key),
    };
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: localStorage });
    Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage } });
    try {
        run(data);
    } finally {
        names.forEach((name, index) => {
            const descriptor = before[index];
            if (descriptor) Object.defineProperty(globalThis, name, descriptor);
            else Reflect.deleteProperty(globalThis, name);
        });
    }
}

test('saved profiles survive a reload, damage and a newer Kromacut', () => {
    withStorage((data) => {
        assert.deepEqual(loadPrintProfiles(), []);
        assert.equal(savePrintProfiles([profile, { ...profile, name: 'Copy' }]), true);
        assert.deepEqual(loadPrintProfiles(), [profile]);

        data.set(STORAGE_KEYS.printProfiles, '{broken');
        assert.deepEqual(loadPrintProfiles(), []);
        assert.equal(savePrintProfiles([profile]), true);
        assert.equal(data.get(STORAGE_KEYS.printProfilesUnreadable), '{broken');

        const newer = JSON.stringify({ version: 2, profiles: [profile], later: true });
        data.set(STORAGE_KEYS.printProfiles, newer);
        assert.deepEqual(loadPrintProfiles(), [profile]);
        assert.equal(savePrintProfiles([]), false);
        assert.equal(data.get(STORAGE_KEYS.printProfiles), newer);
    });
});

test('print settings and projects saved before print profiles load without one', () => {
    withStorage((data) => {
        const old = { version: 1, layerHeight: 0.08, slicerFirstLayerHeight: 0.24, pixelSize: 0.2 };
        data.set(PRINT_SETTINGS_STORAGE_KEY, JSON.stringify(old));
        const loaded = loadPrintSettingsFromStorage()!;
        assert.equal('printProfile' in loaded, false);
        const settings = createBuildSettings(null, loaded);
        assert.equal(settings.printProfile, null);
        assert.equal(settings.layerHeight, 0.08);
        assert.equal('printProfile' in printSettingsRecord(settings), false);

        data.set(
            PRINT_SETTINGS_STORAGE_KEY,
            JSON.stringify(printSettingsRecord({ ...loaded, printProfile: profile }))
        );
        assert.deepEqual(loadPrintSettingsFromStorage()?.printProfile, profile);
    });
    assert.equal('printProfile' in readProjectState({ print: { layerHeight: 0.1 } }).print, false);
    assert.deepEqual(
        readProjectState({ print: { layerHeight: 0.1, printProfile: profile } }).print.printProfile,
        profile
    );
});

test('a newer build’s stored profile is kept until the user picks another', () => {
    const newerProfile = { ...profile, later: true };
    const stored = JSON.stringify({ version: 2, layerHeight: 0.1, printProfile: newerProfile });
    const settings = {
        layerHeight: 0.1,
        slicerFirstLayerHeight: 0.2,
        pixelSize: 0.1,
        smoothMeshingStrength: 'none' as const,
        filamentSwaps: 'automatic' as const,
    };
    const kept = printSettingsRecord({ ...settings, printProfile: profile }, stored);
    assert.deepEqual(kept.printProfile, newerProfile);
    assert.equal(
        'printProfile' in printSettingsRecord({ ...settings, printProfile: null }, stored),
        false
    );
});

test('the profile counts as a project change and resets with the print settings', () => {
    const plain = createBuildSettings();
    const chosen = { ...plain, printProfile: profile };
    assert.equal(sameBuildSettings(plain, chosen), false);
    assert.equal(
        sameBuildSettings(chosen, { ...plain, printProfile: structuredClone(profile) }),
        true
    );
    assert.equal(samePrintProfile(profile, { ...profile, name: 'Other' }), false);
    assert.equal(buildSettingsReducer(chosen, { type: 'resetPrintSettings' }).printProfile, null);
});
