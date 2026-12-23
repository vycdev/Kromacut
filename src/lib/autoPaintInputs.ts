/**
 * The inputs Auto-paint reads, derived the same way in the app's hooks and worker and in the
 * command-line tool: printable target colors, their region weights, and the optimizer call.
 */
import type { AutoPaintRepeatLimit, Filament, ImportantAreaMatch, Swatch } from '../types/index.ts';
import {
    DEFAULT_TRANSITION_OPACITY,
    generateAutoLayers,
    hexToRgb,
    paletteEntryFor,
    rgbToLab,
    type AutoPaintImageSwatch,
    type AutoPaintResult,
} from './autoPaint.ts';
import { fitAppearanceRankModel } from './appearanceModel.ts';
import { fingerprintAppearanceFilaments, type AppearanceProfileV1 } from './appearanceProfile.ts';
import type { OptimizerOptions } from './optimizer.ts';
import type { PrintableFeatureSimulation } from './printableFeatures.ts';
import type { ShadingBorders } from './shadingBorders.ts';
import { printableFirstLayerHeight } from './colorSliceHeight.ts';
import { deltaE2000, type Rgb } from './colorDifference.ts';
import { MessageError } from './messageError.ts';

export type RegionWeightingMode = 'uniform' | 'center' | 'edge';

/**
 * The colors left after printable-detail analysis, in the source swatches' order, carrying
 * each source color's alpha and sample context.
 */
export function printableSwatchesFromSimulation(
    simulation: Pick<PrintableFeatureSimulation, 'colorStats'>,
    sourceSwatches: readonly Swatch[]
): Swatch[] {
    const sourceByHex = new Map<string, Swatch>();
    const sourceOrder = new Map<string, number>();
    for (const [index, swatch] of sourceSwatches.entries()) {
        const hex = swatch.hex.toLowerCase();
        if (!sourceByHex.has(hex)) {
            sourceByHex.set(hex, swatch);
            sourceOrder.set(hex, index);
        }
    }

    return simulation.colorStats
        .map((stat) => {
            const source = sourceByHex.get(stat.hex);
            return {
                hex: stat.hex,
                a: source?.a ?? 255,
                count: stat.count,
                centerWeight: stat.centerWeight,
                edgeWeight: stat.edgeWeight,
                ...(stat.markedCount === undefined ? {} : { markedCount: stat.markedCount }),
                sampleContext: source?.sampleContext,
            } satisfies Swatch;
        })
        .sort((left, right) => {
            const leftIndex = sourceOrder.get(left.hex) ?? Number.MAX_SAFE_INTEGER;
            const rightIndex = sourceOrder.get(right.hex) ?? Number.MAX_SAFE_INTEGER;
            return leftIndex === rightIndex
                ? left.hex.localeCompare(right.hex)
                : leftIndex - rightIndex;
        });
}

/** Auto-paint's targets: each color weighted by pixel count, or by center/edge priority. */
export function weightAutoPaintImageSwatches(
    filtered: readonly Swatch[],
    regionWeightingMode: RegionWeightingMode
): AutoPaintImageSwatch[] {
    const rawSwatches = filtered.map((swatch) => ({
        hex: swatch.hex,
        rawCount: swatch.count ?? 1,
        sampleContext: swatch.sampleContext,
        weightedCount:
            regionWeightingMode === 'center'
                ? swatch.centerWeight
                : regionWeightingMode === 'edge'
                  ? swatch.edgeWeight
                  : undefined,
    }));
    const totalWeight = rawSwatches.reduce(
        (total, swatch) => total + (swatch.weightedCount ?? 0),
        0
    );

    return rawSwatches.map((swatch) => ({
        hex: swatch.hex,
        sampleContext: swatch.sampleContext,
        count:
            regionWeightingMode !== 'uniform' && totalWeight > 0
                ? (swatch.weightedCount ?? 0)
                : swatch.rawCount,
    }));
}

/** What the important area adds to an Auto-paint run. */
export interface ImportantAreaTargets {
    /** The targets as they are with nothing marked, for the plan the marked one must beat. */
    plainSwatches: AutoPaintImageSwatch[];
    /** Pixels per color, with those inside the marked area. */
    colors: Array<{ hex: string; count: number; marked: number }>;
    /** The share of the whole weight that the marks get, from 0 to 1. */
    strength: number;
}

/**
 * Auto-paint's targets with an important area: the marked pixels share `strengthPercent` of the
 * whole weight and the usual weights share the rest, so a small mark counts as much as a large
 * one. With nothing marked these are exactly `weightAutoPaintImageSwatches`'s targets.
 */
export function importantAreaImageSwatches(
    filtered: readonly Swatch[],
    regionWeightingMode: RegionWeightingMode,
    strengthPercent: number
): { imageSwatches: AutoPaintImageSwatch[]; importantArea?: ImportantAreaTargets } {
    const plainSwatches = weightAutoPaintImageSwatches(filtered, regionWeightingMode);
    const marked = filtered.reduce((sum, swatch) => sum + (swatch.markedCount ?? 0), 0);
    const total = plainSwatches.reduce((sum, swatch) => sum + (swatch.count ?? 1), 0);
    if (!(marked > 0) || !(total > 0)) return { imageSwatches: plainSwatches };
    const strength = Math.min(1, Math.max(0, strengthPercent / 100));
    return {
        imageSwatches: plainSwatches.map((swatch, index) => ({
            ...swatch,
            count:
                (1 - strength) * (swatch.count ?? 1) +
                (strength * total * (filtered[index].markedCount ?? 0)) / marked,
        })),
        importantArea: {
            plainSwatches,
            colors: filtered.map((swatch) => ({
                hex: swatch.hex,
                count: swatch.count ?? 1,
                marked: swatch.markedCount ?? 0,
            })),
            strength,
        },
    };
}

/** Average color error inside the marked area and in the rest, from each color's own error. */
export function importantAreaError(
    colors: ImportantAreaTargets['colors'],
    deltaEOf: (hex: string, part: 'marked' | 'rest') => number | undefined
): ImportantAreaMatch['after'] {
    const sums = { marked: 0, rest: 0 };
    const weights = { marked: 0, rest: 0 };
    for (const { hex, count, marked } of colors) {
        const pixels = { marked, rest: Math.max(0, count - marked) };
        for (const part of ['marked', 'rest'] as const) {
            const deltaE = deltaEOf(hex.slice(0, 7).toLowerCase(), part);
            if (deltaE === undefined) continue;
            sums[part] += deltaE * pixels[part];
            weights[part] += pixels[part];
        }
    }
    return {
        marked: weights.marked > 0 ? sums.marked / weights.marked : null,
        rest: weights.rest > 0 ? sums.rest / weights.rest : null,
    };
}

export interface AutoPaintRunRequest {
    filaments: Filament[];
    imageSwatches: AutoPaintImageSwatch[];
    /** Set when part of the image is marked as important; `imageSwatches` then carry the marks. */
    importantArea?: ImportantAreaTargets;
    /** The plan for `importantArea.plainSwatches`, when an earlier run already made it. */
    plainResult?: AutoPaintResult;
    layerHeight: number;
    firstLayerHeight: number;
    maxHeight?: number;
    enhancedColorMatch?: boolean;
    maxRepeatedSwaps?: AutoPaintRepeatLimit;
    optimizerOptions?: Partial<OptimizerOptions>;
    appearance?: AppearanceProfileV1;
    /** Fixed base layer filament under the stack (#95); null or missing is none. */
    baseFilamentId?: string | null;
    /** Where the image's colors touch; given only to keep shading with enhanced matching. */
    shadingBorders?: ShadingBorders;
}

/** Fit the profile's appearance evidence to this request's filaments and print grid. */
export function fitAutoPaintAppearanceModel(
    request: Pick<
        AutoPaintRunRequest,
        'appearance' | 'filaments' | 'layerHeight' | 'firstLayerHeight' | 'optimizerOptions'
    >
) {
    return fitAppearanceRankModel(request.appearance, {
        filamentProfileFingerprint: fingerprintAppearanceFilaments(request.filaments),
        layerHeight: request.layerHeight,
        firstLayerHeight: printableFirstLayerHeight(request.layerHeight, request.firstLayerHeight),
        transitionOpacity:
            request.optimizerOptions?.transitionOpacity ?? DEFAULT_TRANSITION_OPACITY,
        filaments: request.filaments,
    });
}

function planLayers(
    request: AutoPaintRunRequest,
    appearanceModel: ReturnType<typeof fitAppearanceRankModel>,
    imageSwatches: AutoPaintImageSwatch[],
    optimizerOptions = request.optimizerOptions,
    markedShare = 0
): AutoPaintResult {
    return generateAutoLayers(
        request.filaments,
        imageSwatches,
        request.layerHeight,
        request.firstLayerHeight,
        request.maxHeight,
        request.enhancedColorMatch,
        (request.maxRepeatedSwaps ?? 0) > 0,
        optimizerOptions,
        appearanceModel,
        request.baseFilamentId,
        request.shadingBorders && { ...request.shadingBorders, markedShare }
    );
}

/** Error of each color in a shared stack as published, whether or not the stack planned for it. */
export function stackColorError({
    finalStack,
}: AutoPaintResult): (hex: string) => number | undefined {
    const rgb = ([r, g, b]: readonly [number, number, number]): Rgb => [r, g, b];
    const predicted = new Map(
        finalStack.targetMappings.map(({ targetColor, predictedColor }) => [
            targetColor.hex.toLowerCase(),
            predictedColor,
        ])
    );
    return (hex) => {
        const { r, g, b } = hexToRgb(hex);
        // A color without any regional weight is no target, but it still prints.
        const color =
            predicted.get(hex) ??
            paletteEntryFor(finalStack, rgbToLab({ r, g, b }))?.predictedColor;
        return color && deltaE2000([r, g, b], rgb(color.rgb));
    };
}

/** The shared stack's error in the marked area and in the rest. */
const stackAreaError = (result: AutoPaintResult, colors: ImportantAreaTargets['colors']) =>
    importantAreaError(colors, stackColorError(result));

/** Marks must bring the marked area at least this much closer to be worth another plan. */
export const IMPORTANT_AREA_MIN_GAIN = 0.01;

export interface AutoPaintPlanRun {
    result: AutoPaintResult;
    /** With an important area, the plan made without the marks; reusable as `plainResult`. */
    plainResult?: AutoPaintResult;
}

/**
 * Plan the filament stack with an appearance model already fitted to this request.
 *
 * With an important area, Enhanced color matching plans twice, without and with the marks, and
 * keeps the unmarked plan unless the marked one brings the area closer. Without Enhanced color
 * matching the stack goes by brightness, so the marks can only change what is routed on top of it.
 */
export function generateAutoPaintLayers(
    request: AutoPaintRunRequest,
    appearanceModel: ReturnType<typeof fitAppearanceRankModel>
): AutoPaintPlanRun {
    const { importantArea, imageSwatches } = request;
    if (!importantArea) return { result: planLayers(request, appearanceModel, imageSwatches) };
    const { colors, plainSwatches, strength } = importantArea;
    if (!request.enhancedColorMatch) {
        const plain = request.plainResult ?? planLayers(request, appearanceModel, plainSwatches);
        return { plainResult: plain, result: plain };
    }

    // Both searches report into one progress bar.
    const { onProgress } = request.optimizerOptions ?? {};
    const spanned = (start: number, end: number) => ({
        ...request.optimizerOptions,
        ...(onProgress && {
            onProgress: (iteration: number, total: number, bestScore: number) =>
                onProgress(
                    start + (end - start) * (total > 0 ? Math.min(1, iteration / total) : 0),
                    1,
                    bestScore
                ),
        }),
    });
    // Preserve separation can fail for one set of weights and not for the other.
    const attempt = (run: () => AutoPaintResult): AutoPaintResult | MessageError => {
        try {
            return run();
        } catch (error) {
            if (error instanceof MessageError) return error;
            throw error;
        }
    };
    const half = request.plainResult ? 0 : 0.5;
    const plain =
        request.plainResult ??
        attempt(() => planLayers(request, appearanceModel, plainSwatches, spanned(0, half)));
    const marked = attempt(() =>
        planLayers(request, appearanceModel, imageSwatches, spanned(half, 1), strength)
    );
    if (plain instanceof MessageError) {
        if (marked instanceof MessageError) throw plain;
        return { result: { ...marked, importantArea: { after: stackAreaError(marked, colors) } } };
    }
    const before = stackAreaError(plain, colors);
    const after = marked instanceof MessageError ? before : stackAreaError(marked, colors);
    const better =
        !(marked instanceof MessageError) &&
        (before.marked === null ||
            (after.marked !== null && after.marked < before.marked - IMPORTANT_AREA_MIN_GAIN));
    return {
        plainResult: plain,
        result: better
            ? { ...marked, importantArea: { before, after } }
            : { ...plain, importantArea: { before, after: before } },
    };
}

/**
 * Fit the profile's appearance evidence, then plan the filament stack. The app's worker runs
 * the same two steps separately, to time each one.
 */
export function runAutoPaint(
    request: AutoPaintRunRequest
): AutoPaintPlanRun & { appearanceModel: ReturnType<typeof fitAppearanceRankModel> } {
    const appearanceModel = fitAutoPaintAppearanceModel(request);
    return { ...generateAutoPaintLayers(request, appearanceModel), appearanceModel };
}
