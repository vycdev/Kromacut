import assert from 'node:assert/strict';
import test from 'node:test';

import {
    HeadCapacityError,
    batchCalibrationTiles,
    calibrationWedgeStartLayer,
    headPauseCount,
    planCalibrationTileHeads,
    planHeadLoads,
    planSequentialStackHeads,
    sequentialLayerHead,
} from '../src/lib/calibrationHeadPlan.ts';
import { generateCalibration3mf } from '../src/lib/generateCalibrationPrint.ts';
import { generateStackMatrix3mf } from '../src/lib/stackMatrixExport.ts';
import { buildStackMatrixCalibration } from '../src/lib/stackMatrixCalibration.ts';
import * as proof from '../src/lib/paletteProof.ts';
import * as proofExport from '../src/lib/paletteProofExport.ts';
import {
    assertRawExportObjectIsManifold,
    parseMeshObjects,
    parseModelSettingsPartExtruders,
    read3mfArchive,
} from './helpers/archive3mf.ts';
import { buildPaletteProofSnapshot } from './helpers/paletteProofFixture.ts';
import { makeFilament } from './helpers/appearanceFixtures.ts';

const wedgeOptions = {
    layerHeight: 0.08,
    firstLayerHeight: 0.2,
    maxLayers: 10,
    baseLayers: 5,
    patchSize: 12,
    gap: 1.5,
};

const COLORS: Record<string, string> = {
    black: '#111111',
    white: '#F4F4F4',
    red: '#DD3333',
    orange: '#FF8800',
    yellow: '#FFDD33',
    green: '#33AA55',
    cyan: '#22BBCC',
    blue: '#3366DD',
    purple: '#8844CC',
};

function tile(filamentId: string, baseFilamentId = 'black') {
    return {
        filamentId,
        color: COLORS[filamentId],
        baseFilamentId,
        baseColor: COLORS[baseFilamentId],
        name: `${filamentId} over ${baseFilamentId}`,
    };
}

const profile = Object.entries(COLORS).map(([id, color]) => ({ id, color, name: id }));

/** Every phase's filaments must be loaded on the heads planned for them. */
function assertPlanCoversPhases(
    plan: ReturnType<typeof planHeadLoads>,
    phases: { startLayer: number; filamentIds: string[] }[]
) {
    assert.equal(plan.phaseHeads.length, phases.length);
    phases.forEach((phase, index) => {
        const event = [...plan.events].reverse().find((e) => e.startLayer <= phase.startLayer)!;
        for (const id of phase.filamentIds) {
            const head = plan.phaseHeads[index].get(id);
            assert.ok(head, `phase ${index} has a head for ${id}`);
            assert.equal(event.loads[head - 1], id, `head ${head} holds ${id} in phase ${index}`);
        }
    });
}

test('head planner covers as many phases as fit before each pause', () => {
    const phases = [
        { startLayer: 1, filamentIds: ['a'] },
        { startLayer: 3, filamentIds: ['b'] },
        { startLayer: 5, filamentIds: ['c'] },
        { startLayer: 7, filamentIds: ['d'] },
        { startLayer: 9, filamentIds: ['a'] },
    ];
    const plan = planHeadLoads(phases, 3);
    assertPlanCoversPhases(plan, phases);
    // a, b, c fit on 3 heads; d needs one pause, and a must still be loaded after it.
    assert.equal(headPauseCount(plan), 1);
    assert.equal(plan.events[1].startLayer, 7);
    assert.deepEqual(plan.events[0].loads, ['a', 'b', 'c']);
    assert.ok(plan.events[1].loads.includes('a'));
    assert.equal(plan.events[1].changed.filter(Boolean).length, 1);
});

test('head planner keeps loaded filaments on their heads and evicts the furthest next use', () => {
    const phases = ['a', 'b', 'c', 'a', 'b', 'd', 'c'].map((id, index) => ({
        startLayer: index + 1,
        filamentIds: [id],
    }));
    const plan = planHeadLoads(phases, 2);
    assertPlanCoversPhases(plan, phases);
    for (let index = 1; index < plan.events.length; index++) {
        const previous = plan.events[index - 1].loads;
        const event = plan.events[index];
        event.loads.forEach((id, head) => {
            assert.equal(event.changed[head], id !== previous[head]);
        });
        assert.ok(event.changed.some(Boolean), 'a pause reloads at least one head');
    }
});

test('head planner leaves unused heads empty and rejects a phase wider than the heads', () => {
    const plan = planHeadLoads([{ startLayer: 1, filamentIds: ['a', 'b'] }], 4);
    assert.deepEqual(plan.events[0].loads, ['a', 'b', '', '']);
    assert.equal(headPauseCount(plan), 0);
    assert.throws(
        () => planHeadLoads([{ startLayer: 1, filamentIds: ['a', 'b', 'c'] }], 2),
        HeadCapacityError
    );
});

test('HD tiles batch into plates of up to N wedges with one pause at the base top', () => {
    const tiles = ['red', 'orange', 'yellow', 'green', 'cyan', 'blue', 'purple', 'white'].map(
        (id) => tile(id)
    );
    const batches = batchCalibrationTiles(tiles, 4, wedgeOptions);
    assert.equal(batches.length, 2);
    assert.deepEqual(
        batches.flatMap((batch) => batch.tiles.map((t) => t.filamentId)),
        tiles.map((t) => t.filamentId),
        'every tile is printed once, in order'
    );
    const wedgeStart = calibrationWedgeStartLayer(wedgeOptions);
    assert.equal(wedgeStart, 6);
    for (const batch of batches) {
        assert.equal(batch.tiles.length, 4);
        assert.equal(headPauseCount(batch.plan), 1);
        assert.equal(batch.plan.events[1].startLayer, wedgeStart);
        // The base is loaded before printing; spare heads are preloaded with wedge colors.
        assert.ok(batch.plan.events[0].loads.includes('black'));
        assert.equal(batch.plan.events[0].loads.filter(Boolean).length, 4);
        // Only the base head is reloaded at the pause.
        assert.equal(batch.plan.events[1].changed.filter(Boolean).length, 1);
        assert.ok(!batch.plan.events[1].loads.includes('black'));
    }
});

test('HD batch needs no pause when bases and wedges fit on the heads together', () => {
    const plan = planCalibrationTileHeads([tile('red'), tile('blue')], 4, wedgeOptions);
    assert.equal(headPauseCount(plan), 0);
    assert.deepEqual(plan.events[0].loads, ['black', 'red', 'blue', '']);
});

test('HD batching keeps each plate within the heads for bases and wedges separately', () => {
    const tiles = [
        tile('red', 'black'),
        tile('red', 'white'),
        tile('blue', 'black'),
        tile('blue', 'yellow'),
        tile('green', 'purple'),
        tile('cyan', 'orange'),
    ];
    const batches = batchCalibrationTiles(tiles, 2, wedgeOptions);
    for (const batch of batches) {
        const bases = new Set(batch.tiles.map((t) => t.baseFilamentId));
        const wedges = new Set(batch.tiles.map((t) => t.filamentId));
        assert.ok(bases.size <= 2 && wedges.size <= 2);
        assert.ok(headPauseCount(batch.plan) <= 1);
    }
    assert.equal(
        batches.reduce((sum, batch) => sum + batch.tiles.length, 0),
        tiles.length
    );
});

test('multi-head HD 3MF puts parts on physical heads and pauses at the base top', async () => {
    const tiles = ['red', 'orange', 'yellow', 'green'].map((id) => tile(id));
    const plan = planCalibrationTileHeads(tiles, 4, wedgeOptions);
    const blob = await generateCalibration3mf(tiles, wedgeOptions, profile, { heads: 4 });
    const archive = await read3mfArchive(blob);
    const { modelXml, modelSettingsXml, projectSettings } = archive;

    // Exactly N heads, each showing the filament it starts with.
    assert.equal((projectSettings.nozzle_diameter as string[]).length, 4);
    assert.equal((projectSettings.filament_diameter as string[]).length, 4);
    assert.deepEqual(projectSettings.filament_map, ['1', '2', '3', '4']);
    assert.equal(projectSettings.filament_map_mode, 'Manual');
    assert.deepEqual(
        projectSettings.filament_colour,
        plan.events[0].loads.map((id) => COLORS[id].toUpperCase())
    );

    // One base + one wedge part per tile, each on the head the plan chose.
    const meshes = parseMeshObjects(modelXml);
    const extruders = parseModelSettingsPartExtruders(modelSettingsXml);
    assert.equal(meshes.length, tiles.length * 2);
    for (const mesh of meshes) {
        assertRawExportObjectIsManifold(mesh, mesh.name);
        const extruder = extruders.get(mesh.id);
        assert.ok(extruder && extruder >= 1 && extruder <= 4, `${mesh.name} has a head`);
        const isBase = mesh.name === 'Base';
        const filamentId = isBase ? 'black' : mesh.name.split(' ')[0];
        const event = isBase ? plan.events[0] : plan.events[plan.events.length - 1];
        assert.equal(event.loads[extruder - 1], filamentId, `${mesh.name} head`);
        // Materials keep the real filament colors, not the head's starting color.
        assert.equal(profile[mesh.materialIndex].id, filamentId);
    }

    // One M600 pause where the wedge starts: Z of layer 6 = 0.2 + 5 × 0.08.
    const gcode = await archive.readRequiredText('Metadata/custom_gcode_per_layer.xml');
    const pauses = [...gcode.matchAll(/<layer top_z="([^"]+)" type="1"/g)];
    assert.equal(pauses.length, 1);
    assert.equal(Number(pauses[0][1]), 0.6);
    const contentTypes = await archive.readRequiredText('[Content_Types].xml');
    assert.match(contentTypes, /Extension="xml"/);
});

test('multi-head HD 3MF without a needed reload has no pause file', async () => {
    const blob = await generateCalibration3mf([tile('red')], wedgeOptions, profile, {
        heads: 2,
    });
    const archive = await read3mfArchive(blob);
    assert.equal(await archive.readText('Metadata/custom_gcode_per_layer.xml'), null);
    assert.deepEqual(archive.projectSettings.filament_colour, [
        COLORS.black.toUpperCase(),
        COLORS.red.toUpperCase(),
    ]);
});

test('single-nozzle HD 3MF is unchanged without a head count', async () => {
    const blob = await generateCalibration3mf([tile('red')], wedgeOptions, profile);
    const archive = await read3mfArchive(blob);
    assert.equal(archive.projectSettings.nozzle_diameter?.toString(), '0.4');
    assert.equal((archive.projectSettings.filament_colour as string[]).length, profile.length);
    assert.equal(await archive.readText('Metadata/custom_gcode_per_layer.xml'), null);
});

test('Stack Matrix pins each filament to its own head when it fits', async () => {
    const filaments = [
        makeFilament('k', '#111111', 0.1, 'Black'),
        makeFilament('w', '#f4f4f4', 0.5, 'White'),
        makeFilament('r', '#dd3333', 0.3, 'Red'),
    ];
    const record = buildStackMatrixCalibration(filaments, {
        layerHeight: 0.08,
        firstLayerHeight: 0.2,
        stackLayerCount: 2,
        maximumSamples: 9,
        backingFilamentId: 'w',
    });

    const multi = await read3mfArchive(await generateStackMatrix3mf(record, { heads: 4 }));
    assert.equal((multi.projectSettings.nozzle_diameter as string[]).length, 4);
    assert.equal((multi.projectSettings.filament_colour as string[]).length, 4);
    assert.equal((multi.projectSettings.filament_colour as string[])[3], '#FFFFFF');
    assert.equal(await multi.readText('Metadata/custom_gcode_per_layer.xml'), null);
    const meshes = parseMeshObjects(multi.modelXml);
    const extruders = parseModelSettingsPartExtruders(multi.modelSettingsXml);
    for (const mesh of meshes) {
        assertRawExportObjectIsManifold(mesh, mesh.name);
        assert.equal(extruders.get(mesh.id), mesh.materialIndex + 1, `${mesh.name} head`);
    }

    // More filaments than heads keeps the single-nozzle/AMS layout.
    const single = await read3mfArchive(await generateStackMatrix3mf(record, { heads: 2 }));
    assert.equal(single.projectSettings.nozzle_diameter?.toString(), '0.4');
    assert.equal((single.projectSettings.filament_colour as string[]).length, 3);
});

test('Palette Proof plans head reloads for its one-filament-per-layer stack', async () => {
    const snapshot = buildPaletteProofSnapshot(8, 8);
    const spec = proof.buildPaletteProofSpec(snapshot);
    const maxPrefixIndex = Math.max(...spec.cells.map((cell) => cell.prefixIndex));
    const layerIds = snapshot.layers.slice(0, maxPrefixIndex + 1).map((l) => l.filamentId);
    const plan = proofExport.paletteProofHeadPlan(snapshot, spec, 2);
    assert.ok(headPauseCount(plan) >= 1, 'four filaments on two heads need a reload');

    const blob = await proofExport.exportPaletteProof3MF(snapshot, spec, { heads: 2 });
    const archive = await read3mfArchive(blob);
    assert.equal((archive.projectSettings.nozzle_diameter as string[]).length, 2);

    // Every layer part prints on its planned head, and that head holds the
    // layer's filament at that point in the schedule.
    const meshes = parseMeshObjects(archive.modelXml);
    const extruders = parseModelSettingsPartExtruders(archive.modelSettingsXml);
    assert.equal(meshes.length, layerIds.length);
    meshes.forEach((mesh, layerIndex) => {
        assertRawExportObjectIsManifold(mesh, mesh.name);
        const head = sequentialLayerHead(plan, layerIds, layerIndex);
        assert.equal(extruders.get(mesh.id), head, `layer ${layerIndex + 1} head`);
        const event = [...plan.events].reverse().find((e) => e.startLayer <= layerIndex + 1)!;
        assert.equal(event.loads[head - 1], layerIds[layerIndex]);
    });

    const gcode = await archive.readRequiredText('Metadata/custom_gcode_per_layer.xml');
    assert.equal((gcode.match(/type="1"/g) ?? []).length, headPauseCount(plan));
    const instructions = await archive.readRequiredText('Metadata/palette-proof-instructions.txt');
    assert.match(instructions, /Head schedule \(2 heads\):/);
    assert.match(instructions, /Pause before layer \d+, reload:/);

    // Enough heads for every filament: no pauses.
    const roomy = planSequentialStackHeads(layerIds, 4);
    assert.equal(headPauseCount(roomy), 0);
});
