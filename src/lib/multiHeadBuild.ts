import type { MultiHeadRoutingPlan, ThreeDControlsStateShape } from '../types';
import type { FinalPrintableStackSnapshot } from '../types/appearance';
import {
    hexToRgb,
    paletteEntryFor,
    rgbToHex,
    rgbToLab,
    type AutoPaintImageSwatch,
} from './autoPaint.ts';
import { deltaE2000, type Rgb } from './colorDifference.ts';
import { findLayerIdxAtHeight, type PrinterLayer } from './multiHeadAnalysis.ts';
import { MAX_MULTI_HEAD_HEADS, type ColorFirstResult } from './multiHeadAnalysisColorFirst.ts';
import {
    buildPerColorLayerColors,
    patchedLayersToPlan,
    patchedLayersToSliceData,
} from './patchedLayersToPlan.ts';
import { buildMultiHeadSchedule } from './multiHeadSchedule.ts';
import { multiHeadColorTopLayers } from './multiHeadColorHeights.ts';
import { printableFirstLayerHeight } from './colorSliceHeight.ts';

/** Clear previous analysis data when a build falls back to the original stack. */
export function singleHeadBuildSnapshot(state: ThreeDControlsStateShape): ThreeDControlsStateShape {
    return {
        ...state,
        multiHeadMode: false,
        multiHeadWindows: [],
        patchedTransitionZones: undefined,
        patchedSliceData: undefined,
        perColorLayerColors: undefined,
        colorLayerFilaments: undefined,
        colorPrintTopLayers: undefined,
        colorPrintBottomLayers: undefined,
        colorPrintLayerPixels: undefined,
        windowRunFilaments: undefined,
        nozzleAssignments: undefined,
        preWindowFilaments: undefined,
        nonWindowedRanges: undefined,
    };
}

/** Resolve a physical, 1-based head; an incomplete plan must never guess head 1. */
export function resolveNozzleIndex(
    plan: MultiHeadRoutingPlan,
    filamentIndex: number,
    layerIndex: number
): number | undefined {
    const filamentId = plan.filaments[filamentIndex]?.id;
    if (!filamentId) return undefined;
    const windowIndex = plan.multiHeadWindows.findIndex(
        (window) => layerIndex >= window.windowStart && layerIndex <= window.windowEnd
    );
    if (windowIndex >= 0) {
        const runs = plan.windowRunFilaments[windowIndex];
        const head = plan.nozzleAssignments[windowIndex]?.findIndex(
            (slot) => slot >= 0 && runs?.[slot] === filamentId
        );
        return head !== undefined && head >= 0 ? head + 1 : undefined;
    }
    const range = plan.nonWindowedRanges.find(
        (range) => layerIndex >= range.rangeStart && layerIndex <= range.rangeEnd
    );
    const head = range?.nozzleFilaments.indexOf(filamentId);
    return head !== undefined && head >= 0 ? head + 1 : undefined;
}

export function getMultiHeadRoutingPlan(
    state: ThreeDControlsStateShape
): MultiHeadRoutingPlan | undefined {
    const {
        multiHeadCount,
        patchedSliceData,
        perColorLayerColors,
        colorLayerFilaments,
        multiHeadWindows,
        windowRunFilaments,
        nozzleAssignments,
        nonWindowedRanges,
        filaments,
    } = state;
    if (
        !state.multiHeadMode ||
        state.flatPaint ||
        state.paintMode !== 'autopaint' ||
        !multiHeadCount ||
        !Number.isInteger(multiHeadCount) ||
        multiHeadCount < 2 ||
        multiHeadCount > 8 ||
        !patchedSliceData?.colorOrder.length ||
        !perColorLayerColors?.size ||
        !colorLayerFilaments?.size ||
        !multiHeadWindows?.length ||
        !windowRunFilaments?.length ||
        !nozzleAssignments?.length ||
        !nonWindowedRanges ||
        !filaments.length ||
        !state.autoPaintResult?.finalStack
    )
        return undefined;
    const plan: MultiHeadRoutingPlan = {
        multiHeadCount,
        patchedSliceData,
        perColorLayerColors,
        colorLayerFilaments,
        multiHeadWindows,
        windowRunFilaments,
        nozzleAssignments,
        nonWindowedRanges,
        filaments,
    };
    const layerCount = patchedSliceData.colorOrder.length;
    if (
        !Number.isFinite(state.layerHeight) ||
        state.layerHeight <= 0 ||
        !Number.isFinite(state.slicerFirstLayerHeight) ||
        patchedSliceData.colorSliceHeights.length !== layerCount ||
        patchedSliceData.swatches.length !== layerCount ||
        nozzleAssignments.length !== multiHeadWindows.length ||
        windowRunFilaments.length !== multiHeadWindows.length ||
        nozzleAssignments.some((heads) => heads.length !== multiHeadCount) ||
        nonWindowedRanges.some((range) => range.nozzleFilaments.length !== multiHeadCount)
    )
        return undefined;
    for (let i = 0; i < layerCount; i++) {
        if (
            patchedSliceData.colorOrder[i] !== i ||
            !Number.isFinite(patchedSliceData.colorSliceHeights[i]) ||
            Math.abs(
                patchedSliceData.colorSliceHeights[i] -
                    (i === 0
                        ? printableFirstLayerHeight(state.layerHeight, state.slicerFirstLayerHeight)
                        : state.layerHeight)
            ) > 1e-6
        )
            return undefined;
    }
    const actualTops = state.heightDithering && !state.preserveSeparation
        ? state.colorPrintTopLayers : undefined;
    const colorTopLayers = routingColorTopLayers(state, plan);
    for (const [hex, path] of colorLayerFilaments) {
        if (path.length !== layerCount || perColorLayerColors.get(hex)?.length !== layerCount)
            return undefined;
        const topLayer = colorTopLayers.get(hex);
        if (topLayer === undefined || !Number.isInteger(topLayer) ||
            topLayer < (actualTops ? -1 : 0) || topLayer >= layerCount)
            return undefined;
        for (let i = 0; i < layerCount; i++) {
            // Complete paths are retained for color prediction and reconciliation,
            // but their unprinted suffixes need no head. Still reject bad indices.
            if (!Number.isInteger(path[i]) || !filaments[path[i]] ||
                (i <= topLayer && resolveNozzleIndex(plan, path[i], i) === undefined))
                return undefined;
        }
    }
    return plan;
}

/**
 * Highest printed layer of each routed color: the analysis's own tops for a
 * dithered build, otherwise the layer each color's target height reaches.
 */
export function routingColorTopLayers(
    state: Pick<
        ThreeDControlsStateShape,
        | 'heightDithering'
        | 'preserveSeparation'
        | 'colorPrintTopLayers'
        | 'layerHeight'
        | 'autoPaintResult'
    >,
    plan: Pick<MultiHeadRoutingPlan, 'colorLayerFilaments' | 'patchedSliceData'>
): Map<string, number> {
    const dithered = !!state.heightDithering && !state.preserveSeparation;
    if (dithered && state.colorPrintTopLayers) return state.colorPrintTopLayers;
    const finalStack = state.autoPaintResult?.finalStack;
    if (!finalStack) return new Map();
    let top = 0;
    return multiHeadColorTopLayers(
        finalStack,
        plan.colorLayerFilaments.keys(),
        plan.patchedSliceData.colorSliceHeights.map((height) => (top += height)),
        dithered ? state.layerHeight : undefined
    );
}

/** A cached analysis, reused only by a rebuild that changes the filler alone. */
interface MultiHeadAnalysisCache<T> {
    /**
     * The stored analysis when every key input is the same value and only the
     * filler changed; otherwise undefined, and the caller runs the analysis.
     */
    take(key: readonly unknown[], fillerId: string | null): T | undefined;
    /** Remember an analysis and the filler it was built with; null forgets it. */
    store(key: readonly unknown[], fillerId: string | null, result: T | null | undefined): void;
}

/**
 * The filler only changes head assignment (#275), so a rebuild for a new
 * filler with the same analysis inputs reuses the last analysis. Any other
 * rebuild, including one with the same filler, runs the analysis again.
 */
export function createMultiHeadAnalysisCache<T>(): MultiHeadAnalysisCache<T> {
    let entry: { key: readonly unknown[]; fillerId: string | null; result: T } | null = null;
    return {
        take(key, fillerId) {
            if (
                !entry ||
                entry.fillerId === fillerId ||
                entry.key.length !== key.length ||
                !entry.key.every((value, index) => Object.is(value, key[index]))
            ) {
                return undefined;
            }
            entry.fillerId = fillerId;
            return entry.result;
        },
        store(key, fillerId, result) {
            entry = result ? { key: [...key], fillerId, result } : null;
        },
    };
}

/**
 * Lowest layer any pixel of each routed color prints up to. Without height
 * dithering every pixel of a color reaches its top. A dithered build knows it
 * from the analysis's actual pixels; without them it is unknown, so 0.
 */
export function routingColorBottomLayers(
    state: Pick<
        ThreeDControlsStateShape,
        'heightDithering' | 'preserveSeparation' | 'colorPrintBottomLayers'
    >,
    tops: ReadonlyMap<string, number>
): Map<string, number> {
    const dithered = !!state.heightDithering && !state.preserveSeparation;
    if (!dithered) return new Map(tops);
    const bottoms = state.colorPrintBottomLayers;
    return new Map(
        [...tops].map(([hex, top]): [string, number] => {
            const bottom = bottoms?.get(hex);
            return [
                hex,
                bottom === undefined || bottom < 0 ? Math.min(0, top) : Math.min(bottom, top),
            ];
        })
    );
}

/**
 * Smallest predicted gain over the normal stack, in usage-weighted mean CIEDE2000,
 * that justifies a routed build's head swaps.
 */
export const MIN_MULTI_HEAD_PREDICTED_GAIN = 0.25;

/** The stack's targets weighed by `swatches`, with the colors it dropped for having no weight. */
function weighTargets(finalStack: FinalPrintableStackSnapshot, swatches: readonly AutoPaintImageSwatch[]) {
    const mappings = new Map(
        finalStack.targetMappings.map((mapping) => [mapping.targetColor.hex, mapping])
    );
    return swatches.flatMap(({ hex: swatchHex, count: usageWeight = 1 }) => {
        const color = hexToRgb(swatchHex);
        const hex = rgbToHex(color);
        const mapping = mappings.get(hex);
        if (mapping) return [{ ...mapping, usageWeight }];
        const entry = paletteEntryFor(finalStack, rgbToLab(color));
        if (!entry) return [];
        return [{
            targetColor: { hex, rgb: [color.r, color.g, color.b] as const },
            predictedColor: entry.predictedColor,
            projectedHeight: entry.height,
            usageWeight,
        }];
    });
}

/**
 * Usage-weighted mean CIEDE2000 improvement of routed colors over the final
 * stack's own predictions. Pass colors corrected with the same appearance model.
 * `swatches` weigh the colors in place of the stack's targets, as an important area does.
 */
export function multiHeadPredictedGain(
    finalStack: FinalPrintableStackSnapshot,
    layers: PrinterLayer[],
    perColorLayerColors: Map<string, string[]>,
    swatches?: readonly AutoPaintImageSwatch[]
): number {
    const colorsByHex = new Map(
        [...perColorLayerColors].map(([hex, colors]) => [rgbToHex(hexToRgb(hex)), colors])
    );
    let totalWeight = 0;
    let weightedGain = 0;
    for (const mapping of swatches ? weighTargets(finalStack, swatches) : finalStack.targetMappings) {
        const colors = colorsByHex.get(mapping.targetColor.hex);
        const routedHex = colors?.[findLayerIdxAtHeight(layers, mapping.projectedHeight)];
        if (!routedHex || mapping.usageWeight <= 0) continue;
        const target = [...mapping.targetColor.rgb] as Rgb;
        const { r, g, b } = hexToRgb(routedHex);
        totalWeight += mapping.usageWeight;
        weightedGain += mapping.usageWeight * (
            deltaE2000(target, [...mapping.predictedColor.rgb] as Rgb) - deltaE2000(target, [r, g, b])
        );
    }
    return totalWeight > 0 ? weightedGain / totalWeight : 0;
}

/**
 * Publish a routed plan only when all its regions can use the scheduled heads
 * and its predicted colors are worth their head swaps, by the weight of `swatches` if given.
 */
export function multiHeadBuildSnapshot(
    state: ThreeDControlsStateShape,
    result: ColorFirstResult | null,
    swatches?: readonly AutoPaintImageSwatch[]
): ThreeDControlsStateShape {
    const headCount = state.multiHeadCount ?? 0;
    if (
        !Number.isInteger(headCount) ||
        headCount < 2 ||
        headCount > MAX_MULTI_HEAD_HEADS ||
        !result?.windows.length ||
        !result.patchedLayers.length ||
        !result.nozzleAssignments.length
    ) {
        return singleHeadBuildSnapshot(state);
    }
    const finalStack = state.autoPaintResult?.finalStack;
    const perColorLayerColors = buildPerColorLayerColors(
        result.patchedLayers,
        result.colorLayerFilaments,
        state.filaments,
        finalStack?.appearanceModel.effectiveOptics,
        finalStack?.appearanceModel
    );
    if (
        finalStack &&
        multiHeadPredictedGain(finalStack, result.patchedLayers, perColorLayerColors, swatches) <
            MIN_MULTI_HEAD_PREDICTED_GAIN
    ) {
        return singleHeadBuildSnapshot(state);
    }
    const built: ThreeDControlsStateShape = {
        ...state,
        multiHeadMode: true,
        slicerFirstLayerHeight: printableFirstLayerHeight(
            state.layerHeight,
            state.slicerFirstLayerHeight
        ),
        multiHeadWindows: result.windows,
        patchedTransitionZones: patchedLayersToPlan(result.patchedLayers, state.filaments),
        patchedSliceData: patchedLayersToSliceData(
            result.patchedLayers,
            state.filaments,
            state.slicerFirstLayerHeight
        ),
        perColorLayerColors,
        colorLayerFilaments: result.colorLayerFilaments,
        colorPrintTopLayers: result.colorPrintTopLayers,
        colorPrintBottomLayers: result.colorPrintBottomLayers,
        colorPrintLayerPixels: result.colorPrintLayerPixels,
        windowRunFilaments: result.windowRunFilaments,
        // Analysis only needs as many slots as there are filaments. Retain the
        // selected physical head count, including never-used heads, downstream.
        nozzleAssignments: result.nozzleAssignments.map((heads) => [
            ...heads,
            ...new Array(Math.max(0, headCount - heads.length)).fill(-1),
        ]),
        preWindowFilaments: result.preWindowFilaments,
        nonWindowedRanges: result.nonWindowedRanges.map((range) => ({
            ...range,
            nozzleFilaments: [
                ...range.nozzleFilaments,
                ...new Array(Math.max(0, headCount - range.nozzleFilaments.length)).fill(''),
            ],
        })),
    };
    return getMultiHeadRoutingPlan(built) ? built : singleHeadBuildSnapshot(state);
}

/** What a routed 3MF needs besides its model: the `export3mf` options of the same names. */
interface MultiHeadExportOptions {
    extruderCount?: number;
    headFilamentIds?: readonly string[];
    swapLayers?: { layer: number; color?: string }[];
}

/** The same schedule drives the on-screen instructions and exported pauses. */
export function multiHeadExportOptions(
    plan: MultiHeadRoutingPlan | undefined
): MultiHeadExportOptions {
    if (!plan) return {};
    const schedule = buildMultiHeadSchedule(plan);
    return {
        extruderCount: plan.multiHeadCount,
        headFilamentIds: schedule?.[0].nozzles.map(({ filamentId }) => filamentId),
        swapLayers: schedule
            ?.filter((event) => !event.isPrePrint && event.swapCount > 0)
            .map((event) => ({
                layer: event.startLayer,
                color: event.nozzles.find((head) => head.changed)?.filamentHex,
            })),
    };
}
