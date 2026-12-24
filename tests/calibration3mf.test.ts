import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import {
    calibrationArchive,
    calibrationAssembly,
    calibrationPart,
    materialXml,
    meshXml,
} from '../src/lib/calibration3mf.ts';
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

async function entries(blob: Blob): Promise<Record<string, string>> {
    const files = unzipSync(new Uint8Array(await blob.arrayBuffer()));
    return Object.fromEntries(
        Object.entries(files).map(([name, bytes]) => [name, strFromU8(bytes)])
    );
}

test('a calibration archive is a 3MF package with the main export layout', async () => {
    const blob = await calibrationArchive(MODEL, SETTINGS, ['#111111'], 0.08, 0.2);
    assert.equal(blob.type, 'model/3mf');
    const files = await entries(blob);
    assert.deepEqual(Object.keys(files), [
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
    assert.equal(files['3D/3dmodel.model'], MODEL);
    assert.equal(files['Metadata/model_settings.config'], SETTINGS);
    assert.match(files['[Content_Types].xml'], /<Default Extension="model" /);
    assert.match(
        files['_rels/.rels'],
        /Target="\/3D\/3dmodel\.model" Id="rel0"[\s\S]*Target="\/Metadata\/model_settings\.config" Id="rel1"/
    );
    const settings = JSON.parse(files['Metadata/project_settings.config']);
    assert.equal(settings.layer_height, '0.08');
    assert.equal(settings.initial_layer_print_height, '0.2');
    assert.deepEqual(settings.filament_colour, ['#111111']);
    assert.deepEqual(settings.filament_type, ['PLA']);
});

test('a calibration archive slices without a printer picked in the slicer', async () => {
    const colors = ['#111111', '#EEEEEE'];
    for (const heads of [undefined, { heads: 2 }]) {
        const files = await entries(
            await calibrationArchive(MODEL, SETTINGS, colors, 0.08, 0.2, undefined, heads)
        );
        const settings = JSON.parse(files['Metadata/project_settings.config']);
        assert.match(settings.before_layer_change_gcode, /^G92 E0$/m);
        assert.equal(settings.printer_variant, '0.4');
        assert.deepEqual(settings.filament_is_support, heads ? undefined : ['0', '0']);
    }
});

test('a Stack Matrix archive carries its record as declared JSON', async () => {
    const matrix = { schemaVersion: 1, id: 'stack-matrix-test' } as unknown as Parameters<
        typeof calibrationArchive
    >[5];
    const files = await entries(
        await calibrationArchive(MODEL, SETTINGS, ['#111111', '#EEEEEE'], 0.08, 0.2, matrix)
    );
    assert.deepEqual(JSON.parse(files['Metadata/kromacut-stack-matrix.json']), matrix);
    assert.match(
        files['[Content_Types].xml'],
        /<Override PartName="\/Metadata\/kromacut-stack-matrix\.json" ContentType="application\/json"\/>/
    );
});

test('a multi-head calibration archive declares its heads and reload pauses', async () => {
    const files = await entries(
        await calibrationArchive(MODEL, SETTINGS, ['#111111', '#dd3333'], 0.08, 0.2, undefined, {
            heads: 2,
            pauses: [{ layer: 4, color: '#FF8800' }],
        })
    );
    const settings = JSON.parse(files['Metadata/project_settings.config']);
    assert.deepEqual(settings.filament_colour, ['#111111', '#DD3333']);
    assert.deepEqual(settings.nozzle_diameter, ['0.4', '0.4']);
    assert.deepEqual(settings.filament_diameter, ['1.75', '1.75']);
    const gcode = files['Metadata/custom_gcode_per_layer.xml'];
    assert.ok(gcode, 'pause file');
    assert.match(gcode, /type="1"|PausePrint|M600/);
});

test('a multi-head calibration archive needs one slot per head', async () => {
    await assert.rejects(
        calibrationArchive(MODEL, SETTINGS, ['#111111'], 0.08, 0.2, undefined, { heads: 2 }),
        RangeError
    );
});

test('calibration parts name their extruder slot and material in both files', () => {
    const part = calibrationPart(3, 'Red & "Orange"', 2, '<mesh/>', 4);
    assert.match(
        part.object,
        /^<object id="3" p:UUID="[0-9a-f-]{36}" type="model" pid="1" pindex="4" name="Red &amp; &quot;Orange&quot;"><mesh\/><\/object>$/
    );
    assert.equal(
        part.settings,
        '  <part id="3" subtype="normal_part">\n' +
            '   <metadata key="name" value="Red &amp; &quot;Orange&quot;"/>\n' +
            '   <metadata key="extruder" value="2"/>\n' +
            '  </part>\n'
    );
    // The material defaults to the slot's.
    assert.match(calibrationPart(5, 'Base', 3, '').object, / pindex="2" /);

    const assembly = calibrationAssembly(9, 'Tile <1>', [3, 5]);
    assert.match(assembly, /^<object id="9" p:UUID="[^"]+" type="model" name="Tile &lt;1&gt;">/);
    assert.equal(assembly.match(/<component objectid="(\d+)"/g)?.length, 2);
    const uuids = [...assembly.matchAll(/p:UUID="([^"]+)"/g)].map((match) => match[1]);
    assert.equal(new Set(uuids).size, uuids.length, 'UUIDs are unique');
});

test('calibration mesh XML writes fixed-precision vertices and indexed triangles', async () => {
    const xml = await meshXml(
        { vertices: [0, 0, 0, 1.23456789, 0, 0, 0, 2, 0.5], triangles: [0, 1, 2] },
        4
    );
    assert.equal(
        xml,
        '<mesh><vertices>' +
            '<vertex x="0.0000" y="0.0000" z="0.0000"/>' +
            '<vertex x="1.2346" y="0.0000" z="0.0000"/>' +
            '<vertex x="0.0000" y="2.0000" z="0.5000"/>' +
            '</vertices><triangles><triangle v1="0" v2="1" v3="2"/></triangles></mesh>'
    );
    assert.equal(
        materialXml('A "B"', '#aabbcc'),
        '<base name="A &quot;B&quot;" displaycolor="#AABBCCFF"/>'
    );
});
