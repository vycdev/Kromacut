/**
 * Auto-paint printable color-stack planner.
 *
 * The Beer-Lambert optical model and sequence scoring live in `autoPaintModel.ts`
 * (re-exported here); this module runs the optimizer over them, then turns the
 * selected filament stack into layer zones, preview colors and the final snapshot.
 *
 * It keeps the optimizer and preview on the same model: optional calibrated
 * per-channel TDs and printable layer sampling are shared by both paths.
 */

import type { Filament } from '../types';
import type {
    AppearanceAnchorLayer,
    AppearanceRankModelV1,
    CanonicalSrgbColor,
    FinalPrintableStackSnapshot,
    FinalStackLayerSnapshot,
    FinalStackPaletteEntrySnapshot,
    FinalStackSwapSnapshot,
    FinalStackTargetMappingSnapshot,
    FinalStackZoneSnapshot,
    TargetSampleContext,
} from '../types/appearance';
import {
    appearanceLabToRgb,
    createIdentityAppearanceRankModel,
    resolveAppearanceRankModel,
} from './appearanceModel.ts';
import { printableFirstLayerHeight } from './colorSliceHeight.ts';
import { srgbLuma } from './colorSpace.ts';
import {
    countExtraFilamentOccurrences,
    optimizeFilamentOrder,
    resolveMaxExtraRepeats,
    withProgressSpan,
    type OptimizerOptions,
    type OptimizerResult,
    type ScoringContext,
} from './optimizer.ts';
import { activeFrontlitCalibration, computeProfileConfidence } from './calibration.ts';
import { resolveEffectiveFilamentOptics } from './effectiveOptics.ts';
import { fingerprintJson } from './fingerprint.ts';
import type {
    AutoPaintLayer,
    AutoPaintResult,
    ColorSeparationReport,
    RGB,
    TransitionZone,
} from '../types/index.ts';
import {
    type Lab,
    type WeightedLab,
    type PrintableAutoPaintStack,
    hexToRgb,
    rgbToHex,
    rgbToLab,
    deltaELab,
    optimizerColorDistance,
    realizedColorError,
    normalizeTransitionOpacity,
    calculateIdealHeight,
    compressZones,
    PRINTABLE_HEIGHT_EPSILON,
    roundPrintableHeight,
    ceilAutoPaintHeightToPrintableStack,
    floorAutoPaintHeightToPrintableStack,
    buildPrintableAutoPaintStack,
    buildAchievableColorPalette,
    type AchievableColor,
    type SequenceScoringWorkspace,
    normalizeSeparationMaxDeltaE,
    EXACT_ANCHOR_TARGET_DE,
    PREDICTION_UNCERTAINTY_PENALTY,
    mapTargetsWithSeparation,
    mapTargetsToPrintablePalette,
    weightedErrorPercentileFromOrdered,
    evaluateSequenceAgainstImage,
    type MappedTarget,
} from './autoPaintModel.ts';
import {
    createShadingMatcher,
    refineOrderForShading,
    type ShadingMatcher,
    type ShadingTarget,
} from './keepShading.ts';
import type { ShadingBorders } from './shadingBorders.ts';
import { MessageError } from './messageError.ts';
import { messageCode } from './messageCode.ts';

// The optical model and sequence scoring live in a leaf module the optimizer can import.
export {
    type Lab,
    type WeightedLab,
    hexToRgb,
    rgbToHex,
    rgbToLab,
    deltaE,
    deltaELab,
    blendColors,
    deltaE2000Lab,
    getOpacity,
    DEFAULT_TRANSITION_OPACITY,
    calculateTransitionThickness,
    calculateIdealHeight,
    compressZones,
    ceilAutoPaintHeightToPrintableStack,
    floorAutoPaintHeightToPrintableStack,
    type AchievableColor,
    type AppearancePredictionCache,
    buildAchievableColorPalette,
    type MappedTarget,
    type ColorSeparationMapping,
    type SequenceScoringWorkspace,
    createSequenceScoringWorkspace,
    MIN_SEPARATION_MAX_DELTA_E,
    MAX_SEPARATION_MAX_DELTA_E,
    SEPARATION_MAX_DELTA_E,
    normalizeSeparationMaxDeltaE,
    EXACT_ANCHOR_TARGET_DE,
    PREDICTION_UNCERTAINTY_PENALTY,
    mapTargetsWithSeparation,
    HYBRID_RERANK_MAX_CANDIDATES,
    collectHybridPrintableCandidateIndices,
    selectHybridPrintableCandidateIndex,
    mapTargetsToPrintablePalette,
    type SequenceScoreEvaluation,
    evaluateSequenceAgainstImage,
} from './autoPaintModel.ts';

/** Defined in src/types so the shared types module never imports from lib. */
export type { AutoPaintLayer, AutoPaintResult, ColorSeparationReport, RGB, TransitionZone };

export { LAYER_ACTIVATION_EPSILON } from './layerActivation.ts';

export interface AutoPaintImageSwatch {
    hex: string;
    count?: number;
    sampleContext?: TargetSampleContext;
}

/**
 * Calculate perceived luminance (brightness) from RGB values.
 * Uses the standard sRGB luminance coefficients.
 *
 * @param color - RGB color (0-255 range)
 * @returns Luminance value (0-255 range)
 */
export function getLuminance(color: RGB): number {
    return srgbLuma(color.r, color.g, color.b);
}

/**
 * Keep the already-simulated prefix through the highest mapped printable
 * surface. Trimming after simulation preserves every lower optical prediction
 * while preventing unused suffix layers and swaps from leaking into preview,
 * export, or print instructions.
 */
function trimPrintableAutoPaintStack(
    stack: PrintableAutoPaintStack,
    maximumUsedHeight: number | undefined
): PrintableAutoPaintStack {
    if (maximumUsedHeight !== undefined) {
        maximumUsedHeight = Math.max(maximumUsedHeight, stack.zones[0]?.minimumThickness ?? 0);
    }
    if (
        maximumUsedHeight === undefined ||
        !Number.isFinite(maximumUsedHeight) ||
        maximumUsedHeight >= stack.totalHeight - PRINTABLE_HEIGHT_EPSILON
    ) {
        return stack;
    }

    const layers = stack.layers.filter(
        (layer) => layer.endHeight <= maximumUsedHeight + PRINTABLE_HEIGHT_EPSILON
    );
    const lastLayer = layers.at(-1);
    if (!lastLayer) return stack;

    const totalHeight = lastLayer.endHeight;
    const lastZoneIndex = lastLayer.zoneIndex;
    const zones = stack.zones.slice(0, lastZoneIndex + 1).map((zone, index) =>
        index === lastZoneIndex
            ? {
                  ...zone,
                  endHeight: totalHeight,
                  actualThickness: roundPrintableHeight(totalHeight - zone.startHeight),
                  ...(zone.transitionOptics && zone.transitionOptics.maxFittedThickness > 0
                      ? {
                            opticsSource:
                                totalHeight - zone.startHeight >
                                zone.transitionOptics.maxFittedThickness + PRINTABLE_HEIGHT_EPSILON
                                    ? ('matrix-continuation' as const)
                                    : ('matrix-supported' as const),
                        }
                      : {}),
              }
            : zone
    );

    return {
        layers,
        zones,
        totalHeight,
        truncated: stack.truncated,
    };
}

function canonicalSrgbColor(rgb: RGB): CanonicalSrgbColor {
    const channels = [rgb.r, rgb.g, rgb.b].map((channel) =>
        Math.round(Math.max(0, Math.min(255, channel)))
    ) as [number, number, number];

    return {
        space: 'srgb',
        encoding: 'uint8',
        whitePoint: 'D65',
        rgb: channels,
        hex: rgbToHex({ r: channels[0], g: channels[1], b: channels[2] }),
    };
}

function labTuple(lab: Lab): [number, number, number] {
    return [lab.L, lab.a, lab.b];
}

function freezeSnapshotValue<T>(value: T): T {
    if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;

    for (const child of Object.values(value)) {
        freezeSnapshotValue(child);
    }

    return Object.freeze(value);
}

export function freezeFinalPrintableStackSnapshot(
    snapshot: FinalPrintableStackSnapshot
): FinalPrintableStackSnapshot {
    return freezeSnapshotValue(snapshot);
}

function achievableColors(palette: FinalPrintableStackSnapshot['palette']): AchievableColor[] {
    const lab = ([L, a, b]: readonly [number, number, number]) => ({ L, a, b });
    return palette.map((entry) => {
        const [r, g, b] = entry.predictedColor.rgb;
        return {
            surfaceEligible: entry.surfaceEligible,
            height: entry.height,
            lab: lab(entry.predictedLab),
            rgb: { r, g, b },
            exactAnchorId: entry.exactAnchorId,
            exactAnchorTargetLab: entry.exactAnchorTargetLab && lab(entry.exactAnchorTargetLab),
            predictionConfidence: entry.predictionConfidence,
        };
    });
}

/** The palette entry that a color outside the stack's own targets prints. */
export function paletteEntryFor(stack: FinalPrintableStackSnapshot, lab: Lab) {
    const [mapped] = mapTargetsToPrintablePalette(achievableColors(stack.palette), [
        { ...lab, weight: 1 },
    ]);
    return mapped && stack.palette[mapped.paletteIndex];
}

function buildFinalPrintableStackSnapshot(
    stack: PrintableAutoPaintStack,
    imageSwatches: AutoPaintImageSwatch[],
    settings: {
        layerHeight: number;
        firstLayerHeight: number;
        requestedMaxHeight?: number;
        printableMaxHeight: number;
        transitionOpacity?: number;
        compressionRatio: number;
        preserveSeparation?: boolean;
        separationMaxDeltaE?: number;
        failOnSeparationError?: boolean;
        appearanceModel?: AppearanceRankModelV1;
        baseFilamentId?: string;
        baseZoneAdded?: boolean;
        /** The colors Keep shading chose, instead of each one's closest printable color. */
        shadedTargets?: MappedTarget[];
    }
): FinalPrintableStackSnapshot {
    const appearanceModel = settings.appearanceModel ?? createIdentityAppearanceRankModel();
    const comparedStackKeys = new Set(appearanceModel.comparedStackKeys);
    const zoneSnapshots: FinalStackZoneSnapshot[] = stack.zones.map((zone, index) => ({
        id: `zone-${index + 1}`,
        index,
        filamentId: zone.filamentId,
        filamentColor: rgbToHex(hexToRgb(zone.filamentColor)),
        filamentHd: zone.filamentTd,
        filamentHdChannels: zone.filamentTdChannels
            ? [zone.filamentTdChannels[0], zone.filamentTdChannels[1], zone.filamentTdChannels[2]]
            : undefined,
        ...(zone.effectiveColor
            ? {
                  effectiveOpaqueColor: [
                      zone.effectiveColor.r,
                      zone.effectiveColor.g,
                      zone.effectiveColor.b,
                  ] as const,
              }
            : {}),
        ...(zone.effectiveTdChannels
            ? {
                  effectiveHdChannels: [
                      zone.effectiveTdChannels[0],
                      zone.effectiveTdChannels[1],
                      zone.effectiveTdChannels[2],
                  ] as const,
              }
            : {}),
        ...(zone.transmissionExponent !== undefined
            ? { transmissionExponent: zone.transmissionExponent }
            : {}),
        ...(zone.substrateFilamentId ? { substrateFilamentId: zone.substrateFilamentId } : {}),
        ...(zone.substrateHdMultiplier !== undefined
            ? { substrateHdMultiplier: zone.substrateHdMultiplier }
            : {}),
        ...(zone.transitionOptics
            ? {
                  maxFittedThickness: zone.transitionOptics.maxFittedThickness,
                  fallbackColor: zone.transitionOptics.fallbackColor,
                  fallbackHdChannels: zone.transitionOptics.fallbackHdChannels,
              }
            : {}),
        ...(zone.minimumThickness !== undefined ? { minimumThickness: zone.minimumThickness } : {}),
        startHeight: zone.startHeight,
        endHeight: zone.endHeight,
        idealThickness: zone.idealThickness,
        actualThickness: zone.actualThickness,
    }));
    const modelVersion = appearanceModel.effectiveOptics?.applied
        ? ('rgb-effective-optics-v2' as const)
        : ('rgb-beer-lambert-v1' as const);
    const modelFingerprint = fingerprintJson('appearance-model-v1', {
        modelVersion,
        predictionPolicy: 'supported-prefix-continuation-v1',
        zones: zoneSnapshots.map((zone) => ({
            filamentId: zone.filamentId,
            filamentColor: zone.filamentColor,
            filamentHd: zone.filamentHd,
            filamentHdChannels: zone.filamentHdChannels ?? null,
            effectiveOpaqueColor: zone.effectiveOpaqueColor ?? null,
            effectiveHdChannels: zone.effectiveHdChannels ?? null,
            transmissionExponent: zone.transmissionExponent ?? null,
            substrateFilamentId: zone.substrateFilamentId ?? null,
            substrateHdMultiplier: zone.substrateHdMultiplier ?? null,
            maxFittedThickness: zone.maxFittedThickness ?? null,
            fallbackColor: zone.fallbackColor ?? null,
            fallbackHdChannels: zone.fallbackHdChannels ?? null,
            minimumThickness: zone.minimumThickness ?? null,
        })),
        transitionOpacity: normalizeTransitionOpacity(settings.transitionOpacity),
    });

    const prefixTokens: Array<{
        filamentId: string;
        filamentColor: string;
        thickness: number;
    }> = [];
    const appearancePrefix: AppearanceAnchorLayer[] = [];
    const layerSnapshots: FinalStackLayerSnapshot[] = stack.layers.map((layer, index) => {
        const filamentColor = rgbToHex(hexToRgb(layer.filamentColor));
        const physicalLayer = {
            filamentId: layer.filamentId,
            filamentColor,
            thickness: layer.thickness,
        };
        prefixTokens.push(physicalLayer);
        appearancePrefix.push(physicalLayer);
        const canonicalStackKey = fingerprintJson('stack-v1', prefixTokens);
        const basePredictedLab = rgbToLab(layer.virtualColor);
        const prediction = resolveAppearanceRankModel(
            basePredictedLab,
            appearanceModel,
            appearancePrefix
        );
        const predictedRgb =
            appearanceModel.applied ||
            prediction.exactAnchor ||
            prediction.empiricalMatch ||
            prediction.localMatch
                ? appearanceLabToRgb(prediction.lab)
                : [layer.virtualColor.r, layer.virtualColor.g, layer.virtualColor.b];
        const appearanceStatus = prediction.exactAnchor
            ? ('anchored' as const)
            : prediction.localMatch && prediction.localMatch.correctionStrength > 0
              ? ('locally-fitted' as const)
              : prediction.empiricalMatch
                ? ('interpolated' as const)
                : comparedStackKeys.has(canonicalStackKey)
                  ? ('compared' as const)
                  : appearanceModel.applied
                    ? ('fitted' as const)
                    : ('estimated' as const);

        return {
            id: `layer-${index + 1}`,
            index,
            filamentId: layer.filamentId,
            filamentColor,
            startHeight: layer.startHeight,
            endHeight: layer.endHeight,
            thickness: layer.thickness,
            zoneIndex: layer.zoneIndex,
            surfaceEligible: layer.surfaceEligible,
            canonicalStackKey,
            basePredictedColor: canonicalSrgbColor(layer.virtualColor),
            basePredictedLab: labTuple(basePredictedLab),
            predictedColor: canonicalSrgbColor({
                r: predictedRgb[0],
                g: predictedRgb[1],
                b: predictedRgb[2],
            }),
            predictedLab: labTuple(prediction.lab),
            appearanceStatus,
            predictionConfidence: prediction.predictionConfidence,
            ...(prediction.exactAnchor
                ? {
                      exactAnchorId: prediction.exactAnchor.id,
                      exactAnchorTargetLab: prediction.exactAnchor.targetLab,
                  }
                : {}),
            ...(prediction.empiricalMatch
                ? {
                      empiricalLutId: prediction.empiricalMatch.lutId,
                      empiricalSampleIds: prediction.empiricalMatch.sampleIds,
                  }
                : {}),
            ...(prediction.localMatch
                ? {
                      localEvidenceIds: prediction.localMatch.evidenceIds,
                      localCorrectionStrength: prediction.localMatch.correctionStrength,
                      localUncertainty: prediction.localMatch.uncertainty,
                  }
                : {}),
        };
    });
    const palette: FinalStackPaletteEntrySnapshot[] = layerSnapshots.map((layer) => ({
        id: `prefix-${layer.index + 1}`,
        index: layer.index,
        layerId: layer.id,
        surfaceEligible: layer.surfaceEligible,
        height: layer.endHeight,
        canonicalStackKey: layer.canonicalStackKey,
        basePredictedColor: layer.basePredictedColor,
        basePredictedLab: layer.basePredictedLab,
        predictedColor: layer.predictedColor,
        predictedLab: layer.predictedLab,
        appearanceStatus: layer.appearanceStatus,
        predictionConfidence: layer.predictionConfidence,
        ...(layer.exactAnchorId
            ? {
                  exactAnchorId: layer.exactAnchorId,
                  exactAnchorTargetLab: layer.exactAnchorTargetLab,
              }
            : {}),
        ...(layer.empiricalLutId
            ? {
                  empiricalLutId: layer.empiricalLutId,
                  empiricalSampleIds: layer.empiricalSampleIds,
              }
            : {}),
        ...(layer.localEvidenceIds
            ? {
                  localEvidenceIds: layer.localEvidenceIds,
                  localCorrectionStrength: layer.localCorrectionStrength,
                  localUncertainty: layer.localUncertainty,
              }
            : {}),
    }));
    const swapSequence: FinalStackSwapSnapshot[] = zoneSnapshots.map((zone) => {
        const zoneLayers = layerSnapshots.filter((layer) => layer.zoneIndex === zone.index);
        const firstLayer = zoneLayers[0];
        const lastLayer = zoneLayers.at(-1);

        return {
            id: `swap-run-${zone.index + 1}`,
            index: zone.index,
            filamentId: zone.filamentId,
            filamentColor: zone.filamentColor,
            startLayerIndex: firstLayer?.index ?? 0,
            endLayerIndex: lastLayer?.index ?? 0,
            startHeight: firstLayer?.startHeight ?? zone.startHeight,
            endHeight: lastLayer?.endHeight ?? zone.endHeight,
        };
    });

    const totalTargetWeight = imageSwatches.reduce(
        (sum, swatch) => sum + Math.max(0, swatch.count ?? 1),
        0
    );
    const sourceTargets = imageSwatches
        .map((swatch, index) => ({
            index,
            color: canonicalSrgbColor(hexToRgb(swatch.hex)),
            lab: rgbToLab(hexToRgb(swatch.hex)),
            weight: Math.max(0, swatch.count ?? 1) / Math.max(1, totalTargetWeight),
            sampleContext: {
                geometryClass: swatch.sampleContext?.geometryClass ?? ('unknown' as const),
                interiorRadiusMm: swatch.sampleContext?.interiorRadiusMm,
                flatInteriorWeight: swatch.sampleContext?.flatInteriorWeight,
                edgeLimitedWeight: swatch.sampleContext?.edgeLimitedWeight,
            },
        }))
        .filter((target) => target.weight > 0);
    const mappedTargets =
        settings.shadedTargets ??
        (palette.length > 0
            ? mapTargetsToPrintablePalette(
                  achievableColors(palette),
                  sourceTargets.map((target) => ({ ...target.lab, weight: target.weight })),
                  {
                      preserveSeparation: settings.preserveSeparation,
                      separationMaxDeltaE: settings.separationMaxDeltaE,
                  }
              )
            : []);
    const targetMappings: FinalStackTargetMappingSnapshot[] = mappedTargets.map((mapped, index) => {
        const source = sourceTargets[index];
        const paletteEntry = palette[mapped.paletteIndex];

        return {
            id: `target-${source.index + 1}-${source.color.hex.slice(1)}`,
            index: source.index,
            targetColor: source.color,
            targetLab: labTuple(source.lab),
            usageWeight: source.weight,
            paletteIndex: mapped.paletteIndex,
            paletteEntryId: paletteEntry.id,
            canonicalStackKey: paletteEntry.canonicalStackKey,
            projectedHeight: mapped.projectedHeight,
            predictedColor: paletteEntry.predictedColor,
            predictedLab: paletteEntry.predictedLab,
            predictionConfidence: paletteEntry.predictionConfidence,
            ...(typeof mapped.preservedWithinThreshold === 'boolean'
                ? { preservedWithinThreshold: mapped.preservedWithinThreshold }
                : {}),
            sampleContext: { ...source.sampleContext },
        };
    });

    const snapshotWithoutFingerprint = {
        schemaVersion: 1 as const,
        modelFingerprint,
        modelVersion,
        appearanceModel,
        settings: {
            layerHeight: settings.layerHeight,
            firstLayerHeight: printableFirstLayerHeight(
                settings.layerHeight,
                settings.firstLayerHeight
            ),
            requestedMaxHeight: settings.requestedMaxHeight ?? null,
            printableMaxHeight: settings.printableMaxHeight,
            transitionOpacity: normalizeTransitionOpacity(settings.transitionOpacity),
            compressionRatio: settings.compressionRatio,
            ...(settings.preserveSeparation
                ? {
                      separationMaxDeltaE: normalizeSeparationMaxDeltaE(
                          settings.separationMaxDeltaE
                      ),
                      failOnSeparationError: settings.failOnSeparationError !== false,
                  }
                : {}),
            ...(settings.baseFilamentId && stack.layers[0]?.filamentId === settings.baseFilamentId
                ? {
                      baseFilamentId: settings.baseFilamentId,
                      ...(settings.baseZoneAdded ? { baseZoneAdded: true as const } : {}),
                  }
                : {}),
        },
        totalHeight: stack.totalHeight,
        truncated: stack.truncated,
        layers: layerSnapshots,
        zones: zoneSnapshots,
        swapSequence,
        palette,
        targetMappings,
    };
    const snapshot: FinalPrintableStackSnapshot = {
        ...snapshotWithoutFingerprint,
        fingerprint: fingerprintJson('final-stack-v1', snapshotWithoutFingerprint),
    };

    return freezeFinalPrintableStackSnapshot(snapshot);
}

// =============================================================================
// IMAGE COLOR ANALYSIS
// =============================================================================

/**
 * Cluster image swatches into a smaller set of weighted representative colors.
 *
 * Uses greedy agglomerative clustering in Lab space:
 * 1. Convert all swatches to Lab, sorted by frequency (descending)
 * 2. For each swatch, merge into the nearest existing cluster if
 *    DeltaE < threshold, otherwise create a new cluster
 * 3. Cluster centroid is the weighted average of its members
 * 4. Normalize weights so they sum to 1.0
 *
 * This reduces thousands of unique image colors to ~20-40 representative
 * targets, weighted by how much of the image each color region covers.
 * The result is both faster scoring and smarter optimization —
 * dominant image colors have higher weight and drive filament selection.
 *
 * @param swatches - Image colors with optional pixel counts
 * @param maxClusters - Maximum number of clusters to produce (default 32)
 * @param threshold - DeltaE merge threshold (default 5.0)
 * @returns Weighted Lab targets, normalized so weights sum to 1.0
 */
export function clusterImageColors(
    swatches: AutoPaintImageSwatch[],
    maxClusters: number = 32,
    threshold: number = 5.0
): WeightedLab[] {
    if (swatches.length === 0) return [];

    // Convert to Lab with counts
    const items = swatches.map((s) => ({
        lab: rgbToLab(hexToRgb(s.hex)),
        count: s.count ?? 1,
    }));

    // Sort by count descending — most common colors seed clusters first
    items.sort((a, b) => b.count - a.count);

    // Greedy clustering
    const clusters: Array<{
        L: number;
        a: number;
        b: number;
        totalCount: number;
    }> = [];

    for (const item of items) {
        // Find nearest existing cluster
        let bestIdx = -1;
        let bestDistance = Infinity;

        for (let ci = 0; ci < clusters.length; ci++) {
            const c = clusters[ci];
            const distance = optimizerColorDistance(item.lab, c);
            if (distance < bestDistance) {
                bestDistance = distance;
                bestIdx = ci;
            }
        }

        if (bestIdx >= 0 && bestDistance < threshold) {
            // Merge into existing cluster (weighted centroid update)
            const c = clusters[bestIdx];
            const total = c.totalCount + item.count;
            const w1 = c.totalCount / total;
            const w2 = item.count / total;
            c.L = c.L * w1 + item.lab.L * w2;
            c.a = c.a * w1 + item.lab.a * w2;
            c.b = c.b * w1 + item.lab.b * w2;
            c.totalCount = total;
        } else if (clusters.length < maxClusters) {
            // Create new cluster
            clusters.push({
                L: item.lab.L,
                a: item.lab.a,
                b: item.lab.b,
                totalCount: item.count,
            });
        } else {
            // At max clusters — force-merge into nearest
            if (bestIdx >= 0) {
                const c = clusters[bestIdx];
                const total = c.totalCount + item.count;
                const w1 = c.totalCount / total;
                const w2 = item.count / total;
                c.L = c.L * w1 + item.lab.L * w2;
                c.a = c.a * w1 + item.lab.a * w2;
                c.b = c.b * w1 + item.lab.b * w2;
                c.totalCount = total;
            }
        }
    }

    // Normalize weights to sum to 1.0
    const totalPixels = clusters.reduce((s, c) => s + c.totalCount, 0);
    if (totalPixels === 0) return [];

    return clusters.map((c) => ({
        L: c.L,
        a: c.a,
        b: c.b,
        weight: c.totalCount / totalPixels,
    }));
}

type DitherPaletteEntry = Pick<
    FinalStackPaletteEntrySnapshot,
    'height' | 'predictedLab' | 'surfaceEligible' | 'exactAnchorTargetLab' | 'predictionConfidence'
>;

/**
 * Recover a fractional target locally around the shared mapper's chosen layer.
 * Never re-project onto a remote part of the stack: that would discard hybrid
 * reranking and calibrated assignments. Only an improving mixture of this layer
 * and one physically adjacent, surface-eligible layer may be dithered.
 */
function projectDitherTargetHeight(
    target: Lab,
    paletteIndex: number,
    palette: readonly DitherPaletteEntry[],
    layerHeight: number,
    minimumHeight: number,
    maximumHeight: number
): number | undefined {
    const selected = palette[paletteIndex];
    if (!selected || selected.surfaceEligible === false || !(layerHeight > 0)) return undefined;
    const asLab = ([L, a, b]: readonly [number, number, number]): Lab => ({ L, a, b });
    if (
        selected.exactAnchorTargetLab &&
        optimizerColorDistance(target, asLab(selected.exactAnchorTargetLab)) <=
            EXACT_ANCHOR_TARGET_DE
    ) {
        return selected.height;
    }
    const selectedLab = asLab(selected.predictedLab);
    const confidence = (entry: DitherPaletteEntry) =>
        Math.max(0, Math.min(1, entry.predictionConfidence?.confidence ?? 1));
    const selectedConfidence = confidence(selected);
    let bestCost =
        realizedColorError(selectedLab, target) +
        (1 - selectedConfidence) * PREDICTION_UNCERTAINTY_PENALTY;
    let height = selected.height;
    for (const neighborIndex of [paletteIndex - 1, paletteIndex + 1]) {
        const neighbor = palette[neighborIndex];
        if (
            !neighbor ||
            neighbor.surfaceEligible === false ||
            neighbor.height < minimumHeight - 1e-6 ||
            neighbor.height > maximumHeight + 1e-6 ||
            Math.abs(Math.abs(neighbor.height - selected.height) - layerHeight) > 1e-6
        )
            continue;
        const neighborLab = asLab(neighbor.predictedLab);
        const dL = neighborLab.L - selectedLab.L;
        const da = neighborLab.a - selectedLab.a;
        const db = neighborLab.b - selectedLab.b;
        const lengthSquared = dL * dL + da * da + db * db;
        // Indistinguishable colors do not justify adding surface texture.
        if (lengthSquared < 0.25) continue;
        const t = Math.max(
            0,
            Math.min(
                1,
                ((target.L - selectedLab.L) * dL +
                    (target.a - selectedLab.a) * da +
                    (target.b - selectedLab.b) * db) /
                    lengthSquared
            )
        );
        if (t <= 1e-6 || t >= 1 - 1e-6) continue;
        const projectedLab = {
            L: selectedLab.L + t * dL,
            a: selectedLab.a + t * da,
            b: selectedLab.b + t * db,
        };
        const projectedConfidence =
            selectedConfidence + t * (confidence(neighbor) - selectedConfidence);
        const cost =
            realizedColorError(projectedLab, target) +
            (1 - projectedConfidence) * PREDICTION_UNCERTAINTY_PENALTY;
        if (cost < bestCost - 1e-9) {
            bestCost = cost;
            height = selected.height + t * (neighbor.height - selected.height);
        }
    }
    return height;
}

/**
 * Seed preview colors from the shared final-stack mappings. Dithering may recover
 * fractional targets between adjacent printable layers; ordinary matching keeps
 * the optimizer's exact discrete assignments. Older snapshots retain those too.
 */
export function createFinalStackTargetHeightCache(
    targetMappings: readonly {
        targetColor: { rgb: readonly [number, number, number] };
        projectedHeight: number;
        targetLab?: readonly [number, number, number];
        paletteIndex?: number;
    }[],
    minimumHeight: number,
    maximumHeight: number,
    dithering?: { palette: readonly DitherPaletteEntry[]; layerHeight: number }
): Map<number, number> {
    const cache = new Map<number, number>();
    for (const mapping of targetMappings) {
        const [r, g, b] = mapping.targetColor.rgb;
        const key = ((r & 0xff) << 16) | ((g & 0xff) << 8) | (b & 0xff);
        const target = mapping.targetLab;
        const height =
            dithering && target && mapping.paletteIndex !== undefined
                ? (projectDitherTargetHeight(
                      { L: target[0], a: target[1], b: target[2] },
                      mapping.paletteIndex,
                      dithering.palette,
                      dithering.layerHeight,
                      minimumHeight,
                      maximumHeight
                  ) ?? mapping.projectedHeight)
                : mapping.projectedHeight;
        cache.set(key, Math.max(minimumHeight, Math.min(maximumHeight, height)));
    }
    return cache;
}

/**
 * Weighted percentile over realized-error samples: the smallest sample value
 * whose cumulative weight reaches `quantile` of the total weight.
 */
export function weightedErrorPercentile(
    samples: Array<{ value: number; weight: number }>,
    quantile: number
): number {
    if (samples.length === 0) return 0;
    const totalWeight = samples.reduce((sum, sample) => sum + sample.weight, 0);
    if (totalWeight <= 0) return 0;

    const ordered = [...samples].sort((left, right) => left.value - right.value);
    return weightedErrorPercentileFromOrdered(ordered, quantile, totalWeight);
}

export function scoreSequenceAgainstImage(
    palette: AchievableColor[],
    imageTargets: WeightedLab[],
    options: {
        preserveSeparation?: boolean;
        separationMaxDeltaE?: number;
        exactAnchorTargets?: readonly Lab[];
        exactAnchorTargetSet?: ReadonlySet<WeightedLab>;
        workspace?: SequenceScoringWorkspace;
    } = {}
): number {
    return evaluateSequenceAgainstImage(palette, imageTargets, options).score;
}

/**
 * Find the best filament ordering for the image colors.
 *
 * Uses the variable-length optimizer for every enhanced-color run. It may
 * omit unhelpful filaments and, when enabled, repeat a filament to create
 * a useful extra color transition.
 *
 * @returns Optimal filament ordering (may be a subset of the input) and optimizer result
 */
function findBestFilamentOrder(
    filaments: Filament[],
    imageSwatches: AutoPaintImageSwatch[],
    layerHeight: number,
    firstLayerHeight: number,
    optimizerOptions?: Partial<OptimizerOptions>,
    maxHeight?: number,
    allowRepeatedSwaps: boolean = false,
    appearanceModel?: AppearanceRankModelV1,
    baseFilament?: Filament
): { sortedFilaments: Filament[]; result?: OptimizerResult } {
    if (filaments.length <= 1) {
        return { sortedFilaments: [...filaments] };
    }

    return findBestFilamentOrderWithOptimizer(
        filaments,
        imageSwatches,
        layerHeight,
        firstLayerHeight,
        optimizerOptions ?? {},
        maxHeight,
        allowRepeatedSwaps,
        appearanceModel,
        baseFilament
    );
}

/**
 * Advanced optimizer path using the shared variable-length sequence search.
 */
/**
 * Convert the already-processed 2D palette into weighted optimizer targets
 * without applying another palette-reduction pass.
 */
export function buildOptimizerImageTargets(imageSwatches: AutoPaintImageSwatch[]): WeightedLab[] {
    const totalWeight = imageSwatches.reduce(
        (total, swatch) => total + Math.max(0, swatch.count ?? 1),
        0
    );

    return imageSwatches
        .map((swatch) => ({
            ...rgbToLab(hexToRgb(swatch.hex)),
            weight: Math.max(0, swatch.count ?? 1) / Math.max(1, totalWeight),
        }))
        .filter((target) => target.weight > 0);
}

/** The image colors Keep shading maps: the same ones, in the same order, as the final stack's. */
function shadingTargets(imageSwatches: AutoPaintImageSwatch[]): ShadingTarget[] {
    const totalWeight = imageSwatches.reduce(
        (sum, swatch) => sum + Math.max(0, swatch.count ?? 1),
        0
    );
    return imageSwatches
        .map((swatch) => ({
            hex: swatch.hex,
            ...rgbToLab(hexToRgb(swatch.hex)),
            weight: Math.max(0, swatch.count ?? 1) / Math.max(1, totalWeight),
        }))
        .filter((target) => target.weight > 0);
}

/** Keep shading's color groups as swatches for the filament-order search. */
function shadingGroupSwatches({ groups }: ShadingMatcher): AutoPaintImageSwatch[] {
    return groups.map(({ L, a, b, weight }) => {
        const [red, green, blue] = appearanceLabToRgb({ L, a, b });
        return { hex: rgbToHex({ r: red, g: green, b: blue }), count: weight * 1e6 };
    });
}

/** Filaments from dark to light, by the color the appearance model expects them to print. */
function sortFilamentsByLuminance(
    filaments: readonly Filament[],
    appearanceModel: AppearanceRankModelV1
): Filament[] {
    const luminance = new Map(
        filaments.map((filament) => {
            const [r, g, b] = resolveEffectiveFilamentOptics(
                appearanceModel.effectiveOptics,
                filament
            ).color;
            return [filament, getLuminance({ r, g, b })];
        })
    );
    return [...filaments].sort((a, b) => luminance.get(a)! - luminance.get(b)!);
}

function findBestFilamentOrderWithOptimizer(
    filaments: Filament[],
    imageSwatches: AutoPaintImageSwatch[],
    layerHeight: number,
    firstLayerHeight: number,
    optimizerOptions: Partial<OptimizerOptions>,
    maxHeight?: number,
    allowRepeatedSwaps: boolean = false,
    appearanceModel?: AppearanceRankModelV1,
    baseFilament?: Filament
): { sortedFilaments: Filament[]; result: OptimizerResult } {
    const imageTargets = buildOptimizerImageTargets(imageSwatches);

    // Build scoring context
    const context: ScoringContext = {
        imageColors: imageTargets,
        layerHeight,
        firstLayerHeight,
        maxHeight,
        transitionOpacity: optimizerOptions.transitionOpacity,
        appearanceModel,
        ...(baseFilament ? { baseFilament } : {}),
    };

    // Run optimizer (tds are hiding distances; no scaling needed)
    const result = optimizeFilamentOrder(filaments, context, {
        ...optimizerOptions,
        allowRepeatedSwaps,
    });

    const sortedFilaments = result.order
        .map((sf) => filaments.find((f) => f.id === sf.id))
        .filter((f): f is Filament => f !== undefined);

    return { sortedFilaments, result };
}

// =============================================================================
// MAIN AUTO-PAINT ALGORITHM
// =============================================================================

/**
 * Generate auto-paint layers based on filaments, image data, and constraints.
 *
 * Algorithm:
 * 1. Sort filaments by luminance (dark to light)
 * 2. Calculate ideal transition zones using DeltaE simulation
 * 3. Apply compression if max height is exceeded
 * 4. Generate layer segments for the 3D model
 *
 * @param filaments - User's list of filaments with colors and TDs
 * @param imageSwatches - Distinct colors from the image (for luminance range)
 * @param layerHeight - Layer height in mm (e.g., 0.12)
 * @param firstLayerHeight - First layer height in mm (e.g., 0.20)
 * @param maxHeight - Optional maximum height constraint (undefined = auto)
 * @param enhancedColorMatch - If true, optimize filament ordering for best color reproduction
 * @param allowRepeatedSwaps - If true, allow filaments to appear multiple times in the stack
 * @param optimizerOptions - Advanced optimizer settings (algorithm and seeding)
 * @param baseFilamentId - Optional fixed base layer filament (#95). The stack is
 *   planned over it; an ID missing from `filaments` means no base.
 * @param shadingBorders - Where the image's colors touch, for Keep shading (#449): the order and
 *   the color matches then trade color for shading. Used only with enhancedColorMatch and
 *   without preserveSeparation.
 * @returns Generated layer segments with zone information
 */
export function generateAutoLayers(
    filaments: Filament[],
    imageSwatches: AutoPaintImageSwatch[],
    layerHeight: number,
    firstLayerHeight: number,
    maxHeight?: number,
    enhancedColorMatch?: boolean,
    allowRepeatedSwaps?: boolean,
    optimizerOptions?: Partial<OptimizerOptions>,
    appearanceModel: AppearanceRankModelV1 = createIdentityAppearanceRankModel(),
    baseFilamentId?: string | null,
    shadingBorders?: ShadingBorders
): AutoPaintResult {
    const baseFilament = baseFilamentId
        ? filaments.find((filament) => filament.id === baseFilamentId)
        : undefined;
    // --- STEP 1: VALIDATION ---
    if (filaments.length === 0 || imageSwatches.length === 0) {
        const finalStack = buildFinalPrintableStackSnapshot(
            { layers: [], zones: [], totalHeight: 0, truncated: false },
            imageSwatches,
            {
                layerHeight,
                firstLayerHeight,
                requestedMaxHeight: maxHeight,
                printableMaxHeight: 0,
                transitionOpacity: optimizerOptions?.transitionOpacity,
                compressionRatio: 1,
                preserveSeparation: optimizerOptions?.preserveSeparation,
                separationMaxDeltaE: optimizerOptions?.separationMaxDeltaE,
                failOnSeparationError: optimizerOptions?.failOnSeparationError,
                appearanceModel,
            }
        );
        return {
            layers: [],
            totalHeight: 0,
            idealHeight: 0,
            autoHeight: 0,
            compressionRatio: 1,
            filamentOrder: [],
            transitionZones: [],
            finalStack,
            confidence: 0,
            confidenceFactors: {
                calibrationQuality: 0,
                filamentCoverage: 0,
                compressionImpact: 1,
            },
        };
    }

    // --- STEP 2: DETERMINE FILAMENT ORDERING ---
    let sortedFilaments: Filament[];
    let optimizerResult: OptimizerResult | undefined;
    /** What Keep shading plans: its color matches, the height they reach, and that without a limit. */
    let shaded: { targets: MappedTarget[]; height?: number; autoHeight?: number } | undefined;
    let planMaxHeight = maxHeight;
    const shading =
        enhancedColorMatch && shadingBorders && !optimizerOptions?.preserveSeparation
            ? createShadingMatcher(shadingTargets(imageSwatches), shadingBorders, filaments.length)
            : undefined;
    // Enhanced: find the ordering that best covers the image's color palette. Keep shading
    // searches grouped colors, so photos with thousands of them stay quick.
    const findOrder = (limit: number | undefined, options = optimizerOptions) =>
        findBestFilamentOrder(
            filaments,
            shading ? shadingGroupSwatches(shading) : imageSwatches,
            layerHeight,
            firstLayerHeight,
            options,
            limit,
            allowRepeatedSwaps,
            appearanceModel,
            baseFilament
        );

    if (shading) {
        const darkToLight = sortFilamentsByLuminance(filaments, appearanceModel);
        const transitionThicknesses = new Map<string, number>();
        // Measured filaments print differently over each color, so what a height limit squeezes
        // out from under one must not count as lying there.
        const measured =
            !!appearanceModel?.effectiveOptics?.applied ||
            filaments.some((filament) => activeFrontlitCalibration(filament));
        const swapsToItself = (order: readonly Filament[]) =>
            order.some(({ id }, index) => id === order[index - 1]?.id);

        const planShading = (
            limit: number | undefined,
            options: Partial<OptimizerOptions> | undefined
        ) => {
            const found = findOrder(limit, options);
            const paletteOf = (order: readonly Filament[]) =>
                buildAchievableColorPalette(
                    [...order],
                    layerHeight,
                    firstLayerHeight,
                    limit,
                    options?.transitionOpacity,
                    transitionThicknesses,
                    appearanceModel,
                    undefined,
                    baseFilament
                );
            /** The filaments that get layers; a height limit can squeeze some out. */
            const printedOrder = (
                order: readonly Filament[],
                palette: AchievableColor[] = paletteOf(order)
            ) => {
                const bands = palette.filter(
                    ({ zoneIndex }, index) => zoneIndex !== palette[index - 1]?.zoneIndex
                );
                const baseAdded = baseFilament !== undefined && order[0]?.id !== baseFilament.id;
                return bands
                    .slice(baseAdded ? 1 : 0)
                    .map(({ filamentId }) => filaments.find(({ id }) => id === filamentId)!);
            };
            const scoreOrder = (order: readonly Filament[]) => {
                const palette = paletteOf(order);
                const printed = printedOrder(order, palette);
                return swapsToItself(printed) || (measured && printed.length < order.length)
                    ? Infinity
                    : shading.score(palette, order.length - 1);
            };
            /** An order the search can start from: this one, or what prints of it. */
            const printable = (order: Filament[]): Filament[] => {
                if (scoreOrder(order) < Infinity) return order;
                const kept = printedOrder(order).filter(
                    ({ id }, index, printed) => id !== printed[index - 1]?.id
                );
                return kept.length === 0 || kept.length === order.length ? order : printable(kept);
            };
            const showsAll = (order: readonly Filament[]) =>
                printedOrder(order).length === order.length;
            const starts =
                filaments.length > 2
                    ? [printable(found.sortedFilaments), printable(darkToLight)]
                    : // Dark first, unless a low height limit leaves no room to show both.
                      [
                          showsAll(darkToLight) && scoreOrder(darkToLight) < Infinity
                              ? darkToLight
                              : printable([...new Set(found.sortedFilaments)]),
                      ];
            const refined = refineOrderForShading(
                starts,
                filaments,
                resolveMaxExtraRepeats({ ...options, allowRepeatedSwaps }),
                scoreOrder,
                baseFilament !== undefined
            );

            // Plan only what the image's colors use: a band or layer above them never prints, so it
            // must not count as height or a swap.
            const planOf = (order: Filament[]) => {
                const all = paletteOf(order);
                const targets = shading.map(all);
                const top = targets.reduce((most, t) => Math.max(most, t.paletteIndex), -1);
                const used = all.slice(0, top + 1);
                const swaps = used.at(-1)?.zoneIndex ?? 0;
                return {
                    order,
                    printed: printedOrder(order, used),
                    targets,
                    height: used.at(-1)?.height,
                    hasUnusedBand: swaps !== all.at(-1)?.zoneIndex,
                    score: shading.score(used, swaps),
                };
            };
            let plan = planOf(refined.order);
            while (plan.hasUnusedBand && plan.order.length > 1) {
                // Under a height limit the bands below get thicker without it, which can look worse.
                const shorter = plan.order.slice(0, -1);
                const next = scoreOrder(shorter) < Infinity && planOf(shorter);
                if (!next || next.score > plan.score) break;
                plan = next;
            }
            return {
                ...plan,
                limit,
                result: found.result && {
                    order: plan.printed,
                    usedHeight: plan.height,
                    score: plan.score,
                    iterations: found.result.iterations + refined.candidates,
                    converged: found.result.converged,
                    cacheHit: found.result.cacheHit,
                    resolvedAlgorithm: found.result.resolvedAlgorithm,
                    extraRepeatCount: countExtraFilamentOccurrences(plan.printed),
                    optimality: 'best-found' as const,
                },
            };
        };

        // A limit that the print without one already fits under must not change it.
        const span = (start: number, end: number) =>
            optimizerOptions && maxHeight !== undefined
                ? withProgressSpan(optimizerOptions, start, end)
                : optimizerOptions;
        const automatic = planShading(undefined, span(0, 0.5));
        const fits =
            maxHeight === undefined ||
            (automatic.height ?? Infinity) <= maxHeight + PRINTABLE_HEIGHT_EPSILON;
        const plan = fits ? automatic : planShading(maxHeight, span(0.5, 1));
        if (fits) optimizerOptions?.onProgress?.(1, 1, plan.score);
        sortedFilaments = plan.order;
        optimizerResult = plan.result;
        if (!fits && optimizerResult)
            optimizerResult.iterations += automatic.result?.iterations ?? 0;
        planMaxHeight = plan.limit;
        shaded = { ...plan, autoHeight: automatic.height };
    } else if (enhancedColorMatch) {
        const found = findOrder(maxHeight);
        sortedFilaments = found.sortedFilaments;
        optimizerResult = found.result;
    } else {
        // Standard: sort by luminance (dark to light)
        sortedFilaments = sortFilamentsByLuminance(filaments, appearanceModel);
    }

    // --- STEP 3: CALCULATE IDEAL HEIGHT WITH TRANSITION ZONES ---
    const { idealHeight, zones } = calculateIdealHeight(
        sortedFilaments,
        layerHeight,
        Math.max(firstLayerHeight, layerHeight),
        undefined,
        optimizerOptions?.transitionOpacity,
        appearanceModel,
        baseFilament
    );

    // --- STEP 4: APPLY COMPRESSION ON THE PRINTABLE HEIGHT GRID ---
    // Keep the continuous optical ideal for diagnostics, but expose and build
    // a layer-aligned auto height so every consumer sees a real print stack.
    const autoHeight = ceilAutoPaintHeightToPrintableStack(
        idealHeight,
        layerHeight,
        firstLayerHeight
    );
    const targetMaxHeight =
        planMaxHeight === undefined
            ? autoHeight
            : floorAutoPaintHeightToPrintableStack(planMaxHeight, layerHeight, firstLayerHeight);
    const { compressedZones, compressionRatio } = compressZones(zones, targetMaxHeight);

    // --- STEP 5: BUILD THE ACTUAL PRINTABLE STACK ---
    const printableStack = trimPrintableAutoPaintStack(
        buildPrintableAutoPaintStack(compressedZones, layerHeight, firstLayerHeight),
        optimizerOptions?.preserveSeparation ? optimizerResult?.usedHeight : shaded?.height
    );
    if (!printableStack.layers.some((layer) => layer.surfaceEligible !== false)) {
        throw new MessageError('messages:model.opaqueFoundation');
    }
    const layers: AutoPaintLayer[] = printableStack.zones.map((zone) => ({
        filamentId: zone.filamentId,
        filamentColor: zone.filamentColor,
        startHeight: zone.startHeight,
        endHeight: zone.endHeight,
    }));
    const filamentOrder = printableStack.zones.map((zone) => zone.filamentId);
    const printedFilaments = filamentOrder
        .map((id) => filaments.find((filament) => filament.id === id))
        .filter((filament): filament is Filament => filament !== undefined);

    // --- STEP 6: CALCULATE CONFIDENCE METRICS ---
    const confidence = calculateAutoConfidence(imageSwatches, printedFilaments, compressionRatio);
    const finalStack = buildFinalPrintableStackSnapshot(printableStack, imageSwatches, {
        layerHeight,
        firstLayerHeight,
        requestedMaxHeight: maxHeight,
        // Per-region stacks may use this height, so with Keep shading it is what prints.
        printableMaxHeight: shaded ? printableStack.totalHeight : targetMaxHeight,
        transitionOpacity: optimizerOptions?.transitionOpacity,
        compressionRatio,
        preserveSeparation: optimizerOptions?.preserveSeparation,
        separationMaxDeltaE: optimizerOptions?.separationMaxDeltaE,
        failOnSeparationError: optimizerOptions?.failOnSeparationError,
        appearanceModel,
        shadedTargets: shaded?.targets,
        ...(baseFilament
            ? {
                  baseFilamentId: baseFilament.id,
                  baseZoneAdded: sortedFilaments[0]?.id !== baseFilament.id,
              }
            : {}),
    });
    let colorSeparation: ColorSeparationReport | undefined;
    if (optimizerOptions?.preserveSeparation) {
        const sourceTargets = buildOptimizerImageTargets(imageSwatches);
        const palette = finalStack.palette.map((entry) => ({
            surfaceEligible: entry.surfaceEligible,
            height: entry.height,
            lab: {
                L: entry.predictedLab[0],
                a: entry.predictedLab[1],
                b: entry.predictedLab[2],
            },
            rgb: {
                r: entry.predictedColor.rgb[0],
                g: entry.predictedColor.rgb[1],
                b: entry.predictedColor.rgb[2],
            },
            exactAnchorId: entry.exactAnchorId,
            exactAnchorTargetLab: entry.exactAnchorTargetLab
                ? {
                      L: entry.exactAnchorTargetLab[0],
                      a: entry.exactAnchorTargetLab[1],
                      b: entry.exactAnchorTargetLab[2],
                  }
                : undefined,
            predictionConfidence: entry.predictionConfidence,
        }));
        colorSeparation = mapTargetsWithSeparation(
            palette,
            sourceTargets,
            optimizerOptions.separationMaxDeltaE
        ).report;
        if (colorSeparation.uniquelyPreservedWithinThresholdCount === 0) {
            throw new MessageError('messages:model.noPreservedColors', {
                limit: colorSeparation.maximumAllowedDeltaE,
            });
        }
        if (!colorSeparation.satisfied && optimizerOptions.failOnSeparationError !== false) {
            const maximumPreservedError = Number.isFinite(colorSeparation.maximumPreservedDeltaE)
                ? Number(colorSeparation.maximumPreservedDeltaE.toFixed(3)).toString()
                : messageCode('messages:separation.unavailable');
            throw new MessageError('messages:model.incompleteSeparation', {
                requested: colorSeparation.requestedColorCount,
                limit: colorSeparation.maximumAllowedDeltaE,
                preserved: colorSeparation.uniquelyPreservedWithinThresholdCount,
                merged: colorSeparation.mergedColorCount,
                error: maximumPreservedError,
            });
        }
    }

    const result: AutoPaintResult = {
        layers,
        totalHeight: printableStack.totalHeight,
        idealHeight,
        autoHeight: shaded?.autoHeight ?? autoHeight,
        compressionRatio,
        filamentOrder,
        transitionZones: printableStack.zones,
        finalStack,
        ...(colorSeparation ? { colorSeparation } : {}),
        ...confidence,
    };

    // Add optimizer metadata if available
    if (optimizerResult) {
        result.optimizerMetadata = {
            algorithm:
                optimizerResult.resolvedAlgorithm || optimizerOptions?.algorithm || 'balanced',
            score: optimizerResult.score,
            iterations: optimizerResult.iterations,
            converged: optimizerResult.converged,
            cacheHit: optimizerResult.cacheHit || false,
            extraRepeatCount: optimizerResult.extraRepeatCount ?? 0,
            repeatTiersEvaluated: optimizerResult.repeatTiersEvaluated ?? 1,
            minimizationEvaluations: optimizerResult.minimizationEvaluations ?? 0,
            optimality: optimizerResult.optimality ?? 'best-found',
            singleRemovalMinimal: optimizerResult.singleRemovalMinimal ?? false,
            usedFilamentOccurrenceCount:
                optimizerResult.usedFilamentOccurrenceCount ?? optimizerResult.order.length,
            usedPrintableLayerCount:
                optimizerResult.usedPrintableLayerCount ?? finalStack.layers.length,
            usedHeight: optimizerResult.usedHeight ?? finalStack.totalHeight,
        };
    }

    return result;
}

// =============================================================================
// SLICE HEIGHT CONVERSION (for ThreeDView)
// =============================================================================

/**
 * Convert auto-paint layers to the format expected by ThreeDView.
 *
 * This function generates layers at each layerHeight increment,
 * creating a graduated effect where higher layers cover progressively
 * fewer pixels (only the lightest ones).
 *
 * ThreeDView expects:
 * - colorSliceHeights: height for each swatch index
 * - colorOrder: ordering of swatch indices
 * - virtualSwatches: colors for each layer
 */
type AutoPaintSliceInput = Omit<AutoPaintResult, 'finalStack'> & {
    finalStack?: FinalPrintableStackSnapshot;
};

export function autoPaintResultMatchesSliceGrid(
    result: AutoPaintSliceInput,
    layerHeight: number,
    firstLayerHeight: number
): boolean {
    if (!result.finalStack) return true;
    return (
        Math.abs(result.finalStack.settings.layerHeight - layerHeight) <=
            PRINTABLE_HEIGHT_EPSILON &&
        Math.abs(
            result.finalStack.settings.firstLayerHeight -
                printableFirstLayerHeight(layerHeight, firstLayerHeight)
        ) <= PRINTABLE_HEIGHT_EPSILON
    );
}

export function autoPaintToSliceHeights(
    result: AutoPaintSliceInput,
    layerHeight: number,
    firstLayerHeight: number
): {
    colorSliceHeights: number[];
    colorOrder: number[];
    virtualSwatches: Array<{ hex: string; a: number }>;
    filamentSwatches: Array<{ hex: string; a: number }>;
} {
    // Generated results always carry finalStack. The fallback keeps old in-memory
    // fixtures and pre-snapshot callers readable without rebuilding modern results.
    if (!result.finalStack) {
        const legacyStack = buildPrintableAutoPaintStack(
            result.transitionZones,
            layerHeight,
            firstLayerHeight
        );
        return {
            colorSliceHeights: legacyStack.layers.map((layer) => layer.thickness),
            colorOrder: legacyStack.layers.map((_, index) => index),
            virtualSwatches: legacyStack.layers.map((layer) => ({
                hex: rgbToHex(layer.virtualColor),
                a: 255,
            })),
            filamentSwatches: legacyStack.layers.map((layer) => ({
                hex: layer.filamentColor,
                a: 255,
            })),
        };
    }

    if (result.finalStack.layers.length === 0 || result.finalStack.totalHeight <= 0) {
        return {
            colorSliceHeights: [],
            colorOrder: [],
            virtualSwatches: [],
            filamentSwatches: [],
        };
    }

    const stack = result.finalStack;
    if (!autoPaintResultMatchesSliceGrid(result, layerHeight, firstLayerHeight)) {
        throw new MessageError('messages:model.sliceGrid');
    }
    if (stack.truncated) {
        console.warn('autoPaintToSliceHeights: too many layers, stopping at 500');
    }

    return {
        colorSliceHeights: stack.layers.map((layer) => layer.thickness),
        colorOrder: stack.layers.map((_, index) => index),
        virtualSwatches: stack.layers.map((layer) => ({
            hex: layer.predictedColor.hex,
            a: 255,
        })),
        filamentSwatches: stack.layers.map((layer) => ({
            hex: layer.filamentColor,
            a: 255,
        })),
    };
}

// =============================================================================
// CONFIDENCE SCORING
// =============================================================================

/**
 * Calculate confidence metrics for auto-paint results.
 *
 * Confidence is based on three factors:
 * 1. Calibration Quality: How well the filaments are calibrated
 * 2. Filament Coverage: How well the filament colors cover the image palette
 * 3. Compression Impact: How much the result was compressed from ideal
 *
 * @param imageSwatches - Image color palette
 * @param printedFilaments - Filaments in the actual generated stack
 * @param compressionRatio - How much compression was applied (1.0 = none)
 * @returns Confidence score and detailed factors
 */
function calculateAutoConfidence(
    imageSwatches: AutoPaintImageSwatch[],
    printedFilaments: Filament[],
    compressionRatio: number
): {
    confidence: number;
    confidenceFactors: {
        calibrationQuality: number;
        filamentCoverage: number;
        compressionImpact: number;
    };
} {
    // 1. CALIBRATION QUALITY
    // Average confidence of all filament calibrations using actual calibration data
    let calibrationQuality = 0.5; // Default baseline for uncalibrated filaments

    if (printedFilaments.length > 0) {
        const confidences = printedFilaments.map((f) =>
            computeProfileConfidence({
                // Only count a calibration whose swatch still matches its color;
                // a color-edited filament falls back to the uncalibrated baseline.
                calibration: activeFrontlitCalibration(f),
                transmissionDistance: f.td,
            })
        );
        calibrationQuality = confidences.reduce((sum, c) => sum + c, 0) / confidences.length;
    }

    // 2. FILAMENT COVERAGE
    // How well do the filament colors cover the image's color space?
    // Primary metric: actual deltaE distance between image colors and nearest filament.
    // Secondary: filament count caps the maximum achievable coverage.
    let filamentCoverage = 0.5; // Baseline

    if (printedFilaments.length > 0 && imageSwatches.length > 0) {
        const filamentColors = printedFilaments.map((f) => rgbToLab(hexToRgb(f.color)));

        // For each image color, find nearest filament color (weighted by pixel count)
        let totalDeltaE = 0;
        let totalWeight = 0;

        for (const imageSwatch of imageSwatches) {
            const imageColor = rgbToLab(hexToRgb(imageSwatch.hex));
            const weight = imageSwatch.count ?? 1;

            let minDeltaE = Infinity;
            for (const filamentColor of filamentColors) {
                const de = deltaELab(imageColor, filamentColor);
                if (de < minDeltaE) minDeltaE = de;
            }

            totalDeltaE += minDeltaE * weight;
            totalWeight += weight;
        }

        const avgDeltaE = totalWeight > 0 ? totalDeltaE / totalWeight : 50;

        // Map avgDeltaE to a 0-1 score: 0 deltaE = 1.0, 50+ deltaE = ~0.2
        // Decay constant of 35 accounts for Beer-Lambert blending producing
        // better results than raw filament-to-swatch deltaE suggests.
        filamentCoverage = 0.2 + 0.8 * Math.exp(-avgDeltaE / 35);

        // Cap by filament count — even perfect color matches are limited by
        // how many distinct layers can be stacked
        const filamentCount = printedFilaments.length;
        let countCap = 1.0;
        if (filamentCount === 1) countCap = 0.5;
        else if (filamentCount === 2) countCap = 0.7;
        else if (filamentCount === 3) countCap = 0.85;

        filamentCoverage = Math.min(filamentCoverage, countCap);
    }

    // 3. COMPRESSION IMPACT
    // Compression reduces accuracy, especially heavy compression
    // compressionRatio: 1.0 = no compression (perfect)
    // compressionRatio: 0.5 = 50% compressed (significant quality loss)
    let compressionImpact = compressionRatio;

    // Nonlinear penalty: light compression (0.9) is OK, heavy (<0.7) is bad
    if (compressionRatio < 0.9) {
        compressionImpact = 0.9 * Math.pow(compressionRatio / 0.9, 2);
    }

    // OVERALL CONFIDENCE
    // Weighted average with emphasis on calibration
    const confidence =
        calibrationQuality * 0.5 + // Calibration is most important
        filamentCoverage * 0.3 + // Coverage matters
        compressionImpact * 0.2; // Compression has least weight

    return {
        confidence,
        confidenceFactors: {
            calibrationQuality,
            filamentCoverage,
            compressionImpact,
        },
    };
}
