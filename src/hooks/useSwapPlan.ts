import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
    instructionHeadSchedule,
    instructionSwapPlan,
    instructionText,
    type PrintInstructionSettings,
} from '../lib/printInstructionSettings.ts';
import { copyText } from '../lib/copyText.ts';
import type { MessageTranslator } from '../lib/messageCode.ts';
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
        printedTop,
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
                printedTop,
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
            printedTop,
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
            { t: t as unknown as MessageTranslator },
            { swapPlan, multiHeadPlan }
        );

    // Copy with brief copied feedback
    const [copied, setCopied] = useState(false);
    const copyTimerRef = useRef<number | null>(null);
    const copyToClipboard = async () => {
        const text = buildInstructionsText();
        try {
            await copyText(text);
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
