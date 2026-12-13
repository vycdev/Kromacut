import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { translateRuntimeMessage } from '../lib/runtimeMessages.ts';
import type {
    Swatch,
    Filament,
    InstructionFiller,
    MultiHeadRangeAssignment,
    SmoothMeshingStrength,
} from '../types';
import {
    fillerEmptyKey,
    fillerLoadKey,
    fillerSharePercent,
    sharedFillerSwapLayers,
} from '../lib/fillerFilament.ts';
import type { AutoPaintResult, TransitionZone } from '../lib/autoPaint';
import type { WindowResult } from '../lib/multiHeadAnalysis';
import { buildMultiHeadSchedule } from '../lib/multiHeadSchedule.ts';
import { printableFirstLayerHeight, printLayerStartingAt } from '../lib/colorSliceHeight.ts';
import type { MultiHeadNozzleEntry, MultiHeadScheduleEvent } from '../lib/multiHeadSchedule.ts';

export type { MultiHeadNozzleEntry, MultiHeadScheduleEvent };

export type SwapEntry =
    | { type: 'start'; swatch: Swatch }
    | { type: 'swap'; swatch: Swatch; layer: number; height: number };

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
}: UseSwapPlanOptions) {
    const { t } = useTranslation('printing');
    // Swap layers count from the printable first layer, the one the 3MF gives the slicer (#195).
    const firstLayerHeight = printableFirstLayerHeight(layerHeight, slicerFirstLayerHeight || 0);
    const swapPlan = useMemo(() => {
        if (flatPaint || regionStacks) {
            return [] as SwapEntry[];
        }

        // When auto-paint is active, build the swap plan from the effective
        // layer sequence.  patchedTransitionZones (from the multi-head analysis)
        // takes priority over the original autoPaintResult.layers so that any
        // reordered windows appear as additional swaps in the instructions.
        // A shared-sequence filler is one more swap step at the bottom.
        const fillerLayers = patchedTransitionZones ? 0 : (filler?.sharedLayers ?? 0);
        const fillerTop =
            fillerLayers > 0
                ? (autoPaintResult?.finalStack?.layers[fillerLayers - 1]?.endHeight ?? 0)
                : 0;
        const effectiveLayers =
            patchedTransitionZones ??
            (autoPaintResult?.layers && filler && fillerTop > 0
                ? sharedFillerSwapLayers(autoPaintResult.layers, fillerTop, filler.hex)
                : autoPaintResult?.layers);
        if (paintMode === 'autopaint' && effectiveLayers && effectiveLayers.length > 0) {
            const plan: SwapEntry[] = [];
            effectiveLayers.forEach(
                (layer: { filamentColor: string; startHeight: number }, idx: number) => {
                    const sw: Swatch = { hex: layer.filamentColor, a: 255 };
                    if (idx === 0) {
                        plan.push({ type: 'start', swatch: sw });
                    } else {
                        const heightAt = layer.startHeight;
                        const layerNum = printLayerStartingAt(
                            heightAt,
                            layerHeight,
                            firstLayerHeight
                        );
                        plan.push({
                            type: 'swap',
                            swatch: sw,
                            layer: layerNum,
                            height: heightAt,
                        });
                    }
                }
            );
            return plan;
        }

        // Never reinterpret missing Auto-paint output as a manual stack.
        if (paintMode === 'autopaint') return [] as SwapEntry[];

        // Standard mode: Build cumulative slice heights
        const cumulativeHeights: number[] = [];
        let run = 0;
        for (let pos = 0; pos < colorOrder.length; pos++) {
            const fi = colorOrder[pos];
            const h = Number(colorSliceHeights[fi] ?? 0) || 0;
            const eff = pos === 0 ? Math.max(h, firstLayerHeight) : h;
            run += eff;
            cumulativeHeights[pos] = run;
        }

        const plan: SwapEntry[] = [];
        for (let pos = 0; pos < colorOrder.length; pos++) {
            const fi = colorOrder[pos];
            const sw = filtered[fi];
            if (!sw) continue;
            if (pos === 0) {
                plan.push({ type: 'start', swatch: sw });
                continue;
            }
            const prevCum = cumulativeHeights[pos - 1] ?? 0;
            const heightAt = Math.max(0, prevCum);
            const layerNum = printLayerStartingAt(heightAt, layerHeight, firstLayerHeight);
            const displayHeight =
                layerHeight > 0 ? firstLayerHeight + (layerNum - 1) * layerHeight : heightAt;
            plan.push({
                type: 'swap',
                swatch: sw,
                layer: layerNum,
                height: displayHeight,
            });
        }
        return plan;
    }, [
        colorOrder,
        colorSliceHeights,
        filtered,
        layerHeight,
        firstLayerHeight,
        paintMode,
        autoPaintResult,
        patchedTransitionZones,
        flatPaint,
        regionStacks,
        filler,
    ]);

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
    const buildInstructionsText = () => {
        const lines: string[] = [];
        const appendFooter = () => {
            lines.push('');
            lines.push('Notes: Heights are approximate. Confirm in slicer before printing.');
            lines.push('');
            lines.push('---------------------');
            lines.push('Made with Kromacut by vycdev!');
        };

        lines.push('3D Print Instructions');
        lines.push('---------------------');
        lines.push(`Layer height: ${layerHeight.toFixed(3)} mm`);
        lines.push(`First layer height: ${firstLayerHeight.toFixed(3)} mm`);
        const strength = smoothMeshingStrength;
        const strengthKeys = {
            none: 'printSettingsCard.smoothingNone',
            minimal: 'printSettingsCard.smoothingMinimal',
            medium: 'printSettingsCard.smoothingMedium',
            aggressive: 'printSettingsCard.smoothingAggressive',
        };
        lines.push(`${t('printSettingsCard.smoothMeshing')}: ${t(strengthKeys[strength])}`);
        lines.push('Recommended: Layer loops: 1; Infill: 100%');
        lines.push('');

        // The Filler box, mirrored. The shared sequence shows it as a swap step.
        const appendFiller = () => {
            if (!filler || filler.sharedLayers !== undefined) return;
            const name = filler.name;
            const summary = filler.summary;
            lines.push('');
            lines.push(`${t('printInstructions.fillerTitle')}:`);
            const share = summary ? fillerSharePercent(summary.share) : undefined;
            if (share !== 0) {
                const load = t(fillerLoadKey(filler), { name });
                lines.push(`- ${load.replace(/<swatch><\/swatch>\s*|<swatch\s*\/>\s*/g, '')}`);
            }
            if (summary && share !== undefined) {
                lines.push(
                    `- ${
                        share > 0
                            ? t('printInstructions.fillerShare', { share })
                            : t(fillerEmptyKey(summary))
                    }`
                );
                if (summary.noFreeHead && share > 0) {
                    lines.push(`- ${t('printInstructions.fillerPartlyNoFreeHead')}`);
                }
            }
        };

        if (flatPaint) {
            lines.push(
                flatPaintFaceUp
                    ? 'Flat Paint mode (face-up, no clear layer):'
                    : 'Flat Paint mode (face-down with clear carrier):'
            );
            lines.push('- Export as 3MF: the model contains one object per filament.');
            lines.push(
                '- Assign each object to its filament in the slicer (multi-material printer required).'
            );
            if (flatPaintFaceUp) {
                lines.push('- No clear/transparent carrier is included.');
                lines.push('- Print as-is and face-up. Do not mirror the model in the slicer.');
                lines.push('- The artwork is exposed on the top surface.');
            } else {
                lines.push(
                    '- Use clear/transparent filament for the carrier object — it is the first printed layer and becomes the smooth viewing face.'
                );
                lines.push(
                    '- Print as-is: the artwork is already mirrored for face-down printing. Do not mirror in the slicer.'
                );
                lines.push('- After printing, flip the piece over: the image side is the bottom.');
            }
            appendFiller();
            appendFooter();
            return lines.map(translateRuntimeMessage).join('\n');
        }

        if (regionStacks) {
            lines.push(`${t('printInstructions.regionStacksMultiMaterialPrint')}:`);
            lines.push('- Export as 3MF: the model contains one object per filament.');
            lines.push(
                '- Assign each object to its filament in the slicer (multi-material printer required).'
            );
            lines.push('- Print as-is and face-up. Do not mirror the model in the slicer.');
            appendFiller();
            appendFooter();
            return lines.map(translateRuntimeMessage).join('\n');
        }

        if (multiHeadPlan) {
            lines.push(t('multiHead.schedule'));
            for (const evt of multiHeadPlan.filter((e) => e.isPrePrint || e.swapCount > 0)) {
                const label = evt.isPrePrint
                    ? t('multiHead.beforePrintText')
                    : t('multiHead.swapCheckpointText', {
                          layer: evt.startLayer,
                          swaps: evt.swapCount,
                      });
                lines.push(label);
                for (const n of evt.nozzles) {
                    if (evt.isPrePrint || n.changed) {
                        const name = n.empty ? t('multiHead.empty') : n.filamentName;
                        lines.push(
                            `  ${t('multiHead.head', { head: n.nozzle })}: ${name}${n.changed ? t('multiHead.swapMarker') : ''}`
                        );
                    }
                }
                lines.push('');
            }
            appendFiller();
        } else if (multiHeadMode) {
            // Match the panel: a pending multi-head build has no plan to print yet.
            lines.push(t('multiHead.buildSchedulePrompt').replace(/<\/?action>/g, ''));
        } else {
            if (swapPlan.length) {
                const first = swapPlan[0];
                if (first.type === 'start') lines.push(`Start with color: ${first.swatch.hex}`);
            }
            lines.push('');
            lines.push('Color swap plan:');
            if (swapPlan.length <= 1) {
                lines.push('- No swaps — only one color configured.');
            } else {
                let idx = 1;
                for (const entry of swapPlan) {
                    if (entry.type === 'start') {
                        lines.push(`${idx}. Start with ${entry.swatch.hex}`);
                    } else {
                        lines.push(
                            `${idx}. Swap to ${entry.swatch.hex} at layer ${
                                entry.layer
                            } (~${entry.height.toFixed(3)} mm)`
                        );
                    }
                    idx++;
                }
            }
        }
        appendFooter();
        return lines.map(translateRuntimeMessage).join('\n');
    };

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
