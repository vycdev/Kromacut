import assert from 'node:assert/strict';
import test from 'node:test';
import type { MultiHeadMeshPart } from '../src/lib/multiHeadGeometry.ts';
import { inspectMeshIntegrity } from './meshDiagnostics.ts';
import type { Rgb } from '../src/lib/colorDifference.ts';
import { createFinalStackTargetHeightCache } from '../src/lib/autoPaint.ts';
import { deltaE2000 } from '../src/lib/colorDifference.ts';
import { buildPixelData } from '../src/lib/multiHeadAnalysis.ts';
import { importantAreaBuild } from '../src/lib/importantAreaBuild.ts';
import {
    multiHeadBuildSnapshot,
    multiHeadPredictedGain,
    getMultiHeadRoutingPlan,
    multiHeadExportOptions,
} from '../src/lib/multiHeadBuild.ts';
import { buildPerColorLayerColors } from '../src/lib/patchedLayersToPlan.ts';
import { buildMultiHeadSchedule } from '../src/lib/multiHeadSchedule.ts';
import {
    createMultiHeadTargetHeightCache,
    generateMultiHeadMeshes,
} from '../src/lib/multiHeadGeometry.ts';
import { quantizeHeightMap } from '../src/lib/heightDithering.ts';
import { improvingAnalysisFixture } from './helpers/improvingMultiHeadFixture.ts';

test('routed builds fall back when the predicted gain does not justify the head swaps', () => {
    const { state, analysis, layers } = improvingAnalysisFixture();
    const unchanged = layers.map((layer) => layer.filamentIdx);
    const noGain = {
        ...analysis,
        colorLayerFilaments: new Map([...analysis.colorLayerFilaments.keys()].map((hex) => [hex, unchanged])),
    };
    const built = multiHeadBuildSnapshot({ ...state, multiHeadCount: 2 }, noGain);
    assert.equal(built.multiHeadMode, false);
    assert.equal(built.perColorLayerColors, undefined);
    assert.equal(getMultiHeadRoutingPlan(built), undefined);
    // The same plan with its real paths clears the check.
    assert.equal(multiHeadBuildSnapshot({ ...state, multiHeadCount: 2 }, analysis).multiHeadMode, true);
});

test('without Enhanced color matching, the single-head stack never wins or reports a match', () => {
    const { state, analysis } = improvingAnalysisFixture();
    const autoPaintResult = structuredClone(state.autoPaintResult!);
    const [marked, other] = autoPaintResult.finalStack.targetMappings;
    // The single-head stack promises the marked color exactly, which it may not print.
    marked.predictedColor = marked.targetColor;
    other.usageWeight = 100 * marked.usageWeight;
    const build = { ...state, autoPaintResult, multiHeadCount: 2, enhancedColorMatch: false };
    const colors = [{ hex: marked.targetColor.hex, count: 1, marked: 1 }];
    const usual = multiHeadBuildSnapshot(build, analysis);
    assert.equal(usual.multiHeadMode, true);
    const rejected = multiHeadBuildSnapshot(build, { ...analysis, windows: [] });
    assert.equal(rejected.multiHeadMode, false);
    assert.equal(importantAreaBuild(rejected, usual, colors).multiHeadMode, true);
    assert.equal(importantAreaBuild(usual, rejected, colors).multiHeadMode, true);
    const unrouted = importantAreaBuild(rejected, undefined, colors);
    assert.equal(unrouted.autoPaintResult!.importantArea, undefined);
});

test('predicted gain compares routed colors with the final stack, weighted by color usage', () => {
    const { state, layers } = improvingAnalysisFixture();
    const finalStack = state.autoPaintResult!.finalStack;
    const [heavy, light] = finalStack.targetMappings;
    const stack = {
        ...finalStack,
        targetMappings: [
            { ...heavy, usageWeight: 3 },
            { ...light, usageWeight: 1 },
            // Colors without weight or a routed path do not count toward the mean.
            { ...light, targetColor: { ...light.targetColor, hex: '#123456' }, usageWeight: 1 },
            { ...heavy, targetColor: { ...heavy.targetColor, hex: '#654321' }, usageWeight: 0 },
        ],
    };
    const surface = (height: number) => layers.findIndex((l) => l.startZ + l.thickness + 1e-8 >= height);
    const routed = (hex: string, surfaceIdx: number, color: string) => {
        const colors = layers.map(() => '#000000');
        colors[surfaceIdx] = color;
        return [hex, colors] as const;
    };
    const perColor = new Map([
        // The heavy color reaches its exact target; the light one stays as predicted.
        routed(heavy.targetColor.hex, surface(heavy.projectedHeight), heavy.targetColor.hex),
        routed(light.targetColor.hex, surface(light.projectedHeight), light.predictedColor.hex),
        routed('#654321', 0, '#000000'),
    ]);
    const heavyError = deltaE2000([...heavy.targetColor.rgb] as Rgb, [...heavy.predictedColor.rgb] as Rgb);
    assert.ok(heavyError > 0);
    const gain = multiHeadPredictedGain(stack, layers, perColor);
    assert.ok(Math.abs(gain - (heavyError * 3) / 4) < 1e-9, `gain ${gain}`);
    assert.equal(multiHeadPredictedGain(stack, layers, new Map()), 0);
    // An important area weighs the colors itself.
    const marked = [{ hex: heavy.targetColor.hex, count: 1 }, { hex: light.targetColor.hex, count: 0 }];
    assert.equal(multiHeadPredictedGain(stack, layers, perColor, marked), heavyError);
    // That includes a color the stack dropped, by the palette entry it prints.
    const dropped = { ...stack, targetMappings: [stack.targetMappings[1]] };
    assert.ok(Math.abs(multiHeadPredictedGain(dropped, layers, perColor, marked) - heavyError) < 1e-9);
});

test('routed preview colors use the final stack appearance model', () => {
    const { state, analysis } = improvingAnalysisFixture();
    const finalStack = state.autoPaintResult!.finalStack;
    // A fitted lightness offset applies to every prediction, like a passing global fit.
    const appearanceModel = { ...finalStack.appearanceModel, applied: true, deltaL: 6 };
    const corrected = {
        ...state,
        multiHeadCount: 2,
        autoPaintResult: { ...state.autoPaintResult!, finalStack: { ...finalStack, appearanceModel } },
    };
    const built = multiHeadBuildSnapshot(corrected, analysis);
    assert.equal(built.multiHeadMode, true);
    const expected = buildPerColorLayerColors(
        analysis.patchedLayers, analysis.colorLayerFilaments, state.filaments, appearanceModel.effectiveOptics, appearanceModel
    );
    const uncorrected = buildPerColorLayerColors(
        analysis.patchedLayers, analysis.colorLayerFilaments, state.filaments, appearanceModel.effectiveOptics
    );
    assert.deepEqual(built.perColorLayerColors, expected);
    assert.notDeepEqual(built.perColorLayerColors, uncorrected);
});

test('clamped analysis retains selected physical heads as EMPTY in the schedule and export', () => {
    const { state, analysis } = improvingAnalysisFixture();
    const original = structuredClone(analysis);
    assert.ok(analysis.nozzleAssignments.every((heads) => heads.length === 2));
    for (const headCount of [2, 4, 8]) {
        const built = multiHeadBuildSnapshot({ ...state, multiHeadCount: headCount }, analysis);
        const plan = getMultiHeadRoutingPlan(built);
        assert.ok(plan, `${headCount} selected heads must accept the two-filament plan`);
        assert.equal(plan.multiHeadCount, headCount);
        plan.nozzleAssignments.forEach((heads, i) => {
            assert.deepEqual(heads.slice(0, 2), original.nozzleAssignments[i]);
            assert.deepEqual(heads.slice(2), new Array(headCount - 2).fill(-1));
        });
        plan.nonWindowedRanges.forEach((range, i) => {
            assert.deepEqual(
                range.nozzleFilaments.slice(0, 2),
                original.nonWindowedRanges[i].nozzleFilaments
            );
            assert.deepEqual(range.nozzleFilaments.slice(2), new Array(headCount - 2).fill(''));
        });
        const schedule = buildMultiHeadSchedule(plan)!;
        assert.ok(schedule.length > 0);
        for (const event of schedule) {
            assert.equal(event.nozzles.length, headCount);
            assert.ok(event.nozzles.slice(2).every((head) => head.empty && !head.changed));
        }
        const options = multiHeadExportOptions(plan);
        assert.equal(options.extruderCount, headCount);
        assert.deepEqual(
            options.headFilamentIds,
            schedule[0].nozzles.map(({ filamentId }) => filamentId)
        );
    }
    assert.deepEqual(analysis, original, 'padding must not mutate the worker result');
});

test('zero-weight printable colors use the analyzer fallback and retain their routed geometry', async () => {
    const { state, analysis, swatches, layers, colors } = improvingAnalysisFixture();
    const stack = state.autoPaintResult!.finalStack;
    const missing = swatches.at(-1)!;
    assert.equal(missing.edgeWeight, 0);
    assert.ok(
        !stack.targetMappings.some(
            (mapping) => mapping.targetColor.hex === missing.hex.toUpperCase()
        )
    );
    assert.ok(analysis.colorLayerFilaments.has(missing.hex));
    const plan = getMultiHeadRoutingPlan(
        multiHeadBuildSnapshot({ ...state, multiHeadCount: 2 }, analysis)
    )!;
    const expected = buildPixelData([missing], layers, colors, stack)[0];
    for (const dithering of [undefined, { layerHeight: 0.25 }]) {
        const targets = createMultiHeadTargetHeightCache(
            stack,
            plan.colorLayerFilaments.keys(),
            0.25,
            1.25,
            dithering
        );
        const existing = createFinalStackTargetHeightCache(
            stack.targetMappings,
            0.25,
            1.25,
            dithering ? { ...dithering, palette: stack.palette } : undefined
        );
        for (const [key, height] of existing) assert.equal(targets.get(key), height);
        const height = targets.get(parseInt(missing.hex.slice(1), 16));
        assert.equal(
            height,
            layers[expected.layerIdx].startZ + layers[expected.layerIdx].thickness
        );
        const data = new Uint8ClampedArray(3 * 3 * 4);
        const pixelHeights = new Float32Array(9);
        for (let i = 0; i < 9; i++) {
            const key = parseInt((i === 4 ? missing.hex : swatches[3].hex).slice(1), 16);
            data.set([key >> 16, (key >> 8) & 255, key & 255, 255], i * 4);
            pixelHeights[i] = targets.get(key)!;
        }
        quantizeHeightMap(pixelHeights, 3, 3, {
            layerHeight: 0.25,
            slicerFirstLayerHeight: 0.25,
            minModelH: 0.25,
            maxModelH: 1.25,
            heightDithering: !!dithering,
            ditherLineWidth: 0.1,
            pixelSize: 0.1,
        });
        const parts: MultiHeadMeshPart[] = [];
        for await (const part of generateMultiHeadMeshes({
            plan,
            data,
            imageWidth: 3,
            minX: 0,
            minY: 0,
            width: 3,
            height: 3,
            pixelHeights,
            pixelSize: 0.1,
            heightScale: 1,
            strength: 'none',
            yieldIntervalMs: Infinity,
            onYield: async () => {},
        }))
            parts.push(part);
        const center = parts.filter((part) => part.activePixelCount === 1);
        assert.deepEqual(
            center.map((part) => part.layerIndex),
            Array.from({ length: expected.layerIdx + 1 }, (_, i) => i)
        );
        for (const part of center) {
            const filament =
                state.filaments[analysis.colorLayerFilaments.get(missing.hex)![part.layerIndex]];
            assert.equal(part.mesh.userData.kromacutFilamentHex, filament.color);
            const mesh = part.mesh.geometry.userData.kromacutExportGeometry;
            assert.equal(inspectMeshIntegrity(mesh).isValid, true);
        }
    }
});
