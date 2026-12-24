/**
 * The command line builds what the app builds. Each case runs one fixture through the library
 * calls the app's hooks, workers and 3D panel make, in the panel's order, and through
 * headlessBuild, then compares the color order, the layer plan and the print instructions.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { RegionStackPlan, Swatch, ThreeDControlsStateShape } from '../src/types/index.ts';
import type { FinalPrintableStackSnapshot } from '../src/types/appearance.ts';
import { autoPaintToSliceHeights } from '../src/lib/autoPaint.ts';
import {
    fitAutoPaintAppearanceModel,
    generateAutoPaintLayers,
    printableSwatchesFromSimulation,
    weightAutoPaintImageSwatches,
} from '../src/lib/autoPaintInputs.ts';
import { reconcileColorOrder } from '../src/lib/colorOrder.ts';
import { reconcileColorSliceHeight } from '../src/lib/colorSliceHeight.ts';
import { applyFillerToBuild } from '../src/lib/fillerFilament.ts';
import {
    DEFAULT_HEADLESS_AUTO_PAINT,
    DEFAULT_HEADLESS_PRINT_SETTINGS,
    buildStateHeadSchedule,
    buildStatePrintInstructionsText,
    buildStateSwapPlan,
    manualBuildState,
    manualColorStack,
    planAutoPaintBuild,
    planRegionStacksOrShared,
    type HeadlessImage,
} from '../src/lib/headlessBuild.ts';
import { multiHeadBuildSnapshot, singleHeadBuildSnapshot } from '../src/lib/multiHeadBuild.ts';
import { runMultiHeadLayerAnalysisColorFirst } from '../src/lib/multiHeadAnalysisColorFirst.ts';
import { restoreSoftEdgeColors } from '../src/lib/imageSwatches.ts';
import { simulatePrintableFeatures } from '../src/lib/printableFeatures.ts';
import {
    instructionText,
    printInstructionSettings,
    type WorkingInstructionSettings,
} from '../src/lib/printInstructionSettings.ts';
import { planRegionStacks } from '../src/lib/regionStacks.ts';
import { useSwapPlan } from '../src/hooks/useSwapPlan.ts';
import { ENGLISH_PRINTING } from '../cli/instructions.ts';
import { opaqueSwatches } from '../cli/inputs.ts';
import { makeFilament } from './helpers/appearanceFixtures.ts';

const print = DEFAULT_HEADLESS_PRINT_SETTINGS;

/** Vertical bands, one per color, with a transparent corner. */
function bands(colors: [number, number, number][], bandWidth = 8, height = 24): HeadlessImage {
    const width = colors.length * bandWidth;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const i = (y * width + x) * 4;
            const [r, g, b] = colors[Math.floor(x / bandWidth)];
            data.set([r, g, b, x < 2 && y < 2 ? 0 : 255], i);
        }
    }
    return { width, height, data };
}

/** The panel's Print Instructions for a built state, through the app's hook. */
function appInstructions(built: ThreeDControlsStateShape, working: WorkingInstructionSettings) {
    const settings = printInstructionSettings(built, working);
    let plan!: ReturnType<typeof useSwapPlan>;
    function Probe() {
        plan = useSwapPlan(settings);
        return null;
    }
    renderToStaticMarkup(createElement(Probe));
    return {
        swapPlan: plan.swapPlan,
        headSchedule: plan.multiHeadPlan,
        text: instructionText(settings, ENGLISH_PRINTING, {
            swapPlan: plan.swapPlan,
            multiHeadPlan: plan.multiHeadPlan,
        }),
    };
}

function working(state: ThreeDControlsStateShape): WorkingInstructionSettings {
    return {
        paintMode: state.paintMode,
        autoPaintResult: state.autoPaintResult,
        colorOrder: state.colorOrder,
        colorSliceHeights: state.colorSliceHeights,
        filtered: state.filteredSwatches,
        filaments: state.filaments,
        layerHeight: state.layerHeight,
        slicerFirstLayerHeight: state.slicerFirstLayerHeight,
        flatPaint: !!state.flatPaint,
        flatPaintFaceUp: !!state.flatPaintFaceUp,
        regionStacks: !!state.regionStacks,
        multiHeadMode: !!state.multiHeadMode,
        smoothMeshingStrength: state.smoothMeshingStrength ?? 'none',
        filamentSwaps: state.filamentSwaps ?? 'automatic',
    };
}

function assertSameInstructions(app: ThreeDControlsStateShape, cli: ThreeDControlsStateShape) {
    const fromApp = appInstructions(app, working(app));
    assert.deepEqual(buildStateSwapPlan(cli), fromApp.swapPlan, 'swap plan');
    assert.deepEqual(buildStateHeadSchedule(cli), fromApp.headSchedule, 'head schedule');
    assert.equal(buildStatePrintInstructionsText(cli, ENGLISH_PRINTING), fromApp.text);
}

test('manual mode: the CLI stacks, plans and describes colors as the app does', () => {
    // The five colors from the architecture review, in Swatches order.
    const image = bands([
        [0, 0, 255],
        [200, 200, 255],
        [255, 255, 0],
        [20, 20, 20],
        [255, 0, 0],
    ]);
    const filtered: Swatch[] = opaqueSwatches(image);
    assert.equal(filtered.length, 5);

    // App: useColorSlicing on a new image, then the panel's manual Apply.
    const appOrder = reconcileColorOrder(filtered, [], []);
    const appHeights = filtered.map((_, index) =>
        reconcileColorSliceHeight(
            undefined,
            print.layerHeight,
            print.slicerFirstLayerHeight,
            index === appOrder[0]
        )
    );
    const app = applyFillerToBuild(
        singleHeadBuildSnapshot({
            ...print,
            paintMode: 'manual',
            filaments: [],
            colorOrder: appOrder,
            colorSliceHeights: appHeights,
            filteredSwatches: filtered,
        })
    );

    // CLI: export without --order or --heights.
    const stack = manualColorStack(filtered, print);
    const cli = manualBuildState(filtered, print, stack);

    assert.deepEqual(
        cli.colorOrder.map((index) => filtered[index].hex.toLowerCase()),
        ['#0000ff', '#141414', '#ff0000', '#c8c8ff', '#ffff00'],
        'darkest first'
    );
    assert.deepEqual(cli, app);
    assertSameInstructions(app, cli);
});

const filaments = [
    makeFilament('k', '#151515', 0.6, 'Black'),
    makeFilament('w', '#f2f2f2', 1.2, 'White'),
    makeFilament('r', '#d02020', 0.8, 'Red'),
    makeFilament('y', '#f0d020', 1.0, 'Yellow'),
];
const autoPaintImage = bands([
    [30, 30, 30],
    [220, 60, 50],
    [235, 210, 70],
    [240, 240, 240],
    [140, 70, 60],
]);
// Soft edge pixels in shades a browser canvas gives them.
for (const [pixel, r, g, b, a] of [
    [9, 221, 60, 50, 128],
    [10, 217, 57, 47, 27],
    [18, 236, 210, 70, 200],
]) {
    autoPaintImage.data.set([r, g, b, a], pixel * 4);
}

for (const mode of ['relief', 'flat-paint', 'per-region', 'multi-head'] as const) {
    test(`Auto-paint ${mode}: the CLI builds the app's layer plan and instructions`, () => {
        const autoPaint = {
            ...DEFAULT_HEADLESS_AUTO_PAINT,
            optimizerAlgorithm: 'fast' as const,
            optimizerSeed: 7,
            flatPaint: mode === 'flat-paint',
            regionStacks: mode === 'per-region',
            multiHeadMode: mode === 'multi-head',
            multiHeadCount: 2,
        };
        const filtered = opaqueSwatches(autoPaintImage);

        // App: usePrintableFeatureSimulation, useAutoPaintWorker and the worker, then Apply.
        const simulation = simulatePrintableFeatures({
            width: autoPaintImage.width,
            height: autoPaintImage.height,
            data: restoreSoftEdgeColors(autoPaintImage.data),
            pixelSizeMm: print.pixelSize,
            lineWidthMm: autoPaint.ditherLineWidth,
            omitAtRiskPixels: autoPaint.omitAtRiskPixels,
            measureShading: autoPaint.keepShading,
        });
        const imageSwatches = weightAutoPaintImageSwatches(
            printableSwatchesFromSimulation(simulation, filtered),
            autoPaint.regionWeightingMode
        );
        const request = {
            filaments,
            imageSwatches,
            layerHeight: print.layerHeight,
            firstLayerHeight: print.slicerFirstLayerHeight,
            maxHeight: autoPaint.maxHeight,
            enhancedColorMatch: autoPaint.enhancedColorMatch,
            maxRepeatedSwaps: autoPaint.maxRepeatedSwaps,
            optimizerOptions: {
                algorithm: autoPaint.optimizerAlgorithm,
                maxExtraRepeats: autoPaint.maxRepeatedSwaps,
                transitionOpacity: autoPaint.transitionOpacity,
                preserveSeparation: autoPaint.preserveSeparation,
                separationMaxDeltaE: autoPaint.separationMaxDeltaE,
                failOnSeparationError: autoPaint.failOnSeparationError,
                seed: autoPaint.optimizerSeed,
            },
            baseFilamentId: null,
            shadingBorders: simulation.shadingBorders,
        };
        const { result } = generateAutoPaintLayers(request, fitAutoPaintAppearanceModel(request));
        const sliceData = autoPaintToSliceHeights(
            result,
            print.layerHeight,
            print.slicerFirstLayerHeight
        );
        const regionStackPlan: RegionStackPlan | null = autoPaint.regionStacks
            ? planRegionStacks({
                  result: { finalStack: result.finalStack },
                  filaments,
                  alignment: autoPaint.flatPaint ? 'top' : 'bottom',
                  maxFilamentsPerLayer: autoPaint.regionStacksMaxFilaments,
                  imageSwatches,
                  pixelCount: simulation.width * simulation.height,
              })
            : null;
        const multiHead = autoPaint.multiHeadMode
            ? runMultiHeadLayerAnalysisColorFirst(
                  filaments,
                  result,
                  imageSwatches,
                  print.layerHeight,
                  print.slicerFirstLayerHeight,
                  autoPaint.multiHeadCount,
                  autoPaint.multiHeadSearchDepth,
                  autoPaint.multiHeadColorMode,
                  false
              )
            : null;
        const app = applyFillerToBuild(
            multiHeadBuildSnapshot(
                {
                    ...print,
                    ...autoPaint,
                    paintMode: 'autopaint',
                    filaments,
                    autoPaintMaxHeight: autoPaint.maxHeight,
                    baseFilamentId: null,
                    colorSliceHeights: sliceData.colorSliceHeights,
                    colorOrder: sliceData.colorOrder,
                    filteredSwatches: sliceData.virtualSwatches,
                    regionStackPlan: regionStackPlan ?? undefined,
                    autoPaintResult: result,
                    autoPaintSwatches: sliceData.virtualSwatches,
                    autoPaintFilamentSwatches: sliceData.filamentSwatches,
                },
                multiHead
            )
        );

        const cli = planAutoPaintBuild({
            image: autoPaintImage,
            filtered,
            filaments,
            print,
            autoPaint,
        }).state;

        assert.deepEqual(cli.autoPaintResult?.layers, app.autoPaintResult?.layers, 'layers');
        assert.deepEqual(cli.colorOrder, app.colorOrder, 'color order');
        assert.deepEqual(cli.colorSliceHeights, app.colorSliceHeights, 'slice heights');
        assert.deepEqual(cli.filteredSwatches, app.filteredSwatches, 'virtual swatches');
        assert.deepEqual(cli.regionStackPlan, app.regionStackPlan, 'region stacks');
        assert.equal(!!cli.flatPaint, mode === 'flat-paint');
        assert.equal(!!cli.regionStackPlan, mode === 'per-region', 'per-region stacks planned');
        assert.equal(!!cli.multiHeadMode, mode === 'multi-head', 'multi-head layout found');
        assert.deepEqual(cli.nozzleAssignments, app.nozzleAssignments, 'head assignments');
        assert.deepEqual(cli.patchedTransitionZones, app.patchedTransitionZones, 'patched zones');
        assertSameInstructions(app, cli);
    });
}

test('a per-region planner error falls back to the shared stack, as in the app', () => {
    const options = {
        result: { finalStack: undefined as unknown as FinalPrintableStackSnapshot },
        filaments,
        alignment: 'bottom' as const,
        maxFilamentsPerLayer: 2,
        imageSwatches: [],
    };
    assert.equal(
        planRegionStacksOrShared(options, () => {
            throw new Error('planner failed');
        }),
        null
    );
    const plan = { stacks: [] } as unknown as RegionStackPlan;
    assert.equal(
        planRegionStacksOrShared(options, () => plan),
        plan
    );
});
