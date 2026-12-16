/**
 * The 3D panel's Apply step without the panel: turn an image, print settings and (for
 * Auto-paint) a filament list into the built state the 3D view meshes and the exporters write.
 * Each step calls the same library code the app's hooks and workers call, in the same order:
 * printable-detail analysis, Auto-paint, multi-head analysis or per-region stacks, and the
 * build snapshot. React-free and synchronous, for the command-line tool and tests.
 */
import type {
    AutoPaintRepeatLimit,
    AutoPaintTransitionOpacity,
    Filament,
    FillerSummary,
    InstructionFiller,
    MultiHeadRoutingPlan,
    RegionStackPlan,
    SmoothMeshingStrength,
    Swatch,
    ThreeDControlsStateShape,
} from '../types/index.ts';
import {
    autoPaintResultMatchesSliceGrid,
    autoPaintToSliceHeights,
    SEPARATION_MAX_DELTA_E,
    type AutoPaintImageSwatch,
    type AutoPaintResult,
} from './autoPaint.ts';
import type { AppearanceProfileV1 } from './appearanceProfile.ts';
import {
    printableSwatchesFromSimulation,
    runAutoPaint,
    weightAutoPaintImageSwatches,
    type RegionWeightingMode,
} from './autoPaintInputs.ts';
import { reconcileColorOrder } from './colorOrder.ts';
import { reconcileColorSliceHeight } from './colorSliceHeight.ts';
import type { Export3MFOptions } from './export3mf.ts';
import { applyFillerToBuild, createFillerModel } from './fillerFilament.ts';
import { describeBaseLayer, effectiveBaseFilamentId } from './baseLayer.ts';
import {
    getMultiHeadRoutingPlan,
    multiHeadBuildSnapshot,
    multiHeadExportOptions,
    singleHeadBuildSnapshot,
} from './multiHeadBuild.ts';
import {
    runMultiHeadLayerAnalysisColorFirst,
    type ColorFirstResult,
} from './multiHeadAnalysisColorFirst.ts';
import { buildMultiHeadSchedule, type MultiHeadScheduleEvent } from './multiHeadSchedule.ts';
import type { ModelBuildSettings } from './modelBuild.ts';
import { printableFirstLayerHeight } from './colorSliceHeight.ts';
import { simulatePrintableFeatures, type PrintableFeatureSimulation } from './printableFeatures.ts';
import { DEFAULT_EFFECTIVE_LINE_WIDTH, DEFAULT_PRINT_SETTINGS } from './printSettingsStorage.ts';
import { DEFAULT_MAX_FILAMENTS_PER_LAYER, planRegionStacks } from './regionStacks.ts';
import {
    buildPrintInstructionsText,
    buildSwapPlan,
    type PrintInstructionsTranslator,
    type SwapEntry,
} from './swapPlan.ts';

export interface HeadlessPrintSettings {
    layerHeight: number;
    slicerFirstLayerHeight: number;
    pixelSize: number;
    smoothMeshingStrength: SmoothMeshingStrength;
}

export const DEFAULT_HEADLESS_PRINT_SETTINGS: HeadlessPrintSettings = { ...DEFAULT_PRINT_SETTINGS };

/** Auto-paint options, with the 3D panel's defaults for a first visit. */
export interface HeadlessAutoPaintSettings {
    maxHeight?: number;
    enhancedColorMatch: boolean;
    preserveSeparation: boolean;
    separationMaxDeltaE: number;
    failOnSeparationError: boolean;
    maxRepeatedSwaps: AutoPaintRepeatLimit;
    transitionOpacity: AutoPaintTransitionOpacity;
    heightDithering: boolean;
    ditherLineWidth: number;
    omitAtRiskPixels: boolean;
    flatPaint: boolean;
    flatPaintFaceUp: boolean;
    regionStacks: boolean;
    regionStacksMaxFilaments: number;
    optimizerAlgorithm: 'fast' | 'balanced' | 'thorough' | 'deep' | 'exact';
    optimizerSeed?: number;
    regionWeightingMode: RegionWeightingMode;
    multiHeadMode: boolean;
    multiHeadCount: number;
    multiHeadSearchDepth: 'fast' | 'balanced' | 'thorough';
    multiHeadColorMode: 'luminance' | 'color';
    /**
     * Filament that prints hidden material (#275); null, or an ID the
     * filament list lacks, is Auto: the stack's own foundation and backing.
     */
    fillerFilamentId: string | null;
    /**
     * Fixed base layer filament under the stack (#95); null, or an ID the
     * filament list lacks, is None: no base layer.
     */
    baseFilamentId: string | null;
}

export const DEFAULT_HEADLESS_AUTO_PAINT: HeadlessAutoPaintSettings = {
    enhancedColorMatch: false,
    preserveSeparation: false,
    separationMaxDeltaE: SEPARATION_MAX_DELTA_E,
    failOnSeparationError: true,
    maxRepeatedSwaps: 0,
    transitionOpacity: 0.9,
    heightDithering: false,
    ditherLineWidth: DEFAULT_EFFECTIVE_LINE_WIDTH,
    omitAtRiskPixels: false,
    flatPaint: false,
    flatPaintFaceUp: false,
    regionStacks: false,
    regionStacksMaxFilaments: DEFAULT_MAX_FILAMENTS_PER_LAYER,
    optimizerAlgorithm: 'balanced',
    regionWeightingMode: 'uniform',
    multiHeadMode: false,
    multiHeadCount: 4,
    multiHeadSearchDepth: 'balanced',
    multiHeadColorMode: 'luminance',
    fillerFilamentId: null,
    baseFilamentId: null,
};

export interface HeadlessImage {
    data: Uint8ClampedArray;
    width: number;
    height: number;
}

/**
 * Manual mode's color stack for the image's opaque swatches: darkest first, as the 3D panel
 * orders a new image, the first color on the printable first layer and each later color one
 * layer high, unless overridden.
 */
export function manualColorStack(
    filtered: readonly Swatch[],
    print: Pick<HeadlessPrintSettings, 'layerHeight' | 'slicerFirstLayerHeight'>,
    overrides: { colorOrder?: number[]; colorSliceHeights?: number[] } = {}
): { colorOrder: number[]; colorSliceHeights: number[] } {
    const colorOrder = overrides.colorOrder ?? reconcileColorOrder(filtered, [], []);
    const seen = new Set<number>();
    for (const index of colorOrder) {
        if (!Number.isInteger(index) || index < 0 || index >= filtered.length || seen.has(index)) {
            throw new Error(
                `Color order must list each of the ${filtered.length} color indices 0–${filtered.length - 1} at most once`
            );
        }
        seen.add(index);
    }
    const colorSliceHeights = filtered.map(() => 0);
    colorOrder.forEach((swatchIndex, position) => {
        colorSliceHeights[swatchIndex] = reconcileColorSliceHeight(
            overrides.colorSliceHeights?.[swatchIndex],
            print.layerHeight,
            print.slicerFirstLayerHeight,
            position === 0
        );
    });
    return { colorOrder, colorSliceHeights };
}

export interface AutoPaintPlan {
    simulation: PrintableFeatureSimulation;
    printableSwatches: Swatch[];
    imageSwatches: AutoPaintImageSwatch[];
    result: AutoPaintResult;
    /** The built state, as the 3D panel hands it to the 3D view and exporters. */
    state: ThreeDControlsStateShape;
    multiHeadPlan?: MultiHeadRoutingPlan;
    regionStackPlan?: RegionStackPlan;
    /** Requested modes that fell back, as the panel's notices report them. */
    notices: string[];
}

export interface AutoPaintPlanRequest {
    image: HeadlessImage;
    /** The image's opaque swatches, in Swatches order. */
    filtered: Swatch[];
    filaments: Filament[];
    appearance?: AppearanceProfileV1;
    print: HeadlessPrintSettings;
    autoPaint: HeadlessAutoPaintSettings;
    onOptimizerProgress?: (iteration: number, total: number, bestScore: number) => void;
}

/** Run Auto-paint and plan its build as the 3D panel's Apply does. */
export function planAutoPaintBuild(request: AutoPaintPlanRequest): AutoPaintPlan {
    const { image, filtered, filaments, appearance, print, autoPaint } = request;
    if (filaments.length === 0) throw new Error('Auto-paint needs at least one filament');
    if (filtered.length === 0) throw new Error('The image has no opaque pixels');

    const simulation = simulatePrintableFeatures({
        width: image.width,
        height: image.height,
        data: image.data,
        pixelSizeMm: print.pixelSize,
        lineWidthMm: autoPaint.ditherLineWidth,
        omitAtRiskPixels: autoPaint.omitAtRiskPixels,
    });
    const printableSwatches = printableSwatchesFromSimulation(simulation, filtered);
    const imageSwatches = weightAutoPaintImageSwatches(
        printableSwatches,
        autoPaint.regionWeightingMode
    );
    const { result } = runAutoPaint({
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
            ...(autoPaint.optimizerSeed !== undefined && { seed: autoPaint.optimizerSeed }),
            ...(request.onOptimizerProgress && { onProgress: request.onOptimizerProgress }),
        },
        appearance,
        baseFilamentId: effectiveBaseFilamentId(autoPaint.baseFilamentId, filaments),
    });
    if (!autoPaintResultMatchesSliceGrid(result, print.layerHeight, print.slicerFirstLayerHeight)) {
        throw new Error('Auto-paint result does not match the print layer grid');
    }
    const sliceData = autoPaintToSliceHeights(
        result,
        print.layerHeight,
        print.slicerFirstLayerHeight
    );
    const notices: string[] = [];

    const ditherActive = autoPaint.heightDithering && !autoPaint.preserveSeparation;
    const multiHeadRequested = autoPaint.multiHeadMode && !autoPaint.flatPaint;
    let activeResult: ColorFirstResult | null = null;
    if (multiHeadRequested) {
        try {
            activeResult = runMultiHeadLayerAnalysisColorFirst(
                filaments,
                result,
                imageSwatches,
                print.layerHeight,
                print.slicerFirstLayerHeight,
                autoPaint.multiHeadCount,
                autoPaint.multiHeadSearchDepth,
                autoPaint.multiHeadColorMode,
                ditherActive,
                ditherActive
                    ? {
                          pixels: simulation,
                          pixelSize: print.pixelSize,
                          ditherLineWidth: autoPaint.ditherLineWidth,
                      }
                    : undefined
            );
        } catch {
            activeResult = null;
        }
    }

    let regionStackPlan: RegionStackPlan | null = null;
    if (autoPaint.regionStacks && !multiHeadRequested) {
        regionStackPlan = planRegionStacks({
            result: { finalStack: result.finalStack },
            filaments,
            alignment: autoPaint.flatPaint ? 'top' : 'bottom',
            maxFilamentsPerLayer: autoPaint.regionStacksMaxFilaments,
            imageSwatches,
            pixelCount: simulation.width * simulation.height,
        });
        if (!regionStackPlan) {
            notices.push(
                'Per-region stacks could not plan this palette; the build uses the shared stack.'
            );
        }
    }

    const routed = multiHeadBuildSnapshot(
        {
            paintMode: 'autopaint',
            filaments,
            autoPaintMaxHeight: autoPaint.maxHeight,
            enhancedColorMatch: autoPaint.enhancedColorMatch,
            preserveSeparation: autoPaint.preserveSeparation,
            separationMaxDeltaE: autoPaint.separationMaxDeltaE,
            failOnSeparationError: autoPaint.failOnSeparationError,
            maxRepeatedSwaps: autoPaint.maxRepeatedSwaps,
            transitionOpacity: autoPaint.transitionOpacity,
            heightDithering: autoPaint.heightDithering,
            ditherLineWidth: autoPaint.ditherLineWidth,
            omitAtRiskPixels: autoPaint.omitAtRiskPixels,
            flatPaint: autoPaint.flatPaint,
            flatPaintFaceUp: autoPaint.flatPaintFaceUp,
            regionStacks: autoPaint.regionStacks,
            regionStacksMaxFilaments: autoPaint.regionStacksMaxFilaments,
            optimizerAlgorithm: autoPaint.optimizerAlgorithm,
            optimizerSeed: autoPaint.optimizerSeed,
            regionWeightingMode: autoPaint.regionWeightingMode,
            layerHeight: print.layerHeight,
            slicerFirstLayerHeight: print.slicerFirstLayerHeight,
            pixelSize: print.pixelSize,
            smoothMeshingStrength: print.smoothMeshingStrength,
            multiHeadMode: autoPaint.multiHeadMode,
            multiHeadCount: autoPaint.multiHeadCount,
            multiHeadSearchDepth: autoPaint.multiHeadSearchDepth,
            multiHeadColorMode: autoPaint.multiHeadColorMode,
            fillerFilamentId: autoPaint.fillerFilamentId,
            baseFilamentId: effectiveBaseFilamentId(autoPaint.baseFilamentId, filaments),
            colorSliceHeights: sliceData.colorSliceHeights,
            colorOrder: sliceData.colorOrder,
            filteredSwatches: sliceData.virtualSwatches,
            regionStackPlan: regionStackPlan ?? undefined,
            autoPaintResult: result,
            autoPaintSwatches: sliceData.virtualSwatches,
            autoPaintFilamentSwatches: sliceData.filamentSwatches,
            printableFeaturePixels: {
                width: simulation.width,
                height: simulation.height,
                data: simulation.data,
                fingerprint: simulation.fingerprint,
            },
        },
        activeResult
    );
    // The filler relabels hidden material; it never changes the stack.
    const state = applyFillerToBuild(routed);
    if (multiHeadRequested && !state.multiHeadMode) {
        notices.push(
            activeResult
                ? `Multi-head found no ${autoPaint.multiHeadCount}-head layout worth its swaps; the build uses the single-head stack.`
                : `Multi-head analysis failed; the build uses the single-head stack.`
        );
    }
    return {
        simulation,
        printableSwatches,
        imageSwatches,
        result,
        state,
        multiHeadPlan: getMultiHeadRoutingPlan(state),
        regionStackPlan: regionStackPlan ?? undefined,
        notices,
    };
}

/** A manual build's state, as the 3D panel's Apply hands it on. */
export function manualBuildState(
    filtered: Swatch[],
    print: HeadlessPrintSettings,
    stack: { colorOrder: number[]; colorSliceHeights: number[] }
): ThreeDControlsStateShape {
    return singleHeadBuildSnapshot({
        ...print,
        paintMode: 'manual',
        filaments: [],
        colorOrder: stack.colorOrder,
        colorSliceHeights: stack.colorSliceHeights,
        filteredSwatches: filtered,
    });
}

/** The 3D view's props for a built state, as the app passes them. */
export function modelBuildSettingsFromState(state: ThreeDControlsStateShape): ModelBuildSettings {
    const autoPaint = state.paintMode === 'autopaint';
    return {
        layerHeight: state.layerHeight,
        slicerFirstLayerHeight: state.slicerFirstLayerHeight,
        colorSliceHeights: state.patchedSliceData?.colorSliceHeights ?? state.colorSliceHeights,
        colorOrder: state.patchedSliceData?.colorOrder ?? state.colorOrder,
        swatches:
            autoPaint && state.patchedSliceData
                ? state.patchedSliceData.swatches
                : state.filteredSwatches,
        filamentSwatches:
            autoPaint && !state.patchedSliceData ? state.autoPaintFilamentSwatches : undefined,
        pixelSize: state.pixelSize,
        multiHeadPlan: getMultiHeadRoutingPlan(state),
        autoPaintEnabled: autoPaint,
        autoPaintTotalHeight: state.autoPaintResult?.totalHeight,
        autoPaintFinalStack: state.autoPaintResult?.finalStack,
        enhancedColorMatch: state.enhancedColorMatch,
        preserveSeparation: state.preserveSeparation,
        separationMaxDeltaE: state.separationMaxDeltaE,
        heightDithering: state.heightDithering,
        ditherLineWidth: state.ditherLineWidth,
        smoothMeshingStrength: state.smoothMeshingStrength,
        flatPaint: autoPaint && !!state.flatPaint,
        flatPaintFaceUp: !!state.flatPaintFaceUp,
        regionStackPlan: autoPaint ? state.regionStackPlan : undefined,
        filler:
            autoPaint && state.builtFiller && state.autoPaintResult?.finalStack
                ? createFillerModel(
                      state.builtFiller,
                      state.autoPaintResult.finalStack,
                      state.filaments
                  )
                : undefined,
    };
}

/** The 3MF options the app's export passes for a built state. */
export function export3mfOptionsFromState(
    state: ThreeDControlsStateShape
): Omit<Export3MFOptions, 'onProgress' | 'onZipProgress' | 'metadataFiles'> {
    return {
        ...multiHeadExportOptions(getMultiHeadRoutingPlan(state)),
        layerHeight: state.layerHeight,
        // The slicer gets the first layer the model was built on (#195).
        firstLayerHeight: printableFirstLayerHeight(
            state.layerHeight,
            state.slicerFirstLayerHeight
        ),
        smoothMeshingStrength: state.smoothMeshingStrength,
        layerFilamentColors:
            state.paintMode === 'autopaint'
                ? state.autoPaintFilamentSwatches?.map((s) => s.hex)
                : undefined,
    };
}

/**
 * The built filler as Print Instructions describe it, with what the model build reported it
 * does when that build used the same filler.
 */
export function stateInstructionFiller(
    state: ThreeDControlsStateShape,
    summary?: FillerSummary | null
): InstructionFiller | undefined {
    if (state.paintMode !== 'autopaint' || !state.builtFiller) return undefined;
    return {
        ...state.builtFiller,
        summary: summary?.filamentId === state.builtFiller.filamentId ? summary : undefined,
    };
}

/** The print instructions' swaps for a built state. */
export function buildStateSwapPlan(state: ThreeDControlsStateShape): SwapEntry[] {
    const autoPaint = state.paintMode === 'autopaint';
    return buildSwapPlan({
        colorOrder: state.colorOrder,
        colorSliceHeights: state.colorSliceHeights,
        filtered: state.filteredSwatches,
        layerHeight: state.layerHeight,
        slicerFirstLayerHeight: state.slicerFirstLayerHeight,
        paintMode: state.paintMode,
        autoPaintLayers: state.autoPaintResult?.layers,
        patchedTransitionZones: state.multiHeadMode ? state.patchedTransitionZones : undefined,
        finalStackLayers: state.autoPaintResult?.finalStack?.layers,
        filler: stateInstructionFiller(state),
        multiFilamentLayers: autoPaint && (!!state.flatPaint || !!state.regionStackPlan),
    });
}

/** The multi-head Head Schedule for a built state, or null without one. */
export function buildStateHeadSchedule(
    state: ThreeDControlsStateShape
): MultiHeadScheduleEvent[] | null {
    if (!state.multiHeadMode) return null;
    return buildMultiHeadSchedule({
        multiHeadWindows: state.multiHeadWindows,
        nozzleAssignments: state.nozzleAssignments,
        windowRunFilaments: state.windowRunFilaments,
        nonWindowedRanges: state.nonWindowedRanges,
        filaments: state.filaments,
    });
}

/** The print instructions text for a built state, as the panel's Copy button gives it. */
export function buildStatePrintInstructionsText(
    state: ThreeDControlsStateShape,
    translator: PrintInstructionsTranslator,
    /** What the model build reported the filler does (see ModelBuildResult). */
    fillerSummary?: FillerSummary | null
): string {
    const autoPaint = state.paintMode === 'autopaint';
    return buildPrintInstructionsText(
        {
            swapPlan: buildStateSwapPlan(state),
            multiHeadPlan: buildStateHeadSchedule(state),
            multiHeadMode: !!state.multiHeadMode && autoPaint,
            layerHeight: state.layerHeight,
            firstLayerHeight: printableFirstLayerHeight(
                state.layerHeight,
                state.slicerFirstLayerHeight
            ),
            flatPaint: !!state.flatPaint && autoPaint,
            flatPaintFaceUp: !!state.flatPaintFaceUp,
            regionStacks: !!state.regionStackPlan && autoPaint,
            smoothMeshingStrength: state.smoothMeshingStrength,
            filler: stateInstructionFiller(state, fillerSummary),
            baseLayer: autoPaint
                ? describeBaseLayer(state.autoPaintResult?.finalStack, state.filaments)
                : undefined,
        },
        translator
    );
}
