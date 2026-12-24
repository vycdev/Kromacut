/**
 * The filament swap sequence a single-nozzle print follows: the starting filament, then each
 * swap's 1-based slicer layer and height. React-free so print instructions in the app and the
 * command-line tool list the same swaps.
 */
import { recommendedStrength } from './printProfile.ts';
import type {
    Filament,
    InstructionBaseLayer,
    InstructionFiller,
    SmoothMeshingStrength,
    Swatch,
} from '../types/index.ts';
import { baseLayerInstructionKey } from './baseLayer.ts';
import { filamentDisplayName, filamentNameForColor } from './filamentNames.ts';
import type { MessageTranslator } from './messageCode.ts';
import { expandShortHex, normalizeHexColor } from './colorUtils.ts';
import { trimDecimals } from './numberFormat.ts';
import type { MultiHeadScheduleEvent } from './multiHeadSchedule.ts';
import { printableFirstLayerHeight, printLayerStartingAt } from './colorSliceHeight.ts';
import {
    fillerEmptyKey,
    fillerLoadKey,
    fillerSharePercent,
    sharedFillerSwapLayers,
} from './fillerFilament.ts';

/** `filamentId` is set for an Auto-paint filament: two of them can share a color. */
export type SwapEntry =
    | { type: 'start'; swatch: Swatch; filamentId?: string }
    | { type: 'swap'; swatch: Swatch; filamentId?: string; layer: number; height: number };

export interface SwapPlanOptions {
    colorOrder: number[];
    colorSliceHeights: number[];
    filtered: Swatch[];
    layerHeight: number;
    slicerFirstLayerHeight: number;
    paintMode: 'manual' | 'autopaint';
    /** The Auto-paint layers to swap between. */
    autoPaintLayers?: ReadonlyArray<{
        filamentId?: string;
        filamentColor: string;
        startHeight: number;
        endHeight: number;
    }>;
    /**
     * Multi-head patched zones; they take the place of `autoPaintLayers` and
     * already carry any filler (#275).
     */
    patchedTransitionZones?: ReadonlyArray<{
        filamentId?: string;
        filamentColor: string;
        startHeight: number;
    }>;
    /** The built final stack's layers, whose end heights say where a shared filler ends. */
    finalStackLayers?: ReadonlyArray<{ endHeight: number }>;
    /** Where the printed model ends, if lower than the planned stack: no swap starts above it. */
    printedTop?: number;
    /** Filler filament the built model prints hidden material in (#275). */
    filler?: Pick<InstructionFiller, 'hex' | 'sharedLayers' | 'startLayer'> & {
        filamentId?: string;
    };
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
    printedTop = Infinity,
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
            ? sharedFillerSwapLayers(
                  autoPaintLayers,
                  fillerTop,
                  filler.hex,
                  fillerBottom,
                  filler.filamentId
              )
            : autoPaintLayers);
    if (paintMode === 'autopaint' && effectiveLayers && effectiveLayers.length > 0) {
        const plan: SwapEntry[] = [];
        effectiveLayers.forEach((layer, idx) => {
            const sw: Swatch = { hex: expandShortHex(layer.filamentColor), a: 255 };
            const { filamentId } = layer;
            const filament = filamentId === undefined ? {} : { filamentId };
            if (idx === 0) {
                plan.push({ type: 'start', swatch: sw, ...filament });
            } else {
                const heightAt = layer.startHeight;
                if (heightAt > printedTop - 1e-6) return;
                const layerNum = printLayerStartingAt(heightAt, layerHeight, firstLayerHeight);
                plan.push({
                    type: 'swap',
                    swatch: sw,
                    ...filament,
                    layer: layerNum,
                    height: heightAt,
                });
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

/** The name of the filament a swap step loads. Manual mode's colors get a plain color name. */
export function swapFilamentName(
    entry: Pick<SwapEntry, 'swatch' | 'filamentId'>,
    filaments: ReadonlyArray<Pick<Filament, 'id' | 'name' | 'color'>> = []
): string {
    const filament = filaments.find(({ id }) => id === entry.filamentId);
    return filament
        ? filamentDisplayName(filament)
        : filamentNameForColor(entry.swatch.hex, filaments);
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
    /** The 3MF pauses at each swap of the plan (#450). */
    pausesInFile?: boolean;
    /** Wall loops and infill percentage; Kromacut's recommendation unless a print profile sets them. */
    strength?: { walls: number; infill: number };
    /** The Auto-paint filaments, to tell apart the ones in the plan that share a color. */
    filaments?: ReadonlyArray<Pick<Filament, 'id' | 'name' | 'color'>>;
}

export interface PrintInstructionsTranslator {
    /**
     * Renders a namespace-qualified catalog key (`printing:`, `messages:instructions.`) with
     * `{{name}}` values: the app's `t` for the selected language, `englishT` for English.
     */
    t: MessageTranslator;
}

/** Print heights as set (0.2, 0.125, 0.03125); the limit only drops floating-point noise. */
export const INSTRUCTION_HEIGHT_DECIMALS = 6;
const heightText = (height: number) => trimDecimals(height, INSTRUCTION_HEIGHT_DECIMALS);

const INSTRUCTIONS_RULE = '---------------------';
const SWATCH_TAG = /<swatch><\/swatch>\s*|<swatch\s*\/>\s*/g;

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
        pausesInFile = false,
        strength: { walls, infill } = recommendedStrength(),
        filaments,
    }: PrintInstructionsTextOptions,
    { t }: PrintInstructionsTranslator
): string {
    const lines: string[] = [];
    const say = (key: string, values?: Record<string, string | number>) =>
        lines.push(t(`messages:instructions.${key}`, values));
    const appendFooter = () => {
        lines.push('');
        say('notes');
        lines.push('');
        lines.push(INSTRUCTIONS_RULE);
        say('credit');
    };

    say('title');
    lines.push(INSTRUCTIONS_RULE);
    say('layerHeight', { height: heightText(layerHeight) });
    say('firstLayerHeight', { height: heightText(firstLayerHeight) });
    const strength = smoothMeshingStrength;
    const strengthKeys = {
        none: 'printing:printSettingsCard.smoothingNone',
        minimal: 'printing:printSettingsCard.smoothingMinimal',
        medium: 'printing:printSettingsCard.smoothingMedium',
        aggressive: 'printing:printSettingsCard.smoothingAggressive',
    };
    lines.push(`${t('printing:printSettingsCard.smoothMeshing')}: ${t(strengthKeys[strength])}`);
    say('recommended', { walls, infill });
    lines.push('');

    // The Base layer box, mirrored.
    const appendBase = () => {
        if (!baseLayer) return;
        lines.push('');
        lines.push(`${t('printing:printInstructions.baseTitle')}:`);
        const line = t(`printing:${baseLayerInstructionKey(flatPaint && !flatPaintFaceUp)}`, {
            name: baseLayer.name,
            thickness: heightText(baseLayer.thickness),
        });
        lines.push(`- ${line.replace(SWATCH_TAG, '')}`);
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
            lines.push(`- ${load.replace(SWATCH_TAG, '')}`);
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
        say(flatPaintFaceUp ? 'flatFaceUp' : 'flatFaceDown');
        say('export3mf');
        say('assignFilaments');
        if (flatPaintFaceUp) {
            say('noCarrier');
            say('faceUp');
            say('topSurface');
        } else {
            say('clearCarrier');
            say('faceDown');
            say('flip');
        }
        appendFiller();
        appendFooter();
        return lines.join('\n');
    }

    if (regionStacks) {
        lines.push(`${t('printing:printInstructions.regionStacksMultiMaterialPrint')}:`);
        say('export3mf');
        say('assignFilaments');
        say('faceUp');
        appendFiller();
        appendFooter();
        return lines.join('\n');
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
        const colorText = (entry: SwapEntry) => {
            const { hex } = entry.swatch;
            const shared = swapPlan.some(
                (other) =>
                    other.filamentId !== entry.filamentId &&
                    normalizeHexColor(other.swatch.hex, other.swatch.hex) ===
                        normalizeHexColor(hex, hex)
            );
            return shared ? `${hex} (${swapFilamentName(entry, filaments)})` : hex;
        };
        if (swapPlan.length) {
            const first = swapPlan[0];
            if (first.type === 'start') say('startColor', { color: colorText(first) });
        }
        lines.push('');
        say('swapPlan');
        if (swapPlan.length <= 1) {
            say('noSwaps');
        } else {
            swapPlan.forEach((entry, index) => {
                if (entry.type === 'start') {
                    say('startStep', { step: index + 1, color: colorText(entry) });
                } else {
                    say('swapStep', {
                        step: index + 1,
                        color: colorText(entry),
                        layer: entry.layer,
                        height: heightText(entry.height),
                    });
                }
            });
            if (pausesInFile) {
                lines.push(t('printing:printInstructions.pausesInFile'));
            }
        }
        appendBase();
    }
    appendFooter();
    return lines.join('\n');
}
