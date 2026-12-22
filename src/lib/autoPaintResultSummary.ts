/**
 * Presentation summary of an Auto-paint result for the Results pane (#122).
 *
 * Everything here is derived from data the optimizer already produced: the
 * frozen final stack's target mappings (target and predicted Lab, usage weight,
 * prediction method) and the overall confidence. It never changes the result.
 */

import type { AutoPaintResult } from './autoPaint';
import type { AppearancePredictionMethod } from '../types/appearance';
import { getConfidenceLabel } from './calibration.ts';
import { deltaE2000Lab } from './colorDifference.ts';

export type ResultQualityLabel = ReturnType<typeof getConfidenceLabel>;
export type ResultCertaintyBand = 'high' | 'medium' | 'low';

/** One image color as Auto-paint expects to print it. */
export interface ResultColorSummary {
    id: string;
    targetHex: string;
    predictedHex: string;
    /** Share of the image by pixel area, 0–1. */
    share: number;
    /** CIEDE2000 between the target and the predicted print color. */
    deltaE: number;
    /** Where the prediction comes from; null for snapshots made before prediction confidence. */
    method: AppearancePredictionMethod | null;
    /** Prediction confidence, 0–1; null when unknown. */
    predictionConfidence: number | null;
}

/** Area-weighted color error across the image. */
export interface ResultErrorStats {
    average: number;
    median: number;
    /** Only 5% of the image (by area) is worse than this. */
    p95: number;
    worst: ResultColorSummary | null;
}

export type ResultNextStep =
    /** Measure the largest unmeasured colors with a Palette Proof. */
    | { kind: 'measure-colors'; colors: ResultColorSummary[]; share: number }
    /** The appearance fit is waiting for a held-out validation proof. */
    | { kind: 'complete-validation' }
    /** The filament set cannot reach some image colors. */
    | { kind: 'add-filament' }
    | { kind: 'none' };

export interface AutoPaintResultSummary {
    /** Overall result confidence, 0–1. */
    quality: number;
    qualityLabel: ResultQualityLabel;
    /** Area-weighted average prediction confidence, 0–1; null when no mapping carries one. */
    certainty: number | null;
    /** Lowest prediction confidence of any color; null when unknown. */
    lowestCertainty: number | null;
    certaintyBand: ResultCertaintyBand | null;
    /** Number of colors per prediction method. */
    methodCounts: Record<AppearancePredictionMethod, number>;
    /** Colors sorted by image share, largest first. */
    colors: ResultColorSummary[];
    /**
     * Image colors the result has no prediction for, such as colors Region priority gave
     * no weight. Only known when pixel counts are given; shares use all printable pixels.
     */
    unmappedColors: Array<{ hex: string; share: number }>;
    error: ResultErrorStats;
    nextStep: ResultNextStep;
}

/** Certainty at or above this is "high". */
export const HIGH_CERTAINTY = 0.7;
/** Certainty at or above this (and below high) is "medium". */
export const MEDIUM_CERTAINTY = 0.4;
/** Filament coverage below this suggests adding a filament. */
export const LOW_COVERAGE = 0.6;
/** Most colors a measure-colors next step names. */
export const MAX_NEXT_STEP_COLORS = 3;

export function certaintyBand(certainty: number): ResultCertaintyBand {
    if (certainty >= HIGH_CERTAINTY) return 'high';
    if (certainty >= MEDIUM_CERTAINTY) return 'medium';
    return 'low';
}

/**
 * Weighted percentile: the smallest value whose cumulative weight share reaches
 * `p` (0–1). Entries with non-positive weight are ignored. Returns 0 when empty.
 */
export function weightedPercentile(
    entries: ReadonlyArray<{ value: number; weight: number }>,
    p: number
): number {
    const usable = entries.filter((entry) => entry.weight > 0 && Number.isFinite(entry.value));
    if (usable.length === 0) return 0;
    const sorted = [...usable].sort((a, b) => a.value - b.value);
    const total = sorted.reduce((sum, entry) => sum + entry.weight, 0);
    const target = Math.min(1, Math.max(0, p)) * total;
    let cumulative = 0;
    for (const entry of sorted) {
        cumulative += entry.weight;
        // Tolerate float rounding so p = 1 always reaches the last entry.
        if (cumulative >= target - 1e-9) return entry.value;
    }
    return sorted[sorted.length - 1].value;
}

const toLab = ([L, a, b]: readonly [number, number, number]) => ({ L, a, b });

export interface SummarizeOptions {
    /**
     * Pixel count per image color (`#rrggbb`). Shares and error statistics use these areas.
     * Region priority replaces the stored usage weights with center or edge weights, so
     * without counts the shares follow those weights instead of image area.
     */
    pixelCounts?: ReadonlyMap<string, number>;
}

const hexKey = (hex: string) => hex.slice(0, 7).toLowerCase();

/** Pixels per image color, for `SummarizeOptions.pixelCounts`. */
export function swatchPixelCounts(
    swatches: ReadonlyArray<{ hex: string; count?: number }>
): Map<string, number> {
    const counts = new Map<string, number>();
    for (const swatch of swatches) {
        const key = hexKey(swatch.hex);
        counts.set(key, (counts.get(key) ?? 0) + (swatch.count ?? 0));
    }
    return counts;
}

export function summarizeAutoPaintResult(
    result: Pick<AutoPaintResult, 'confidence' | 'confidenceFactors' | 'finalStack'>,
    { pixelCounts }: SummarizeOptions = {}
): AutoPaintResultSummary {
    const { finalStack } = result;
    const mappings = finalStack.targetMappings;
    const counts =
        pixelCounts &&
        mappings.length > 0 &&
        mappings.every((mapping) => pixelCounts.has(hexKey(mapping.targetColor.hex)))
            ? pixelCounts
            : null;
    const areaOf = (mapping: (typeof mappings)[number]) =>
        Math.max(
            0,
            counts ? (counts.get(hexKey(mapping.targetColor.hex)) ?? 0) : mapping.usageWeight
        );
    const mappedKeys = new Set(mappings.map((mapping) => hexKey(mapping.targetColor.hex)));
    const unmappedCounts = counts
        ? [...counts].filter(([hex, count]) => count > 0 && !mappedKeys.has(hexKey(hex)))
        : [];
    // With pixel counts, shares are of all printable pixels, including colors without a
    // prediction, so a dropped color never inflates the others.
    const totalWeight =
        mappings.reduce((sum, mapping) => sum + areaOf(mapping), 0) +
        unmappedCounts.reduce((sum, [, count]) => sum + count, 0);
    const unmappedColors =
        totalWeight > 0
            ? unmappedCounts
                  .map(([hex, count]) => ({ hex, share: count / totalWeight }))
                  .sort((a, b) => b.share - a.share || a.hex.localeCompare(b.hex))
            : [];

    const colors: ResultColorSummary[] = mappings
        .map((mapping) => ({
            id: mapping.id,
            targetHex: mapping.targetColor.hex,
            predictedHex: mapping.predictedColor.hex,
            share: totalWeight > 0 ? areaOf(mapping) / totalWeight : 1 / mappings.length,
            deltaE: deltaE2000Lab(toLab(mapping.targetLab), toLab(mapping.predictedLab)),
            method: mapping.predictionConfidence?.method ?? null,
            predictionConfidence: mapping.predictionConfidence?.confidence ?? null,
        }))
        .sort((a, b) => b.share - a.share || a.id.localeCompare(b.id));

    const weighted = colors.map((color) => ({ value: color.deltaE, weight: color.share }));
    const shareTotal = colors.reduce((sum, color) => sum + color.share, 0);
    const worst = colors.reduce<ResultColorSummary | null>(
        (current, color) => (current === null || color.deltaE > current.deltaE ? color : current),
        null
    );
    const error: ResultErrorStats = {
        average:
            shareTotal > 0
                ? colors.reduce((sum, color) => sum + color.deltaE * color.share, 0) / shareTotal
                : 0,
        median: weightedPercentile(weighted, 0.5),
        p95: weightedPercentile(weighted, 0.95),
        worst,
    };

    const methodCounts: Record<AppearancePredictionMethod, number> = {
        exact: 0,
        interpolated: 0,
        fitted: 0,
        simulated: 0,
    };
    let certaintyWeight = 0;
    let certaintySum = 0;
    let lowestCertainty: number | null = null;
    for (const color of colors) {
        if (color.method) methodCounts[color.method] += 1;
        if (color.predictionConfidence === null) continue;
        certaintyWeight += color.share;
        certaintySum += color.predictionConfidence * color.share;
        lowestCertainty =
            lowestCertainty === null
                ? color.predictionConfidence
                : Math.min(lowestCertainty, color.predictionConfidence);
    }
    const certainty = certaintyWeight > 0 ? certaintySum / certaintyWeight : null;

    return {
        quality: result.confidence,
        qualityLabel: getConfidenceLabel(result.confidence),
        certainty,
        lowestCertainty,
        certaintyBand: certainty === null ? null : certaintyBand(certainty),
        methodCounts,
        colors,
        unmappedColors,
        error,
        nextStep: chooseNextStep(result, colors),
    };
}

function chooseNextStep(
    result: Pick<AutoPaintResult, 'confidenceFactors' | 'finalStack'>,
    colors: readonly ResultColorSummary[]
): ResultNextStep {
    const simulated = colors.filter((color) => color.method === 'simulated' && color.share > 0);
    if (simulated.length > 0) {
        const picked = simulated.slice(0, MAX_NEXT_STEP_COLORS);
        return {
            kind: 'measure-colors',
            colors: picked,
            share: picked.reduce((sum, color) => sum + color.share, 0),
        };
    }
    if (result.finalStack.appearanceModel.gateReason === 'insufficient-heldout') {
        return { kind: 'complete-validation' };
    }
    if (result.confidenceFactors.filamentCoverage < LOW_COVERAGE) {
        return { kind: 'add-filament' };
    }
    return { kind: 'none' };
}

/**
 * How the build turns the listed matches into a print:
 * - 'routed': Multi-head and Per-region stacks route their own recipes (and ignore
 *   Enhanced color matching), so the listed colors are estimates.
 * - 'brightness': a standard build with Enhanced color matching off sets heights by
 *   brightness, so the listed colors are only the closest printable matches.
 * - 'match': the build prints the listed matches.
 */
export type ResultPredictionBasis = 'match' | 'brightness' | 'routed';

export function resultPredictionBasis({
    enhancedColorMatch,
    multiHeadActive,
    regionStacks,
}: {
    enhancedColorMatch: boolean;
    multiHeadActive: boolean;
    regionStacks: boolean;
}): ResultPredictionBasis {
    if (multiHeadActive || regionStacks) return 'routed';
    return enhancedColorMatch ? 'match' : 'brightness';
}
