/**
 * What Print Instructions describe: the inputs of the swap plan, the multi-head Head Schedule
 * and the copied text, taken from the built state (or, before anything is built, from the 3D
 * panel's working settings). The panel and the command line both derive them here, so they
 * describe the same print. React-free.
 */
import type {
    Filament,
    FilamentSwaps,
    FillerSummary,
    InstructionBaseLayer,
    InstructionFiller,
    MultiHeadRangeAssignment,
    PrintProfile,
    SmoothMeshingStrength,
    Swatch,
    ThreeDControlsStateShape,
} from '../types/index.ts';
import type { AutoPaintResult, TransitionZone } from './autoPaint.ts';
import { describeBaseLayer, standardMappingCeiling, standardMappingFloor } from './baseLayer.ts';
import { getLuminance } from './colorHeight.ts';
import { printableFirstLayerHeight } from './colorSliceHeight.ts';
import { parseHexRgb } from './colorSpace.ts';
import type { WindowResult } from './multiHeadAnalysis.ts';
import { recommendedStrength } from './printProfile.ts';
import { buildMultiHeadSchedule, type MultiHeadScheduleEvent } from './multiHeadSchedule.ts';
import {
    buildPrintInstructionsText,
    buildSwapPlan,
    type PrintInstructionsTranslator,
    type SwapEntry,
} from './swapPlan.ts';

export interface PrintInstructionSettings {
    colorOrder: number[];
    colorSliceHeights: number[];
    filtered: Swatch[];
    layerHeight: number;
    slicerFirstLayerHeight: number;
    paintMode: 'manual' | 'autopaint';
    autoPaintResult?: AutoPaintResult;
    multiHeadWindows?: WindowResult[];
    /** When set, used in place of autoPaintResult.layers for the swap plan. */
    patchedTransitionZones?: TransitionZone[];
    // Multi-head nozzle assignment data (from optimizeNozzleAssignments).
    nozzleAssignments?: number[][];
    windowRunFilaments?: string[][];
    nonWindowedRanges?: MultiHeadRangeAssignment[];
    /** See `printedTopHeight`. */
    printedTop?: number;
    filaments?: Filament[];
    /** Multi-head is the instruction mode; without a schedule the plan is still pending. */
    multiHeadMode?: boolean;
    /** Flat Paint prints have no manual swap sequence (multi-material per layer) */
    flatPaint?: boolean;
    /** Flat Paint is printed face-up without a transparent carrier. */
    flatPaintFaceUp?: boolean;
    /** Per-region stacks put several filaments on a layer, so there is no manual swap sequence. */
    regionStacks?: boolean;
    smoothMeshingStrength?: SmoothMeshingStrength;
    /** Filler filament the built model prints hidden material in (#275). */
    filler?: InstructionFiller;
    /** Fixed base layer under the model (#95). */
    baseLayer?: InstructionBaseLayer;
    /** With `by-hand`, the 3MF pauses at each swap (#450). */
    filamentSwaps?: FilamentSwaps;
    /** The chosen print profile (#330). */
    printProfile?: PrintProfile | null;
}

/** The 3D panel's settings before anything is built. */
export interface WorkingInstructionSettings {
    paintMode: 'manual' | 'autopaint';
    autoPaintResult?: AutoPaintResult;
    colorOrder: number[];
    colorSliceHeights: number[];
    filtered: Swatch[];
    filaments: Filament[];
    layerHeight: number;
    slicerFirstLayerHeight: number;
    flatPaint: boolean;
    flatPaintFaceUp: boolean;
    regionStacks: boolean;
    multiHeadMode: boolean;
    smoothMeshingStrength: SmoothMeshingStrength;
    filamentSwaps: FilamentSwaps;
    printProfile?: PrintProfile | null;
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

/** Print Instructions for a built state. */
export function printInstructionSettingsFromState(
    state: ThreeDControlsStateShape,
    /** What the model build reported the filler does (see ModelBuildResult). */
    fillerSummary?: FillerSummary | null
): PrintInstructionSettings {
    const autoPaint = state.paintMode === 'autopaint';
    const multiHead = !!state.multiHeadMode;
    return {
        colorOrder: state.colorOrder,
        colorSliceHeights: state.colorSliceHeights,
        filtered: state.filteredSwatches,
        layerHeight: state.layerHeight,
        // The plan and instructions name the first layer the model is built on (#195).
        slicerFirstLayerHeight: printableFirstLayerHeight(
            state.layerHeight,
            state.slicerFirstLayerHeight
        ),
        paintMode: state.paintMode,
        autoPaintResult: state.autoPaintResult,
        multiHeadWindows: multiHead ? state.multiHeadWindows : undefined,
        patchedTransitionZones: multiHead ? state.patchedTransitionZones : undefined,
        nozzleAssignments: multiHead ? state.nozzleAssignments : undefined,
        windowRunFilaments: multiHead ? state.windowRunFilaments : undefined,
        nonWindowedRanges: multiHead ? state.nonWindowedRanges : undefined,
        printedTop: autoPaint ? state.printedTop : undefined,
        filaments: state.filaments,
        multiHeadMode: multiHead && autoPaint,
        flatPaint: autoPaint && !!state.flatPaint,
        flatPaintFaceUp: !!state.flatPaintFaceUp,
        regionStacks: autoPaint && !!state.regionStackPlan,
        smoothMeshingStrength: state.smoothMeshingStrength,
        filler: stateInstructionFiller(state, fillerSummary),
        baseLayer: autoPaint
            ? describeBaseLayer(state.autoPaintResult?.finalStack, state.filaments)
            : undefined,
        filamentSwaps: state.filamentSwaps,
        printProfile: state.printProfile,
    };
}

/**
 * Print Instructions as the 3D panel shows them: the built state's, or before a build the
 * working settings' (no filler and no Head Schedule yet).
 */
export function printInstructionSettings(
    built: ThreeDControlsStateShape | null | undefined,
    working: WorkingInstructionSettings,
    fillerSummary?: FillerSummary | null
): PrintInstructionSettings {
    if (built) {
        const settings = printInstructionSettingsFromState(built, fillerSummary);
        return {
            ...settings,
            smoothMeshingStrength: settings.smoothMeshingStrength ?? working.smoothMeshingStrength,
            // A 3MF is written with the current setting, not the build's.
            filamentSwaps: working.filamentSwaps,
            // The 3MF gets the profile in use when it is written, not the build's.
            printProfile: working.printProfile,
        };
    }
    const autoPaint = working.paintMode === 'autopaint';
    const flatPaint = autoPaint && working.flatPaint;
    return {
        colorOrder: working.colorOrder,
        colorSliceHeights: working.colorSliceHeights,
        filtered: working.filtered,
        layerHeight: working.layerHeight,
        slicerFirstLayerHeight: printableFirstLayerHeight(
            working.layerHeight,
            working.slicerFirstLayerHeight
        ),
        paintMode: working.paintMode,
        autoPaintResult: working.autoPaintResult,
        filaments: working.filaments,
        multiHeadMode: autoPaint && working.multiHeadMode,
        flatPaint,
        flatPaintFaceUp: flatPaint && working.flatPaintFaceUp,
        regionStacks: autoPaint && working.regionStacks && !working.multiHeadMode,
        smoothMeshingStrength: working.smoothMeshingStrength,
        baseLayer: autoPaint
            ? describeBaseLayer(working.autoPaintResult?.finalStack, working.filaments)
            : undefined,
        filamentSwaps: working.filamentSwaps,
        printProfile: working.printProfile,
    };
}

/**
 * The top of an Auto-paint print whose image colors leave the highest planned layers unused.
 * Undefined when it is the whole stack or cannot be told: another way of printing, or an image
 * color the plan did not map.
 */
export function printedTopHeight(
    state: Pick<
        ThreeDControlsStateShape,
        | 'autoPaintResult'
        | 'enhancedColorMatch'
        | 'heightDithering'
        | 'preserveSeparation'
        | 'layerHeight'
        | 'flatPaint'
        | 'regionStackPlan'
    >,
    imageColors: readonly { hex: string }[]
): number | undefined {
    const stack = state.autoPaintResult?.finalStack;
    if (!stack || imageColors.length === 0) return undefined;
    // Those prints lay out their own layers.
    if (state.flatPaint || state.regionStackPlan) return undefined;
    let top = stack.palette.find((entry) => entry.surfaceEligible !== false)?.height ?? 0;
    if (!state.enhancedColorMatch) {
        // Brightness sets the heights, from the darkest color at the floor to the lightest at the
        // ceiling (`autoPaintPixelHeights`). Colors that are all as bright stay at the floor.
        const floor = standardMappingFloor(stack);
        const brightness = new Set(
            imageColors.map(({ hex }) => getLuminance(...(parseHexRgb(hex) ?? [0, 0, 0])))
        );
        const ceiling =
            brightness.size > 1 ? standardMappingCeiling(stack, floor, stack.totalHeight) : 0;
        top = Math.max(top, floor, ceiling);
        return top < stack.totalHeight ? top : undefined;
    }
    const heights = new Map(
        stack.targetMappings.map((mapping) => [
            mapping.targetColor.hex.toLowerCase(),
            mapping.projectedHeight,
        ])
    );
    for (const { hex } of imageColors) {
        const height = heights.get(hex.slice(0, 7).toLowerCase());
        if (height === undefined) return undefined;
        top = Math.max(top, height);
    }
    // Dithering mixes a color's layer with the one above or below it.
    if (state.heightDithering && !state.preserveSeparation) top += state.layerHeight;
    return top < stack.totalHeight ? top : undefined;
}

/** The single-nozzle swap sequence the instructions list. */
export function instructionSwapPlan(settings: PrintInstructionSettings): SwapEntry[] {
    return buildSwapPlan({
        colorOrder: settings.colorOrder,
        colorSliceHeights: settings.colorSliceHeights,
        filtered: settings.filtered,
        layerHeight: settings.layerHeight,
        slicerFirstLayerHeight: settings.slicerFirstLayerHeight,
        paintMode: settings.paintMode,
        autoPaintLayers: settings.autoPaintResult?.layers,
        patchedTransitionZones: settings.patchedTransitionZones,
        finalStackLayers: settings.autoPaintResult?.finalStack?.layers,
        printedTop: settings.printedTop,
        filler: settings.filler,
        multiFilamentLayers: !!settings.flatPaint || !!settings.regionStacks,
    });
}

/** The multi-head Head Schedule, or null without one. */
export function instructionHeadSchedule(
    settings: Pick<
        PrintInstructionSettings,
        | 'multiHeadWindows'
        | 'nozzleAssignments'
        | 'windowRunFilaments'
        | 'nonWindowedRanges'
        | 'filaments'
    >
): MultiHeadScheduleEvent[] | null {
    return buildMultiHeadSchedule({
        multiHeadWindows: settings.multiHeadWindows ?? [],
        nozzleAssignments: settings.nozzleAssignments,
        windowRunFilaments: settings.windowRunFilaments,
        nonWindowedRanges: settings.nonWindowedRanges,
        filaments: settings.filaments,
    });
}

/** The print instructions text, as the panel's Copy button gives it. */
export function instructionText(
    settings: PrintInstructionSettings,
    translator: PrintInstructionsTranslator,
    plans: { swapPlan: SwapEntry[]; multiHeadPlan: MultiHeadScheduleEvent[] | null } = {
        swapPlan: instructionSwapPlan(settings),
        multiHeadPlan: instructionHeadSchedule(settings),
    }
): string {
    return buildPrintInstructionsText(
        {
            swapPlan: plans.swapPlan,
            multiHeadPlan: plans.multiHeadPlan,
            multiHeadMode: settings.multiHeadMode,
            layerHeight: settings.layerHeight,
            // Swap layers count from the printable first layer, the one the 3MF gives the slicer (#195).
            firstLayerHeight: printableFirstLayerHeight(
                settings.layerHeight,
                settings.slicerFirstLayerHeight || 0
            ),
            flatPaint: settings.flatPaint,
            flatPaintFaceUp: settings.flatPaintFaceUp,
            regionStacks: settings.regionStacks,
            smoothMeshingStrength: settings.smoothMeshingStrength,
            filler: settings.filler,
            baseLayer: settings.baseLayer,
            pausesInFile: settings.filamentSwaps === 'by-hand',
            strength: recommendedStrength(settings.printProfile?.settings),
            filaments: settings.filaments,
        },
        translator
    );
}
