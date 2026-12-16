import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { translateRuntimeMessage } from '../lib/runtimeMessages.ts';
import {
    instructionHeadSchedule,
    instructionSwapPlan,
    instructionText,
    type PrintInstructionSettings,
} from '../lib/printInstructionSettings.ts';
import type { SwapEntry } from '../lib/swapPlan.ts';
import type { MultiHeadNozzleEntry, MultiHeadScheduleEvent } from '../lib/multiHeadSchedule.ts';

export type { MultiHeadNozzleEntry, MultiHeadScheduleEvent };

export type { SwapEntry };

/** See printInstructionSettings, which derives these from the built state. */
export type UseSwapPlanOptions = PrintInstructionSettings;

export function useSwapPlan(settings: UseSwapPlanOptions) {
    const { t } = useTranslation('printing');
    const {
        colorOrder,
        colorSliceHeights,
        filtered,
        layerHeight,
        slicerFirstLayerHeight,
        paintMode,
        autoPaintResult,
        multiHeadWindows,
        patchedTransitionZones,
        nozzleAssignments,
        windowRunFilaments,
        nonWindowedRanges,
        filaments,
        flatPaint,
        regionStacks,
        filler,
    } = settings;
    const swapPlan = useMemo(
        () =>
            instructionSwapPlan({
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
            instructionHeadSchedule({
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
        instructionText(
            settings,
            { t, translate: translateRuntimeMessage },
            { swapPlan, multiHeadPlan }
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
