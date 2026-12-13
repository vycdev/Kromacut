import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { deltaE2000 } from '../src/lib/colorDifference.ts';
import {
    createPriorEffectiveOpticsModel,
    predictEffectiveAutoPaintColor,
    predictEffectiveRecipeColor,
} from '../src/lib/effectiveOptics.ts';
import {
    FILLER_MAX_DELTA_E,
    FILLER_PART_NAME,
    applyFillerToBuild,
    applyMultiHeadFiller,
    createHiddenLayerCounter,
    effectiveFillerFilamentId,
    fillerSharePercent,
    formatFillerDelta,
    hiddenFillerLayers,
    normalizeFillerFilamentId,
    resolveFillerChoice,
    sharedFillerLayers,
    sharedFillerSwapLayers,
    summarizeLayoutFiller,
    type FillerLayer,
} from '../src/lib/fillerFilament.ts';
import {
    buildFlatPaintLayout,
    layoutFilamentColumns,
    type FlatPaintLayout,
} from '../src/lib/flatPaint.ts';
import { createFlatPaintSolidMesher } from '../src/lib/flatPaintMeshing.ts';
import type { MeshData } from '../src/lib/meshing.ts';
import {
    getMultiHeadRoutingPlan,
    multiHeadBuildSnapshot,
    multiHeadExportOptions,
    resolveNozzleIndex,
} from '../src/lib/multiHeadBuild.ts';
import { buildMultiHeadSchedule } from '../src/lib/multiHeadSchedule.ts';
import { buildRegionStackLayout } from '../src/lib/regionStacks.ts';
import type { FinalPrintableStackSnapshot } from '../src/types/appearance.ts';
import type { Filament, RegionStack } from '../src/types/index.ts';
import {
    createBufferGeometryFromMeshData,
    export3mfArchive,
    parseMeshObjects,
    tagPartExportUserData,
} from './helpers/archive3mf.ts';
import { NO_YIELD_OPTIONS } from './helpers/meshAssertions.ts';
import { improvingAnalysisFixture } from './helpers/improvingMultiHeadFixture.ts';

const FILAMENTS: Filament[] = [
    { id: 'black', color: '#111111', td: 0.08, name: 'Black PLA' },
    { id: 'white', color: '#F4F4F4', td: 0.35, name: 'White PLA' },
    { id: 'red', color: '#D01C1C', td: 0.2, name: 'Red PLA' },
    { id: 'gray', color: '#808080', td: 0.15, name: 'Gray PLA' },
];
const OPTICS = createPriorEffectiveOpticsModel(FILAMENTS);
const ID_BY_HEX = new Map(FILAMENTS.map((filament) => [filament.color.toUpperCase(), filament.id]));
const HEX_BY_ID = new Map(FILAMENTS.map((filament) => [filament.id, filament.color]));

const LAYER_HEIGHT = 0.1;
const FIRST_LAYER = 0.2;
const CARRIER = 0.2;

const column = (...runs: Array<[string, number]>): FillerLayer[] =>
    runs.map(([filamentId, thickness]) => ({ filamentId, thickness }));

function shift(fillerId: string, layers: readonly FillerLayer[]) {
    const original = predictEffectiveAutoPaintColor(OPTICS, layers)!;
    return (from: number) => {
        const color = predictEffectiveRecipeColor(OPTICS, fillerId, layers.slice(from));
        return color ? deltaE2000(original, color) : Infinity;
    };
}

test('hidden layers keep every column within ΔE 1 and never include the top layer', () => {
    const columns = [
        column(['black', 0.2], ['black', 0.1], ['black', 0.1], ['white', 0.1]),
        column(['black', 0.2], ['black', 0.1], ['red', 0.1], ['red', 0.1], ['red', 0.1]),
        column(['black', 0.2], ['white', 0.1]),
        column(...Array.from({ length: 8 }, (): [string, number] => ['white', 0.1])),
        column(['black', 0.2]),
    ];
    let hiddenSomewhere = false;
    for (const filler of ['gray', 'white', 'red']) {
        for (const layers of columns) {
            const hidden = hiddenFillerLayers(OPTICS, filler, layers);
            assert.ok(hidden >= -1 && hidden <= layers.length - 1, `${filler}: ${hidden}`);
            const deltaAt = shift(filler, layers);
            for (let from = 0; from <= hidden; from++) {
                assert.ok(deltaAt(from) <= FILLER_MAX_DELTA_E, `${filler} under layer ${from}`);
            }
            // Hiding stops at the first layer that would show.
            if (hidden + 1 < layers.length) assert.ok(deltaAt(hidden + 1) > FILLER_MAX_DELTA_E);
            if (hidden > 0) hiddenSomewhere = true;
        }
    }
    assert.ok(hiddenSomewhere, 'the fixture should hide some layers');
});

test('a thin dark foundation over a light filler is not hidden', () => {
    const thin = column(['black', 0.1]);
    assert.equal(hiddenFillerLayers(OPTICS, 'white', thin), -1);
    // A neutral filler close to black may back the same column.
    assert.equal(hiddenFillerLayers(OPTICS, 'gray', column(['black', 0.2])), 0);
    // The cached counter returns the same answers.
    const counter = createHiddenLayerCounter(OPTICS, 'white');
    assert.equal(counter(thin), -1);
    assert.equal(counter(thin), -1);
});

test('the filler choice falls back to Auto for unknown, deleted or foundation filaments', () => {
    const finalStack = { layers: stackLayers(['black', 'red']) };
    assert.deepEqual(resolveFillerChoice('gray', FILAMENTS, finalStack), {
        filamentId: 'gray',
        hex: '#808080',
        name: 'Gray PLA',
    });
    // Picking the foundation is the same as Auto.
    assert.equal(resolveFillerChoice('black', FILAMENTS, finalStack), null);
    assert.equal(resolveFillerChoice('deleted', FILAMENTS, finalStack), null);
    assert.equal(resolveFillerChoice(null, FILAMENTS, finalStack), null);
    assert.equal(resolveFillerChoice('gray', FILAMENTS, undefined), null);
    assert.equal(effectiveFillerFilamentId('gray', FILAMENTS), 'gray');
    assert.equal(effectiveFillerFilamentId('deleted', FILAMENTS), null);
    assert.equal(effectiveFillerFilamentId(undefined, FILAMENTS), null);
});

test('stored filler IDs are normalized; unknown IDs are kept and used as Auto', () => {
    assert.equal(normalizeFillerFilamentId('gray'), 'gray');
    assert.equal(normalizeFillerFilamentId(''), null);
    assert.equal(normalizeFillerFilamentId(null), null);
    assert.equal(normalizeFillerFilamentId(undefined), null);
    assert.equal(normalizeFillerFilamentId(42), null);
    assert.equal(normalizeFillerFilamentId('x'.repeat(300))?.length, 256);
    // A deleted filament stays stored, so it comes back if the profile does.
    const stored = normalizeFillerFilamentId('deleted');
    assert.equal(stored, 'deleted');
    assert.equal(effectiveFillerFilamentId(stored, FILAMENTS), null);
});

test('result line helpers round shares up from zero and use a true minus sign', () => {
    assert.equal(fillerSharePercent(0), 0);
    assert.equal(fillerSharePercent(0.001), 1);
    assert.equal(fillerSharePercent(0.384), 38);
    assert.equal(fillerSharePercent(1.2), 100);
    assert.equal(formatFillerDelta(2), '+2');
    assert.equal(formatFillerDelta(-1), '−1');
    assert.equal(formatFillerDelta(0), '0');
});

// ---------------------------------------------------------------------------
// Shared swap sequence
// ---------------------------------------------------------------------------

type StackLayers = FinalPrintableStackSnapshot['layers'];

function stackLayers(ids: string[], eligibleFrom = 0): StackLayers {
    let height = 0;
    return ids.map((filamentId, index) => {
        const thickness = index === 0 ? FIRST_LAYER : LAYER_HEIGHT;
        const layer = {
            filamentId,
            thickness,
            startHeight: height,
            endHeight: height + thickness,
            surfaceEligible: index >= eligibleFrom,
        };
        height += thickness;
        return layer;
    }) as unknown as StackLayers;
}

test('the shared swap filler covers only layers hidden under every possible column', () => {
    const ids = ['black', 'black', 'black', 'black', 'red', 'red', 'red', 'white', 'white'];
    const counter = createHiddenLayerCounter(OPTICS, 'gray');
    // The bare foundation can be a surface, and its own layer stays visible.
    assert.equal(sharedFillerLayers({ layers: stackLayers(ids) }, counter), 0);

    // With only the red and white layers as surfaces, the shortest decides.
    const layers = stackLayers(ids, 4);
    const shared = sharedFillerLayers({ layers }, counter);
    const columns = layers
        .map((_, top) => layers.slice(0, top + 1))
        .filter((prefix) => prefix.at(-1)!.surfaceEligible !== false)
        .map((prefix) => prefix.map(({ filamentId, thickness }) => ({ filamentId, thickness })));
    assert.equal(shared, Math.min(...columns.map((prefix) => Math.max(0, counter(prefix)))));
    assert.ok(shared > 0, 'the black foundation should hide the gray filler');
    for (const prefix of columns) {
        assert.ok(shift('gray', prefix)(shared) <= FILLER_MAX_DELTA_E);
    }
});

test('the shared swap plan starts in the filler and swaps where the filler range ends', () => {
    const plan = [
        { filamentColor: '#111111', startHeight: 0, endHeight: 0.5 },
        { filamentColor: '#D01C1C', startHeight: 0.5, endHeight: 0.8 },
        { filamentColor: '#F4F4F4', startHeight: 0.8, endHeight: 1 },
    ];
    assert.deepEqual(sharedFillerSwapLayers(plan, 0.3, '#808080'), [
        { filamentColor: '#808080', startHeight: 0, endHeight: 0.3 },
        { filamentColor: '#111111', startHeight: 0.3, endHeight: 0.5 },
        { filamentColor: '#D01C1C', startHeight: 0.5, endHeight: 0.8 },
        { filamentColor: '#F4F4F4', startHeight: 0.8, endHeight: 1 },
    ]);
    // A range that covers the whole foundation drops its swap.
    assert.deepEqual(sharedFillerSwapLayers(plan, 0.5, '#808080'), [
        { filamentColor: '#808080', startHeight: 0, endHeight: 0.5 },
        { filamentColor: '#D01C1C', startHeight: 0.5, endHeight: 0.8 },
        { filamentColor: '#F4F4F4', startHeight: 0.8, endHeight: 1 },
    ]);
    // A filler that is also the next filament needs no swap there.
    assert.deepEqual(sharedFillerSwapLayers(plan, 0.5, '#d01c1c'), [
        { filamentColor: '#d01c1c', startHeight: 0, endHeight: 0.8 },
        { filamentColor: '#F4F4F4', startHeight: 0.8, endHeight: 1 },
    ]);
    assert.deepEqual(sharedFillerSwapLayers(plan, 0, '#808080'), plan);
});

test('a shared swap build relabels the filler layers and records the filler ID', () => {
    const { state } = improvingAnalysisFixture();
    // A near-identical dark spool hides under the thin fixture layers.
    const filaments = [...state.filaments, { id: 'spare', color: '#383838', td: 0.66 }];
    const finalStack = state.autoPaintResult!.finalStack;
    const shared = { ...state, multiHeadMode: false, filaments };

    // Auto, an unknown ID and the foundation build without a filler.
    for (const fillerFilamentId of [null, 'deleted', 'dark']) {
        const built = applyFillerToBuild({ ...shared, fillerFilamentId });
        assert.equal(built.builtFiller, undefined);
        assert.equal(built.fillerFilamentId, fillerFilamentId === 'dark' ? 'dark' : null);
        assert.deepEqual(built.filteredSwatches, shared.filteredSwatches);
    }

    // Only the full stack is a surface, so its hidden layers can be filler.
    const layers = finalStack.layers.map((layer, index) => ({
        ...layer,
        surfaceEligible: index === finalStack.layers.length - 1,
    }));
    const swatches = finalStack.layers.map((layer) => ({
        hex: layer.filamentId === 'dark' ? '#363636' : '#E8E8E8',
        a: 255,
    }));
    const built = applyFillerToBuild({
        ...shared,
        fillerFilamentId: 'spare',
        filteredSwatches: swatches,
        autoPaintFilamentSwatches: swatches,
        autoPaintResult: {
            ...state.autoPaintResult!,
            finalStack: { ...finalStack, layers },
        },
    });
    const sharedLayers = built.builtFiller?.sharedLayers;
    assert.equal(typeof sharedLayers, 'number');
    assert.ok(sharedLayers! > 0, 'the fixture should hide the bottom layers');
    built.colorOrder.forEach((index, position) => {
        const expected = position < sharedLayers! ? '#383838' : swatches[index].hex;
        assert.equal(built.filteredSwatches[index].hex, expected);
        assert.equal(built.autoPaintFilamentSwatches![index].hex, expected);
    });
});

// ---------------------------------------------------------------------------
// Flat Paint and per-region stacks
// ---------------------------------------------------------------------------

const STACK = ['black', 'black', 'black', 'black', 'red', 'red', 'red', 'white', 'white'];
const WIDTH = 3;
const HEIGHT = 3;
/** One pixel per layer count, 1..9. */
const LAYER_COUNTS = Uint16Array.from({ length: WIDTH * HEIGHT }, (_, i) => i + 1);

function flatLayout(orientation: 'face-up' | 'face-down', fillerId?: string): FlatPaintLayout {
    return buildFlatPaintLayout({
        layerCounts: LAYER_COUNTS,
        width: WIDTH,
        height: HEIGHT,
        layerCount: STACK.length,
        layerHeight: LAYER_HEIGHT,
        carrierThickness: CARRIER,
        orientation,
        firstLayerThickness: FIRST_LAYER,
        layerVirtualHexes: STACK.map((id) => HEX_BY_ID.get(id)!),
        layerFilamentHexes: STACK.map((id) => HEX_BY_ID.get(id)!),
        layerFilamentIds: STACK,
        filler: fillerId
            ? {
                  hex: HEX_BY_ID.get(fillerId)!,
                  hiddenLayers: createHiddenLayerCounter(OPTICS, fillerId),
              }
            : undefined,
    });
}

function regionStack(targetHex: string, ...runs: Array<[string, number]>): RegionStack {
    return {
        targetHex,
        usageWeight: 1,
        runs: runs.map(([filamentId, layerCount]) => ({
            filamentId,
            filamentColor: HEX_BY_ID.get(filamentId)!,
            filamentName: FILAMENTS.find((filament) => filament.id === filamentId)!.name,
            layerCount,
        })),
        layerCount: runs.reduce((sum, [, count]) => sum + count, 0),
        predictedHex: targetHex,
        deltaE: 0,
        shared: false,
    };
}

const REGION_PLAN = {
    layerHeight: LAYER_HEIGHT,
    firstLayerHeight: FIRST_LAYER,
    stacks: [
        regionStack('#C02020', ['black', 4], ['red', 3]),
        regionStack('#F0F0F0', ['black', 2], ['white', 6]),
        regionStack('#202020', ['black', 1]),
    ],
};
/** 3×3 labels, 0 = transparent. */
const LABELS = Uint16Array.from([1, 1, 2, 1, 2, 2, 3, 3, 0]);

function regionLayout(
    orientation: 'relief' | 'face-up' | 'face-down',
    fillerId?: string
): FlatPaintLayout {
    return buildRegionStackLayout({
        plan: REGION_PLAN,
        labels: LABELS,
        orientation,
        carrierThickness: CARRIER,
        filler: fillerId
            ? {
                  hex: HEX_BY_ID.get(fillerId)!,
                  key: fillerId,
                  hiddenLayers: createHiddenLayerCounter(OPTICS, fillerId),
              }
            : undefined,
    });
}

/** A pixel's printed column, from the back of the stack to the visible face. */
function printedColumn(layout: FlatPaintLayout, pixel: number, faceDown: boolean, fillerId: string) {
    const parts = layout.parts
        .filter((part) => part.kind !== 'carrier' && part.mask[pixel] === 1)
        .sort((a, b) => a.baseZ - b.baseZ);
    if (faceDown) parts.reverse();
    return parts.map((part) => ({
        filamentId: part.filler ? fillerId : ID_BY_HEX.get(part.filamentHex.toUpperCase())!,
        thickness: part.topZ - part.baseZ,
        filler: !!part.filler,
    }));
}

function assertColumnsKeepTheirColor(
    label: string,
    layout: (fillerId?: string) => FlatPaintLayout,
    pixelCount: number,
    faceDown: boolean,
    fillerId: string
) {
    const plain = layout();
    const filled = layout(fillerId);
    let fillerPixels = 0;
    for (let pixel = 0; pixel < pixelCount; pixel++) {
        const before = printedColumn(plain, pixel, faceDown, fillerId);
        const after = printedColumn(filled, pixel, faceDown, fillerId);
        if (before.length === 0) {
            assert.equal(after.length, 0, `${label} pixel ${pixel} stays empty`);
            continue;
        }
        assert.equal(after.at(-1)!.filler, false, `${label} pixel ${pixel} face is never filler`);
        // Filler only replaces the bottom of a column.
        const firstVisible = after.findIndex((layer) => !layer.filler);
        assert.ok(after.slice(firstVisible).every((layer) => !layer.filler));
        if (firstVisible > 0) fillerPixels++;
        const original = predictEffectiveAutoPaintColor(OPTICS, before)!;
        const predicted = predictEffectiveAutoPaintColor(OPTICS, after)!;
        const delta = deltaE2000(original, predicted);
        assert.ok(delta <= FILLER_MAX_DELTA_E + 1e-9, `${label} pixel ${pixel} shifts ΔE ${delta}`);
    }
    return { plain, filled, fillerPixels };
}

for (const orientation of ['face-up', 'face-down'] as const) {
    test(`${orientation} Flat Paint filler keeps every pixel's predicted color within ΔE 1`, () => {
        const { filled, fillerPixels } = assertColumnsKeepTheirColor(
            `${orientation} gray`,
            (fillerId) => flatLayout(orientation, fillerId),
            LAYER_COUNTS.length,
            orientation === 'face-down',
            'gray'
        );
        assert.ok(fillerPixels > 0, 'the gray filler should replace hidden material');
        // A filler not in the stack exports as its own object, named Filler.
        const fillerParts = filled.parts.filter((part) => part.filler);
        assert.ok(fillerParts.every((part) => part.partName === FILLER_PART_NAME));
        assert.ok(fillerParts.every((part) => part.filamentHex === '#808080'));

        // White would show through the thin black foundation of short columns.
        const { filled: white } = assertColumnsKeepTheirColor(
            `${orientation} white`,
            (fillerId) => flatLayout(orientation, fillerId),
            LAYER_COUNTS.length,
            orientation === 'face-down',
            'white'
        );
        const shortest = white.parts.filter((part) => part.classIndex === 1);
        assert.ok(shortest.every((part) => !part.filler));
    });
}

for (const orientation of ['relief', 'face-up', 'face-down'] as const) {
    test(`${orientation} per-region filler keeps every pixel's predicted color within ΔE 1`, () => {
        for (const fillerId of ['gray', 'red', 'white']) {
            assertColumnsKeepTheirColor(
                `${orientation} ${fillerId}`,
                (id) => regionLayout(orientation, id),
                LABELS.length,
                orientation === 'face-down',
                fillerId
            );
        }
        const { filled, fillerPixels } = assertColumnsKeepTheirColor(
            `${orientation} gray`,
            (id) => regionLayout(orientation, id),
            LABELS.length,
            orientation === 'face-down',
            'gray'
        );
        assert.ok(fillerPixels > 0);
        // A filler that also prints visible layers shares that filament's object.
        const red = regionLayout(orientation, 'red');
        const redGroups = new Set(
            red.parts.filter((part) => part.filamentHex === '#D01C1C').map((part) => part.exportGroup)
        );
        assert.equal(redGroups.size, 1);
        assert.ok(red.parts.some((part) => part.filler));
        assert.ok(red.parts.every((part) => part.partName !== FILLER_PART_NAME));
        const summary = summarizeLayoutFiller('red', red, regionLayout(orientation), LAYER_HEIGHT);
        assert.equal(summary.alsoVisible, true);

        const graySummary = summarizeLayoutFiller(
            'gray',
            filled,
            regionLayout(orientation),
            LAYER_HEIGHT,
            1
        );
        assert.equal(graySummary.alsoVisible, false);
        assert.ok(graySummary.share > 0 && graySummary.share < 1);
        assert.equal(typeof graySummary.toolChangeDelta, 'number');
        // More than one filament prints in some layer, over the limit of 1.
        assert.equal(graySummary.peakLimit, 1);
        assert.ok(graySummary.peakFilaments! > 1);
    });
}

/** Edge use, winding and T-junctions of one solid, by vertex index. */
function inspectSolid({ positions, indices }: MeshData) {
    const point = (index: number) => [0, 1, 2].map((k) => positions[index * 3 + k]);
    const edges = new Map<string, number[]>();
    const faces = new Set<string>();
    let duplicates = 0;
    for (let t = 0; t < indices.length; t += 3) {
        const corners = [indices[t], indices[t + 1], indices[t + 2]];
        for (let k = 0; k < 3; k++) {
            const a = corners[k];
            const b = corners[(k + 1) % 3];
            const edge = a < b ? `${a}|${b}` : `${b}|${a}`;
            edges.set(edge, [...(edges.get(edge) ?? []), a < b ? 1 : -1]);
        }
        const face = corners
            .map((index) => point(index).join(','))
            .sort()
            .join('|');
        if (faces.has(face)) duplicates++;
        faces.add(face);
    }
    let tJunctions = 0;
    const vertexCount = positions.length / 3;
    for (const edge of edges.keys()) {
        const [A, B] = edge.split('|').map((index) => point(Number(index)));
        const d = [0, 1, 2].map((k) => B[k] - A[k]);
        const lengthSquared = d[0] ** 2 + d[1] ** 2 + d[2] ** 2;
        for (let v = 0; v < vertexCount; v++) {
            const P = point(v);
            const ap = [0, 1, 2].map((k) => P[k] - A[k]);
            const s = (ap[0] * d[0] + ap[1] * d[1] + ap[2] * d[2]) / lengthSquared;
            if (s <= 1e-6 || s >= 1 - 1e-6) continue;
            if (Math.hypot(...[0, 1, 2].map((k) => ap[k] - s * d[k])) < 1e-6) tJunctions++;
        }
    }
    const uses = [...edges.values()];
    return {
        triangles: indices.length / 3,
        openEdges: uses.filter((use) => use.length < 2).length,
        overSharedEdges: uses.filter((use) => use.length > 2).length,
        flippedEdges: uses.filter((use) => use.length === 2 && use[0] === use[1]).length,
        duplicates,
        tJunctions,
    };
}

const EXPORT_CASES = [
    ...(['face-up', 'face-down'] as const).map((orientation) => ({
        label: `Flat Paint ${orientation}`,
        grid: LAYER_COUNTS,
        layout: flatLayout(orientation, 'gray'),
    })),
    ...(['relief', 'face-up', 'face-down'] as const).map((orientation) => ({
        label: `per-region ${orientation}`,
        grid: LABELS,
        layout: regionLayout(orientation, 'gray'),
    })),
];

for (const { label, grid, layout } of EXPORT_CASES) {
    test(`${label} filler exports closed solids without T-junctions, one 3MF object per filament`, async () => {
        const columns = layoutFilamentColumns(layout.parts, grid.length);
        const meshSolid = await createFlatPaintSolidMesher(
            grid,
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
            const solid = inspectSolid(mesh);
            const name = `${label} ${filament.partName}`;
            assert.ok(solid.triangles > 0, `${name} has geometry`);
            assert.equal(solid.openEdges, 0, `${name} open edges`);
            assert.equal(solid.overSharedEdges, 0, `${name} non-manifold edges`);
            assert.equal(solid.flippedEdges, 0, `${name} inverted winding`);
            assert.equal(solid.duplicates, 0, `${name} duplicate triangles`);
            assert.equal(solid.tJunctions, 0, `${name} T-junctions`);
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
        assert.equal(objects.filter((object) => object.name === FILLER_PART_NAME).length, 1);
        for (const object of objects) {
            assert.equal(object.topology.badEdgeCount, 0, `${object.name} closed`);
            assert.equal(object.topology.boundaryEdgeCount, 0, `${object.name} boundary`);
            assert.equal(object.topology.overusedEdgeCount, 0, `${object.name} overused`);
        }
    });
}

// ---------------------------------------------------------------------------
// Multi-head
// ---------------------------------------------------------------------------

const GRAY = { filamentId: 'gray', hex: '#808080', name: 'Gray PLA' };

function multiHeadBuild(heads: number) {
    const { state, analysis } = improvingAnalysisFixture();
    const filaments = [...state.filaments, { id: 'gray', color: '#808080', td: 0.5 }];
    const built = multiHeadBuildSnapshot({ ...state, filaments, multiHeadCount: heads }, analysis);
    assert.equal(built.multiHeadMode, true);
    return built;
}

function assertFillerRouted(heads: number, hidden: number) {
    const built = multiHeadBuild(heads);
    const before = structuredClone(built);
    const original = getMultiHeadRoutingPlan(built)!;
    const result = applyMultiHeadFiller(built, GRAY, () => hidden);
    assert.deepEqual(built, before, 'the routed build is not mutated');
    const plan = getMultiHeadRoutingPlan(result.state);
    assert.ok(plan, 'the plan with the filler is a valid routed build');
    const fillerIndex = plan.filaments.findIndex((filament) => filament.id === 'gray');
    const colorLayers = result.filler.colorLayers!;
    assert.ok(Object.keys(colorLayers).length > 0);
    for (const [hex, path] of plan.colorLayerFilaments) {
        const n = colorLayers[hex] ?? 0;
        assert.ok(n <= hidden);
        const originalPath = original.colorLayerFilaments.get(hex)!;
        path.forEach((filamentIndex, layer) => {
            if (layer < n) {
                assert.equal(filamentIndex, fillerIndex, `${hex} layer ${layer} is filler`);
                assert.ok(resolveNozzleIndex(plan, fillerIndex, layer), `a head holds the filler at ${layer}`);
                assert.equal(plan.perColorLayerColors.get(hex)![layer], '#808080');
            } else {
                assert.equal(filamentIndex, originalPath[layer], `${hex} layer ${layer} unchanged`);
            }
        });
    }
    return { original, plan, filler: result.filler, colorLayers };
}

test('multi-head filler uses a spare head without adding swaps', () => {
    for (const heads of [3, 4]) {
        const { plan, filler } = assertFillerRouted(heads, 2);
        assert.equal(filler.swapDelta, 0, `${heads} heads`);
        const schedule = buildMultiHeadSchedule(plan)!;
        const prePrint = schedule.find((event) => event.isPrePrint)!;
        assert.ok(prePrint.nozzles.some((nozzle) => nozzle.filamentId === 'gray'));
    }
});

test('multi-head filler without a spare head adds a swap checkpoint after its range', () => {
    const { original, plan, filler, colorLayers } = assertFillerRouted(2, 2);
    const range = Math.max(...Object.values(colorLayers));
    assert.ok(filler.swapDelta! > 0);
    const schedule = buildMultiHeadSchedule(plan)!;
    const checkpoint = schedule.find((event) => !event.isPrePrint && event.startLayer === range + 1);
    assert.ok(checkpoint, `a swap checkpoint at printer layer ${range + 1}`);
    assert.ok(checkpoint.swapCount > 0);
    assert.ok(checkpoint.nozzles.some((nozzle) => nozzle.changed));
    const swapLayers = multiHeadExportOptions(plan).swapLayers ?? [];
    // Export swap layers are 1-based printer layers, like the schedule.
    assert.ok(swapLayers.some((swap) => swap.layer === range + 1));
    assert.ok(swapLayers.length > (multiHeadExportOptions(original).swapLayers ?? []).length);
});

test('multi-head build is unchanged when nothing is hidden', () => {
    const built = multiHeadBuild(2);
    const result = applyMultiHeadFiller(built, GRAY, () => -1);
    assert.equal(result.state, built);
    assert.deepEqual(result.filler.colorLayers, {});
    assert.equal(result.filler.swapDelta, 0);
});

test('multi-head builds apply the chosen filler with the stack optics', () => {
    const built = applyFillerToBuild({ ...multiHeadBuild(3), fillerFilamentId: 'gray' });
    assert.equal(built.fillerFilamentId, 'gray');
    const filler = built.builtFiller!;
    assert.equal(filler.filamentId, 'gray');
    const plan = getMultiHeadRoutingPlan(built)!;
    assert.ok(plan);
    for (const [hex, n] of Object.entries(filler.colorLayers ?? {})) {
        const colors = plan.perColorLayerColors.get(hex)!;
        assert.ok(colors.slice(0, n).every((color) => color === '#808080'));
    }
    // An unknown filler leaves the routed build alone.
    const auto = applyFillerToBuild({ ...multiHeadBuild(3), fillerFilamentId: 'deleted' });
    assert.equal(auto.fillerFilamentId, null);
    assert.equal(auto.builtFiller, undefined);
});
