import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { translateRuntimeMessage } from '../lib/runtimeMessages.ts';
import type {
    Swatch,
    Filament,
    InstructionBaseLayer,
    InstructionFiller,
    MultiHeadRangeAssignment,
    SmoothMeshingStrength,
} from '../types';
import type { AutoPaintResult, TransitionZone } from '../lib/autoPaint';
import type { WindowResult } from '../lib/multiHeadAnalysis';
import { buildMultiHeadSchedule } from '../lib/multiHeadSchedule.ts';
import { printableFirstLayerHeight } from '../lib/colorSliceHeight.ts';
import { buildPrintInstructionsText, buildSwapPlan, type SwapEntry } from '../lib/swapPlan.ts';
import type { MultiHeadNozzleEntry, MultiHeadScheduleEvent } from '../lib/multiHeadSchedule.ts';

export type { MultiHeadNozzleEntry, MultiHeadScheduleEvent };

export type { SwapEntry };

export interface UseSwapPlanOptions {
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
    preWindowFilaments?: string[];
    nonWindowedRanges?: MultiHeadRangeAssignment[];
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
}

export function useSwapPlan({
    colorOrder,
    colorSliceHeights,
    filtered,
    layerHeight,
    slicerFirstLayerHeight,
    paintMode,
    autoPaintResult,
    multiHeadWindows = [],
    patchedTransitionZones,
    nozzleAssignments,
    windowRunFilaments,
    nonWindowedRanges,
    filaments,
    multiHeadMode = false,
    flatPaint = false,
    flatPaintFaceUp = false,
    regionStacks = false,
    smoothMeshingStrength = 'none',
    filler,
    baseLayer,
}: UseSwapPlanOptions) {
    const { t } = useTranslation('printing');
    // Swap layers count from the printable first layer, the one the 3MF gives the slicer (#195).
    const firstLayerHeight = printableFirstLayerHeight(layerHeight, slicerFirstLayerHeight || 0);
    const swapPlan = useMemo(
        () =>
            buildSwapPlan({
                colorOrder,
                colorSliceHeights,
                filtered,
                layerHeight,
                slicerFirstLayerHeight,
                paintMode,
                autoPaintLayers: autoPaintResult?.layers,
                patchedTransitionZones,
                finalStackLayers: autoPaintResult?.finalStack?.layers,
                filler,
                multiFilamentLayers: flatPaint || regionStacks,
            }),
        [
            colorOrder,
            colorSliceHeights,
            filtered,
            layerHeight,
            slicerFirstLayerHeight,
            paintMode,
            autoPaintResult,
            patchedTransitionZones,
            flatPaint,
            regionStacks,
            filler,
        ]
    );

    // Per-checkpoint head schedule for multi-head mode, ordered by layer number.
    const multiHeadPlan = useMemo<MultiHeadScheduleEvent[] | null>(
        () =>
            buildMultiHeadSchedule({
                multiHeadWindows,
                nozzleAssignments,
                windowRunFilaments,
                nonWindowedRanges,
                filaments,
            }),
        [multiHeadWindows, nozzleAssignments, windowRunFilaments, nonWindowedRanges, filaments]
    );

    // Build a plain-text representation of the instructions for copying
    const buildInstructionsText = () =>
        buildPrintInstructionsText(
            {
                swapPlan,
                multiHeadPlan,
                multiHeadMode,
                layerHeight,
                firstLayerHeight,
                flatPaint,
                flatPaintFaceUp,
                regionStacks,
                smoothMeshingStrength,
                filler,
                baseLayer,
            },
            { t, translate: translateRuntimeMessage }
        );

    // Clipboard copy with fallback and brief copied feedback
    const [copied, setCopied] = useState(false);
    const copyTimerRef = useRef<number | null>(null);
    const copyToClipboard = async () => {
        const text = buildInstructionsText();
        try {
            if (navigator.clipboard && navigator.clipboard.writeText) {
                await navigator.clipboard.writeText(text);
            } else {
                const ta = document.createElement('textarea');
                ta.value = text;
                ta.style.position = 'fixed';
                ta.style.opacity = '0';
                document.body.appendChild(ta);
                ta.focus();
                ta.select();
                document.execCommand('copy');
                ta.remove();
            }
            setCopied(true);
            if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
            copyTimerRef.current = window.setTimeout(() => setCopied(false), 2000);
        } catch (err) {
            console.error('Copy to clipboard failed', err);
        }
    };

    return {
        swapPlan,
        multiHeadPlan,
        copied,
        copyToClipboard,
    };
}
