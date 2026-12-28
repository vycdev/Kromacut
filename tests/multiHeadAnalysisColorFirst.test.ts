import assert from 'node:assert/strict';
import test from 'node:test';
import type { AutoPaintResult } from '../src/lib/autoPaint.ts';
import type { AppearanceEffectiveOpticsModelV1 } from '../src/types/appearance.ts';
import type { WindowFilament } from '../src/lib/multiHeadAnalysis.ts';
import { generateAutoLayers, hexToRgb, deltaE, rgbToLab, rgbToHex } from '../src/lib/autoPaint.ts';
import {
    buildColorStack,
    expandZonesToPrinterLayers,
    buildPixelData,
} from '../src/lib/multiHeadAnalysis.ts';
import {
    buildPixelDataColorFirst,
    buildColorGroupedPixels,
    buildColorRuns,
    computeColorOptimalAssignments,
    optimizeNozzleAssignments,
    runMultiHeadLayerAnalysisColorFirst,
    COLOR_GROUP_CAP,
    MAX_MULTI_HEAD_HEADS,
} from '../src/lib/multiHeadAnalysisColorFirst.ts';
import { windowComboIndices } from '../src/lib/multiHeadOrders.ts';
import { channelHds } from '../src/lib/calibration.ts';
import { deltaE2000Lab } from '../src/lib/colorDifference.ts';
import {
    createPriorEffectiveOpticsModel,
    predictEffectiveAutoPaintColor,
} from '../src/lib/effectiveOptics.ts';
import {
    makeFilament as filament,
    makeGrayGradientSwatches as gradient,
} from './helpers/appearanceFixtures.ts';

const LAYER_HEIGHT = 0.12;
const FIRST_LAYER_HEIGHT = 0.20;

const BLACK = filament('black', '#000000', 5.0, 'Black');
const WHITE = filament('white', '#ffffff', 5.0, 'White');

// Four-filament fixture for run-based window tests.
// High TD → tall model → each zone spans several printer layers → runs are wide.
const F0 = filament('f0', '#000000', 5.0, 'VeryDark');
const F1 = filament('f1', '#555555', 5.0, 'Dark');
const F2 = filament('f2', '#aaaaaa', 5.0, 'Light');
const F3 = filament('f3', '#ffffff', 5.0, 'VeryLight');
const FOUR_FILAMENTS = [F0, F1, F2, F3];

// ---------------------------------------------------------------------------
// buildColorRuns
// ---------------------------------------------------------------------------

test('buildColorRuns — single run when all layers share the same filament', () => {
    const swatches = [{ hex: '#808080' }];
    const result = generateAutoLayers([BLACK], swatches, LAYER_HEIGHT, FIRST_LAYER_HEIGHT);
    const layers = expandZonesToPrinterLayers(result, [BLACK], LAYER_HEIGHT, FIRST_LAYER_HEIGHT);
    const runs = buildColorRuns(layers);
    assert.equal(runs.length, 1);
    assert.equal(runs[0].startLayerIdx, 0);
    assert.equal(runs[0].endLayerIdx, layers.length - 1);
});

test('color runs partition every layer and merge adjacent equal filaments', () => {
    const pair = [BLACK, WHITE];
    const stack = generateAutoLayers(pair, gradient(10), LAYER_HEIGHT, FIRST_LAYER_HEIGHT);
    const layers = expandZonesToPrinterLayers(stack, pair, LAYER_HEIGHT, FIRST_LAYER_HEIGHT);
    let next = 0;
    let previous = -1;
    for (const run of buildColorRuns(layers)) {
        assert.equal(run.startLayerIdx, next);
        assert.ok(run.endLayerIdx >= next);
        assert.notEqual(run.filamentIdx, previous);
        for (; next <= run.endLayerIdx; next++)
            assert.equal(layers[next].filamentIdx, run.filamentIdx);
        previous = run.filamentIdx;
    }
    assert.equal(next, layers.length);
});

test('expandZonesToPrinterLayers — layer td comes straight from channelHds (no second x0.1 scale)', () => {
    // Schema v2 stores frontlit hiding distance directly in filament.td. The
    // multi-head path must consume it through the shared channelHds() model, the
    // same as normal auto-paint — not multiply it by 0.1 again.
    const filaments = [filament('a', '#101010', 0.71, 'A'), filament('b', '#e8e8e8', 0.42, 'B')];
    const swatches = gradient(24);
    const result = generateAutoLayers(filaments, swatches, LAYER_HEIGHT, FIRST_LAYER_HEIGHT);
    const layers = expandZonesToPrinterLayers(result, filaments, LAYER_HEIGHT, FIRST_LAYER_HEIGHT);

    assert.ok(layers.length > 1);
    for (const layer of layers) {
        const expected = channelHds(filaments[layer.filamentIdx]);
        assert.deepEqual(
            layer.td,
            expected,
            `layer td ${JSON.stringify(layer.td)} != channelHds ${JSON.stringify(expected)}`
        );
        // Guard the specific bug: the old code stored filament.td * 0.1.
        const scalarLo = Math.min(expected[0], expected[1], expected[2]);
        assert.ok(
            scalarLo > filaments[layer.filamentIdx].td * 0.1 + 1e-9,
            'layer td looks like it was rescaled by 0.1'
        );
    }
});

test('color-first grouping reduces dense gradients while preserving weight', () => {
    const pair = [BLACK, WHITE];
    for (const swatches of [gradient(100), gradient(200), gradient(200, 10)]) {
        const result = generateAutoLayers(pair, swatches, LAYER_HEIGHT, FIRST_LAYER_HEIGHT);
        const layers = expandZonesToPrinterLayers(result, pair, LAYER_HEIGHT, FIRST_LAYER_HEIGHT);
        const pixels = buildPixelDataColorFirst(
            swatches,
            layers,
            buildColorStack(layers),
            result.finalStack
        );
        assert.ok(pixels.length > 0 && pixels.length < swatches.length);
        assert.equal(
            pixels.reduce((sum, p) => sum + p.count, 0),
            swatches.length * swatches[0].count
        );
        for (const p of pixels) assert.ok(p.actualErr >= 0);
    }
});

test('runMultiHeadLayerAnalysisColorFirst — returns empty for insufficient data', () => {
    const result = generateAutoLayers(
        [BLACK, WHITE],
        gradient(10),
        LAYER_HEIGHT,
        FIRST_LAYER_HEIGHT
    );
    const emptyShape = {
        windows: [],
        patchedLayers: [],
        colorLayerFilaments: new Map(),
        windowRunFilaments: [],
        nozzleAssignments: [],
        preWindowFilaments: [],
        nonWindowedRanges: [],
    };
    assert.deepEqual(
        runMultiHeadLayerAnalysisColorFirst(
            [BLACK],
            result,
            gradient(10),
            LAYER_HEIGHT,
            FIRST_LAYER_HEIGHT,
            2
        ),
        emptyShape
    );
    assert.deepEqual(
        runMultiHeadLayerAnalysisColorFirst(
            [BLACK, WHITE],
            result,
            [],
            LAYER_HEIGHT,
            FIRST_LAYER_HEIGHT,
            2
        ),
        emptyShape
    );
});

for (const size of [40, 200]) {
    test(`two heads preserve layers and give distinct filament paths for ${size} colors`, () => {
        const swatches = gradient(size);
        const stack = generateAutoLayers(
            FOUR_FILAMENTS,
            swatches,
            LAYER_HEIGHT,
            FIRST_LAYER_HEIGHT
        );
        const original = expandZonesToPrinterLayers(
            stack,
            FOUR_FILAMENTS,
            LAYER_HEIGHT,
            FIRST_LAYER_HEIGHT
        );
        const { windows, colorLayerFilaments, patchedLayers } = runMultiHeadLayerAnalysisColorFirst(
            FOUR_FILAMENTS,
            stack,
            swatches,
            LAYER_HEIGHT,
            FIRST_LAYER_HEIGHT,
            2
        );
        assert.ok(windows.length > 0);
        const sorted = [...windows].sort((a, b) => a.windowStart - b.windowStart);
        for (let i = 1; i < sorted.length; i++)
            assert.ok(sorted[i].windowStart > sorted[i - 1].windowEnd);

        assert.equal(patchedLayers.length, original.length);
        const valid = (index: number) => index >= 0 && index < FOUR_FILAMENTS.length;
        for (const [i, layer] of patchedLayers.entries()) {
            assert.ok(valid(layer.filamentIdx));
            assert.equal(layer.startZ, original[i].startZ);
        }
        assert.deepEqual(new Set(colorLayerFilaments.keys()), new Set(swatches.map((s) => s.hex)));
        const paths = new Set<string>();
        for (const [hex, seq] of colorLayerFilaments) {
            assert.equal(seq.length, patchedLayers.length, hex);
            assert.ok(seq.every(valid), hex);
            paths.add(seq.join(','));
        }
        assert.ok(paths.size > 1);
    });
}

test('runMultiHeadLayerAnalysisColorFirst — patchedLayers is empty when window loop finds no valid windows', () => {
    // With only 2 filaments and N=2, buildColorRuns produces 2 runs. The only possible window
    // [run0, run1] starts at layer 0 (the opaque foundation) and is always skipped.
    // This exercises the "no windows after sliding" path, distinct from the N<2 early-return.
    const result = generateAutoLayers(
        [BLACK, WHITE],
        gradient(10),
        LAYER_HEIGHT,
        FIRST_LAYER_HEIGHT
    );
    const { windows, patchedLayers } = runMultiHeadLayerAnalysisColorFirst(
        [BLACK, WHITE],
        result,
        gradient(10),
        LAYER_HEIGHT,
        FIRST_LAYER_HEIGHT,
        2
    );
    assert.equal(windows.length, 0, 'expected no windows when only window spans foundation');
    assert.equal(patchedLayers.length, 0);
});

test('two-run assignments start above the foundation and use only available slots', () => {
    const { windowRuns, wEnd, layers, base, windowFilaments, pixels } = windowSetup(2);
    const start = windowRuns[0].startLayerIdx;
    const affected = pixels.filter((p) => p.layerIdx >= start).reduce((sum, p) => sum + p.count, 0);
    // Also cover indistinguishable candidates without filament metadata.
    for (const candidates of [
        windowFilaments,
        windowFilaments.map(({ td }) => ({ rgb: base, td })),
    ]) {
        const { errorFactor, assignments, affectedCount } = computeColorOptimalAssignments(
            windowRuns,
            wEnd,
            layers,
            base,
            candidates,
            pixels
        );
        if (candidates === windowFilaments) assert.ok(errorFactor >= -1e-9);
        else assert.ok(Number.isFinite(errorFactor));
        assert.equal(affectedCount, affected);
        assert.equal(assignments.length, pixels.length);
        for (const [i, assignment] of assignments.entries()) {
            if (pixels[i].layerIdx < start) assert.equal(assignment, null);
            if (assignment === null) continue;
            assert.equal(assignment.length, windowRuns.length);
            for (const slot of assignment) assert.ok(slot >= 0 && slot < candidates.length);
        }
    }
});

test('each nozzle schedule uses every requested slot once and leaves spare heads idle', () => {
    const schedules: [number, string[][]][] = [
        [2, []],
        [2, [['A']]],
        [2, [['A', 'B']]],
        [
            2,
            [
                ['A', 'B'],
                ['C', 'D'],
                ['E', 'F'],
            ],
        ],
        [
            3,
            [
                ['A', 'B', 'C'],
                ['D', 'E'],
                ['F', 'G', 'H'],
            ],
        ],
        [3, [['A', 'B'], ['C'], ['D', 'E', 'F']]],
    ];
    for (const [heads, windows] of schedules) {
        const result = optimizeNozzleAssignments(windows, heads);
        assert.equal(result.length, windows.length);
        for (const [i, runs] of windows.entries()) {
            const slots = runs.map((_, j) => j);
            while (slots.length < heads) slots.unshift(-1);
            assert.deepEqual(
                [...result[i]].sort((a, b) => a - b),
                slots
            );
        }
    }
});

test('repeating the same two filaments needs no more nozzle swaps', () => {
    const [first, second, third] = optimizeNozzleAssignments(
        [
            ['A', 'B'],
            ['A', 'B'],
            ['A', 'B'],
        ],
        2
    );
    assert.deepEqual(second, first);
    assert.deepEqual(third, first);
});

// ---------------------------------------------------------------------------
// Color-based grouping (buildColorGroupedPixels) vs. layer collapse
// ---------------------------------------------------------------------------

// Low TD keeps the model short (few printer layers) so the layer-based collapse
// is forced to merge distinct colors, exposing the difference from color mode.
const LOW_BLACK = filament('lb', '#000000', 0.5, 'Black');
const LOW_WHITE = filament('lw', '#ffffff', 0.5, 'White');

// Deterministically produce `n` distinct colors spread across the RGB cube.
function distinctColors(n: number): Array<{ hex: string; count: number }> {
    const out: Array<{ hex: string; count: number }> = [];
    const seen = new Set<string>();
    let i = 0;
    while (out.length < n) {
        const r = (i * 37) % 256;
        const g = (i * 59) % 256;
        const b = (i * 83) % 256;
        const hex = `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
        if (!seen.has(hex)) {
            seen.add(hex);
            out.push({ hex, count: 1 });
        }
        i++;
    }
    return out;
}

// Build a short printer-layer model + its blended stack for grouping tests.
function shortModel(swatches: Array<{ hex: string; count: number }>) {
    const filaments = [LOW_BLACK, LOW_WHITE];
    const result = generateAutoLayers(filaments, swatches, LAYER_HEIGHT, FIRST_LAYER_HEIGHT);
    const layers = expandZonesToPrinterLayers(result, filaments, LAYER_HEIGHT, FIRST_LAYER_HEIGHT);
    const colorAtLayer = buildColorStack(layers);
    return { result, layers, colorAtLayer };
}

test('buildColorGroupedPixels — keeps every distinct color when under the cap', () => {
    const colors = distinctColors(60);
    const { result, layers, colorAtLayer } = shortModel(colors);
    const grouped = buildColorGroupedPixels(
        colors, layers, colorAtLayer,
        result.finalStack, COLOR_GROUP_CAP
    );
    // No merges below the cap: one group per distinct color.
    assert.equal(grouped.pixels.length, colors.length);
    // Every input hex is mapped to a valid, in-range group index.
    assert.equal(grouped.hexToGroupIdx.size, colors.length);
    for (const [hex, idx] of grouped.hexToGroupIdx) {
        assert.ok(idx >= 0 && idx < grouped.pixels.length, `group idx for ${hex} out of range`);
    }
});

test('buildColorGroupedPixels — preserves more colors than the layer-based collapse', () => {
    const colors = distinctColors(60);
    const { result, layers, colorAtLayer } = shortModel(colors);
    // Precondition: the short model has fewer layers than we have colors, so the
    // layer-based path is guaranteed to collapse.
    assert.ok(layers.length < colors.length, 'expected a short model for this test');

    const grouped = buildColorGroupedPixels(
        colors, layers, colorAtLayer,
        result.finalStack, COLOR_GROUP_CAP
    );
    const collapsed = buildPixelDataColorFirst(
        colors, layers, colorAtLayer,
        result.finalStack
    );

    assert.ok(collapsed.length <= layers.length, 'layer collapse is bounded by layer count');
    assert.ok(
        grouped.pixels.length > collapsed.length,
        `color grouping (${grouped.pixels.length}) should exceed layer collapse (${collapsed.length})`
    );
});

test('buildColorGroupedPixels — never exceeds the group cap', () => {
    const colors = distinctColors(256);
    const { result, layers, colorAtLayer } = shortModel(colors);
    const grouped = buildColorGroupedPixels(
        colors, layers, colorAtLayer,
        result.finalStack, COLOR_GROUP_CAP
    );
    assert.equal(grouped.pixels.length, COLOR_GROUP_CAP);
    // Every original color still maps to some surviving cluster.
    assert.equal(grouped.hexToGroupIdx.size, colors.length);
    for (const idx of grouped.hexToGroupIdx.values()) {
        assert.ok(idx >= 0 && idx < COLOR_GROUP_CAP);
    }
    const mapped = buildPixelData(colors, layers, colorAtLayer, result.finalStack);
    colors.forEach((swatch, i) => {
        assert.equal(grouped.pixels[grouped.hexToGroupIdx.get(swatch.hex)!].layerIdx, mapped[i].layerIdx);
    });
});

test('buildColorGroupedPixels — deterministic for identical input', () => {
    const colors = distinctColors(120);
    const { result, layers, colorAtLayer } = shortModel(colors);
    const args = [
        colors, layers, colorAtLayer,
        result.finalStack, COLOR_GROUP_CAP,
    ] as const;
    const a = buildColorGroupedPixels(...args);
    const b = buildColorGroupedPixels(...args);
    assert.equal(a.pixels.length, b.pixels.length);
    for (let i = 0; i < a.pixels.length; i++) {
        assert.deepEqual(a.pixels[i].targetRgb, b.pixels[i].targetRgb);
        assert.equal(a.pixels[i].layerIdx, b.pixels[i].layerIdx);
    }
    for (const [hex, idx] of a.hexToGroupIdx) {
        assert.equal(b.hexToGroupIdx.get(hex), idx);
    }
});

test('capped color grouping retains zero-weight colors on their physical surfaces', () => {
    for (const [size, cap] of [[4, 2], [256, COLOR_GROUP_CAP]]) {
        const swatches = distinctColors(size).map((swatch, i) => ({
            ...swatch, count: i >= size - 2 ? 0 : i + 1,
        }));
        const { result, layers, colorAtLayer } = shortModel(swatches);
        assert.ok(layers.length >= 2);
        const stack = {
            ...result.finalStack,
            targetMappings: swatches.map((swatch, i) => ({
                ...result.finalStack.targetMappings[0],
                targetColor: { ...result.finalStack.targetMappings[0].targetColor, hex: swatch.hex },
                projectedHeight: i === size - 1
                    ? layers[1].startZ + layers[1].thickness
                    : layers[0].thickness,
            })),
        };
        const grouped = buildColorGroupedPixels(swatches, layers, colorAtLayer, stack, cap);
        assert.equal(grouped.hexToGroupIdx.size, swatches.length, 'every printable color needs a path');
        assert.ok(grouped.pixels.length <= cap);
        for (const [i, swatch] of swatches.entries()) {
            const pixel = grouped.pixels[grouped.hexToGroupIdx.get(swatch.hex)!];
            assert.equal(pixel.layerIdx, i === size - 1 ? 1 : 0);
            assert.ok(Number.isFinite(pixel.actualErr));
            assert.ok(Object.values(pixel.targetRgb).every(Number.isFinite));
        }
        const zero = grouped.pixels[grouped.hexToGroupIdx.get(swatches.at(-1)!.hex)!];
        assert.equal(zero.count, 0, 'routing a zero-weight region must not add scoring weight');
        assert.deepEqual(zero.targetRgb, hexToRgb(swatches.at(-1)!.hex));
        assert.equal(
            grouped.pixels.reduce((sum, pixel) => sum + pixel.count, 0),
            swatches.reduce((sum, swatch) => sum + swatch.count, 0)
        );
        assert.deepEqual(
            grouped,
            buildColorGroupedPixels([...swatches].reverse(), layers, colorAtLayer, stack, cap)
        );
    }
});

test('capped color groups retain member surfaces and ignore layers those members never print', () => {
    const { filaments, result } = multiWindowFixture();
    const swatches = [
        { hex: '#808080', count: 100 },
        { hex: '#080808', count: 99 },
        { hex: '#818181', count: 1 },
    ];
    const stack = {
        ...result.finalStack,
        targetMappings: swatches.map((swatch, i) => ({
            ...result.finalStack.targetMappings[0],
            targetColor: { ...result.finalStack.targetMappings[0].targetColor, hex: swatch.hex },
            projectedHeight: i === 0 ? 0.75 : 0.5,
        })),
    };
    const layers = expandZonesToPrinterLayers(result, filaments, 0.25, 0.25);
    const colors = buildColorStack(layers);
    // Without a layer constraint, the rare #818181 joins the high-frequency
    // #808080 seed on layer 2, although it physically stops on layer 1.
    const grouped = buildColorGroupedPixels(swatches, layers, colors, stack, 2);
    assert.equal(grouped.pixels.length, 2);
    const mapped = buildPixelData(swatches, layers, colors, stack);
    for (let i = 0; i < swatches.length; i++) {
        const group = grouped.pixels[grouped.hexToGroupIdx.get(swatches[i].hex)!];
        assert.equal(group.layerIdx, mapped[i].layerIdx, swatches[i].hex);
        assert.equal(group.actualErr, deltaE(group.targetRgb, colors[group.layerIdx]));
    }
    assert.deepEqual(grouped, buildColorGroupedPixels([...swatches].reverse(), layers, colors, stack, 2));

    const group = grouped.pixels[grouped.hexToGroupIdx.get('#818181')!];
    const windowRuns = [{ filamentIdx: 1, startLayerIdx: 1, endLayerIdx: 1 }];
    const windowFilaments = filaments.map((f, filamentIdx) => ({
        filamentIdx, filamentId: f.id, rgb: hexToRgb(f.color), td: channelHds(f),
    }));
    const score = (candidateLayers: typeof layers) => computeColorOptimalAssignments(
        windowRuns, 1, candidateLayers, colors[0], windowFilaments, [group]
    );
    const changedSuffix = layers.map((layer, i) => i < 2 ? layer : {
        ...layer, filamentIdx: 1, filamentId: filaments[1].id,
        filamentRgb: hexToRgb(filaments[1].color), td: channelHds(filaments[1]),
    });
    assert.deepEqual(score(layers), score(changedSuffix), 'an unprinted suffix cannot change the best order');
});

test('a color-group budget below the occupied layer count never merges physical surfaces', () => {
    const { filaments, swatches, result } = multiWindowFixture();
    const layers = expandZonesToPrinterLayers(result, filaments, 0.25, 0.25);
    const grouped = buildColorGroupedPixels(swatches, layers, buildColorStack(layers), result.finalStack, 2);
    assert.equal(grouped.pixels.length, 5, 'reserve one group per occupied layer');
    assert.deepEqual(grouped.pixels.map((pixel) => pixel.layerIdx).sort(), [0, 1, 2, 3, 4]);
});

test('runMultiHeadLayerAnalysisColorFirst — color mode produces a valid, complete result', () => {
    // Non-regression for the color-mode pipeline path. NOTE: color mode is *not*
    // guaranteed to yield more distinct printed colors than luminance mode — the
    // visible-color count is dominated by how many windows the optimizer opens
    // (the head/swap budget), not just the group count, so the benefit is
    // config-dependent. This test asserts the color-mode path runs end to end
    // and returns structurally consistent output, whether or not the analysis
    // finds an improving window. The strong grouping claim is covered by the
    // buildColorGroupedPixels tests above.
    //
    // Realistic per-channel hiding distances (~0.3 mm, consumed directly via
    // channelHds — no second ×0.1 scale) with a mixed grey + saturated palette:
    // enough opacity per layer that reordering a window measurably helps.
    const filaments = [
        filament('lf0', '#101010', 0.3, 'VeryDark'),
        filament('lf1', '#606060', 0.3, 'Dark'),
        filament('lf2', '#b0b0b0', 0.3, 'Light'),
        filament('lf3', '#f0f0f0', 0.3, 'VeryLight'),
        filament('lf4', '#c02020', 0.3, 'Red'),
        filament('lf5', '#2040c0', 0.3, 'Blue'),
    ];
    const grey = gradient(12).map((s) => ({ hex: s.hex, count: 1 }));
    const hues = ['#ff0000', '#00ff00', '#0000ff', '#ffff00', '#ff00ff', '#00ffff', '#ff8000', '#8000ff']
        .map((hex) => ({ hex, count: 1 }));
    const colors = [...grey, ...hues];
    const knownHexes = new Set(colors.map((c) => c.hex));
    const result = generateAutoLayers(filaments, colors, LAYER_HEIGHT, FIRST_LAYER_HEIGHT);

    const col = runMultiHeadLayerAnalysisColorFirst(
        filaments, result, colors, LAYER_HEIGHT, FIRST_LAYER_HEIGHT, 3, 'balanced', 'color'
    );

    if (col.patchedLayers.length === 0) {
        // A no-op result is a valid outcome — no window improved on the base
        // stack. Everything downstream must be able to treat it as "not a
        // multi-head build", so the whole result must be consistently empty.
        assert.equal(col.windows.length, 0);
        assert.equal(col.colorLayerFilaments.size, 0);
        assert.equal(col.nozzleAssignments.length, 0);
        return;
    }

    // Non-empty result: every color path is keyed by a real image hex and has
    // one in-range filament index per printer layer.
    assert.ok(col.windows.length > 0);
    for (const [hex, seq] of col.colorLayerFilaments) {
        assert.ok(knownHexes.has(hex), `unexpected hex ${hex}`);
        assert.equal(seq.length, col.patchedLayers.length);
        for (const idx of seq) {
            assert.ok(idx >= 0 && idx < filaments.length, `filament idx ${idx} out of range`);
        }
    }
});

// ---------------------------------------------------------------------------
// Search-depth combo budget (deterministic sampling) + head-count cap
// ---------------------------------------------------------------------------

/** Set up a real non-foundation window from the FOUR_FILAMENTS gradient fixture. */
function windowSetup(N = 3) {
    const swatches = gradient(40, 5);
    const result = generateAutoLayers(FOUR_FILAMENTS, swatches, LAYER_HEIGHT, FIRST_LAYER_HEIGHT);
    const layers = expandZonesToPrinterLayers(
        result,
        FOUR_FILAMENTS,
        LAYER_HEIGHT,
        FIRST_LAYER_HEIGHT
    );
    const colorAtLayer = buildColorStack(layers);
    const runs = buildColorRuns(layers);
    const pixels = buildPixelDataColorFirst(swatches, layers, colorAtLayer, result.finalStack);
    const windowRuns = runs.slice(1, 1 + N);
    const uniqueIndices = [...new Set(windowRuns.map((r) => r.filamentIdx))];
    const windowFilaments: WindowFilament[] = uniqueIndices.map((fi) => ({
        filamentIdx: fi,
        filamentId: FOUR_FILAMENTS[fi].id,
        rgb: hexToRgb(FOUR_FILAMENTS[fi].color),
        td: channelHds(FOUR_FILAMENTS[fi]),
    }));
    assert.equal(windowRuns.length, N);
    assert.ok(uniqueIndices.length >= 2);
    const currentEntry = windowRuns.map((r) => uniqueIndices.indexOf(r.filamentIdx));
    return {
        windowRuns,
        wEnd: windowRuns[N - 1].endLayerIdx,
        layers,
        base: colorAtLayer[windowRuns[0].startLayerIdx - 1],
        windowFilaments,
        pixels,
        currentEntry,
    };
}

test('windowComboIndices — stays exhaustive at or below the budget', () => {
    const seen = [...windowComboIndices(3, 4, 81, [2, 0, 1, 1])];
    assert.equal(seen.length, 81);
    assert.equal(new Set(seen).size, 81);
});

test('windowComboIndices — sampled windows keep every change within one short block of runs', () => {
    // Seven runs and seven filaments exceed the Balanced budget, so the scan
    // samples. It must still try every order a four-run window could choose
    // there, or more heads can miss what fewer heads find.
    const K = 7;
    const N = 7;
    const budget = 65536;
    const current = [3, 1, 4, 1, 5, 2, 6];
    const yielded = [...windowComboIndices(K, N, budget, current)];
    assert.equal(
        yielded.length,
        budget + 1,
        'sampling must not evaluate more than the budget allows'
    );
    const seen = new Set(yielded);
    const index = (entry: number[]) => entry.reduce((sum, digit, j) => sum + digit * K ** j, 0);
    assert.equal(yielded[0], index(current));
    for (let p = 0; p + 4 <= N; p++) {
        for (let v = 0; v < K ** 4; v++) {
            const entry = current.slice();
            for (let t = 0, rest = v; t < 4; t++, rest = Math.floor(rest / K))
                entry[p + t] = rest % K;
            assert.ok(seen.has(index(entry)), `missing ${entry.join(',')}`);
        }
    }
});

test('budgeted assignments are deterministic and converge to exhaustive search', () => {
    const s = windowSetup();
    const search = (budget: number) =>
        computeColorOptimalAssignments(
            s.windowRuns,
            s.wEnd,
            s.layers,
            s.base,
            s.windowFilaments,
            s.pixels,
            budget,
            s.currentEntry
        );
    const exhaustive = search(Infinity);
    assert.deepEqual(search(1_000_000), exhaustive);
    for (const budget of [1, 2, 3]) {
        const sampled = search(budget);
        assert.deepEqual(search(budget), sampled);
        assert.ok(Number.isFinite(sampled.errorFactor));
        assert.ok(sampled.errorFactor <= exhaustive.errorFactor + 1e-9);
        for (const entry of sampled.assignments) {
            if (entry === null) continue;
            assert.equal(entry.length, s.windowRuns.length);
            for (const slot of entry) assert.ok(slot >= 0 && slot < s.windowFilaments.length);
        }
    }
});

test('findConsensusCombo path — same searchDepth run twice yields identical stacks', () => {
    // 10 filaments + a varied palette so windows form and K^N can exceed the
    // Fast combo budget, exercising the deterministic sampler end to end.
    const filaments = [
        filament('d0', '#101010', 0.3, 'd0'), filament('d1', '#383838', 0.3, 'd1'),
        filament('d2', '#606060', 0.3, 'd2'), filament('d3', '#909090', 0.3, 'd3'),
        filament('d4', '#c0c0c0', 0.3, 'd4'), filament('d5', '#ececec', 0.3, 'd5'),
        filament('d6', '#c41f1f', 0.3, 'd6'), filament('d7', '#1f4bc4', 0.3, 'd7'),
        filament('d8', '#1fa33f', 0.3, 'd8'), filament('d9', '#c9a41f', 0.3, 'd9'),
    ];
    const colors = [
        ...gradient(18).map((s) => ({ hex: s.hex, count: 1 })),
        ...['#ff0000', '#00ff00', '#0000ff', '#ffff00', '#ff00ff', '#00ffff'].map((hex) => ({ hex, count: 1 })),
    ];
    const result = generateAutoLayers(filaments, colors, LAYER_HEIGHT, FIRST_LAYER_HEIGHT);
    const run = () => runMultiHeadLayerAnalysisColorFirst(
        filaments, result, colors, LAYER_HEIGHT, FIRST_LAYER_HEIGHT, 8, 'fast', 'color'
    );
    const a = run();
    const b = run();
    assert.equal(a.patchedLayers.length, b.patchedLayers.length);
    for (let i = 0; i < a.patchedLayers.length; i++) {
        assert.equal(a.patchedLayers[i].filamentIdx, b.patchedLayers[i].filamentIdx);
    }
    assert.deepEqual(a.nozzleAssignments, b.nozzleAssignments);
    assert.deepEqual(
        [...a.colorLayerFilaments.entries()].sort(),
        [...b.colorLayerFilaments.entries()].sort()
    );
});

test('runMultiHeadLayerAnalysisColorFirst — head count clamped to MAX_MULTI_HEAD_HEADS', () => {
    assert.equal(MAX_MULTI_HEAD_HEADS, 8);
    // Ten distinct filaments so a request above the cap has room to be clamped.
    const filaments = [
        filament('c0', '#101010', 0.3, 'c0'), filament('c1', '#383838', 0.3, 'c1'),
        filament('c2', '#606060', 0.3, 'c2'), filament('c3', '#888888', 0.3, 'c3'),
        filament('c4', '#b0b0b0', 0.3, 'c4'), filament('c5', '#e0e0e0', 0.3, 'c5'),
        filament('c6', '#b81c1c', 0.3, 'c6'), filament('c7', '#1c46b8', 0.3, 'c7'),
        filament('c8', '#1c9a3c', 0.3, 'c8'), filament('c9', '#c8a41c', 0.3, 'c9'),
    ];
    const colors = [
        ...gradient(14).map((s) => ({ hex: s.hex, count: 1 })),
        ...['#ff0000', '#00ff00', '#0000ff', '#ffff00', '#ff00ff', '#00ffff'].map((hex) => ({ hex, count: 1 })),
    ];
    const result = generateAutoLayers(filaments, colors, LAYER_HEIGHT, FIRST_LAYER_HEIGHT);

    const atCap = runMultiHeadLayerAnalysisColorFirst(
        filaments, result, colors, LAYER_HEIGHT, FIRST_LAYER_HEIGHT, MAX_MULTI_HEAD_HEADS, 'balanced'
    );
    const overCap = runMultiHeadLayerAnalysisColorFirst(
        filaments, result, colors, LAYER_HEIGHT, FIRST_LAYER_HEIGHT, 999, 'balanced'
    );
    assert.equal(overCap.windows.length, atCap.windows.length);
    assert.equal(overCap.patchedLayers.length, atCap.patchedLayers.length);
    assert.deepEqual(
        [...overCap.colorLayerFilaments.entries()].sort(),
        [...atCap.colorLayerFilaments.entries()].sort()
    );
    for (const w of atCap.windows) {
        assert.ok(w.filamentIds.length <= MAX_MULTI_HEAD_HEADS);
    }
});

/** Single-layer runs (five by default), with one swatch explicitly mapped to each surface. */
function multiWindowFixture(
    filaments = [filament('dark', '#363636', 0.66), filament('light', '#e8e8e8', 1.1)],
    sequence = [0, 1, 0, 1, 0],
    hexes = ['#0b0b0b', '#2e2e2e', '#7d7d7d', '#ababab', '#c2c2c2']
) {
    const swatches = hexes.map((hex) => ({ hex, count: 1 }));
    const seed = generateAutoLayers(filaments, swatches, 0.25, 0.25);
    const totalHeight = sequence.length * 0.25;
    const zones = sequence.map((fi, i) => ({
        filamentId: filaments[fi].id, filamentColor: filaments[fi].color,
        filamentTd: filaments[fi].td,
        startHeight: i * 0.25, endHeight: (i + 1) * 0.25,
        idealThickness: 0.25, actualThickness: 0.25,
    }));
    const result: AutoPaintResult = {
        ...seed, totalHeight, transitionZones: zones,
        finalStack: {
            ...seed.finalStack, totalHeight,
            layers: sequence.map((fi, i) => ({
                ...seed.finalStack.layers[0],
                filamentId: filaments[fi].id, filamentColor: filaments[fi].color,
                zoneIndex: i, startHeight: i * 0.25, endHeight: (i + 1) * 0.25, thickness: 0.25,
            })),
            targetMappings: seed.finalStack.targetMappings.map((mapping, i) => ({
                ...mapping, projectedHeight: (i + 1) * 0.25,
            })),
        },
    };
    return { filaments, swatches, result };
}

test('more heads than runs above the foundation still search every run', () => {
    // Four filaments, but only three runs above the foundation: a four-run
    // window could only start on the foundation, which is never searched.
    const filaments = [
        filament('dark', '#363636', 0.66), filament('light', '#e8e8e8', 1.1),
        filament('red', '#b81c1c', 0.3), filament('blue', '#1c46b8', 0.3),
    ];
    const { swatches, result } = multiWindowFixture(
        filaments, [0, 1, 0, 1], ['#0b0b0b', '#2e2e2e', '#7d7d7d', '#ababab']
    );
    const fitting = runMultiHeadLayerAnalysisColorFirst(filaments, result, swatches, 0.25, 0.25, 3);
    const extra = runMultiHeadLayerAnalysisColorFirst(filaments, result, swatches, 0.25, 0.25, 4);
    assert.ok(fitting.windows.length > 0, 'fixture should find an improving window with three heads');
    // The spare head adds no run to reorder, so the routed stack matches three heads.
    assert.deepEqual(
        extra.windows.map((w) => [w.windowStart, w.windowEnd]),
        fitting.windows.map((w) => [w.windowStart, w.windowEnd])
    );
    assert.deepEqual(extra.patchedLayers, fitting.patchedLayers);
    assert.deepEqual(extra.colorLayerFilaments, fitting.colorLayerFilaments);
    // Windows are still scheduled across all four selected heads; the spare one stays idle.
    for (const heads of extra.nozzleAssignments) {
        assert.equal(heads.length, 4);
        assert.ok(heads.includes(-1), `expected an idle head in ${JSON.stringify(heads)}`);
    }
});

test('color-first groups follow final-stack mappings, including weighted centroids', () => {
    const { filaments, swatches, result } = multiWindowFixture();
    const layers = expandZonesToPrinterLayers(result, filaments, 0.25, 0.25);
    const colors = buildColorStack(layers);
    const groups = buildPixelDataColorFirst(swatches, layers, colors, result.finalStack);
    assert.deepEqual(groups.map((group) => group.layerIdx), [0, 1, 2, 3, 4]);
    assert.equal(groups[3].targetRgb.r, 171);

    const merged = buildPixelDataColorFirst([
        { hex: '#7d7d7d', count: 3 }, { hex: '#ababab', count: 1 },
    ], layers, colors, {
        ...result.finalStack,
        targetMappings: result.finalStack.targetMappings.map((mapping) => ({
            ...mapping, projectedHeight: 0.75,
        })),
    });
    assert.equal(merged.length, 1);
    assert.equal(merged[0].layerIdx, 2);
    assert.equal(merged[0].count, 4);
    assert.equal(merged[0].targetRgb.r, (125 * 3 + 171) / 4);

    const grouped = buildColorGroupedPixels(swatches, layers, colors, {
        ...result.finalStack,
        targetMappings: result.finalStack.targetMappings.map((mapping) => ({
            ...mapping, projectedHeight: 0.75,
        })),
    }, COLOR_GROUP_CAP);
    assert.equal(grouped.pixels.length, swatches.length, 'color grouping retains separate targets');
    for (const swatch of swatches) {
        const pixel = grouped.pixels[grouped.hexToGroupIdx.get(swatch.hex)!];
        assert.equal(pixel.layerIdx, 2, 'color grouping honors the final mapped surface');
        assert.deepEqual(pixel.targetRgb, hexToRgb(swatch.hex));
        assert.equal(pixel.actualErr, deltaE(pixel.targetRgb, colors[2]));
    }
});

test('zero-weight colors retain finite groups without changing weighted centroids', () => {
    const { filaments, swatches, result } = multiWindowFixture();
    const layers = expandZonesToPrinterLayers(result, filaments, 0.25, 0.25);
    const colors = buildColorStack(layers);
    const stack = {
        ...result.finalStack,
        targetMappings: result.finalStack.targetMappings.map((mapping) => ({
            ...mapping, projectedHeight: 0.75,
        })),
    };
    const zero = swatches.slice(0, 2).map((swatch) => ({ ...swatch, count: 0 }));
    const empty = buildPixelDataColorFirst(zero, layers, colors, stack);
    assert.equal(empty.length, 1, 'zero-weight colors still need a group for physical routing');
    assert.equal(empty[0].count, 0);
    assert.ok(Number.isFinite(empty[0].actualErr));
    assert.ok(Object.values(empty[0].targetRgb).every(Number.isFinite));

    const weighted = { ...swatches[2], count: 2 };
    for (const samples of [[...zero, weighted], [weighted, ...zero], [zero[0], weighted, zero[1]]]) {
        const merged = buildPixelDataColorFirst(samples, layers, colors, stack);
        assert.equal(merged.length, 1);
        assert.equal(merged[0].count, 2);
        assert.deepEqual(merged[0].targetRgb, hexToRgb(weighted.hex));
        assert.ok(Number.isFinite(merged[0].actualErr));
    }
});

test('run-based candidates preserve fitted optics, merged runs, and changed suffix substrates', () => {
    const filaments = [
        filament('base', '#101010', 0.4), filament('grey', '#777777', 0.7),
        filament('white', '#ffffff', 1.2),
    ];
    const prior = createPriorEffectiveOpticsModel(filaments);
    const model: AppearanceEffectiveOpticsModelV1 = {
        ...prior, applied: true, gateReason: 'applied',
        filaments: prior.filaments.map((entry) => ({
            ...entry, effectiveOpaqueColor: entry.filamentId === 'white' ? [235, 240, 245] : entry.effectiveOpaqueColor,
            transmissionExponent: 1.3,
        })),
        substrateInteractions: [{
            foregroundFilamentId: 'white', substrateFilamentId: 'grey', hdMultiplier: 1.7,
            sampleCount: 20, maxObservedThickness: 0.25,
        }],
    };
    const sequence = [0, 1, 1, 2, 2, 1, 1];
    const layers = sequence.map((fi, i) => ({
        filamentIdx: fi, filamentId: filaments[fi].id,
        filamentRgb: hexToRgb(filaments[fi].color), td: channelHds(filaments[fi]),
        startZ: i * 0.25, thickness: 0.25,
    }));
    const windowRuns = buildColorRuns(layers).slice(1, 3);
    const windowFilaments = [1, 2].map((fi) => ({
        filamentIdx: fi, filamentId: filaments[fi].id,
        rgb: hexToRgb(filaments[fi].color), td: channelHds(filaments[fi]),
    }));
    for (const surface of [1, 2, 4, 6]) {
        const predictions = Array.from({ length: 4 }, (_, combo) => {
            const rgb = predictEffectiveAutoPaintColor(model, layers.slice(0, surface + 1).map((layer, i) => {
                const slot = windowRuns.findIndex((run) => i >= run.startLayerIdx && i <= run.endLayerIdx);
                return {
                    filamentId: slot === -1 ? layer.filamentId : windowFilaments[(combo >> slot) & 1].filamentId,
                    thickness: layer.thickness,
                };
            }))!;
            return { r: rgb[0], g: rgb[1], b: rgb[2] };
        });
        const pixels = predictions.map((targetRgb) => ({ targetRgb, layerIdx: surface, actualErr: 100, count: 1 }));
        const analysis = computeColorOptimalAssignments(
            windowRuns, 4, layers, layers[0].filamentRgb, windowFilaments, pixels, Infinity, undefined, model
        );
        for (let p = 0; p < pixels.length; p++) {
            const slots = analysis.assignments[p]!;
            const selected = slots[0] + slots[1] * 2;
            const errors = predictions.map((color) => deltaE(pixels[p].targetRgb, color));
            assert.ok(Math.abs(errors[selected] - Math.min(...errors)) < 1e-8,
                `surface ${surface}, target ${p}: run optics differ from the shared predictor`);
        }
        assert.ok(Math.abs(analysis.errorFactor - 400) < 1e-8);
    }
});

test('multiple windows use each color\'s realized prefix and suffix', () => {
    const { filaments, swatches, result } = multiWindowFixture();
    const original = expandZonesToPrinterLayers(result, filaments, 0.25, 0.25);
    const baseline = buildColorStack(original);
    const model = createPriorEffectiveOpticsModel(filaments);
    for (const [depth, mode] of [
        ['balanced', 'luminance'], ['thorough', 'luminance'],
        ['balanced', 'color'], ['thorough', 'color'],
    ] as const) {
        const analysis = runMultiHeadLayerAnalysisColorFirst(filaments, result, swatches, 0.25, 0.25, 2, depth, mode);
        assert.deepEqual(analysis.windows.map((w) => [w.windowStart, w.windowEnd]).sort(), [[1, 2], [3, 4]]);
        const pixels = buildPixelData(swatches, original, baseline, result.finalStack);
        const error = (seq: number[], px: typeof pixels[number]) => {
            const rgb = predictEffectiveAutoPaintColor(model, seq.slice(0, px.layerIdx + 1).map((fi, i) => ({
                filamentId: filaments[fi].id, thickness: original[i].thickness,
            })))!;
            return deltaE2000Lab(rgbToLab(px.targetRgb), rgbToLab(hexToRgb(rgbToHex({ r: rgb[0], g: rgb[1], b: rgb[2] }))));
        };
        for (let p = 0; p < swatches.length; p++) {
            const hex = swatches[p].hex;
            const seq = analysis.colorLayerFilaments.get(hex)!;
            const actual = error(seq, pixels[p]);
            assert.ok(actual <= error(original.map((layer) => layer.filamentIdx), pixels[p]) + 1e-8,
                `${hex} worsened from the original stack under CIEDE2000`);
            for (let wi = 0; wi < analysis.windows.length; wi++) {
                const w = analysis.windows[wi];
                if (pixels[p].layerIdx < w.windowStart) continue;
                for (let i = w.windowStart; i <= w.windowEnd; i++) {
                    assert.ok(w.filamentIds.includes(filaments[seq[i]].id), 'routed layer uses a scheduled filament');
                }
                // Independently try every assignment in either selected window,
                // keeping this color's realized prefix and suffix fixed.
                for (let combo = 0; combo < 4; combo++) {
                    const candidate = seq.slice();
                    for (let r = 0; r < 2; r++) {
                        const id = w.filamentIds[(combo >> r) & 1];
                        candidate[w.windowStart + r] = filaments.findIndex((f) => f.id === id);
                    }
                    assert.ok(actual <= error(candidate, pixels[p]) + 1e-8,
                        `${hex}: window ${w.windowStart} can improve the returned stack`);
                }
            }
        }
    }
});

function nozzleSwapCount(windows: string[][], assignments: number[][]): number {
    let state = new Array<string>(assignments[0].length).fill('');
    let cost = 0;
    for (let w = 0; w < windows.length; w++) {
        const next = assignments[w].map((r, k) => r === -1 ? state[k] : windows[w][r]);
        if (w > 0) cost += next.filter((id, k) => id !== state[k]).length;
        state = next;
    }
    return cost;
}

/** Exhaustive oracle on small inputs, including all labeled nozzle injections. */
function exhaustiveNozzleCost(windows: string[][], N: number): number {
    const memo = new Map<string, number>();
    function visit(w: number, state: string[]): number {
        if (w === windows.length) return 0;
        const key = JSON.stringify([w, state]);
        if (memo.has(key)) return memo.get(key)!;
        let best = Infinity;
        const used = new Set<number>();
        function assign(r: number, next: string[]): void {
            if (r === windows[w].length) {
                const swaps = w === 0 ? 0 : next.filter((id, k) => id !== state[k]).length;
                best = Math.min(best, swaps + visit(w + 1, next));
                return;
            }
            for (let k = 0; k < N; k++) {
                if (used.has(k)) continue;
                used.add(k);
                const candidate = next.slice();
                candidate[k] = windows[w][r];
                assign(r + 1, candidate);
                used.delete(k);
            }
        }
        assign(0, state.slice());
        memo.set(key, best);
        return best;
    }
    return visit(0, new Array<string>(N).fill(''));
}

test('nozzle scheduling matches exhaustive optima across full and idle events', (t) => {
    t.mock.method(console, 'log', () => {});
    t.mock.method(console, 'group', () => {});
    t.mock.method(console, 'groupEnd', () => {});
    const events = [[], ['A'], ['B'], ['C'], ['A', 'B'], ['A', 'C'], ['B', 'C']];
    for (let code = 0; code < events.length ** 4; code++) {
        let digits = code;
        const windows = Array.from({ length: 4 }, () => {
            const event = events[digits % events.length];
            digits = Math.floor(digits / events.length);
            return event;
        });
        assert.equal(nozzleSwapCount(windows, optimizeNozzleAssignments(windows, 2)),
            exhaustiveNozzleCost(windows, 2), JSON.stringify(windows));
    }
    const windows = [['A', 'B', 'C'], ['D'], ['B', 'E'], [], ['A', 'B', 'E']];
    assert.equal(nozzleSwapCount(windows, optimizeNozzleAssignments(windows, 3)),
        exhaustiveNozzleCost(windows, 3));
});

test('consecutive full-head windows at the eight-head cap finish without permutations', (t) => {
    t.mock.method(console, 'log', () => {});
    t.mock.method(console, 'group', () => {});
    t.mock.method(console, 'groupEnd', () => {});
    const full = Array.from({ length: MAX_MULTI_HEAD_HEADS }, (_, i) => `f${i}`);
    const windows = [full, full, [...full].reverse(), [...full.slice(1), 'new']];
    const start = performance.now();
    const assignments = optimizeNozzleAssignments(windows, MAX_MULTI_HEAD_HEADS);
    assert.ok(performance.now() - start < 1000, 'eight-head scheduling must remain bounded');
    assert.equal(nozzleSwapCount(windows, assignments), 1);
    assert.deepEqual(assignments, optimizeNozzleAssignments(windows, MAX_MULTI_HEAD_HEADS));
    for (const assignment of assignments) {
        assert.deepEqual([...assignment].sort((a, b) => a - b), full.map((_, i) => i));
    }
});
