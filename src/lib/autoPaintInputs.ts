/**
 * The inputs Auto-paint reads, derived the same way in the app's hooks and worker and in the
 * command-line tool: printable target colors, their region weights, and the optimizer call.
 */
import type { AutoPaintRepeatLimit, Filament, Swatch } from '../types/index.ts';
import {
    DEFAULT_TRANSITION_OPACITY,
    generateAutoLayers,
    type AutoPaintImageSwatch,
    type AutoPaintResult,
} from './autoPaint.ts';
import { fitAppearanceRankModel } from './appearanceModel.ts';
import { fingerprintAppearanceFilaments, type AppearanceProfileV1 } from './appearanceProfile.ts';
import type { OptimizerOptions } from './optimizer.ts';
import type { PrintableFeatureSimulation } from './printableFeatures.ts';
import type { ShadingBorders } from './shadingBorders.ts';
import { printableFirstLayerHeight } from './colorSliceHeight.ts';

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

export interface AutoPaintRunRequest {
    filaments: Filament[];
    imageSwatches: AutoPaintImageSwatch[];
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

/** Plan the filament stack with an appearance model already fitted to this request. */
export function generateAutoPaintLayers(
    request: AutoPaintRunRequest,
    appearanceModel: ReturnType<typeof fitAppearanceRankModel>
): AutoPaintResult {
    return generateAutoLayers(
        request.filaments,
        request.imageSwatches,
        request.layerHeight,
        request.firstLayerHeight,
        request.maxHeight,
        request.enhancedColorMatch,
        (request.maxRepeatedSwaps ?? 0) > 0,
        request.optimizerOptions,
        appearanceModel,
        request.baseFilamentId,
        request.shadingBorders
    );
}

/**
 * Fit the profile's appearance evidence, then plan the filament stack. The app's worker runs
 * the same two steps separately, to time each one.
 */
export function runAutoPaint(request: AutoPaintRunRequest): {
    result: AutoPaintResult;
    appearanceModel: ReturnType<typeof fitAppearanceRankModel>;
} {
    const appearanceModel = fitAutoPaintAppearanceModel(request);
    return { result: generateAutoPaintLayers(request, appearanceModel), appearanceModel };
}
