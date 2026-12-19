import assert from 'node:assert/strict';
import test from 'node:test';

import {
    HeadCapacityError,
    batchCalibrationTiles,
    calibrationWedgeStartLayer,
    headPauseCount,
    headPauseLayers,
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

/** Deterministic PRNG so the randomized cases are reproducible. */
function mulberry32(seed: number) {
    return () => {
        seed = (seed + 0x6d2b79f5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/**
 * Fewest pauses for the phases, by dynamic programming over every split into
 * consecutive runs that fit on the heads. Independent of the planner's greedy.
 */
function minimumPauses(sets: string[][], heads: number): number {
    const best: number[] = [0];
    for (let end = 1; end <= sets.length; end++) {
        best[end] = Infinity;
        for (let start = end - 1; start >= 0; start--) {
            const union = new Set(sets.slice(start, end).flat());
            if (union.size > heads) break;
            best[end] = Math.min(best[end], best[start] + 1);
        }
    }
    return sets.length === 0 ? 0 : best[sets.length] - 1;
}

/** Bounds of a parsed 3MF mesh object's vertices along Z. */
function zRange(object: { mesh: { positions: ArrayLike<number> } }) {
    const { positions } = object.mesh;
    let min = Infinity;
    let max = -Infinity;
    for (let index = 2; index < positions.length; index += 3) {
        min = Math.min(min, positions[index]);
        max = Math.max(max, positions[index]);
    }
    return { min, max };
}

// Parsed vertices are float32, so compare within 2e-6 mm.
const near = (actual: number, expected: number, message: string) =>
    assert.ok(Math.abs(actual - expected) < 2e-6, `${message}: ${actual} vs ${expected}`);

test('head planner uses the fewest pauses and only reloads at phase starts', () => {
    const random = mulberry32(58);
    for (let run = 0; run < 400; run++) {
        const heads = 1 + Math.floor(random() * 4);
        const palette = 'abcdefg'.slice(0, 1 + Math.floor(random() * 7)).split('');
        const phases = Array.from({ length: 1 + Math.floor(random() * 12) }, (_, index) => ({
            startLayer: index * 2 + 1,
            // Mostly one filament per phase (Palette Proof), sometimes several (HD bases).
            filamentIds: Array.from(
                { length: 1 + Math.floor(random() * Math.min(heads, 3)) },
                () => palette[Math.floor(random() * palette.length)]
            ),
        }));
        const sets = phases.map((phase) => [...new Set(phase.filamentIds)]);
        const plan = planHeadLoads(phases, heads);
        const label = `run ${run}: ${heads} heads, ${JSON.stringify(sets)}`;
        assertPlanCoversPhases(plan, phases);
        assert.equal(headPauseCount(plan), minimumPauses(sets, heads), label);
        assert.equal(plan.events[0].startLayer, 0, label);
        const starts = new Set(phases.map((phase) => phase.startLayer));
        for (let index = 1; index < plan.events.length; index++) {
            const event = plan.events[index];
            assert.ok(starts.has(event.startLayer), `${label}: pause at a phase start`);
            assert.ok(event.changed.some(Boolean), `${label}: a pause reloads a head`);
            event.loads.forEach((id, head) =>
                assert.equal(event.changed[head], id !== plan.events[index - 1].loads[head], label)
            );
        }
    }
});

test('head planner edge cases: one head, repeated filaments, nothing to plan, bad counts', () => {
    // One head reloads at every change of filament.
    const single = planSequentialStackHeads(['a', 'a', 'b', 'a'], 1);
    assert.deepEqual(
        single.events.map((event) => [event.startLayer, event.loads[0]]),
        [
            [0, 'a'],
            [3, 'b'],
            [4, 'a'],
        ]
    );
    assert.deepEqual(
        headPauseLayers(single, (id) => COLORS.black + id),
        [
            { layer: 3, color: `${COLORS.black}b` },
            { layer: 4, color: `${COLORS.black}a` },
        ]
    );
    // A filament listed twice in one phase takes one head.
    const repeated = planHeadLoads([{ startLayer: 1, filamentIds: ['a', 'a', 'b'] }], 2);
    assert.deepEqual(repeated.events[0].loads, ['a', 'b']);
    // Nothing to print: no loads, no pauses, no batches.
    assert.deepEqual(planHeadLoads([], 2), { heads: 2, events: [], phaseHeads: [] });
    assert.equal(headPauseCount(planHeadLoads([], 2)), 0);
    assert.deepEqual(batchCalibrationTiles([], 4, wedgeOptions), []);
    // Head counts must be positive integers; phases must go up.
    for (const heads of [0, -1, 1.5, Number.NaN]) {
        assert.throws(() => planHeadLoads([], heads), RangeError);
        assert.throws(() => batchCalibrationTiles([tile('red')], heads, wedgeOptions), RangeError);
    }
    assert.throws(
        () =>
            planHeadLoads(
                [
                    { startLayer: 3, filamentIds: ['a'] },
                    { startLayer: 3, filamentIds: ['b'] },
                ],
                2
            ),
        RangeError
    );
});

test('HD on a single head reloads it once, at the first wedge layer', () => {
    const plan = planCalibrationTileHeads([tile('red')], 1, wedgeOptions);
    assert.deepEqual(
        plan.events.map((event) => [event.startLayer, event.loads, event.changed]),
        [
            [0, ['black'], [false]],
            [6, ['red'], [true]],
        ]
    );
});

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
    // Layer 3: c evicts b (next used at 5), not a (next used at 4), and a stays on H1.
    // Layer 5: b and d replace a and c, which are not needed again before layer 7.
    assert.deepEqual(
        plan.events.map(({ startLayer, loads, changed }) => ({ startLayer, loads, changed })),
        [
            { startLayer: 0, loads: ['a', 'b'], changed: [false, false] },
            { startLayer: 3, loads: ['a', 'c'], changed: [false, true] },
            { startLayer: 5, loads: ['b', 'd'], changed: [true, true] },
            { startLayer: 7, loads: ['c', 'd'], changed: [true, false] },
        ]
    );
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
    // The marker is the top of the first wedge layer: one layer above the base top,
    // where every wedge part starts.
    const baseTop = Math.max(...meshes.filter((m) => m.name === 'Base').map((m) => zRange(m).max));
    near(baseTop, 0.2 + 4 * 0.08, 'base top');
    for (const mesh of meshes.filter((m) => m.name !== 'Base')) {
        near(zRange(mesh).min, baseTop, `${mesh.name} starts on the base`);
    }
    near(Number(pauses[0][1]), baseTop + wedgeOptions.layerHeight, 'pause marker');
    const contentTypes = await archive.readRequiredText('[Content_Types].xml');
    assert.match(contentTypes, /Extension="xml"/);
});

test('multi-head HD pause follows the printable first layer when it is thinner than a layer', async () => {
    // A first layer under the layer height prints at the layer height, for the base
    // and for the slicer, so the pause stays on the wedge's first layer.
    const options = { ...wedgeOptions, layerHeight: 0.2, firstLayerHeight: 0.1 };
    const tiles = ['red', 'orange'].map((id) => tile(id));
    const archive = await read3mfArchive(
        await generateCalibration3mf(tiles, options, profile, { heads: 2 })
    );
    assert.equal(Number(archive.projectSettings.initial_layer_print_height), 0.2);
    const meshes = parseMeshObjects(archive.modelXml);
    const baseTop = Math.max(...meshes.filter((m) => m.name === 'Base').map((m) => zRange(m).max));
    near(baseTop, 1.0, 'base top');
    const gcode = await archive.readRequiredText('Metadata/custom_gcode_per_layer.xml');
    const topZ = Number(/top_z="([^"]+)"/.exec(gcode)![1]);
    near(topZ, baseTop + options.layerHeight, 'pause marker');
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
    const runs = layerIds
        .filter((id, index) => index === 0 || id !== layerIds[index - 1])
        .map((id) => [id]);
    assert.equal(headPauseCount(plan), minimumPauses(runs, 2), 'fewest pauses');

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

    // Each M600 marker is the top of the layer the reload is for, and that layer's
    // part starts exactly one layer below it: the pause lands between the two layers.
    const gcode = await archive.readRequiredText('Metadata/custom_gcode_per_layer.xml');
    const markers = [...gcode.matchAll(/top_z="([^"]+)" type="1"[^>]*layer (\d+)\)/g)].map(
        (match) => ({ topZ: Number(match[1]), layer: Number(match[2]) })
    );
    const pauseLayers = plan.events.slice(1).map((event) => event.startLayer);
    assert.deepEqual(
        markers.map((marker) => marker.layer),
        pauseLayers
    );
    const layerHeight = Number(archive.projectSettings.layer_height);
    const firstLayerHeight = Number(archive.projectSettings.initial_layer_print_height);
    for (const marker of markers) {
        near(marker.topZ, firstLayerHeight + (marker.layer - 1) * layerHeight, 'marker Z');
        near(zRange(meshes[marker.layer - 1]).min, marker.topZ - layerHeight, 'layer start');
    }
    // The instructions list the same pauses, in order.
    const instructions = await archive.readRequiredText('Metadata/palette-proof-instructions.txt');
    assert.match(instructions, /Head schedule \(2 heads\):/);
    assert.deepEqual(
        [...instructions.matchAll(/Pause before layer (\d+), reload:/g)].map((m) => Number(m[1])),
        pauseLayers
    );

    // Enough heads for every filament: no pauses.
    const roomy = planSequentialStackHeads(layerIds, 4);
    assert.equal(headPauseCount(roomy), 0);
});
