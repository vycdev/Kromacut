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
    BuildSettings,
    Filament,
    FilamentSwaps,
    FillerSummary,
    MultiHeadRoutingPlan,
    PrintProfile,
    RegionStackPlan,
    SmoothMeshingStrength,
    Swatch,
    ThreeDControlsStateShape,
} from '../types/index.ts';
import {
    autoPaintResultMatchesSliceGrid,
    autoPaintToSliceHeights,
    type AutoPaintImageSwatch,
    type AutoPaintResult,
} from './autoPaint.ts';
import type { AppearanceProfileV1 } from './appearanceProfile.ts';
import {
    printableSwatchesFromSimulation,
    runAutoPaint,
    importantAreaImageSwatches,
    type AutoPaintPlanRun,
    type RegionWeightingMode,
} from './autoPaintInputs.ts';
import { reconcileColorOrder } from './colorOrder.ts';
import { reconcileColorSliceHeight } from './colorSliceHeight.ts';
import type { Export3MFOptions } from './export3mf.ts';
import { applyFillerToBuild, createFillerModel } from './fillerFilament.ts';
import { effectiveBaseFilamentId } from './baseLayer.ts';
import { restoreSoftEdgeColors } from './imageSwatches.ts';
import { importantAreaBuild } from './importantAreaBuild.ts';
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
import type { MultiHeadScheduleEvent } from './multiHeadSchedule.ts';
import type { ModelBuildSettings } from './modelBuild.ts';
import { printableFirstLayerHeight } from './colorSliceHeight.ts';
import { simulatePrintableFeatures, type PrintableFeatureSimulation } from './printableFeatures.ts';
import { DEFAULT_PRINT_SETTINGS } from './printSettingsStorage.ts';
import { planRegionStacks, type RegionStackPlanOptions } from './regionStacks.ts';
import {
    instructionHeadSchedule,
    instructionSwapPlan,
    instructionText,
    printedTopHeight,
    printInstructionSettingsFromState,
    stateInstructionFiller,
} from './printInstructionSettings.ts';
import { effectiveFilamentSwaps, swapPausesFromPlan, type SwapPauses } from './swapPauses.ts';
import type { PrintInstructionsTranslator, SwapEntry } from './swapPlan.ts';
import { DEFAULT_BUILD_SETTINGS } from './buildSettings.ts';
import type { ImportantArea } from './importantArea.ts';

export interface HeadlessPrintSettings {
    layerHeight: number;
    slicerFirstLayerHeight: number;
    pixelSize: number;
    smoothMeshingStrength: SmoothMeshingStrength;
    filamentSwaps: FilamentSwaps;
    /** Print profile (#330) for the 3MF and the instructions. */
    printProfile?: PrintProfile | null;
}

export const DEFAULT_HEADLESS_PRINT_SETTINGS: HeadlessPrintSettings = { ...DEFAULT_PRINT_SETTINGS };

/** Auto-paint options, with the 3D panel's defaults for a first visit. */
export interface HeadlessAutoPaintSettings {
    maxHeight?: number;
    enhancedColorMatch: boolean;
    keepShading: boolean;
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
    /** Share of the whole weight a marked important area gets, in percent. */
    importantAreaStrength: number;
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

/** The app's build defaults (`DEFAULT_BUILD_SETTINGS`), so the CLI starts where the panel does. */
export const DEFAULT_HEADLESS_AUTO_PAINT: HeadlessAutoPaintSettings = {
    enhancedColorMatch: DEFAULT_BUILD_SETTINGS.enhancedColorMatch,
    keepShading: DEFAULT_BUILD_SETTINGS.keepShading,
    preserveSeparation: DEFAULT_BUILD_SETTINGS.preserveSeparation,
    separationMaxDeltaE: DEFAULT_BUILD_SETTINGS.separationMaxDeltaE,
    failOnSeparationError: DEFAULT_BUILD_SETTINGS.failOnSeparationError,
    maxRepeatedSwaps: DEFAULT_BUILD_SETTINGS.maxRepeatedSwaps,
    transitionOpacity: DEFAULT_BUILD_SETTINGS.transitionOpacity,
    heightDithering: DEFAULT_BUILD_SETTINGS.heightDithering,
    ditherLineWidth: DEFAULT_BUILD_SETTINGS.ditherLineWidth,
    omitAtRiskPixels: DEFAULT_BUILD_SETTINGS.omitAtRiskPixels,
    flatPaint: DEFAULT_BUILD_SETTINGS.flatPaint,
    flatPaintFaceUp: DEFAULT_BUILD_SETTINGS.flatPaintFaceUp,
    regionStacks: DEFAULT_BUILD_SETTINGS.regionStacks,
    regionStacksMaxFilaments: DEFAULT_BUILD_SETTINGS.regionStacksMaxFilaments,
    optimizerAlgorithm: DEFAULT_BUILD_SETTINGS.optimizerAlgorithm,
    regionWeightingMode: DEFAULT_BUILD_SETTINGS.regionWeightingMode,
    importantAreaStrength: DEFAULT_BUILD_SETTINGS.importantAreaStrength,
    multiHeadMode: DEFAULT_BUILD_SETTINGS.multiHeadMode,
    multiHeadCount: DEFAULT_BUILD_SETTINGS.multiHeadCount,
    multiHeadSearchDepth: DEFAULT_BUILD_SETTINGS.multiHeadSearchDepth,
    multiHeadColorMode: DEFAULT_BUILD_SETTINGS.multiHeadColorMode,
    fillerFilamentId: DEFAULT_BUILD_SETTINGS.fillerFilamentId,
    baseFilamentId: DEFAULT_BUILD_SETTINGS.baseFilamentId,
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
    /** What Auto-paint found; the build may keep the plan made without the marks. */
    search: AutoPaintPlanRun;
    /** The stack the build prints. */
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
    /** The marked part of the image, if any. */
    importantArea?: ImportantArea | null;
    onOptimizerProgress?: (iteration: number, total: number, bestScore: number) => void;
    /** A finished Auto-paint search for these inputs, to plan its build without a new one. */
    search?: AutoPaintPlanRun;
}

/** The app's build settings as this planner takes them. */
export function headlessSettingsFromBuildSettings(
    settings: BuildSettings
): Pick<AutoPaintPlanRequest, 'filaments' | 'print' | 'autoPaint'> {
    return {
        filaments: settings.filaments,
        print: settings,
        autoPaint: { ...settings, maxHeight: settings.autoPaintMaxHeight },
    };
}

/**
 * Per-region stacks, or null when they can't be planned: the build then uses the shared stack.
 * A planner error counts as can't, as in the app, whose worker run resolves to null on error.
 */
export function planRegionStacksOrShared(
    options: RegionStackPlanOptions,
    planner: (options: RegionStackPlanOptions) => RegionStackPlan | null = planRegionStacks
): RegionStackPlan | null {
    try {
        return planner(options);
    } catch {
        return null;
    }
}

/** Run Auto-paint and plan its build as the 3D panel's Apply does. */
export function planAutoPaintBuild(request: AutoPaintPlanRequest): AutoPaintPlan {
    const { image, filtered, filaments, appearance, print, autoPaint } = request;
    if (filaments.length === 0) throw new Error('Auto-paint needs at least one filament');
    if (filtered.length === 0) throw new Error('The image has no opaque pixels');

    const simulation = simulatePrintableFeatures({
        width: image.width,
        height: image.height,
        data: restoreSoftEdgeColors(image.data),
        pixelSizeMm: print.pixelSize,
        lineWidthMm: autoPaint.ditherLineWidth,
        omitAtRiskPixels: autoPaint.omitAtRiskPixels,
        importantArea: request.importantArea,
        measureShading: !request.search && autoPaint.enhancedColorMatch && autoPaint.keepShading,
    });
    const printableSwatches = printableSwatchesFromSimulation(simulation, filtered);
    const { imageSwatches, importantArea } = importantAreaImageSwatches(
        printableSwatches,
        autoPaint.regionWeightingMode,
        autoPaint.importantAreaStrength
    );
    const search: AutoPaintPlanRun =
        request.search ??
        runAutoPaint({
            filaments,
            imageSwatches,
            ...(importantArea && { importantArea }),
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
            shadingBorders: simulation.shadingBorders,
        });
    const multiHeadRequested = autoPaint.multiHeadMode && !autoPaint.flatPaint;
    const regionStacksRequested = autoPaint.regionStacks && !multiHeadRequested;
    const ditherActive = autoPaint.heightDithering && !autoPaint.preserveSeparation;
    let headAnalysisFinished = false;

    /** The complete build of one stack, routed by these weights. */
    const buildFrom = (
        result: AutoPaintResult,
        swatches: AutoPaintImageSwatch[],
        weighBySwatches: boolean
    ): ThreeDControlsStateShape => {
        if (
            !autoPaintResultMatchesSliceGrid(
                result,
                print.layerHeight,
                print.slicerFirstLayerHeight
            )
        ) {
            throw new Error('Auto-paint result does not match the print layer grid');
        }
        const sliceData = autoPaintToSliceHeights(
            result,
            print.layerHeight,
            print.slicerFirstLayerHeight
        );
        let heads: ColorFirstResult | null = null;
        if (multiHeadRequested) {
            try {
                heads = runMultiHeadLayerAnalysisColorFirst(
                    filaments,
                    result,
                    swatches,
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
                              importantArea: request.importantArea,
                          }
                        : undefined
                );
                headAnalysisFinished = true;
            } catch {
                // The build falls back to the single-head stack, with a notice.
            }
        }
        const regionStackPlan = regionStacksRequested
            ? planRegionStacksOrShared({
                  result: { finalStack: result.finalStack },
                  filaments,
                  alignment: autoPaint.flatPaint ? 'top' : 'bottom',
                  maxFilamentsPerLayer: autoPaint.regionStacksMaxFilaments,
                  imageSwatches: swatches,
                  ...(weighBySwatches && { weighBySwatches }),
                  pixelCount: simulation.width * simulation.height,
              })
            : null;
        return multiHeadBuildSnapshot(
            {
                paintMode: 'autopaint',
                filaments,
                autoPaintMaxHeight: autoPaint.maxHeight,
                enhancedColorMatch: autoPaint.enhancedColorMatch,
                keepShading: autoPaint.keepShading,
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
                importantAreaStrength: autoPaint.importantAreaStrength,
                layerHeight: print.layerHeight,
                slicerFirstLayerHeight: print.slicerFirstLayerHeight,
                pixelSize: print.pixelSize,
                smoothMeshingStrength: print.smoothMeshingStrength,
                filamentSwaps: effectiveFilamentSwaps({
                    ...autoPaint,
                    paintMode: 'autopaint',
                    filamentSwaps: print.filamentSwaps,
                }),
                printProfile: print.printProfile,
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
            heads,
            weighBySwatches ? swatches : undefined
        );
    };

    const planWithMarks = buildFrom(search.result, imageSwatches, !!importantArea);
    const routed =
        importantArea && (multiHeadRequested || regionStacksRequested)
            ? importantAreaBuild(
                  planWithMarks,
                  search.plainResult &&
                      buildFrom(search.plainResult, importantArea.plainSwatches, false),
                  importantArea.colors
              )
            : planWithMarks;
    const result = routed.autoPaintResult!;
    const { regionStackPlan } = routed;
    const notices: string[] = [];
    if (regionStacksRequested && !regionStackPlan) {
        notices.push(
            'Per-region stacks could not plan this palette; the build uses the shared stack.'
        );
    }
    // The filler relabels hidden material; it never changes the stack.
    const state = {
        ...applyFillerToBuild(routed),
        printedTop: printedTopHeight(routed, imageSwatches),
    };
    if (multiHeadRequested && !state.multiHeadMode) {
        notices.push(
            headAnalysisFinished
                ? `Multi-head found no ${autoPaint.multiHeadCount}-head layout worth its swaps; the build uses the single-head stack.`
                : `Multi-head analysis failed; the build uses the single-head stack.`
        );
    }
    return {
        simulation,
        printableSwatches,
        imageSwatches,
        search,
        result,
        state,
        multiHeadPlan: getMultiHeadRoutingPlan(state),
        regionStackPlan,
        notices,
    };
}

/** A manual build's state, as the 3D panel's Apply hands it on. */
export function manualBuildState(
    filtered: Swatch[],
    print: HeadlessPrintSettings,
    stack: { colorOrder: number[]; colorSliceHeights: number[] }
): ThreeDControlsStateShape {
    return applyFillerToBuild(
        singleHeadBuildSnapshot({
            ...print,
            paintMode: 'manual',
            filaments: [],
            colorOrder: stack.colorOrder,
            colorSliceHeights: stack.colorSliceHeights,
            filteredSwatches: filtered,
        })
    );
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

/**
 * The 3MF options the app's export passes for a built state. `filaments` are the ones it was built
 * with, whose slicer settings can have changed since (`followLibrary`).
 */
export function export3mfOptionsFromState(
    state: ThreeDControlsStateShape,
    /** The app passes the current setting, which a build does not depend on. */
    filamentSwaps: FilamentSwaps = state.filamentSwaps ?? 'automatic',
    filaments: readonly Filament[] = state.filaments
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
        printProfile: state.printProfile?.settings,
        layerFilamentColors:
            state.paintMode === 'autopaint'
                ? state.autoPaintFilamentSwatches?.map((s) => s.hex)
                : undefined,
        filaments: state.paintMode === 'autopaint' ? filaments : undefined,
        ...(filamentSwaps === 'by-hand' ? { swapPauses: buildStateSwapPauses(state) } : {}),
    };
}

export { stateInstructionFiller };

/** The print instructions' swaps for a built state. */
export function buildStateSwapPlan(state: ThreeDControlsStateShape): SwapEntry[] {
    return instructionSwapPlan(printInstructionSettingsFromState(state));
}

/**
 * Where a printer without a filament changer stops: the swaps the print instructions list.
 * Undefined for builds that have none, or that need several filaments on a layer or several heads.
 */
export function buildStateSwapPauses(state: ThreeDControlsStateShape): SwapPauses | undefined {
    const settings = printInstructionSettingsFromState(state);
    return settings.multiHeadMode ? undefined : swapPausesFromPlan(instructionSwapPlan(settings));
}

/** The multi-head Head Schedule for a built state, or null without one. */
export function buildStateHeadSchedule(
    state: ThreeDControlsStateShape
): MultiHeadScheduleEvent[] | null {
    return instructionHeadSchedule(printInstructionSettingsFromState(state));
}

/** The print instructions text for a built state, as the panel's Copy button gives it. */
export function buildStatePrintInstructionsText(
    state: ThreeDControlsStateShape,
    translator: PrintInstructionsTranslator,
    /** What the model build reported the filler does (see ModelBuildResult). */
    fillerSummary?: FillerSummary | null
): string {
    return instructionText(printInstructionSettingsFromState(state, fillerSummary), translator);
}
