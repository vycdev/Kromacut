/**
 * Fixed base layer under the Auto-paint stack (#95): prediction, filler, slab
 * layouts, multi-head routing, swap plans and saved settings.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { generateAutoLayers, hexToRgb, rgbToLab } from '../src/lib/autoPaint.ts';
import { deltaE2000 } from '../src/lib/colorDifference.ts';
import {
    createPriorEffectiveOpticsModel,
    predictEffectiveAutoPaintColor,
} from '../src/lib/effectiveOptics.ts';
import { createHiddenLayerCounter } from '../src/lib/fillerFilament.ts';
import {
    baseLayerCount,
    describeBaseLayer,
    standardMappingFloor,
    effectiveBaseFilamentId,
    normalizeBaseFilamentId,
} from '../src/lib/baseLayer.ts';
import {
    applyMultiHeadFiller,
    hiddenFillerLayers,
    resolveFillerChoice,
    sharedFillerLayers,
    sharedFillerSwapLayers,
    type FillerLayer,
} from '../src/lib/fillerFilament.ts';
import {
    buildFlatPaintLayout,
    faceDownBaseExtraThickness,
    layoutFilamentColumns,
} from '../src/lib/flatPaint.ts';
import { createFlatPaintSolidMesher } from '../src/lib/flatPaintMeshing.ts';
import { getMultiHeadRoutingPlan, multiHeadBuildSnapshot } from '../src/lib/multiHeadBuild.ts';
import { readProjectState } from '../src/lib/projectFile.ts';
import { buildSwapPlan } from '../src/lib/swapPlan.ts';
import type { Filament } from '../src/types/index.ts';
import {
    createBufferGeometryFromMeshData,
    export3mfArchive,
    parseMeshObjects,
    tagPartExportUserData,
} from './helpers/archive3mf.ts';
import { NO_YIELD_OPTIONS } from './helpers/meshAssertions.ts';
import { improvingAnalysisFixture } from './helpers/improvingMultiHeadFixture.ts';

const FILAMENTS: Filament[] = [
    { id: 'black', color: '#101010', td: 0.08, name: 'Black' },
    { id: 'yellow', color: '#E8D020', td: 0.6, name: 'Yellow' },
    { id: 'white', color: '#F4F4F4', td: 0.45, name: 'White' },
];
const SWATCHES = ['#101010', '#7A6A20', '#E8D020', '#F4F4F4'].map((hex) => ({ hex, count: 10 }));
const LAYER_HEIGHT = 0.08;
const FIRST_LAYER = 0.16;

const run = (baseFilamentId?: string | null, enhanced = false) =>
    generateAutoLayers(
        FILAMENTS,
        SWATCHES,
        LAYER_HEIGHT,
        FIRST_LAYER,
        undefined,
        enhanced,
        false,
        { algorithm: 'balanced' },
        undefined,
        baseFilamentId
    );

// ---------------------------------------------------------------------------
// Prediction
// ---------------------------------------------------------------------------

test('a base layer is one first layer under the stack, which is planned over it', () => {
    const none = run();
    const based = run('white');
    const [base, firstOverBase] = based.finalStack.layers;
    assert.equal(base.filamentId, 'white');
    assert.equal(base.thickness, FIRST_LAYER);
    assert.equal(base.surfaceEligible, true);
    assert.equal(based.finalStack.settings.baseFilamentId, 'white');
    assert.equal(baseLayerCount(based.finalStack), 1);
    assert.equal(none.finalStack.settings.baseFilamentId, undefined);
    assert.equal(baseLayerCount(none.finalStack), 0);

    // The base zone is only one first layer; without a base the darkest
    // filament is an opaque foundation instead.
    assert.equal(based.finalStack.zones[0].minimumThickness, FIRST_LAYER);
    assert.equal(based.finalStack.zones[1].filamentId, 'black');
    assert.equal(based.finalStack.zones[1].minimumThickness, undefined);
    assert.equal(based.filamentOrder[0], 'white');
    assert.equal(based.layers[0].filamentId, 'white');

    // A thin black layer over the white base is predicted lighter than black:
    // the base shows through it.
    const black = rgbToLab(hexToRgb('#101010')).L;
    const overBase = based.finalStack.palette[1].predictedLab[0];
    assert.equal(firstOverBase.filamentId, 'black');
    assert.ok(overBase > black + 5, `black over white is lighter: L ${overBase} vs ${black}`);
    assert.notEqual(based.finalStack.fingerprint, none.finalStack.fingerprint);
});

test('the optimizer plans over the base, and caches it apart from no base', () => {
    const none = run(null, true);
    const based = run('white', true);
    assert.equal(based.finalStack.layers[0].filamentId, 'white');
    assert.equal(based.finalStack.layers[0].thickness, FIRST_LAYER);
    assert.equal(based.finalStack.settings.baseFilamentId, 'white');
    assert.notEqual(based.finalStack.fingerprint, none.finalStack.fingerprint);
    // The same request again is deterministic.
    assert.equal(run('white', true).finalStack.fingerprint, based.finalStack.fingerprint);
});

test('a base that is also the first planned filament keeps its opaque foundation', () => {
    const none = run();
    const based = run('black');
    assert.equal(none.finalStack.layers[0].filamentId, 'black');
    assert.deepEqual(
        based.finalStack.layers.map((layer) => [layer.filamentId, layer.endHeight]),
        none.finalStack.layers.map((layer) => [layer.filamentId, layer.endHeight])
    );
    assert.deepEqual(
        based.finalStack.palette.map((entry) => entry.predictedColor.hex),
        none.finalStack.palette.map((entry) => entry.predictedColor.hex)
    );
    assert.equal(based.finalStack.settings.baseFilamentId, 'black');
});

test('an unknown base ID is no base', () => {
    assert.equal(run('deleted').finalStack.fingerprint, run().finalStack.fingerprint);
    assert.equal(run('').finalStack.fingerprint, run().finalStack.fingerprint);
});

test('Max Height includes the base layer', () => {
    const capped = generateAutoLayers(
        FILAMENTS,
        SWATCHES,
        LAYER_HEIGHT,
        FIRST_LAYER,
        0.48,
        false,
        false,
        { algorithm: 'balanced' },
        undefined,
        'white'
    );
    assert.equal(capped.finalStack.layers[0].filamentId, 'white');
    assert.ok(capped.totalHeight <= 0.48 + 1e-9);
});

test('standard mapping puts the darkest pixels on the darkest surface above a light base', () => {
    assert.equal(standardMappingFloor(run().finalStack), 0);
    // A base that the sequence starts on anyway changes nothing.
    assert.equal(run('black').finalStack.settings.baseZoneAdded, undefined);
    assert.equal(standardMappingFloor(run('black').finalStack), 0);
    assert.equal(run('white').finalStack.settings.baseZoneAdded, true);
    // Red starts this sequence, and gray over it reads darker than red: picking
    // red as the base must not lift every pixel onto the gray top.
    const redGray = (base?: string) =>
        generateAutoLayers(
            [
                { id: 'red', color: '#FF0000', td: 0.08 },
                { id: 'gray', color: '#555555', td: 0.2 },
            ],
            [{ hex: '#FF0000' }, { hex: '#555555' }],
            LAYER_HEIGHT,
            FIRST_LAYER,
            undefined,
            false,
            false,
            { algorithm: 'balanced' },
            undefined,
            base
        ).finalStack;
    assert.equal(redGray().layers[0].filamentId, 'red');
    assert.equal(redGray('red').settings.baseFilamentId, 'red');
    assert.equal(standardMappingFloor(redGray('red')), 0);
    assert.deepEqual(
        redGray('red').layers.map((layer) => layer.filamentId),
        redGray().layers.map((layer) => layer.filamentId)
    );
    const based = run('white').finalStack;
    const floor = standardMappingFloor(based);
    assert.ok(floor > FIRST_LAYER, `floor ${floor} is above the white base`);
    const darkest = Math.min(
        ...based.palette
            .filter((entry) => entry.surfaceEligible !== false)
            .map((e) => e.predictedLab[0])
    );
    const atFloor = based.palette.find((entry) => Math.abs(entry.height - floor) < 1e-9)!;
    assert.equal(atFloor.predictedLab[0], darkest);
});

test('Print Instructions describe the base from the built stack', () => {
    const based = run('white');
    assert.deepEqual(describeBaseLayer(based.finalStack, FILAMENTS), {
        filamentId: 'white',
        hex: '#F4F4F4',
        name: 'White',
        thickness: FIRST_LAYER,
    });
    assert.equal(describeBaseLayer(run().finalStack, FILAMENTS), undefined);
});

// ---------------------------------------------------------------------------
// Saved settings
// ---------------------------------------------------------------------------

test('stored base IDs are normalized; unknown or deleted IDs act as None', () => {
    assert.equal(normalizeBaseFilamentId('white'), 'white');
    assert.equal(normalizeBaseFilamentId(''), null);
    assert.equal(normalizeBaseFilamentId(7), null);
    assert.equal(normalizeBaseFilamentId(null), null);
    // Long imported IDs are kept whole, so they never match another filament.
    assert.equal(normalizeBaseFilamentId('x'.repeat(300))!.length, 300);
    assert.equal(effectiveBaseFilamentId('white', FILAMENTS), 'white');
    assert.equal(effectiveBaseFilamentId('deleted', FILAMENTS), null);
    assert.equal(effectiveBaseFilamentId(null, FILAMENTS), null);
});

test('projects save and reopen the base filament', () => {
    assert.equal(
        readProjectState({ working3D: { baseFilamentId: 'white' } }).working3D.baseFilamentId,
        'white'
    );
    // An unknown ID is kept as saved data and acts as None where it is used.
    assert.equal(
        readProjectState({ working3D: { baseFilamentId: 'deleted' } }).working3D.baseFilamentId,
        'deleted'
    );
    assert.equal(
        readProjectState({ working3D: { baseFilamentId: 3 } }).working3D.baseFilamentId,
        null
    );
    assert.equal('baseFilamentId' in readProjectState({}).working3D, false);
});

// ---------------------------------------------------------------------------
// Filler
// ---------------------------------------------------------------------------

test('the filler judges columns with their base and never relabels it', () => {
    // Thin white layers over a black base: as an opaque backing a yellow
    // filler looks hidden, but over the base it shifts the color by ΔE > 1.
    const optics = createPriorEffectiveOpticsModel([
        { id: 'black', color: '#111111', td: 0.08 },
        { id: 'white', color: '#F4F4F4', td: 0.35 },
        { id: 'red', color: '#D01C1C', td: 0.2 },
        { id: 'yellow', color: '#E8D020', td: 0.6 },
    ]);
    const column: FillerLayer[] = [
        { filamentId: 'black', thickness: 0.16 },
        { filamentId: 'white', thickness: 0.08 },
        { filamentId: 'white', thickness: 0.08 },
        { filamentId: 'red', thickness: 0.08 },
        { filamentId: 'red', thickness: 0.08 },
    ];
    const original = predictEffectiveAutoPaintColor(optics, column)!;
    const replaced = (n: number) => [
        column[0],
        ...column.slice(1, 1 + n).map((layer) => ({ ...layer, filamentId: 'yellow' })),
        ...column.slice(1 + n),
    ];
    const shift = (n: number) =>
        deltaE2000(original, predictEffectiveAutoPaintColor(optics, replaced(n))!);
    // Judged without the base, two layers look hidden; over the base they are not.
    assert.equal(hiddenFillerLayers(optics, 'yellow', column.slice(1)), 2);
    assert.ok(shift(2) > 1, `ΔE ${shift(2)}`);
    const hidden = hiddenFillerLayers(optics, 'yellow', column, 1, 1);
    assert.ok(hidden < 2);
    for (let n = 1; n <= hidden; n++) assert.ok(shift(n) <= 1, `n=${n} ΔE ${shift(n)}`);
    // A base-only column has nothing to hide.
    assert.equal(hiddenFillerLayers(optics, 'yellow', column.slice(0, 1), 1, 1), -1);

    // Shared swap: columns of only the base do not limit the filler, and it
    // is counted from the first layer above the base.
    const layer = (filamentId: string, surfaceEligible = true) => ({
        filamentId,
        thickness: 0.08,
        surfaceEligible,
    });
    const stack = {
        settings: { baseFilamentId: 'white' },
        layers: [layer('white'), layer('black', false), layer('black'), layer('red')],
    };
    const calls: string[][] = [];
    const shared = sharedFillerLayers(stack, (layers) => {
        calls.push(layers.map((entry) => entry.filamentId));
        return layers.length - 2;
    });
    assert.equal(shared, 1);
    assert.deepEqual(calls, [
        ['white', 'black', 'black'],
        ['white', 'black', 'black', 'red'],
    ]);
});

test('a filler may be the base filament; the first planned filament is still Auto', () => {
    const based = run('white');
    const firstPlanned = based.finalStack.layers[1].filamentId;
    assert.equal(resolveFillerChoice('white', FILAMENTS, based.finalStack)?.filamentId, 'white');
    assert.equal(resolveFillerChoice(firstPlanned, FILAMENTS, based.finalStack), null);
});

test('with a base, the shared swap plan starts on the base, then the filler', () => {
    const layers = [
        { filamentColor: '#F4F4F4', startHeight: 0, endHeight: 0.16 },
        { filamentColor: '#101010', startHeight: 0.16, endHeight: 0.4 },
        { filamentColor: '#D01C1C', startHeight: 0.4, endHeight: 0.8 },
    ];
    assert.deepEqual(sharedFillerSwapLayers(layers, 0.32, '#808080', 0.16), [
        { filamentColor: '#F4F4F4', startHeight: 0, endHeight: 0.16 },
        { filamentColor: '#808080', startHeight: 0.16, endHeight: 0.32 },
        { filamentColor: '#101010', startHeight: 0.32, endHeight: 0.4 },
        { filamentColor: '#D01C1C', startHeight: 0.4, endHeight: 0.8 },
    ]);
    // A filler in the base filament continues the base without a swap.
    assert.deepEqual(sharedFillerSwapLayers(layers, 0.32, '#f4f4f4', 0.16), [
        { filamentColor: '#F4F4F4', startHeight: 0, endHeight: 0.32 },
        { filamentColor: '#101010', startHeight: 0.32, endHeight: 0.4 },
        { filamentColor: '#D01C1C', startHeight: 0.4, endHeight: 0.8 },
    ]);

    const finalStackLayers = [0.16, 0.24, 0.32, 0.4, 0.48].map((endHeight) => ({ endHeight }));
    const plan = buildSwapPlan({
        colorOrder: [],
        colorSliceHeights: [],
        filtered: [],
        layerHeight: LAYER_HEIGHT,
        slicerFirstLayerHeight: FIRST_LAYER,
        paintMode: 'autopaint',
        autoPaintLayers: layers,
        finalStackLayers,
        filler: { hex: '#808080', sharedLayers: 2, startLayer: 1 },
    });
    assert.deepEqual(
        plan.map((entry) =>
            entry.type === 'start' ? ['start', entry.swatch.hex] : [entry.swatch.hex, entry.layer]
        ),
        [
            ['start', '#F4F4F4'],
            ['#808080', 2],
            ['#101010', 4],
            ['#D01C1C', 5],
        ]
    );
});

test('multi-head filler starts above the base layer', () => {
    const { state, analysis } = improvingAnalysisFixture();
    const filaments = [...state.filaments, { id: 'gray', color: '#808080', td: 0.5 }];
    const built = multiHeadBuildSnapshot({ ...state, filaments, multiHeadCount: 4 }, analysis);
    const original = getMultiHeadRoutingPlan(built)!;
    const result = applyMultiHeadFiller(
        built,
        { filamentId: 'gray', hex: '#808080', name: 'Gray', startLayer: 1 },
        () => 2
    );
    const plan = getMultiHeadRoutingPlan(result.state)!;
    const gray = plan.filaments.findIndex((filament) => filament.id === 'gray');
    const ends = result.filler.colorLayers!;
    assert.equal(result.filler.startLayer, 1);
    assert.ok(Object.keys(ends).length > 0);
    for (const [hex, path] of plan.colorLayerFilaments) {
        const end = ends[hex] ?? 0;
        assert.ok(end <= 3, `${hex} ends at ${end}`);
        const before = original.colorLayerFilaments.get(hex)!;
        assert.equal(path[0], before[0], `${hex} base layer keeps its filament`);
        path.forEach((filament, layer) => {
            if (layer >= 1 && layer < end) assert.equal(filament, gray, `${hex} ${layer}`);
            else assert.equal(filament, before[layer], `${hex} ${layer} unchanged`);
        });
    }
});

// ---------------------------------------------------------------------------
// Flat Paint slabs
// ---------------------------------------------------------------------------

const WIDTH = 3;
const HEIGHT = 3;
const LAYER_COUNTS = Uint16Array.from({ length: WIDTH * HEIGHT }, (_, i) => i + 1);
const STACK = ['white', 'black', 'black', 'red', 'red', 'gray', 'gray', 'red', 'black'];
const HEX: Record<string, string> = {
    white: '#F4F4F4',
    black: '#101010',
    red: '#D01C1C',
    gray: '#808080',
};
const CARRIER = 0.16;

function baseLayout(orientation: 'face-up' | 'face-down', filler: boolean) {
    return buildFlatPaintLayout({
        layerCounts: LAYER_COUNTS,
        width: WIDTH,
        height: HEIGHT,
        layerCount: STACK.length,
        layerHeight: LAYER_HEIGHT,
        carrierThickness: CARRIER,
        orientation,
        firstLayerThickness: FIRST_LAYER,
        layerVirtualHexes: STACK.map((id) => HEX[id]),
        layerFilamentHexes: STACK.map((id) => HEX[id]),
        layerFilamentIds: STACK,
        baseLayer: true,
        // Everything below a column's top hides, so the filler prints as much as it may.
        filler: filler
            ? { hex: '#3070C0', hiddenLayers: (layers) => layers.length - 1 }
            : undefined,
    });
}

for (const orientation of ['face-up', 'face-down'] as const) {
    test(`${orientation} Flat Paint keeps the base as one outer slab; backing sits inside it`, () => {
        for (const filler of [false, true]) {
            const layout = baseLayout(orientation, filler);
            const label = `${orientation}${filler ? ' with filler' : ''}`;
            const slab = layout.parts.filter((part) => part.kind !== 'carrier');
            // The base keeps the first layer's thickness, also at the back.
            const bottom = orientation === 'face-up' ? 0 : layout.totalHeight - FIRST_LAYER;
            const top = orientation === 'face-up' ? FIRST_LAYER : layout.totalHeight;
            const outer = slab.filter(
                (part) => Math.abs(part.baseZ - bottom) < 1e-9 || Math.abs(part.topZ - top) < 1e-9
            );
            // Every pixel's outermost level prints the base, never the filler.
            const covered = new Uint8Array(WIDTH * HEIGHT);
            for (const part of outer) {
                const outerEdge = orientation === 'face-up' ? part.baseZ : part.topZ;
                if (Math.abs(outerEdge - (orientation === 'face-up' ? 0 : top)) > 1e-9) continue;
                assert.equal(part.filamentHex, '#F4F4F4', `${label} ${part.kind}`);
                assert.equal(part.filler, undefined, `${label} base is never filler`);
                part.mask.forEach((value, i) => (covered[i] |= value));
            }
            assert.deepEqual([...covered], Array(WIDTH * HEIGHT).fill(1), label);
            const baseSlabs = slab.filter(
                (entry) => entry.kind === 'zone' && Math.abs(entry.baseZ - bottom) < 1e-9
            );
            assert.ok(baseSlabs.length > 0, `${label} has base slabs`);
            for (const part of baseSlabs) {
                assert.equal(part.filamentHex, '#F4F4F4');
                assert.ok(
                    Math.abs(part.topZ - part.baseZ - FIRST_LAYER) < 1e-9,
                    `${label}: the base is one first layer thick, not ${part.topZ - part.baseZ}`
                );
            }

            // Each column tiles the slab with no gap or overlap.
            const start = orientation === 'face-down' ? CARRIER : 0;
            for (let i = 0; i < WIDTH * HEIGHT; i++) {
                const spans = slab
                    .filter((part) => part.mask[i])
                    .map((part) => [part.baseZ, part.topZ])
                    .sort((a, b) => a[0] - b[0]);
                let z = start;
                for (const [from, to] of spans) {
                    assert.ok(Math.abs(from - z) < 1e-9, `${label} pixel ${i} at ${z}`);
                    z = to;
                }
                assert.ok(Math.abs(z - layout.totalHeight) < 1e-9, `${label} pixel ${i} top`);
            }
            if (filler) {
                assert.ok(
                    slab.some((part) => part.filler),
                    `${label} prints filler`
                );
                const fillerBacking = slab.filter((part) => part.kind === 'backing' && part.filler);
                assert.ok(fillerBacking.length > 0, `${label} backing can be filler`);
            } else {
                assert.ok(
                    slab
                        .filter((part) => part.kind === 'backing')
                        .every((part) => part.filamentHex === '#F4F4F4'),
                    `${label} backing is the base filament`
                );
            }
        }
    });

    test(`${orientation} Flat Paint with a base exports closed solids, one 3MF object per filament`, async () => {
        const layout = baseLayout(orientation, true);
        const columns = layoutFilamentColumns(layout.parts, LAYER_COUNTS.length);
        const meshSolid = await createFlatPaintSolidMesher(
            LAYER_COUNTS,
            WIDTH,
            HEIGHT,
            0.4,
            'medium',
            NO_YIELD_OPTIONS
        );
        const root = new THREE.Group();
        for (const filament of columns.filaments) {
            const mesh = await meshSolid(
                { levels: columns.heights, profiles: columns.profiles, runs: filament.runs },
                NO_YIELD_OPTIONS
            );
            root.add(
                tagPartExportUserData(
                    new THREE.Mesh(createBufferGeometryFromMeshData(mesh, true)),
                    filament,
                    { preserveVertexIndices: true }
                )
            );
        }
        const objects = parseMeshObjects((await export3mfArchive(root)).modelXml);
        const groups = new Set(layout.parts.map((part) => part.exportGroup));
        assert.equal(objects.length, groups.size, 'one object per physical filament');
        for (const object of objects) {
            assert.equal(object.topology.badEdgeCount, 0, `${object.name} closed`);
            assert.equal(object.topology.boundaryEdgeCount, 0, `${object.name} boundary`);
            assert.equal(object.topology.overusedEdgeCount, 0, `${object.name} overused`);
        }
    });
}

for (const orientation of ['face-up', 'face-down'] as const) {
    test(`${orientation} Flat Paint filler over a base keeps each column within ΔE 1, backing included`, () => {
        const filaments: Filament[] = [
            { id: 'base', color: '#E7F8E6', td: 0.58 },
            { id: 'green', color: '#09573A', td: 0.08 },
            { id: 'purple', color: '#484098', td: 0.4 },
        ];
        const hex = new Map(filaments.map((filament) => [filament.color, filament.id]));
        const optics = createPriorEffectiveOpticsModel(filaments);
        const stack = ['base', ...Array(10).fill('green')];
        const counts = Uint16Array.from([3, 11]);
        const layout = buildFlatPaintLayout({
            layerCounts: counts,
            width: 2,
            height: 1,
            layerCount: stack.length,
            layerHeight: LAYER_HEIGHT,
            carrierThickness: CARRIER,
            orientation,
            firstLayerThickness: FIRST_LAYER,
            layerVirtualHexes: stack.map((id) => filaments.find((f) => f.id === id)!.color),
            layerFilamentHexes: stack.map((id) => filaments.find((f) => f.id === id)!.color),
            layerFilamentIds: stack,
            baseLayer: true,
            filler: { hex: '#484098', hiddenLayers: createHiddenLayerCounter(optics, 'purple', 1) },
        });
        assert.ok(
            layout.parts.some((part) => part.filler),
            'the filler prints something'
        );
        for (let pixel = 0; pixel < counts.length; pixel++) {
            // The printed column from the base side to the face.
            const parts = layout.parts
                .filter((part) => part.kind !== 'carrier' && part.mask[pixel])
                .sort((a, b) => a.baseZ - b.baseZ);
            if (orientation === 'face-down') parts.reverse();
            const printed = parts.map((part) => ({
                filamentId: part.filler ? 'purple' : hex.get(part.filamentHex.toUpperCase())!,
                thickness: part.topZ - part.baseZ,
            }));
            // Without the filler, backing prints the base filament and
            // hidden layers their own green.
            const reference = printed.map((layer, index) => ({
                ...layer,
                filamentId:
                    parts[index].kind === 'backing'
                        ? 'base'
                        : parts[index].filler
                          ? 'green'
                          : layer.filamentId,
            }));
            assert.ok(parts.length > 0);
            const shift = deltaE2000(
                predictEffectiveAutoPaintColor(optics, reference)!,
                predictEffectiveAutoPaintColor(optics, printed)!
            );
            assert.ok(shift <= 1, `${orientation} pixel ${pixel}: ΔE ${shift.toFixed(3)}`);
        }
    });
}

test('the face-down base keeps the first layer thickness on the regular-layer grid', () => {
    assert.ok(Math.abs(faceDownBaseExtraThickness(0.16, 0.08) - 0.08) < 1e-9);
    assert.ok(Math.abs(faceDownBaseExtraThickness(0.2, 0.12) - 0.12) < 1e-9);
    assert.equal(faceDownBaseExtraThickness(0.08, 0.08), 0);
    assert.equal(faceDownBaseExtraThickness(0.16, 0), 0);
});
