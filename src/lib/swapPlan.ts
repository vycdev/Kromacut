/**
 * The filament swap sequence a single-nozzle print follows: the starting filament, then each
 * swap's 1-based slicer layer and height. React-free so print instructions in the app and the
 * command-line tool list the same swaps.
 */
import type {
    InstructionBaseLayer,
    InstructionFiller,
    SmoothMeshingStrength,
    Swatch,
} from '../types/index.ts';
import { baseLayerInstructionKey } from './baseLayer.ts';
import type { MultiHeadScheduleEvent } from './multiHeadSchedule.ts';
import { printableFirstLayerHeight, printLayerStartingAt } from './colorSliceHeight.ts';
import {
    fillerEmptyKey,
    fillerLoadKey,
    fillerSharePercent,
    sharedFillerSwapLayers,
} from './fillerFilament.ts';

export type SwapEntry =
    | { type: 'start'; swatch: Swatch }
    | { type: 'swap'; swatch: Swatch; layer: number; height: number };

export interface SwapPlanOptions {
    colorOrder: number[];
    colorSliceHeights: number[];
    filtered: Swatch[];
    layerHeight: number;
    slicerFirstLayerHeight: number;
    paintMode: 'manual' | 'autopaint';
    /** The Auto-paint layers to swap between. */
    autoPaintLayers?: ReadonlyArray<{
        filamentColor: string;
        startHeight: number;
        endHeight: number;
    }>;
    /**
     * Multi-head patched zones; they take the place of `autoPaintLayers` and
     * already carry any filler (#275).
     */
    patchedTransitionZones?: ReadonlyArray<{ filamentColor: string; startHeight: number }>;
    /** The built final stack's layers, whose end heights say where a shared filler ends. */
    finalStackLayers?: ReadonlyArray<{ endHeight: number }>;
    /** Filler filament the built model prints hidden material in (#275). */
    filler?: Pick<InstructionFiller, 'hex' | 'sharedLayers' | 'startLayer'>;
    /** Flat Paint and per-region stacks print several filaments per layer: no swap sequence. */
    multiFilamentLayers?: boolean;
}

export function buildSwapPlan({
    colorOrder,
    colorSliceHeights,
    filtered,
    layerHeight,
    slicerFirstLayerHeight,
    paintMode,
    autoPaintLayers,
    patchedTransitionZones,
    finalStackLayers,
    filler,
    multiFilamentLayers = false,
}: SwapPlanOptions): SwapEntry[] {
    if (multiFilamentLayers) return [];
    // Swap layers count from the printable first layer, the one the 3MF gives the slicer (#195).
    const firstLayerHeight = printableFirstLayerHeight(layerHeight, slicerFirstLayerHeight || 0);

    // When auto-paint is active, build the swap plan from the effective
    // layer sequence. Patched transition zones (from the multi-head analysis)
    // take priority over the original Auto-paint layers so that any
    // reordered windows appear as additional swaps in the instructions.
    // A shared-sequence filler is one more swap step at the bottom.
    // With a base layer (#95) the filler step starts above the base.
    const fillerLayers = patchedTransitionZones ? 0 : (filler?.sharedLayers ?? 0);
    const fillerStart = filler?.startLayer ?? 0;
    const fillerBottom =
        fillerStart > 0 ? (finalStackLayers?.[fillerStart - 1]?.endHeight ?? 0) : 0;
    const fillerTop =
        fillerLayers > 0 ? (finalStackLayers?.[fillerStart + fillerLayers - 1]?.endHeight ?? 0) : 0;
    const effectiveLayers =
        patchedTransitionZones ??
        (autoPaintLayers && filler && fillerTop > 0
            ? sharedFillerSwapLayers(autoPaintLayers, fillerTop, filler.hex, fillerBottom)
            : autoPaintLayers);
    if (paintMode === 'autopaint' && effectiveLayers && effectiveLayers.length > 0) {
        const plan: SwapEntry[] = [];
        effectiveLayers.forEach((layer, idx) => {
            const sw: Swatch = { hex: layer.filamentColor, a: 255 };
            if (idx === 0) {
                plan.push({ type: 'start', swatch: sw });
            } else {
                const heightAt = layer.startHeight;
                const layerNum = printLayerStartingAt(heightAt, layerHeight, firstLayerHeight);
                plan.push({ type: 'swap', swatch: sw, layer: layerNum, height: heightAt });
            }
        });
        return plan;
    }

    // Never reinterpret missing Auto-paint output as a manual stack.
    if (paintMode === 'autopaint') return [];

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
        plan.push({ type: 'swap', swatch: sw, layer: layerNum, height: displayHeight });
    }
    return plan;
}

export interface PrintInstructionsTextOptions {
    swapPlan: SwapEntry[];
    multiHeadPlan?: MultiHeadScheduleEvent[] | null;
    multiHeadMode?: boolean;
    layerHeight: number;
    /** The printable first layer (see printableFirstLayerHeight). */
    firstLayerHeight: number;
    flatPaint?: boolean;
    flatPaintFaceUp?: boolean;
    regionStacks?: boolean;
    smoothMeshingStrength?: SmoothMeshingStrength;
    /** Filler filament the built model prints hidden material in (#275). */
    filler?: InstructionFiller;
    /** Fixed base layer under the model (#95). */
    baseLayer?: InstructionBaseLayer;
}

export interface PrintInstructionsTranslator {
    /** Looks up a `printing:` key, with `{{name}}` values. */
    t: (key: string, values?: Record<string, string | number>) => string;
    /** Translates the fixed English lines; identity keeps them English. */
    translate: (message: string) => string;
}

/** The print instructions as plain text, as the panel's Copy button gives them. */
export function buildPrintInstructionsText(
    {
        swapPlan,
        multiHeadPlan,
        multiHeadMode = false,
        layerHeight,
        firstLayerHeight,
        flatPaint = false,
        flatPaintFaceUp = false,
        regionStacks = false,
        smoothMeshingStrength = 'none',
        filler,
        baseLayer,
    }: PrintInstructionsTextOptions,
    { t, translate }: PrintInstructionsTranslator
): string {
    const lines: string[] = [];
    const appendFooter = () => {
        lines.push('');
        lines.push('Notes: Heights are approximate. Confirm in slicer before printing.');
        lines.push('');
        lines.push('---------------------');
        lines.push('Made with Kromacut by vycdev!');
    };

    lines.push('3D print instructions');
    lines.push('---------------------');
    lines.push(`Layer height: ${layerHeight.toFixed(3)} mm`);
    lines.push(`First layer height: ${firstLayerHeight.toFixed(3)} mm`);
    const strength = smoothMeshingStrength;
    const strengthKeys = {
        none: 'printing:printSettingsCard.smoothingNone',
        minimal: 'printing:printSettingsCard.smoothingMinimal',
        medium: 'printing:printSettingsCard.smoothingMedium',
        aggressive: 'printing:printSettingsCard.smoothingAggressive',
    };
    lines.push(`${t('printing:printSettingsCard.smoothMeshing')}: ${t(strengthKeys[strength])}`);
    lines.push('Recommended: Layer loops: 1; Infill: 100%');
    lines.push('');

    // The Base layer box, mirrored.
    const appendBase = () => {
        if (!baseLayer) return;
        lines.push('');
        lines.push(`${t('printing:printInstructions.baseTitle')}:`);
        const line = t(`printing:${baseLayerInstructionKey(flatPaint && !flatPaintFaceUp)}`, {
            name: baseLayer.name,
            thickness: baseLayer.thickness.toFixed(2),
        });
        lines.push(`- ${line.replace(/<swatch><\/swatch>\s*|<swatch\s*\/>\s*/g, '')}`);
    };

    // The Filler box, mirrored. The shared sequence shows it as a swap step.
    const appendFiller = () => {
        appendBase();
        if (!filler || filler.sharedLayers !== undefined) return;
        const name = filler.name;
        const summary = filler.summary;
        lines.push('');
        lines.push(`${t('printing:printInstructions.fillerTitle')}:`);
        const share = summary ? fillerSharePercent(summary.share) : undefined;
        if (share !== 0) {
            const load = t(`printing:${fillerLoadKey(filler)}`, { name });
            lines.push(`- ${load.replace(/<swatch><\/swatch>\s*|<swatch\s*\/>\s*/g, '')}`);
        }
        if (summary && share !== undefined) {
            lines.push(
                `- ${
                    share > 0
                        ? t('printing:printInstructions.fillerShare', { share })
                        : t(`printing:${fillerEmptyKey(summary)}`)
                }`
            );
            if (summary.noFreeHead && share > 0) {
                lines.push(`- ${t('printing:printInstructions.fillerPartlyNoFreeHead')}`);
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
        return lines.map(translate).join('\n');
    }

    if (regionStacks) {
        lines.push(`${t('printing:printInstructions.regionStacksMultiMaterialPrint')}:`);
        lines.push('- Export as 3MF: the model contains one object per filament.');
        lines.push(
            '- Assign each object to its filament in the slicer (multi-material printer required).'
        );
        lines.push('- Print as-is and face-up. Do not mirror the model in the slicer.');
        appendFiller();
        appendFooter();
        return lines.map(translate).join('\n');
    }

    if (multiHeadPlan) {
        lines.push(t('printing:multiHead.schedule'));
        for (const evt of multiHeadPlan.filter((e) => e.isPrePrint || e.swapCount > 0)) {
            const label = evt.isPrePrint
                ? t('printing:multiHead.beforePrintText')
                : t('printing:multiHead.swapCheckpointText', {
                      layer: evt.startLayer,
                      swaps: evt.swapCount,
                  });
            lines.push(label);
            for (const n of evt.nozzles) {
                if (evt.isPrePrint || n.changed) {
                    const name = n.empty ? t('printing:multiHead.empty') : n.filamentName;
                    lines.push(
                        `  ${t('printing:multiHead.head', { head: n.nozzle })}: ${name}${n.changed ? t('printing:multiHead.swapMarker') : ''}`
                    );
                }
            }
            lines.push('');
        }
        appendFiller();
    } else if (multiHeadMode) {
        // Match the panel: a pending multi-head build has no plan to print yet.
        lines.push(t('printing:multiHead.buildSchedulePrompt').replace(/<\/?action>/g, ''));
        appendFiller();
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
        appendBase();
    }
    appendFooter();
    return lines.map(translate).join('\n');
}
