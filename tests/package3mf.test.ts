import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import {
    applySingleHeadFilamentSettings,
    baseProjectSettings,
    modelSettingsObjectXml,
    modelSettingsXml,
    modelStartTag,
    Package3mfWriter,
    plateXml,
} from '../src/lib/package3mf.ts';
import { randomUuid } from '../src/lib/uuid.ts';

test('the package writer declares overrides and numbers extra relationships after rel1', async () => {
    const pkg = new Package3mfWriter({
        overrides: [{ partName: '/Metadata/a.json', contentType: 'application/json' }],
        relationships: [{ target: '/Metadata/thumbnail.png', type: 'urn:thumbnail' }],
    });
    pkg.addModel('<model/>');
    pkg.addMetadata('a.json', '{}');
    const files = unzipSync(new Uint8Array(await pkg.finish().arrayBuffer()));
    assert.match(
        strFromU8(files['[Content_Types].xml']),
        / <Override PartName="\/Metadata\/a\.json" ContentType="application\/json"\/>\n<\/Types>$/
    );
    assert.match(
        strFromU8(files['_rels/.rels']),
        / <Relationship Target="\/Metadata\/thumbnail\.png" Id="rel2" Type="urn:thumbnail"\/>\n<\/Relationships>$/
    );
    assert.equal(strFromU8(files['Metadata/a.json']), '{}');
});

test('the package writer keeps the model before Metadata/ and requires one', () => {
    const empty = new Package3mfWriter();
    assert.throws(() => empty.finish(), /no model/);
    const late = new Package3mfWriter();
    late.addMetadata('kromacut.config', '');
    assert.throws(() => late.addModel('<model/>'), /before Metadata/);
    const twice = new Package3mfWriter();
    twice.addModel('<model/>');
    assert.throws(() => twice.addModel('<model/>'), /already written/);
});

test('project settings start from the layer heights and one slot per color', () => {
    const settings = baseProjectSettings(0.12, 0.24);
    assert.equal(settings.layer_height, '0.12');
    assert.equal(settings.initial_layer_print_height, '0.24');
    applySingleHeadFilamentSettings(settings, ['#111111', '#EEEEEE']);
    assert.deepEqual(settings.filament_colour, ['#111111', '#EEEEEE']);
    assert.deepEqual(settings.filament_diameter, ['1.75', '1.75']);
    assert.deepEqual(settings.filament_vendor, ['Generic', 'Generic']);
    // Without layer heights the slicer defaults stay.
    assert.equal(baseProjectSettings().layer_height, '0.2');
});

test('model settings list each object instance on plate 1', () => {
    const xml = modelSettingsXml(
        modelSettingsObjectXml(4, 'A & B', undefined, '') + modelSettingsObjectXml(5, 'C', 2, ''),
        plateXml([4, 5], 'Metadata/plate_1.png')
    );
    assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8"\?>\n<config>\n <object id="4">\n/);
    assert.match(xml, /value="A &amp; B"/);
    assert.equal(xml.match(/key="extruder"/g)?.length, 1);
    assert.equal(xml.match(/<model_instance>/g)?.length, 2);
    assert.match(xml, /key="thumbnail_file" value="Metadata\/plate_1\.png"/);
    assert.match(xml, / <\/plate>\n<\/config>$/);
});

test('every model declares the slicer namespaces', () => {
    for (const tag of [modelStartTag(), modelStartTag('xmlns:K="urn:k"')]) {
        assert.match(tag, /xmlns:slic3rpe="http:\/\/schemas\.slic3r\.org\/3mf\/2017\/06"/);
        assert.match(tag, /xmlns:BambuStudio="http:\/\/schemas\.bambulab\.com\/package\/2021"/);
        assert.match(tag, / requiredextensions="p">$/);
    }
    assert.match(modelStartTag('xmlns:K="urn:k"'), / xmlns:K="urn:k" requiredextensions/);
    assert.match(
        randomUuid(),
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
    );
});
