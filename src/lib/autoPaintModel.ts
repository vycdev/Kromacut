/**
 * Auto-paint optical model and sequence scoring.
 *
 * Beer-Lambert blending, transition zones, printable stacks, achievable palettes and the
 * target mapping used to score a filament sequence. Both the optimizer (`optimizer.ts`) and the
 * planner (`autoPaint.ts`) use it, so it must import neither; `autoPaint.ts` re-exports its API.
 */

import type { Filament } from '../types';
import type {
    AppearanceAnchorLayer,
    AppearancePredictionConfidenceV1,
    AppearanceRankModelV1,
} from '../types/appearance';
import {
    appearanceLabToRgb,
    createIdentityAppearanceRankModel,
    resolveAppearanceRankModel,
    type AppearanceLocalPreferenceMatch,
    type ResolvedAppearancePrediction,
} from './appearanceModel.ts';
import { printableFirstLayerHeight } from './colorSliceHeight.ts';
import {
    activeFrontlitCalibration,
    channelHds,
    channelHdsForSubstrate,
    frontlitOpticsSourceForSubstrate,
    type CalibrationRgb,
} from './calibration.ts';
import {
    deltaE2000Lab as sharedDeltaE2000Lab,
    deltaE2000LabWithChroma,
    srgbChannelsToLab,
} from './colorDifference.ts';
import { blendSrgbChannel, deltaE76, formatHexRgb, parseHexRgb } from './colorSpace.ts';
import {
    createPriorEffectiveOpticsModel,
    blendEffectiveTransition,
    effectiveTransitionTransmission,
    minimumOpaqueFoundationThickness,
    resolveEffectiveTransitionOptics,
    type EffectiveTransitionOptics,
    effectiveTransmission,
    resolveEffectiveFilamentOptics,
} from './effectiveOptics.ts';
import type { AutoPaintLayer, ColorSeparationReport, RGB, TransitionZone } from '../types/index.ts';
import { MessageError } from './messageError.ts';

/** Lab color representation for perceptual color difference */
export interface Lab {
    L: number;
    a: number;
    b: number;
}

/** Lab color with a frequency weight (0-1, normalized) */
export interface WeightedLab extends Lab {
    weight: number;
}

/** One physically printable auto-paint layer, including its simulated visible color. */
interface PrintableAutoPaintLayer extends AutoPaintLayer {
    surfaceEligible?: boolean;
    thickness: number;
    zoneIndex: number;
    virtualColor: RGB;
}

export interface PrintableAutoPaintStack {
    layers: PrintableAutoPaintLayer[];
    zones: TransitionZone[];
    totalHeight: number;
    truncated: boolean;
}

// =============================================================================
// COLOR CONVERSION UTILITIES
// =============================================================================

/**
 * Convert hex color to RGB. Unreadable colors read as black.
 */
export function hexToRgb(hex: string): RGB {
    const [r, g, b] = parseHexRgb(hex) ?? [0, 0, 0];
    return { r, g, b };
}

/**
 * Convert RGB to hex
 */
export function rgbToHex(rgb: RGB): string {
    return formatHexRgb(rgb.r, rgb.g, rgb.b);
}

/**
 * Convert RGB (0-255) to Lab color space for perceptual color difference
 */
export function rgbToLab(rgb: RGB): Lab {
    return srgbChannelsToLab(rgb.r, rgb.g, rgb.b);
}

/**
 * Calculate Delta E (CIE76) - perceptual color difference
 * A DeltaE < 1 is generally imperceptible to the human eye.
 * DeltaE < 2.3 is considered "just noticeable difference"
 */
export function deltaE(color1: RGB, color2: RGB): number {
    const lab1 = rgbToLab(color1);
    const lab2 = rgbToLab(color2);

    return deltaELab(lab1, lab2);
}

/**
 * Calculate Delta E (CIE76) directly from Lab values
 */
export function deltaELab(lab1: Lab, lab2: Lab): number {
    return deltaE76(lab1, lab2);
}

// =============================================================================
// OPTICAL BLENDING (BEER-LAMBERT LAW)
// =============================================================================

/**
 * Calculate the resulting color when placing a semi-transparent filament
 * on top of an existing background color using the Beer-Lambert law.
 *
 * The transmission follows: T = 0.1^(thickness/TD)
 * At thickness == TD, transmission is 10% (filament definition of TD).
 * Blending takes place in linear-light sRGB, then converts back to display
 * sRGB for color matching and preview output.
 *
 * @param backgroundColor - The color of the existing stack
 * @param filamentColor - The color of the filament being added
 * @param filamentTD - Scalar working TD or calibrated R, G, B TDs (mm)
 * @param layerThickness - How thick the filament layer is (mm)
 * @returns The resulting blended color
 */
export function blendColors(
    backgroundColor: RGB,
    filamentColor: RGB,
    filamentTD: number | CalibrationRgb,
    layerThickness: number,
    transmissionExponent = 1,
    substrateHdMultiplier = 1
): RGB {
    if (layerThickness <= 0) {
        return backgroundColor;
    }

    const channelTd: CalibrationRgb =
        typeof filamentTD === 'number' ? [filamentTD, filamentTD, filamentTD] : filamentTD;
    if (channelTd.some((td) => !Number.isFinite(td) || td <= 0)) {
        return filamentColor;
    }

    const blendChannel = (background: number, filament: number, td: number) => {
        // Beer-Lambert law: transmission = 10^(-thickness/TD).
        // At thickness == TD, transmission = 10^(-1) = 0.1 (10%).
        const transmission = effectiveTransmission(
            layerThickness,
            td,
            transmissionExponent,
            substrateHdMultiplier
        );
        return blendSrgbChannel(background, filament, transmission);
    };

    return {
        r: blendChannel(backgroundColor.r, filamentColor.r, channelTd[0]),
        g: blendChannel(backgroundColor.g, filamentColor.g, channelTd[1]),
        b: blendChannel(backgroundColor.b, filamentColor.b, channelTd[2]),
    };
}

/** Calculate Delta E (CIEDE2000) directly from Lab values. */
export function deltaE2000Lab(lab1: Lab, lab2: Lab): number {
    return sharedDeltaE2000Lab(lab1, lab2);
}

/**
 * Geometric color distance used for nearest-match and polyline projection.
 * Deliberately a Euclidean Lab metric (CIE76): projecting a target onto the
 * palette's Lab polyline assumes a Euclidean space, so a non-Euclidean metric
 * (CIEDE2000) would be geometrically inconsistent here — and this runs in the
 * hot per-segment loop, where CIE76 keeps the search fast.
 */
export function optimizerColorDistance(left: Lab, right: Lab): number {
    return deltaELab(left, right);
}

/**
 * Perceptual realized-error metric for the optimizer objective and benchmark
 * reporting. CIEDE2000 tracks visible print error far better than CIE76, and it
 * is evaluated for the bounded printable shortlist after projection. Scoring
 * reuses the winning error rather than evaluating that pair a second time.
 */
export function realizedColorError(left: Lab, right: Lab): number {
    return deltaE2000Lab(left, right);
}

/**
 * Calculate the opacity (how opaque) a filament layer is at a given thickness.
 *
 * @param filamentTD - Scalar TD, or calibrated R, G, B TDs (mm)
 * @param thickness - Layer thickness (mm)
 * @returns Opacity value (0-1); calibrated TDs return the least-opaque channel
 */
export function getOpacity(
    filamentTD: number | CalibrationRgb,
    thickness: number,
    transmissionExponent = 1,
    substrateHdMultiplier = 1
): number {
    if (thickness <= 0) return 0;

    const channelTds: CalibrationRgb =
        typeof filamentTD === 'number' ? [filamentTD, filamentTD, filamentTD] : filamentTD;
    if (channelTds.some((td) => !Number.isFinite(td) || td <= 0)) return 0;

    return Math.min(
        ...channelTds.map(
            (td) =>
                1 -
                effectiveTransmission(thickness, td, transmissionExponent, substrateHdMultiplier)
        )
    );
}

// =============================================================================
// TRANSITION ZONE CALCULATION
// =============================================================================

/**
 * DeltaE threshold for considering a color transition "complete".
 * Below this value, the blended color is perceptually indistinguishable
 * from the target pure filament color.
 */
const DELTA_E_THRESHOLD = 2.3; // "Just noticeable difference"

/** Legacy compact transition endpoint: 80% opacity. The UI explicitly defaults to Detailed (90%). */
export const DEFAULT_TRANSITION_OPACITY = 0.8;

export function normalizeTransitionOpacity(targetOpacity: number | undefined): number {
    if (!Number.isFinite(targetOpacity)) return DEFAULT_TRANSITION_OPACITY;
    return Math.max(0.5, Math.min(0.99, targetOpacity!));
}

function transitionThicknessMultiplier(targetOpacity: number): number {
    // Keep the old compact 0.7×TD endpoint byte-for-byte stable. The detailed
    // and maximum presets deliberately align with the familiar 1×TD and
    // 1.3×TD (about 95%) optical landmarks.
    if (Math.abs(targetOpacity - 0.8) < 1e-9) return 0.7;
    if (Math.abs(targetOpacity - 0.9) < 1e-9) return 1;
    if (Math.abs(targetOpacity - 0.95) < 1e-9) return 1.3;
    return -Math.log10(1 - targetOpacity);
}

// `filament.td` stores the frontlit hiding distance directly (profile schema v2)
// for calibrated and uncalibrated filaments alike, so no runtime scaling is
// needed. Per-channel values come from `channelHds`: measured when calibrated,
// derived from the swatch color otherwise.

type AutoPaintFilament = Pick<Filament, 'id' | 'color' | 'td' | 'calibration'>;

/**
 * Simulate adding filament layers until the blended color matches the
 * target pure filament color (DeltaE < threshold), or until the filament
 * is effectively opaque (opacity target reached).
 *
 * @param backgroundColor - Starting background color
 * @param filamentColor - Target filament color
 * @param filamentTD - Scalar TD or calibrated R, G, B TDs of the filament
 * @param layerHeight - Physical layer height increment
 * @returns Thickness needed for complete transition
 */
export function calculateTransitionThickness(
    backgroundColor: RGB,
    filamentColor: RGB,
    filamentTD: number | CalibrationRgb,
    layerHeight: number,
    targetOpacity: number = DEFAULT_TRANSITION_OPACITY,
    transmissionExponent = 1,
    substrateHdMultiplier = 1,
    transitionOptics?: EffectiveTransitionOptics
): number {
    // Early exit if colors are already close
    if (deltaE(backgroundColor, filamentColor) < DELTA_E_THRESHOLD) {
        return layerHeight; // Still need at least one layer
    }

    let thickness = 0;
    let currentColor = backgroundColor;
    const channelTds: CalibrationRgb =
        typeof filamentTD === 'number' ? [filamentTD, filamentTD, filamentTD] : filamentTD;
    if (channelTds.some((td) => !Number.isFinite(td) || td <= 0)) {
        return layerHeight;
    }

    // The requested opacity determines the absolute maximum transition
    // thickness. Perceptual convergence can still complete the transition
    // earlier when the blended result is already close to the target color.
    const resolvedOpacity = normalizeTransitionOpacity(targetOpacity);
    const opacityThicknessMultiplier =
        substrateHdMultiplier *
        Math.pow(
            transitionThicknessMultiplier(resolvedOpacity),
            1 / Math.max(0.01, transmissionExponent)
        );
    const opticalMaxThickness = transitionOptics
        ? Math.max(
              layerHeight,
              transitionOptics.maxFittedThickness +
                  Math.max(...transitionOptics.fallbackHdChannels) *
                      transitionThicknessMultiplier(resolvedOpacity)
          )
        : Math.max(layerHeight, Math.max(...channelTds) * opacityThicknessMultiplier);
    // Keep malformed in-memory filament values from turning this layer-wise
    // simulation into an effectively infinite loop. No printable Auto-paint
    // result can retain more than 500 layers anyway.
    const maxThickness = Math.min(opticalMaxThickness, layerHeight * 500);

    // Simulate adding layers until color converges or we hit the cap
    while (thickness < maxThickness) {
        thickness += layerHeight;
        currentColor = transitionOptics
            ? tupleRgb(
                  blendEffectiveTransition(
                      [backgroundColor.r, backgroundColor.g, backgroundColor.b],
                      transitionOptics,
                      thickness
                  )
              )
            : blendColors(
                  backgroundColor,
                  filamentColor,
                  filamentTD,
                  thickness,
                  transmissionExponent,
                  substrateHdMultiplier
              );

        // Stop if the blended color is perceptually close to the target
        if (deltaE(currentColor, filamentColor) < DELTA_E_THRESHOLD) {
            break;
        }

        // Stop at the selected opacity endpoint when perceptual convergence
        // has not already completed the transition.
        if (
            (transitionOptics
                ? 1 - Math.max(...effectiveTransitionTransmission(transitionOptics, thickness))
                : getOpacity(filamentTD, thickness, transmissionExponent, substrateHdMultiplier)) >=
            resolvedOpacity
        ) {
            break;
        }
    }

    // Snap to layerHeight grid
    return Math.min(thickness, maxThickness);
}

/** The optical part of a zone that prints `filamentId` over `substrateId`. */
type TransitionResolver = (
    filamentId: string,
    substrateId: string
) => Pick<TransitionZone, 'filamentTdChannels' | 'transitionOptics' | 'opticsSource'> &
    Partial<TransitionZone>;

/**
 * Calculate the ideal model height based on cumulative transition zones.
 *
 * This simulates the full stack from darkest to lightest filament,
 * calculating how much vertical space each transition needs.
 *
 * @param sortedFilaments - Filaments sorted dark to light
 * @param layerHeight - Physical layer height
 * @param baseThickness - Minimum thickness for the first (darkest) layer
 * @param transitionThicknessCache - Optional cache shared by optimizer evaluations
 * @param baseFilament - Optional fixed base layer under the sequence (#95)
 * @returns Object with ideal height and zone breakdown
 */
export function calculateIdealHeight(
    sortedFilaments: AutoPaintFilament[],
    layerHeight: number,
    baseThickness: number = 0.6,
    transitionThicknessCache?: Map<string, number>,
    transitionOpacity: number = DEFAULT_TRANSITION_OPACITY,
    appearanceModel: AppearanceRankModelV1 = createIdentityAppearanceRankModel(),
    baseFilament?: AutoPaintFilament
): { idealHeight: number; zones: TransitionZone[]; transitionOver?: TransitionResolver } {
    if (sortedFilaments.length === 0) {
        return { idealHeight: baseThickness, zones: [] };
    }

    // A chosen base layer (#95) is a fixed first zone, one first layer thick,
    // that the sequence transitions over like any other substrate. When the
    // sequence itself starts with the base filament, that zone is the base
    // and keeps its opaque foundation thickness, exactly as without a base.
    const startsOnBase = baseFilament !== undefined && sortedFilaments[0].id !== baseFilament.id;
    const stackFilaments = startsOnBase ? [baseFilament, ...sortedFilaments] : sortedFilaments;
    const zones: TransitionZone[] = [];
    let currentHeight = 0;
    const effectiveOptics = appearanceModel.effectiveOptics?.filaments.length
        ? appearanceModel.effectiveOptics
        : createPriorEffectiveOpticsModel(stackFilaments);
    const firstResolvedOptics = resolveEffectiveFilamentOptics(effectiveOptics, stackFilaments[0]);
    let currentBackgroundColor: RGB = {
        r: firstResolvedOptics.color[0],
        g: firstResolvedOptics.color[1],
        b: firstResolvedOptics.color[2],
    };

    // Zone 1: Foundation layer (darkest filament)
    // Needs to be opaque enough to block the backlight.
    // Using Beer-Lambert: for 95% opacity → transmission = 5%
    //   0.05 = 10^(-thickness/TD)  →  thickness = TD × log10(20) ≈ TD × 1.3
    // Dark filaments have low TD (e.g. 0.5mm) → foundation ≈ 0.65mm
    const firstFilament = stackFilaments[0];
    const foundationTdChannels = channelHds(firstFilament);
    const effectiveFoundationTdChannels: CalibrationRgb = [
        firstResolvedOptics.hdChannels[0],
        firstResolvedOptics.hdChannels[1],
        firstResolvedOptics.hdChannels[2],
    ];
    // Use the least-opaque (largest) channel hiding distance so every channel
    // reaches ~95% opacity.
    const opacityThickness = startsOnBase
        ? 0
        : minimumOpaqueFoundationThickness(effectiveOptics, firstFilament.id);
    const foundationThickness = ceilAutoPaintHeightToPrintableStack(
        Math.max(baseThickness, opacityThickness),
        layerHeight,
        baseThickness
    );

    zones.push({
        filamentId: firstFilament.id,
        filamentColor: firstFilament.color,
        filamentTd: firstFilament.td,
        filamentTdChannels: foundationTdChannels,
        ...(effectiveOptics?.applied
            ? {
                  effectiveColor: { ...currentBackgroundColor },
                  effectiveTdChannels: effectiveFoundationTdChannels,
                  transmissionExponent: firstResolvedOptics.transmissionExponent,
                  substrateHdMultiplier: 1,
              }
            : {}),
        opticsSource: effectiveOptics?.applied
            ? 'matrix-foundation'
            : activeFrontlitCalibration(firstFilament)
              ? 'wedge-quick'
              : 'swatch-heuristic',
        startHeight: 0,
        endHeight: foundationThickness,
        idealThickness: foundationThickness,
        actualThickness: foundationThickness,
        minimumThickness: foundationThickness,
    });
    currentHeight = foundationThickness;

    const transitionOptical = (filament: AutoPaintFilament, substrate: AutoPaintFilament) => {
        const transitionOptics = resolveEffectiveTransitionOptics(
            effectiveOptics,
            filament.id,
            substrate.id
        )!;
        return {
            filamentTdChannels: channelHdsForSubstrate(filament, substrate.color),
            transitionOptics,
            ...(transitionOptics.maxFittedThickness > 0
                ? {
                      effectiveColor: tupleRgb(transitionOptics.color),
                      effectiveTdChannels: [...transitionOptics.hdChannels] as CalibrationRgb,
                      transmissionExponent: transitionOptics.transmissionExponent,
                      substrateFilamentId: substrate.id,
                      substrateHdMultiplier: transitionOptics.substrateHdMultiplier,
                  }
                : {}),
            opticsSource:
                transitionOptics.maxFittedThickness > 0
                    ? ('matrix-supported' as const)
                    : frontlitOpticsSourceForSubstrate(filament, substrate.color),
        };
    };

    // Subsequent zones: each filament transitions from the previous
    for (let i = 1; i < stackFilaments.length; i++) {
        const filament = stackFilaments[i];
        const substrateFilamentId = stackFilaments[i - 1].id;
        const optical = transitionOptical(filament, stackFilaments[i - 1]);
        const { transitionOptics } = optical;
        const filamentRgb = tupleRgb(transitionOptics.fallbackColor);
        const modeledTransitionTd = [...transitionOptics.hdChannels] as CalibrationRgb;
        const modeledExponent = transitionOptics.transmissionExponent;
        const modeledSubstrateMultiplier = transitionOptics.substrateHdMultiplier;

        // Calculate how thick this zone needs to be
        const transitionKey = [
            currentBackgroundColor.r,
            currentBackgroundColor.g,
            currentBackgroundColor.b,
            filamentRgb.r,
            filamentRgb.g,
            filamentRgb.b,
            ...modeledTransitionTd,
            modeledExponent,
            substrateFilamentId,
            modeledSubstrateMultiplier,
            layerHeight,
            transitionOpacity,
            ...transitionOptics.color,
            ...transitionOptics.fallbackHdChannels,
            transitionOptics.maxFittedThickness,
        ].join(':');
        let transitionThickness = transitionThicknessCache?.get(transitionKey);
        if (transitionThickness === undefined) {
            transitionThickness = calculateTransitionThickness(
                currentBackgroundColor,
                filamentRgb,
                modeledTransitionTd,
                layerHeight,
                transitionOpacity,
                modeledExponent,
                modeledSubstrateMultiplier,
                transitionOptics
            );
            transitionThicknessCache?.set(transitionKey, transitionThickness);
        }

        zones.push({
            filamentId: filament.id,
            filamentColor: filament.color,
            filamentTd: filament.td,
            ...optical,
            startHeight: currentHeight,
            endHeight: currentHeight + transitionThickness,
            idealThickness: transitionThickness,
            actualThickness: transitionThickness,
        });

        // The next filament is deposited over this transition's actual end
        // color, not an idealized pure-filament shortcut.
        currentBackgroundColor = tupleRgb(
            blendEffectiveTransition(
                [currentBackgroundColor.r, currentBackgroundColor.g, currentBackgroundColor.b],
                transitionOptics,
                transitionThickness
            )
        );
        currentHeight += transitionThickness;
    }

    const byId = new Map(stackFilaments.map((filament) => [filament.id, filament]));
    return {
        idealHeight: currentHeight,
        zones,
        transitionOver: (filamentId, substrateId) =>
            transitionOptical(byId.get(filamentId)!, byId.get(substrateId)!),
    };
}

/**
 * Apply compression to transition zones when max height is exceeded.
 *
 * @param zones - Original transition zones
 * @param maxHeight - User's maximum height constraint
 * @returns Compressed zones and compression ratio
 */
export function compressZones(
    zones: TransitionZone[],
    maxHeight: number
): { compressedZones: TransitionZone[]; compressionRatio: number } {
    if (zones.length === 0) {
        return { compressedZones: [], compressionRatio: 1 };
    }

    const idealHeight = zones[zones.length - 1].endHeight;

    if (idealHeight <= maxHeight) {
        // No compression needed
        return { compressedZones: zones, compressionRatio: 1 };
    }

    const compressionRatio = maxHeight / idealHeight;

    const reservedThickness = zones.reduce((sum, zone) => sum + (zone.minimumThickness ?? 0), 0);
    if (maxHeight < reservedThickness - 1e-8) return { compressedZones: [], compressionRatio };
    const compressibleHeight = zones.reduce(
        (sum, zone) => sum + Math.max(0, zone.idealThickness - (zone.minimumThickness ?? 0)),
        0
    );
    const remainingRatio =
        compressibleHeight > 0
            ? Math.max(0, (maxHeight - reservedThickness) / compressibleHeight)
            : 0;

    // Apply uniform compression to all zones
    const compressedZones: TransitionZone[] = [];
    let currentHeight = 0;

    for (const zone of zones) {
        const minimum = zone.minimumThickness ?? 0;
        const compressedThickness =
            minimum + Math.max(0, zone.idealThickness - minimum) * remainingRatio;
        if (compressedThickness <= 0) continue;
        compressedZones.push({
            ...zone,
            startHeight: currentHeight,
            endHeight: currentHeight + compressedThickness,
            actualThickness: compressedThickness,
        });
        currentHeight += compressedThickness;
    }

    return { compressedZones, compressionRatio };
}

export const PRINTABLE_HEIGHT_EPSILON = 1e-8;

export const MAX_PRINTABLE_AUTO_PAINT_LAYERS = 500;

export function roundPrintableHeight(height: number): number {
    // Dividing a whole number by 1e8 gives the double nearest to that decimal, which is what
    // reading the text gives too. Only a value halfway between two of them needs the exact text.
    const scaled = height * 1e8;
    const whole = Math.round(scaled);
    if (whole > 0 && whole < 2 ** 40 && Math.abs(scaled - whole) < 0.49) return whole / 1e8;
    return Number(height.toFixed(8));
}

/**
 * Return the smallest valid slicer height that fully covers `height`.
 *
 * Auto-paint zones are continuous, but the generated model can only contain a
 * thick first layer followed by whole normal-height layers. Keeping this rule
 * here prevents the optimizer, preview, and export paths from disagreeing
 * about the physical stack height.
 */
export function ceilAutoPaintHeightToPrintableStack(
    height: number,
    layerHeight: number,
    firstLayerHeight: number
): number {
    if (!Number.isFinite(height) || height <= 0 || layerHeight <= 0) return 0;

    const first = printableFirstLayerHeight(layerHeight, firstLayerHeight);
    if (height <= first + PRINTABLE_HEIGHT_EPSILON) return roundPrintableHeight(first);

    const regularLayers = Math.ceil((height - first - PRINTABLE_HEIGHT_EPSILON) / layerHeight);
    return roundPrintableHeight(first + Math.max(0, regularLayers) * layerHeight);
}

/**
 * Return the tallest valid slicer height that does not exceed `maxHeight`.
 *
 * A requested cap between printable layer boundaries is intentionally rounded
 * down. A partial final layer would violate the configured print settings and
 * rounding it up would violate the user's cap.
 */
export function floorAutoPaintHeightToPrintableStack(
    maxHeight: number,
    layerHeight: number,
    firstLayerHeight: number
): number {
    if (!Number.isFinite(maxHeight) || maxHeight <= 0 || layerHeight <= 0) return 0;

    const first = printableFirstLayerHeight(layerHeight, firstLayerHeight);
    // A cap smaller than the required first layer cannot produce a valid stack.
    // Return zero rather than silently exceeding the caller's maximum.
    if (maxHeight < first - PRINTABLE_HEIGHT_EPSILON) return 0;

    const regularLayers = Math.floor((maxHeight - first + PRINTABLE_HEIGHT_EPSILON) / layerHeight);
    return roundPrintableHeight(first + Math.max(0, regularLayers) * layerHeight);
}

function findTransitionZoneAtHeight(zones: TransitionZone[], height: number): number {
    let activeZoneIndex = 0;

    for (let index = 0; index < zones.length; index++) {
        const zone = zones[index];
        if (
            height + PRINTABLE_HEIGHT_EPSILON >= zone.startHeight &&
            height < zone.endHeight - PRINTABLE_HEIGHT_EPSILON
        ) {
            return index;
        }
        if (height + PRINTABLE_HEIGHT_EPSILON >= zone.startHeight) {
            activeZoneIndex = index;
        }
    }

    return activeZoneIndex;
}

/**
 * Convert continuous transition zones into the exact printable stack used by
 * preview, meshing, and export. Zone changes occur at whole layer boundaries;
 * every layer has either the first-layer height or the configured layer height.
 *
 * A height limit can squeeze a zone out. Measured filaments print differently over each color, so
 * the zone above then takes its optics from what really lies below it, through `transitionOver`.
 */
export function buildPrintableAutoPaintStack(
    zones: TransitionZone[],
    layerHeight: number,
    firstLayerHeight: number,
    transitionOver?: TransitionResolver
): PrintableAutoPaintStack {
    if (zones.length === 0 || layerHeight <= 0) {
        return { layers: [], zones: [], totalHeight: 0, truncated: false };
    }

    const continuousTotalHeight = zones[zones.length - 1].endHeight;
    const printableTotalHeight = ceilAutoPaintHeightToPrintableStack(
        continuousTotalHeight,
        layerHeight,
        firstLayerHeight
    );
    if (printableTotalHeight <= 0) {
        return { layers: [], zones: [], totalHeight: 0, truncated: false };
    }

    const uncoloredLayers: Array<{
        thickness: number;
        startHeight: number;
        endHeight: number;
        sourceZoneIndex: number;
    }> = [];
    let currentHeight = 0;
    let layerIndex = 0;

    while (
        currentHeight < printableTotalHeight - PRINTABLE_HEIGHT_EPSILON &&
        layerIndex < MAX_PRINTABLE_AUTO_PAINT_LAYERS
    ) {
        const thickness =
            layerIndex === 0
                ? printableFirstLayerHeight(layerHeight, firstLayerHeight)
                : layerHeight;
        const sourceZoneIndex = findTransitionZoneAtHeight(zones, currentHeight);
        const endHeight = roundPrintableHeight(currentHeight + thickness);

        uncoloredLayers.push({
            thickness: roundPrintableHeight(thickness),
            startHeight: roundPrintableHeight(currentHeight),
            endHeight,
            sourceZoneIndex,
        });
        currentHeight = endHeight;
        layerIndex++;
    }

    const truncated = currentHeight < printableTotalHeight - PRINTABLE_HEIGHT_EPSILON;
    const actualZoneIndices: number[] = [];
    for (const layer of uncoloredLayers) {
        if (actualZoneIndices.at(-1) !== layer.sourceZoneIndex) {
            actualZoneIndices.push(layer.sourceZoneIndex);
        }
    }

    const printedZone = (index: number, below: TransitionZone | undefined): TransitionZone => {
        const zone = zones[index];
        if (
            !transitionOver ||
            !below ||
            below.filamentId === zones[index - 1].filamentId ||
            below.filamentId === zone.filamentId
        )
            return zone;
        const { filamentId, filamentColor, filamentTd, startHeight, endHeight } = zone;
        return {
            filamentId,
            filamentColor,
            filamentTd,
            ...transitionOver(filamentId, below.filamentId),
            startHeight,
            endHeight,
            idealThickness: zone.idealThickness,
            actualThickness: zone.actualThickness,
        };
    };

    const sourceToActualZone = new Map<number, number>();
    const printableZones = actualZoneIndices.map((sourceZoneIndex, actualZoneIndex) => {
        sourceToActualZone.set(sourceZoneIndex, actualZoneIndex);
        const source = printedZone(sourceZoneIndex, zones[actualZoneIndices[actualZoneIndex - 1]]);
        const zoneLayers = uncoloredLayers.filter(
            (layer) => layer.sourceZoneIndex === sourceZoneIndex
        );
        const startHeight = zoneLayers[0].startHeight;
        const endHeight = zoneLayers[zoneLayers.length - 1].endHeight;

        return {
            ...source,
            startHeight,
            endHeight,
            ...fittedOpticsSource(source, endHeight - startHeight),
            actualThickness: roundPrintableHeight(endHeight - startHeight),
        };
    });

    // Zones of one filament on top of each other print as one run over what lies below the first.
    const { zones: runs, joinedIndex: runOfZone } = joinRepeatedZones(printableZones);
    const runBackgrounds = buildZoneBackgrounds(runs);
    const thicknessByRun = new Array(runs.length).fill(0);
    const layers = uncoloredLayers.map((layer) => {
        const zoneIndex = sourceToActualZone.get(layer.sourceZoneIndex)!;
        const zone = printableZones[zoneIndex];
        const runIndex = runOfZone[zoneIndex];
        const run = runs[runIndex];
        const thicknessInRun = roundPrintableHeight((thicknessByRun[runIndex] += layer.thickness));
        const virtualColor =
            runIndex === 0
                ? (run.effectiveColor ?? hexToRgb(run.filamentColor))
                : blendZoneColor(runBackgrounds[runIndex], run, thicknessInRun);

        return {
            filamentId: zone.filamentId,
            filamentColor: zone.filamentColor,
            startHeight: layer.startHeight,
            endHeight: layer.endHeight,
            thickness: layer.thickness,
            zoneIndex,
            virtualColor,
            surfaceEligible:
                layer.endHeight + PRINTABLE_HEIGHT_EPSILON >=
                (printableZones[0].minimumThickness ?? 0),
        };
    });

    return {
        layers,
        zones: printableZones,
        totalHeight: layers.at(-1)?.endHeight ?? 0,
        truncated,
    };
}

/** Where a measured zone's thickness stands against what its measurements cover. */
export function fittedOpticsSource(
    { transitionOptics }: TransitionZone,
    thickness: number
): Pick<TransitionZone, 'opticsSource'> {
    if (!transitionOptics || !(transitionOptics.maxFittedThickness > 0)) return {};
    return {
        opticsSource:
            thickness > transitionOptics.maxFittedThickness + PRINTABLE_HEIGHT_EPSILON
                ? 'matrix-continuation'
                : 'matrix-supported',
    };
}

/**
 * Join zones of one filament that lie on top of each other, because a height limit squeezed out
 * what was between them or the search dropped it. `joinedIndex` gives each zone's place in the result.
 */
export function joinRepeatedZones(zones: readonly TransitionZone[]): {
    zones: TransitionZone[];
    joinedIndex: number[];
} {
    const joined: TransitionZone[] = [];
    const joinedIndex = zones.map((zone) => {
        const below = joined.at(-1);
        if (below?.filamentId === zone.filamentId) {
            const { endHeight } = zone;
            joined[joined.length - 1] = {
                ...below,
                ...fittedOpticsSource(below, endHeight - below.startHeight),
                endHeight,
                idealThickness: below.idealThickness + zone.idealThickness,
                actualThickness: roundPrintableHeight(endHeight - below.startHeight),
            };
        } else {
            joined.push(zone);
        }
        return joined.length - 1;
    });
    return { zones: joined, joinedIndex };
}

function buildZoneBackgrounds(zones: TransitionZone[]): RGB[] {
    if (zones.length === 0) return [];

    const backgrounds: RGB[] = [];
    let previousEndColor = zones[0].effectiveColor ?? hexToRgb(zones[0].filamentColor);

    for (let index = 0; index < zones.length; index++) {
        const zone = zones[index];
        const filamentColor = zone.effectiveColor ?? hexToRgb(zone.filamentColor);
        const backgroundColor = index === 0 ? filamentColor : previousEndColor;
        backgrounds.push(backgroundColor);

        previousEndColor =
            index === 0
                ? filamentColor
                : blendZoneColor(backgroundColor, zone, zone.actualThickness);
    }

    return backgrounds;
}

function tupleRgb(color: readonly [number, number, number]): RGB {
    return { r: color[0], g: color[1], b: color[2] };
}

function blendZoneColor(background: RGB, zone: TransitionZone, thickness: number): RGB {
    return zone.transitionOptics
        ? tupleRgb(
              blendEffectiveTransition(
                  [background.r, background.g, background.b],
                  zone.transitionOptics,
                  thickness
              )
          )
        : blendColors(
              background,
              zone.effectiveColor ?? hexToRgb(zone.filamentColor),
              zone.effectiveTdChannels ?? zone.filamentTdChannels ?? zone.filamentTd,
              thickness,
              zone.transmissionExponent ?? 1,
              zone.substrateHdMultiplier ?? 1
          );
}

// =============================================================================
// ENHANCED COLOR MATCHING — ORDERING OPTIMIZATION
// =============================================================================

export interface AchievableColor {
    surfaceEligible?: boolean;
    height: number;
    lab: Lab;
    rgb: RGB;
    /** Physical filament occurrence that produced this printable layer. */
    filamentId?: string;
    /** Zero-based occurrence index in the candidate sequence. */
    zoneIndex?: number;
    /** Present on all palettes generated by the current appearance resolver. */
    predictionConfidence?: AppearancePredictionConfidenceV1;
    exactAnchorId?: string;
    exactAnchorTargetLab?: Lab;
    localPreferences?: readonly AppearanceLocalPreferenceMatch[];
    localEvidenceIds?: readonly string[];
    localCorrectionStrength?: number;
    localUncertainty?: number;
}

export interface AppearancePredictionCache {
    startPrefix(): number;
    extendPrefix(parentPrefix: number, layer: AppearanceAnchorLayer): number;
    get(prefix: number, base: Lab): ResolvedAppearancePrediction | undefined;
    set(prefix: number, base: Lab, value: ResolvedAppearancePrediction): void;
}

const identityPredictionConfidenceCache = new WeakMap<
    AppearanceRankModelV1,
    AppearancePredictionConfidenceV1
>();

/** Whether nothing measured or fitted changes the predicted colors. */
export function isIdentityAppearance(appearanceModel: AppearanceRankModelV1): boolean {
    return (
        !appearanceModel.applied &&
        !appearanceModel.effectiveOptics?.applied &&
        (appearanceModel.exactAnchors?.length ?? 0) === 0 &&
        (appearanceModel.localEvidence?.length ?? 0) === 0 &&
        (appearanceModel.empiricalLuts?.length ?? 0) === 0
    );
}

export function getIdentityPredictionConfidence(
    appearanceModel: AppearanceRankModelV1
): AppearancePredictionConfidenceV1 {
    const cached = identityPredictionConfidenceCache.get(appearanceModel);
    if (cached) return cached;
    const confidence = resolveAppearanceRankModel(
        { L: 0, a: 0, b: 0 },
        appearanceModel,
        []
    ).predictionConfidence;
    identityPredictionConfidenceCache.set(appearanceModel, confidence);
    return confidence;
}

/**
 * Build the achievable color palette for a given filament sequence.
 *
 * Simulates the Beer-Lambert blended color at each layer-height step
 * through the stack and returns an array of { height, color } entries.
 *
 * @param sequence - Ordered filament sequence (can include repeats)
 * @param layerHeight - Physical layer height
 * @param firstLayerHeight - First layer height
 * @param maxHeight - Optional height constraint applied before sampling the palette
 * @param transitionThicknessCache - Optional cache shared by optimizer evaluations
 * @returns Array of achievable { height, lab, rgb } at each layer step
 */
export function buildAchievableColorPalette(
    sequence: AutoPaintFilament[],
    layerHeight: number,
    firstLayerHeight: number,
    maxHeight?: number,
    transitionOpacity: number = DEFAULT_TRANSITION_OPACITY,
    transitionThicknessCache?: Map<string, number>,
    appearanceModel: AppearanceRankModelV1 = createIdentityAppearanceRankModel(),
    appearancePredictionCache?: AppearancePredictionCache,
    baseFilament?: AutoPaintFilament
): AchievableColor[] {
    if (sequence.length === 0) return [];

    // Calculate zones for this sequence
    const { zones, transitionOver } = calculateIdealHeight(
        sequence,
        layerHeight,
        Math.max(firstLayerHeight, layerHeight),
        transitionThicknessCache,
        transitionOpacity,
        appearanceModel,
        baseFilament
    );

    if (zones.length === 0) return [];

    const printableMaxHeight =
        maxHeight === undefined
            ? undefined
            : floorAutoPaintHeightToPrintableStack(maxHeight, layerHeight, firstLayerHeight);
    const activeZones =
        printableMaxHeight === undefined
            ? zones
            : compressZones(zones, printableMaxHeight).compressedZones;
    const stack = buildPrintableAutoPaintStack(
        activeZones,
        layerHeight,
        firstLayerHeight,
        transitionOver
    );

    const identityAppearance = isIdentityAppearance(appearanceModel);
    // With no fitted or measured evidence, confidence is the same simulated
    // prior for every prefix. Resolve it once and skip recipe construction and
    // evidence-index traversal for every physical layer of every candidate.
    const identityPredictionConfidence = identityAppearance
        ? getIdentityPredictionConfidence(appearanceModel)
        : undefined;
    const appearancePrefix: AppearanceAnchorLayer[] = [];
    let appearancePrefixId = appearancePredictionCache?.startPrefix();
    return stack.layers.map((layer) => {
        if (!identityAppearance) {
            const physicalLayer = {
                filamentId: layer.filamentId,
                filamentColor: rgbToHex(hexToRgb(layer.filamentColor)),
                thickness: layer.thickness,
            };
            appearancePrefix.push(physicalLayer);
            if (appearancePredictionCache && appearancePrefixId !== undefined) {
                appearancePrefixId = appearancePredictionCache.extendPrefix(
                    appearancePrefixId,
                    physicalLayer
                );
            }
        }
        const baseLab = rgbToLab(layer.virtualColor);
        let prediction: ResolvedAppearancePrediction;
        if (identityPredictionConfidence) {
            prediction = {
                lab: baseLab,
                predictionConfidence: identityPredictionConfidence,
            };
        } else if (appearancePredictionCache && appearancePrefixId !== undefined) {
            const cached = appearancePredictionCache.get(appearancePrefixId, baseLab);
            if (cached) {
                prediction = cached;
            } else {
                prediction = resolveAppearanceRankModel(baseLab, appearanceModel, appearancePrefix);
                appearancePredictionCache.set(appearancePrefixId, baseLab, prediction);
            }
        } else {
            prediction = resolveAppearanceRankModel(baseLab, appearanceModel, appearancePrefix);
        }
        const rgb =
            appearanceModel.applied ||
            prediction.exactAnchor ||
            prediction.empiricalMatch ||
            prediction.localMatch
                ? appearanceLabToRgb(prediction.lab)
                : null;
        return {
            height: layer.endHeight,
            lab: prediction.lab,
            rgb: rgb ? { r: rgb[0], g: rgb[1], b: rgb[2] } : layer.virtualColor,
            filamentId: layer.filamentId,
            zoneIndex: layer.zoneIndex,
            surfaceEligible: layer.surfaceEligible,
            predictionConfidence: prediction.predictionConfidence,
            ...(prediction.exactAnchor
                ? {
                      exactAnchorId: prediction.exactAnchor.id,
                      exactAnchorTargetLab: {
                          L: prediction.exactAnchor.targetLab[0],
                          a: prediction.exactAnchor.targetLab[1],
                          b: prediction.exactAnchor.targetLab[2],
                      },
                  }
                : {}),
            ...(prediction.localMatch
                ? {
                      localPreferences: prediction.localMatch.preferences,
                      localEvidenceIds: prediction.localMatch.evidenceIds,
                      localCorrectionStrength: prediction.localMatch.correctionStrength,
                      localUncertainty: prediction.localMatch.uncertainty,
                  }
                : {}),
        };
    });
}

export interface MappedTarget {
    target: WeightedLab;
    /** Printable palette index whose color the preview renders for this target. */
    paletteIndex: number;
    /** Lab color of that printable palette entry. */
    mappedLab: Lab;
    /** Continuous projected height before snapping to a printable layer. */
    projectedHeight: number;
    /** Whether this target owns a distinct printable color inside the hard Delta E limit. */
    preservedWithinThreshold?: boolean;
}

export interface ColorSeparationMapping {
    mappedTargets: MappedTarget[];
    report: ColorSeparationReport;
}

interface DistinctPrintableColor {
    lab: Lab;
    members: number[];
}

/**
 * Reusable scratch storage for the optimizer's hot scoring loop. Values
 * returned from a scoring call must be consumed before the workspace is reused.
 */
export interface SequenceScoringWorkspace {
    separation: {
        distinct: DistinctPrintableColor[];
        distances: number[][];
        memberIndices: number[][];
        uncertaintyPenalties: number[];
        acceptable: number[][];
        targetOrder: number[];
        candidateTarget: Int32Array;
        visitedGeneration: Uint32Array;
        assignment: number[];
        mappedTargets: MappedTarget[];
        preservedMembers: Map<number, number>;
    };
    errorSamples: Array<{ value: number; weight: number }>;
    realizedErrors: number[];
    bestMatchHeightKeys: Set<number>;
    usedPaletteEntries: Set<number>;
}

export function createSequenceScoringWorkspace(): SequenceScoringWorkspace {
    return {
        separation: {
            distinct: [],
            distances: [],
            memberIndices: [],
            uncertaintyPenalties: [],
            acceptable: [],
            targetOrder: [],
            candidateTarget: new Int32Array(0),
            visitedGeneration: new Uint32Array(0),
            assignment: [],
            mappedTargets: [],
            preservedMembers: new Map<number, number>(),
        },
        errorSamples: [],
        realizedErrors: [],
        bestMatchHeightKeys: new Set<number>(),
        usedPaletteEntries: new Set<number>(),
    };
}

/** Minimum ΔE between two printable colors for them to count as "distinct". */
const SEPARATION_MIN_DE = 2;

export const MIN_SEPARATION_MAX_DELTA_E = 1;

export const MAX_SEPARATION_MAX_DELTA_E = 100;

/** Default hard fidelity boundary for a separated printable color. */
export const SEPARATION_MAX_DELTA_E = 6;

export function normalizeSeparationMaxDeltaE(value: unknown): number {
    const numeric = typeof value === 'number' ? value : Number.NaN;
    if (!Number.isFinite(numeric)) return SEPARATION_MAX_DELTA_E;
    return Math.max(
        MIN_SEPARATION_MAX_DELTA_E,
        Math.min(MAX_SEPARATION_MAX_DELTA_E, Math.round(numeric * 10) / 10)
    );
}

export const EXACT_ANCHOR_TARGET_DE = 0.25;

// Large enough that a sequence cannot beat a physically verified recipe merely
// by landing an unverified prefix on the same simulated Lab coordinate.
const MISSING_EXACT_ANCHOR_PENALTY = 20;

/** Maximum ΔE-equivalent cost added for a wholly uncertain predicted color. */
export const PREDICTION_UNCERTAINTY_PENALTY = 5;

export function predictionConfidenceValue(entry: AchievableColor): number {
    // Legacy/manual palettes without diagnostics retain their historical score.
    return Math.max(0, Math.min(1, entry.predictionConfidence?.confidence ?? 1));
}

export function exactAnchorMapping(
    palette: readonly AchievableColor[],
    target: WeightedLab
): MappedTarget | null {
    let bestIndex = -1;
    let bestDistance = Infinity;
    for (let index = 0; index < palette.length; index++) {
        const anchorTarget = palette[index].exactAnchorTargetLab;
        if (!anchorTarget) continue;
        const distance = optimizerColorDistance(anchorTarget, target);
        if (
            distance <= EXACT_ANCHOR_TARGET_DE &&
            (distance < bestDistance || (distance === bestDistance && index < bestIndex))
        ) {
            bestIndex = index;
            bestDistance = distance;
        }
    }
    if (bestIndex < 0) return null;
    return {
        target,
        paletteIndex: bestIndex,
        mappedLab: palette[bestIndex].lab,
        projectedHeight: palette[bestIndex].height,
    };
}

/**
 * Rectangular Hungarian assignment. Rows are targets and columns are distinct
 * printable colors (plus dummy columns when there are too few colors). Keeping
 * this deterministic is important because optimizer goldens and cache entries
 * depend on stable tie-breaking.
 */
function minimumCostAssignment(costs: readonly (readonly number[])[]): number[] {
    const rowCount = costs.length;
    if (rowCount === 0) return [];
    const columnCount = costs[0]?.length ?? 0;
    if (columnCount < rowCount) {
        throw new MessageError('messages:model.assignmentColumns');
    }

    const rowPotential = new Float64Array(rowCount + 1);
    const columnPotential = new Float64Array(columnCount + 1);
    const matchedRow = new Int32Array(columnCount + 1);
    const previousColumn = new Int32Array(columnCount + 1);
    const minimum = new Float64Array(columnCount + 1);
    const used = new Uint8Array(columnCount + 1);

    for (let row = 1; row <= rowCount; row++) {
        matchedRow[0] = row;
        let currentColumn = 0;
        minimum.fill(Infinity);
        used.fill(0);

        do {
            used[currentColumn] = 1;
            const currentRow = matchedRow[currentColumn];
            let delta = Infinity;
            let nextColumn = 0;
            for (let column = 1; column <= columnCount; column++) {
                if (used[column]) continue;
                const reducedCost =
                    costs[currentRow - 1][column - 1] -
                    rowPotential[currentRow] -
                    columnPotential[column];
                if (reducedCost < minimum[column] - 1e-12) {
                    minimum[column] = reducedCost;
                    previousColumn[column] = currentColumn;
                }
                if (
                    minimum[column] < delta - 1e-12 ||
                    (Math.abs(minimum[column] - delta) <= 1e-12 && column < nextColumn)
                ) {
                    delta = minimum[column];
                    nextColumn = column;
                }
            }
            for (let column = 0; column <= columnCount; column++) {
                if (used[column]) {
                    rowPotential[matchedRow[column]] += delta;
                    columnPotential[column] -= delta;
                } else {
                    minimum[column] -= delta;
                }
            }
            currentColumn = nextColumn;
        } while (matchedRow[currentColumn] !== 0);

        do {
            const previous = previousColumn[currentColumn];
            matchedRow[currentColumn] = matchedRow[previous];
            currentColumn = previous;
        } while (currentColumn !== 0);
    }

    const assignment = new Array<number>(rowCount).fill(-1);
    for (let column = 1; column <= columnCount; column++) {
        const row = matchedRow[column];
        if (row > 0) assignment[row - 1] = column - 1;
    }
    return assignment;
}

/**
 * Find the largest target-to-candidate matching whose every edge is inside the
 * hard separation boundary. Most optimizer candidates are infeasible; this
 * sparse check avoids paying for a full cubic cost assignment just to reject
 * them. Descending source weight makes the ordinary augmenting-path algorithm
 * choose the maximum-weight basis among maximum-cardinality matchings (the
 * matchable target sets form a transversal matroid).
 */
function maximumAcceptableMatching(
    distances: readonly (readonly number[])[],
    maximumDeltaE: number,
    uncertaintyPenalties: readonly number[],
    targets: readonly Pick<WeightedLab, 'weight'>[],
    workspace?: SequenceScoringWorkspace['separation']
): number[] {
    const targetCount = distances.length;
    const candidateCount = distances[0]?.length ?? 0;
    const acceptable = workspace?.acceptable ?? [];
    while (acceptable.length < targetCount) acceptable.push([]);
    acceptable.length = targetCount;
    for (let target = 0; target < targetCount; target++) {
        const row = distances[target];
        const candidates = acceptable[target];
        candidates.length = 0;
        for (let candidate = 0; candidate < row.length; candidate++) {
            if (row[candidate] <= maximumDeltaE) candidates.push(candidate);
        }
        candidates.sort(
            (left, right) =>
                row[left] +
                    uncertaintyPenalties[left] -
                    (row[right] + uncertaintyPenalties[right]) ||
                row[left] - row[right] ||
                left - right
        );
    }
    const targetOrder = workspace?.targetOrder ?? [];
    targetOrder.length = targetCount;
    for (let target = 0; target < targetCount; target++) targetOrder[target] = target;
    targetOrder.sort(
        (left, right) =>
            targets[right].weight - targets[left].weight ||
            acceptable[left].length - acceptable[right].length ||
            left - right
    );
    let candidateTarget = workspace?.candidateTarget ?? new Int32Array(candidateCount);
    let visitedGeneration = workspace?.visitedGeneration ?? new Uint32Array(candidateCount);
    if (candidateTarget.length < candidateCount) {
        candidateTarget = new Int32Array(candidateCount);
        if (workspace) workspace.candidateTarget = candidateTarget;
    }
    if (visitedGeneration.length < candidateCount) {
        visitedGeneration = new Uint32Array(candidateCount);
        if (workspace) workspace.visitedGeneration = visitedGeneration;
    }
    candidateTarget.fill(-1, 0, candidateCount);
    visitedGeneration.fill(0, 0, candidateCount);
    let generation = 0;

    const augment = (target: number): boolean => {
        for (const candidate of acceptable[target]) {
            if (visitedGeneration[candidate] === generation) continue;
            visitedGeneration[candidate] = generation;
            const incumbent = candidateTarget[candidate];
            if (incumbent < 0 || augment(incumbent)) {
                candidateTarget[candidate] = target;
                return true;
            }
        }
        return false;
    };

    for (const target of targetOrder) {
        generation++;
        augment(target);
    }

    const assignment = workspace?.assignment ?? [];
    assignment.length = targetCount;
    assignment.fill(-1);
    for (let candidate = 0; candidate < candidateCount; candidate++) {
        const target = candidateTarget[candidate];
        if (target >= 0) assignment[target] = candidate;
    }
    return assignment;
}

function preferTiedMember(candidate: AchievableColor, best: AchievableColor): boolean {
    if (Boolean(candidate.exactAnchorId) !== Boolean(best.exactAnchorId)) {
        return Boolean(candidate.exactAnchorId);
    }
    return predictionConfidenceValue(candidate) > predictionConfidenceValue(best);
}

/**
 * Globally assign source colors to distinct printable colors. Unlike the old
 * dominant-first greedy mapper, this considers every collision together and
 * treats an assignment outside the acceptable error boundary as unsatisfied.
 */
export function mapTargetsWithSeparation(
    palette: AchievableColor[],
    imageTargets: WeightedLab[],
    requestedMaximumDeltaE: number = SEPARATION_MAX_DELTA_E,
    workspace?: SequenceScoringWorkspace['separation']
): ColorSeparationMapping {
    const maximumAllowedDeltaE = normalizeSeparationMaxDeltaE(requestedMaximumDeltaE);
    if (imageTargets.length === 0 || palette.length === 0) {
        const satisfied = imageTargets.length === 0;
        const error = satisfied ? 0 : Infinity;
        return {
            mappedTargets: [],
            report: {
                requestedColorCount: imageTargets.length,
                printableColorCount: 0,
                assignedDistinctColorCount: 0,
                uniquelyPreservedWithinThresholdCount: 0,
                unacceptableColorCount: imageTargets.length,
                mappedWithinThresholdCount: 0,
                overThresholdColorCount: 0,
                unmappedColorCount: imageTargets.length,
                reusedPrintableColorCount: 0,
                maximumDeltaE: error,
                maximumPreservedDeltaE: error,
                preservedTargetWeight: 0,
                preservedWeightedMeanDeltaE: error,
                mergedColorCount: 0,
                maximumAllowedDeltaE,
                satisfied,
            },
        };
    }

    // Keep every physical member. A representative defines capacity, but must
    // never hide another member's feasible edge to a target at the hard limit.
    const distinct = workspace?.distinct ?? [];
    distinct.length = 0;
    for (let i = 0; i < palette.length; i++) {
        const entry = palette[i];
        if (entry.surfaceEligible === false) continue;
        const existingIndex = distinct.findIndex(
            (candidate) => optimizerColorDistance(candidate.lab, entry.lab) < SEPARATION_MIN_DE
        );
        if (existingIndex < 0) {
            distinct.push({ lab: entry.lab, members: [i] });
        } else {
            distinct[existingIndex].members.push(i);
        }
    }

    const paletteChromas = palette.map(({ lab }) => Math.hypot(lab.a, lab.b));
    const distances = workspace?.distances ?? [];
    while (distances.length < imageTargets.length) distances.push([]);
    distances.length = imageTargets.length;
    const memberIndices = workspace?.memberIndices ?? [];
    while (memberIndices.length < imageTargets.length) memberIndices.push([]);
    memberIndices.length = imageTargets.length;
    for (let targetIndex = 0; targetIndex < imageTargets.length; targetIndex++) {
        const row = distances[targetIndex];
        row.length = distinct.length;
        const target = imageTargets[targetIndex];
        const targetChroma = Math.hypot(target.a, target.b);
        memberIndices[targetIndex].length = distinct.length;
        for (let candidate = 0; candidate < distinct.length; candidate++) {
            const members = distinct[candidate].members;
            let bestIndex = members[0];
            let bestError = Infinity;
            for (const index of members) {
                const error = deltaE2000LabWithChroma(
                    palette[index].lab,
                    target,
                    paletteChromas[index],
                    targetChroma
                );
                if (
                    error < bestError ||
                    (error === bestError && preferTiedMember(palette[index], palette[bestIndex]))
                ) {
                    bestIndex = index;
                    bestError = error;
                }
            }
            row[candidate] = bestError;
            memberIndices[targetIndex][candidate] = bestIndex;
        }
    }
    const uncertaintyPenalties = workspace?.uncertaintyPenalties ?? [];
    uncertaintyPenalties.length = distinct.length;
    for (let candidate = 0; candidate < distinct.length; candidate++) {
        uncertaintyPenalties[candidate] =
            (1 - predictionConfidenceValue(palette[distinct[candidate].members[0]])) *
            PREDICTION_UNCERTAINTY_PENALTY;
    }
    const assignment = maximumAcceptableMatching(
        distances,
        maximumAllowedDeltaE,
        uncertaintyPenalties,
        imageTargets,
        workspace
    );
    const preservedTargetIndices: number[] = [];
    for (let index = 0; index < assignment.length; index++) {
        if (assignment[index] >= 0) preservedTargetIndices.push(index);
    }
    const acceptableMatchCount = preservedTargetIndices.length;

    // The sparse matcher establishes the maximum cardinality and which weighted
    // targets survive. Refine only that feasible subset globally so its unique
    // assignments minimize error without ever crossing the hard Delta E limit.
    if (preservedTargetIndices.length > 0) {
        const DISALLOWED_COST = 1_000_000_000;
        const costs = preservedTargetIndices.map((targetIndex) =>
            distinct.map((_, column) => {
                const deltaE = distances[targetIndex][column];
                if (deltaE > maximumAllowedDeltaE) return DISALLOWED_COST + column;
                return (
                    deltaE * Math.max(imageTargets[targetIndex].weight, Number.EPSILON) +
                    (1 - predictionConfidenceValue(palette[memberIndices[targetIndex][column]])) *
                        PREDICTION_UNCERTAINTY_PENALTY *
                        1e-9 +
                    column * 1e-12
                );
            })
        );
        const refined = minimumCostAssignment(costs);
        for (let index = 0; index < preservedTargetIndices.length; index++) {
            const targetIndex = preservedTargetIndices[index];
            const candidateColumn = refined[index];
            if (
                candidateColumn >= 0 &&
                candidateColumn < distinct.length &&
                distances[targetIndex][candidateColumn] <= maximumAllowedDeltaE
            ) {
                assignment[targetIndex] = candidateColumn;
            }
        }
    }

    const preservedMembers = workspace?.preservedMembers ?? new Map<number, number>();
    preservedMembers.clear();
    for (const targetIndex of preservedTargetIndices) {
        const candidateColumn = assignment[targetIndex];
        preservedMembers.set(candidateColumn, memberIndices[targetIndex][candidateColumn]);
    }

    const mappedTargets = workspace?.mappedTargets ?? [];
    mappedTargets.length = 0;
    let maximumDeltaE = 0;
    let maximumPreservedDeltaE = 0;
    let mappedWithinThresholdCount = 0;
    let preservedTargetWeight = 0;
    let preservedWeightedError = 0;

    for (let index = 0; index < imageTargets.length; index++) {
        const target = imageTargets[index];
        let candidateColumn = assignment[index];
        const preservedWithinThreshold = candidateColumn >= 0;
        let deltaE = Infinity;
        if (preservedWithinThreshold) {
            deltaE = distances[index][candidateColumn];
        } else {
            let nearestDistance = Infinity;
            for (const [column, memberIndex] of preservedMembers) {
                const member = palette[memberIndex];
                // A merged target must reuse the physical member selected for the surviving color.
                const error =
                    memberIndices[index][column] === memberIndex
                        ? distances[index][column]
                        : realizedColorError(member.lab, target);
                const distance =
                    error +
                    (1 - predictionConfidenceValue(member)) * PREDICTION_UNCERTAINTY_PENALTY;
                if (
                    distance < nearestDistance ||
                    (distance === nearestDistance && column < candidateColumn)
                ) {
                    nearestDistance = distance;
                    candidateColumn = column;
                    deltaE = error;
                }
            }
        }
        if (candidateColumn < 0) continue;
        const paletteIndex = preservedMembers.get(candidateColumn)!;
        const candidate = palette[paletteIndex];
        maximumDeltaE = Math.max(maximumDeltaE, deltaE);
        if (deltaE <= maximumAllowedDeltaE) mappedWithinThresholdCount++;
        if (preservedWithinThreshold) {
            maximumPreservedDeltaE = Math.max(maximumPreservedDeltaE, deltaE);
            preservedTargetWeight += target.weight;
            preservedWeightedError += deltaE * target.weight;
        }
        mappedTargets.push({
            target,
            paletteIndex,
            mappedLab: candidate.lab,
            projectedHeight: candidate.height,
            preservedWithinThreshold,
        });
    }

    const unmatchedColorCount = imageTargets.length - acceptableMatchCount;
    const unmappedColorCount = preservedMembers.size === 0 ? imageTargets.length : 0;
    const mergedColorCount = unmatchedColorCount - unmappedColorCount;
    return {
        mappedTargets,
        report: {
            requestedColorCount: imageTargets.length,
            printableColorCount: distinct.length,
            assignedDistinctColorCount: acceptableMatchCount,
            uniquelyPreservedWithinThresholdCount: acceptableMatchCount,
            unacceptableColorCount: unmatchedColorCount,
            mappedWithinThresholdCount,
            overThresholdColorCount: mappedTargets.length - mappedWithinThresholdCount,
            unmappedColorCount,
            reusedPrintableColorCount: mergedColorCount,
            maximumDeltaE: mappedTargets.length > 0 ? maximumDeltaE : Infinity,
            maximumPreservedDeltaE: acceptableMatchCount > 0 ? maximumPreservedDeltaE : Infinity,
            preservedTargetWeight,
            preservedWeightedMeanDeltaE:
                preservedTargetWeight > 0
                    ? preservedWeightedError / preservedTargetWeight
                    : Infinity,
            mergedColorCount,
            maximumAllowedDeltaE,
            satisfied: acceptableMatchCount === imageTargets.length,
        },
    };
}

/** Hard cap for the discrete post-projection neighborhood evaluated per target. */
export const HYBRID_RERANK_MAX_CANDIDATES = 12;

export const HYBRID_GLOBAL_FIRST_STAGE_CANDIDATES = 4;

/** Choose the lowest-cost realized printable color with a stable index tie-break. */
export function selectHybridPrintableCandidateIndex(
    palette: readonly AchievableColor[],
    target: Lab,
    candidateIndices: readonly number[]
): number {
    return selectHybridPrintableCandidate(palette, target, candidateIndices).paletteIndex;
}

/**
 * Build a stable, deduplicated shortlist around the fast projection result.
 * The selected snapped layer and its immediate printable neighbors always lead
 * the list; relevant flat-zone and transition-boundary nodes fill the remainder.
 */
export function collectHybridPrintableCandidateIndices(
    paletteLength: number,
    generatedIndex: number,
    relevantIndices: readonly number[]
): number[] {
    const candidateIndices: number[] = [];
    const addCandidate = (index: number) => {
        if (
            candidateIndices.length < HYBRID_RERANK_MAX_CANDIDATES &&
            index >= 0 &&
            index < paletteLength &&
            !candidateIndices.includes(index)
        ) {
            candidateIndices.push(index);
        }
    };
    addCandidate(generatedIndex);
    addCandidate(generatedIndex - 1);
    addCandidate(generatedIndex + 1);
    for (const index of relevantIndices) addCandidate(index);
    return candidateIndices;
}

function selectHybridPrintableCandidate(
    palette: readonly AchievableColor[],
    target: Lab,
    candidateIndices: readonly number[],
    prepared?: { chromas: number[]; uncertainty: number[] }
): { paletteIndex: number; realizedDeltaE?: number } {
    let paletteIndex = candidateIndices[0] ?? 0;
    let rerankedCost = Infinity;
    let realizedDeltaE: number | undefined;
    const targetChroma = prepared ? Math.hypot(target.a, target.b) : 0;
    for (const candidateIndex of candidateIndices) {
        const deltaE = prepared
            ? deltaE2000LabWithChroma(
                  palette[candidateIndex].lab,
                  target,
                  prepared.chromas[candidateIndex],
                  targetChroma
              )
            : realizedColorError(palette[candidateIndex].lab, target);
        const candidateCost =
            deltaE +
            (prepared?.uncertainty[candidateIndex] ??
                (1 - predictionConfidenceValue(palette[candidateIndex])) *
                    PREDICTION_UNCERTAINTY_PENALTY);
        if (
            candidateCost < rerankedCost - 1e-12 ||
            (Math.abs(candidateCost - rerankedCost) <= 1e-12 && candidateIndex < paletteIndex)
        ) {
            rerankedCost = candidateCost;
            paletteIndex = candidateIndex;
            realizedDeltaE = deltaE;
        }
    }
    return { paletteIndex, realizedDeltaE };
}

/** Gives the same mapping as `mapTargetsToPrintablePalette`, for the targets it was made with. */
export interface PaletteMatcher {
    /** The result is reused by the next call. */
    map(palette: readonly AchievableColor[]): MappedTarget[];
    /** CIEDE2000 of each mapping of the last call, in target order. */
    readonly realizedErrors: ArrayLike<number>;
}

/** Consecutive printable layers of nearly one color, which the preview draws as one flat zone. */
export interface PaletteNode {
    lab: Lab;
    minHeight: number;
    maxHeight: number;
    paletteIndex: number;
    firstPaletteIndex: number;
    lastPaletteIndex: number;
}

/**
 * Collapse consecutive near-identical layers into flat-zone nodes (ΔE<0.5),
 * matching ThreeDView. Each node keeps its height range and an averaged Lab.
 * `nodes` are the known ones of the lowest layers; the rest are added to them.
 */
export function collapsePalette(
    palette: readonly AchievableColor[],
    nodes: PaletteNode[] = []
): PaletteNode[] {
    const COLLAPSE_DE_SQ = 0.25; // 0.5^2
    let runStart = nodes.length > 0 ? nodes[nodes.length - 1].lastPaletteIndex + 1 : 0;
    for (let i = runStart + 1; i <= palette.length; i++) {
        let split = i === palette.length;
        if (!split) {
            const ref = palette[runStart].lab;
            const cur = palette[i].lab;
            const deSq = (cur.L - ref.L) ** 2 + (cur.a - ref.a) ** 2 + (cur.b - ref.b) ** 2;
            split = deSq >= COLLAPSE_DE_SQ;
        }
        if (split) {
            let sL = 0;
            let sa = 0;
            let sb = 0;
            for (let j = runStart; j < i; j++) {
                sL += palette[j].lab.L;
                sa += palette[j].lab.a;
                sb += palette[j].lab.b;
            }
            const n = i - runStart;
            let representativeIndex = runStart;
            for (let index = runStart + 1; index < i; index++) {
                const representative = palette[representativeIndex];
                const candidate = palette[index];
                if (
                    (candidate.exactAnchorId && !representative.exactAnchorId) ||
                    (Boolean(candidate.exactAnchorId) === Boolean(representative.exactAnchorId) &&
                        predictionConfidenceValue(candidate) >
                            predictionConfidenceValue(representative))
                ) {
                    representativeIndex = index;
                }
            }
            nodes.push({
                lab: { L: sL / n, a: sa / n, b: sb / n },
                minHeight: palette[runStart].height,
                maxHeight: palette[i - 1].height,
                paletteIndex: representativeIndex,
                firstPaletteIndex: runStart,
                lastPaletteIndex: i - 1,
            });
            runStart = i;
        }
    }
    return nodes;
}

/**
 * Map each weighted image target onto the printable palette exactly the way the
 * 3D preview does, so the optimizer scores the colors the model actually shows.
 *
 * The preview collapses consecutive same-color layers into flat-zone nodes and
 * projects each pixel onto that node/transition polyline. Scoring against the
 * raw per-layer polyline instead let the optimizer land a target on a one-layer
 * transition sliver — a color no pixel is ever assigned — and optimize that
 * fiction. Mirroring the collapse keeps the objective and the build consistent.
 */
export function mapTargetsToPrintablePalette(
    palette: AchievableColor[],
    imageTargets: WeightedLab[],
    options: {
        preserveSeparation?: boolean;
        separationMaxDeltaE?: number;
        /** Scorer-owned output, in target order; never retained across palettes. */
        realizedErrors?: number[];
    } = {}
): MappedTarget[] {
    const realizedErrors = options.realizedErrors;
    if (realizedErrors) realizedErrors.length = 0;
    if (palette.some((entry) => entry.surfaceEligible === false)) {
        const indices = palette.flatMap((entry, index) =>
            entry.surfaceEligible === false ? [] : [index]
        );
        return mapTargetsToPrintablePalette(
            indices.map((index) => palette[index]),
            imageTargets,
            options
        ).map((mapped) => ({ ...mapped, paletteIndex: indices[mapped.paletteIndex] }));
    }
    if (palette.length === 0) return [];

    // Separation mode: assign each distinct image color to a DISTINCT printable
    // color so perceptibly different colors never collapse to one flat surface.
    if (options.preserveSeparation) {
        return mapTargetsWithSeparation(palette, imageTargets, options.separationMaxDeltaE)
            .mappedTargets;
    }

    const prepared = {
        chromas: palette.map(({ lab }) => Math.hypot(lab.a, lab.b)),
        uncertainty: palette.map(
            (entry) => (1 - predictionConfidenceValue(entry)) * PREDICTION_UNCERTAINTY_PENALTY
        ),
    };

    const nodes = collapsePalette(palette);

    // Transition segments connect the end of one flat zone to the start of the
    // next, tracing the blend path through the printable layers between them.
    const segments = nodes.slice(0, -1).map((A, ni) => {
        const B = nodes[ni + 1];
        const dL = B.lab.L - A.lab.L;
        const da = B.lab.a - A.lab.a;
        const db = B.lab.b - A.lab.b;
        return {
            nodeIndex: ni,
            aL: A.lab.L,
            aa: A.lab.a,
            ab: A.lab.b,
            dL,
            da,
            db,
            lengthSquared: dL * dL + da * da + db * db,
            hStart: A.maxHeight,
            hEnd: B.minHeight,
        };
    });

    // Printable palettes are height-ordered. Resolve the first physical layer
    // at or above a projected height with a binary search instead of scanning
    // the full palette once for every target/transition pair. Keep the linear
    // fallback for callers that provide a legacy or synthetic unordered palette.
    const heightsAreOrdered = palette.every(
        (entry, index) => index === 0 || palette[index - 1].height <= entry.height
    );
    const hasExactAnchors = palette.some((entry) => entry.exactAnchorTargetLab !== undefined);
    const paletteIndexAtOrAboveHeight = (height: number): number => {
        if (!heightsAreOrdered) {
            const index = palette.findIndex((entry) => entry.height >= height);
            return index >= 0 ? index : palette.length - 1;
        }
        let low = 0;
        let high = palette.length;
        while (low < high) {
            const middle = low + ((high - low) >> 1);
            if (palette[middle].height >= height) high = middle;
            else low = middle + 1;
        }
        return low < palette.length ? low : palette.length - 1;
    };

    return imageTargets.map((target, targetIndex) => {
        if (hasExactAnchors) {
            const anchored = exactAnchorMapping(palette, target);
            if (anchored) return anchored;
        }
        let minimumSelectionCost = Infinity;
        let nodeMatch = 0;
        let onSegment = false;
        let segmentMatch = -1;
        let segmentHeight = nodes[0].minHeight;
        const projectedLab: Lab = { L: 0, a: 0, b: 0 };
        const firstStageCandidateIndices: number[] = [];
        const firstStageCandidateCosts: number[] = [];
        let firstStageCandidateCount = 0;
        let worstFirstStageCandidate = 0;
        const isWorseFirstStageCandidate = (left: number, right: number) =>
            firstStageCandidateCosts[left] > firstStageCandidateCosts[right] ||
            (firstStageCandidateCosts[left] === firstStageCandidateCosts[right] &&
                firstStageCandidateIndices[left] > firstStageCandidateIndices[right]);

        // Nearest flat-zone node by color.
        for (let ni = 0; ni < nodes.length; ni++) {
            const candidateIndex = nodes[ni].paletteIndex;
            const selectionCost =
                optimizerColorDistance(nodes[ni].lab, target) +
                prepared.uncertainty[candidateIndex];
            if (firstStageCandidateCount < HYBRID_GLOBAL_FIRST_STAGE_CANDIDATES) {
                firstStageCandidateIndices.push(candidateIndex);
                firstStageCandidateCosts.push(selectionCost);
                if (
                    isWorseFirstStageCandidate(firstStageCandidateCount, worstFirstStageCandidate)
                ) {
                    worstFirstStageCandidate = firstStageCandidateCount;
                }
                firstStageCandidateCount++;
            } else if (
                selectionCost < firstStageCandidateCosts[worstFirstStageCandidate] ||
                (selectionCost === firstStageCandidateCosts[worstFirstStageCandidate] &&
                    candidateIndex < firstStageCandidateIndices[worstFirstStageCandidate])
            ) {
                firstStageCandidateIndices[worstFirstStageCandidate] = candidateIndex;
                firstStageCandidateCosts[worstFirstStageCandidate] = selectionCost;
                worstFirstStageCandidate = 0;
                for (let position = 1; position < firstStageCandidateCount; position++) {
                    if (isWorseFirstStageCandidate(position, worstFirstStageCandidate)) {
                        worstFirstStageCandidate = position;
                    }
                }
            }
            if (selectionCost < minimumSelectionCost) {
                minimumSelectionCost = selectionCost;
                nodeMatch = ni;
                onSegment = false;
            }
        }

        // Refine against the closest point on each transition segment.
        for (let segmentIndex = 0; segmentIndex < segments.length; segmentIndex++) {
            const seg = segments[segmentIndex];
            const lengthSquared = seg.lengthSquared;
            if (lengthSquared < 0.01) continue;
            const t = Math.max(
                0,
                Math.min(
                    1,
                    ((target.L - seg.aL) * seg.dL +
                        (target.a - seg.aa) * seg.da +
                        (target.b - seg.ab) * seg.db) /
                        lengthSquared
                )
            );
            projectedLab.L = seg.aL + t * seg.dL;
            projectedLab.a = seg.aa + t * seg.da;
            projectedLab.b = seg.ab + t * seg.db;
            const projectedDistance = optimizerColorDistance(target, projectedLab);
            const projectedHeight = seg.hStart + t * (seg.hEnd - seg.hStart);
            const paletteIndex = paletteIndexAtOrAboveHeight(projectedHeight);
            const selectionCost = projectedDistance + prepared.uncertainty[paletteIndex];
            if (selectionCost < minimumSelectionCost) {
                minimumSelectionCost = selectionCost;
                onSegment = true;
                segmentMatch = segmentIndex;
                segmentHeight = projectedHeight;
            }
        }

        // Keep the fast CIE76 projection as candidate generation, then rerank a
        // bounded discrete neighborhood using the same realized CIEDE2000 and
        // confidence signal as optimizer scoring. Globally close printable
        // layers lead the supplemental candidates so the neighborhood is not
        // trapped around one continuous projection.
        const generatedIndex = onSegment
            ? paletteIndexAtOrAboveHeight(segmentHeight)
            : nodes[nodeMatch].paletteIndex;
        const relevantIndices = firstStageCandidateIndices;

        const addNodeCandidates = (nodeIndex: number) => {
            const node = nodes[nodeIndex];
            if (!node) return;
            relevantIndices.push(node.paletteIndex, node.firstPaletteIndex, node.lastPaletteIndex);
        };
        addNodeCandidates(nodeMatch);
        if (segmentMatch >= 0) {
            const segment = segments[segmentMatch];
            addNodeCandidates(segment.nodeIndex);
            addNodeCandidates(segment.nodeIndex + 1);
        }
        const candidateIndices = collectHybridPrintableCandidateIndices(
            palette.length,
            generatedIndex,
            relevantIndices
        );

        const { paletteIndex, realizedDeltaE } = selectHybridPrintableCandidate(
            palette,
            target,
            candidateIndices,
            prepared
        );
        if (realizedErrors && realizedDeltaE !== undefined) {
            realizedErrors[targetIndex] = realizedDeltaE;
        }
        return {
            target,
            paletteIndex,
            mappedLab: palette[paletteIndex].lab,
            projectedHeight: palette[paletteIndex].height,
        };
    });
}

export function weightedErrorPercentileFromOrdered(
    ordered: Array<{ value: number; weight: number }>,
    quantile: number,
    totalWeight: number
): number {
    const threshold = totalWeight * quantile;
    let cumulative = 0;
    for (const sample of ordered) {
        cumulative += sample.weight;
        if (cumulative >= threshold) return sample.value;
    }
    return ordered[ordered.length - 1].value;
}

/** What the percentile below looks at first: bands of this many per unit of error. */
const ERROR_BANDS_PER_UNIT = 4;
const errorBands = new Float64Array(256);

/**
 * The same as sorting all samples and using `weightedErrorPercentileFromOrdered`, but it only sorts
 * the band of errors the percentile falls in. Weights are then added in another order, which can
 * change the last digits of a sum, so a close call sorts everything after all.
 */
export function weightedErrorPercentileInPlace(
    samples: Array<{ value: number; weight: number }>,
    quantile: number,
    totalWeight: number
): number {
    const byValue = (left: { value: number }, right: { value: number }) => left.value - right.value;
    const bandOf = (value: number) =>
        Math.min(errorBands.length - 1, Math.floor(value * ERROR_BANDS_PER_UNIT));
    const threshold = totalWeight * quantile;
    const closeCall = totalWeight * 1e-9;
    errorBands.fill(0);
    for (const { value, weight } of samples) errorBands[bandOf(value)] += weight;
    let band = 0;
    let cumulative = 0;
    while (band < errorBands.length - 1 && cumulative + errorBands[band] < threshold) {
        cumulative += errorBands[band++];
    }
    if (threshold - cumulative > closeCall) {
        for (const { value, weight } of samples
            .filter((sample) => bandOf(sample.value) === band)
            .sort(byValue)) {
            cumulative += weight;
            if (Math.abs(cumulative - threshold) <= closeCall) break;
            if (cumulative > threshold) return value;
        }
    }
    return weightedErrorPercentileFromOrdered(samples.sort(byValue), quantile, totalWeight);
}

/** Weight applied to the weighted-p95 realized-error tail in the objective. */
export const REALIZED_ERROR_TAIL_WEIGHT = 0.5;

/** Percentile used for the realized-error tail term. */
export const REALIZED_ERROR_TAIL_PERCENTILE = 0.95;

/** Detail coverage: targets within this realized error are treated as retained. */
export const DETAIL_COVERAGE_DE = 6;

/** Prefer stacks that retain more weighted source-color detail. */
export const DETAIL_COVERAGE_PENALTY = 8;

/** A printable palette entry counts as "used" if a target lands within this ΔE00. */
export const USEFUL_PALETTE_MATCH_DE = 8;

/** Keep local proof preferences meaningful without overwhelming measured color error. */
const LOCAL_APPEARANCE_PREFERENCE_WEIGHT = 6;

/** What each printable layer adds to the score. */
export const LAYER_PENALTY = 0.005;

/** What a layer adds on top when it is not a decent match for any target. */
export const WASTED_LAYER_PENALTY = 0.015;

/** Palette Proof comparisons only influence nearby target colors. */
const LOCAL_APPEARANCE_TARGET_SIGMA = 12;

function localAppearancePreference(entry: AchievableColor, target: Lab): number {
    if (!entry.localPreferences?.length) return 0;
    let signed = 0;
    let influence = 0;
    for (const preference of entry.localPreferences) {
        const distance = optimizerColorDistance(preference.targetLab, target);
        const locality = Math.exp(-0.5 * (distance / LOCAL_APPEARANCE_TARGET_SIGMA) ** 2);
        const weight = preference.confidence * locality;
        signed += preference.preference * weight;
        influence += weight;
    }
    if (influence <= 0) return 0;
    // Repeated agreeing neighborhoods reinforce each other, but the bounded
    // signal cannot dominate actual CIEDE2000 error or exact-anchor constraints.
    return Math.max(-1, Math.min(1, signed));
}

export interface SequenceScoreEvaluation {
    score: number;
    /** Total printable layers in the simulated candidate. */
    printableLayerCount: number;
    /** Total filament occurrences in the candidate sequence. */
    filamentOccurrenceCount?: number;
    /** Layers at or below the highest uniquely preserved mapping. */
    usedPrintableLayerCount?: number;
    /** Filament occurrences at or below the highest uniquely preserved mapping. */
    usedFilamentOccurrenceCount?: number;
    /** Repeated occurrences within the physically used prefix. */
    usedExtraRepeatCount?: number;
    /** Highest uniquely preserved printable surface. */
    usedHeight?: number;
    separation?: ColorSeparationReport;
}

/**
 * Score a filament sequence against weighted image target colors.
 *
 * The score combines:
 * 1. Preview-realized color accuracy — project each target onto the printable
 *    Lab path, snap to the layer the preview renders, and measure the visible
 *    error in CIEDE2000. The objective uses the weighted mean plus a weighted
 *    p95 tail, so a few rare but conspicuous colors cannot be abandoned to
 *    lower the average. Dominant image colors carry more weight.
 * 2. Prediction uncertainty — penalizes colors far from measurements,
 *    unsupported by agreeing neighbors, or weak under cross-validation.
 * 3. Height spread — penalizes when distinct image colors collapse to
 *    the same height (leading to flat surfaces).
 * 4. Total layer count — penalizes the raw number of layers in the palette.
 *    This punishes sequences with expensive transitions between dissimilar
 *    colors (e.g., yellow→purple takes many layers to transition, vs
 *    yellow→orange which is quick). More layers = taller model.
 * 5. Transition waste — penalizes palette layers that don't closely match
 *    any target color. These are "wasted" intermediate layers that exist
 *    only as transitions and contribute no useful color to the image.
 */
export function evaluateSequenceAgainstImage(
    palette: AchievableColor[],
    imageTargets: WeightedLab[],
    options: {
        preserveSeparation?: boolean;
        separationMaxDeltaE?: number;
        exactAnchorTargets?: readonly Lab[];
        exactAnchorTargetSet?: ReadonlySet<WeightedLab>;
        workspace?: SequenceScoringWorkspace;
        /** Maps `imageTargets` instead of `mapTargetsToPrintablePalette`, faster over many calls. */
        matcher?: PaletteMatcher;
    } = {}
): SequenceScoreEvaluation {
    if (palette.length === 0 || imageTargets.length === 0) {
        return { score: Infinity, printableLayerCount: palette.length };
    }

    const separation = options.preserveSeparation
        ? mapTargetsWithSeparation(
              palette,
              imageTargets,
              options.separationMaxDeltaE,
              options.workspace?.separation
          )
        : undefined;
    const mapped =
        separation?.mappedTargets ??
        options.matcher?.map(palette) ??
        mapTargetsToPrintablePalette(palette, imageTargets, {
            ...options,
            realizedErrors: options.workspace?.realizedErrors,
        });
    const realizedErrors: ArrayLike<number> | undefined = separation
        ? undefined
        : (options.matcher ?? options.workspace)?.realizedErrors;

    const physicallyUsedMappings = separation
        ? mapped.filter((entry) => entry.preservedWithinThreshold === true)
        : mapped;
    const highestUsedPaletteIndex = physicallyUsedMappings.reduce(
        (highest, entry) => Math.max(highest, entry.paletteIndex),
        -1
    );
    const usedPrintableLayerCount =
        highestUsedPaletteIndex >= 0 ? highestUsedPaletteIndex + 1 : palette.length;
    const highestUsedEntry = palette[highestUsedPaletteIndex];
    const usedFilamentOccurrenceCount =
        highestUsedEntry?.zoneIndex !== undefined
            ? highestUsedEntry.zoneIndex + 1
            : physicallyUsedMappings.length > 0
              ? undefined
              : 0;
    let usedExtraRepeatCount: number | undefined;
    if (usedFilamentOccurrenceCount !== undefined && usedFilamentOccurrenceCount > 0) {
        const usedFilamentIds = new Map<number, string>();
        for (let index = 0; index <= highestUsedPaletteIndex; index++) {
            const entry = palette[index];
            if (entry.zoneIndex !== undefined && entry.filamentId !== undefined) {
                usedFilamentIds.set(entry.zoneIndex, entry.filamentId);
            }
        }
        usedExtraRepeatCount = usedFilamentOccurrenceCount - new Set(usedFilamentIds.values()).size;
    }
    const physicalUsage = {
        usedPrintableLayerCount,
        ...(usedFilamentOccurrenceCount !== undefined ? { usedFilamentOccurrenceCount } : {}),
        ...(usedExtraRepeatCount !== undefined ? { usedExtraRepeatCount } : {}),
        ...(highestUsedEntry ? { usedHeight: highestUsedEntry.height } : {}),
    };

    // 1. Weighted realized color error (CIEDE2000), with a p95 tail term so a
    //    few rare conspicuous colors cannot be sacrificed to lower the mean.
    let weightedErrorSum = 0;
    let totalWeight = 0;
    const errorSamples = options.workspace?.errorSamples ?? [];
    errorSamples.length = 0;
    const bestMatchHeightKeys = options.workspace?.bestMatchHeightKeys ?? new Set<number>();
    bestMatchHeightKeys.clear();
    const usedPaletteEntries = options.workspace?.usedPaletteEntries ?? new Set<number>();
    usedPaletteEntries.clear();
    let detailCoveredWeight = 0;
    let missingExactAnchorWeight = 0;
    let localPreferenceSum = 0;
    let weightedUncertaintySum = 0;

    for (let index = 0; index < mapped.length; index++) {
        const entry = mapped[index];
        // The winning rerank already computed this exact value. Separation and
        // exact-anchor mappings fall back to the original full calculation.
        const realizedDeltaE =
            realizedErrors?.[index] ?? realizedColorError(entry.mappedLab, entry.target);
        const weight = entry.target.weight;
        weightedErrorSum += realizedDeltaE * weight;
        totalWeight += weight;
        errorSamples.push({ value: realizedDeltaE, weight });
        bestMatchHeightKeys.add(Math.round(entry.projectedHeight * 100));
        if (realizedDeltaE <= DETAIL_COVERAGE_DE) detailCoveredWeight += weight;
        // Mark this palette entry as useful if its printable color is a decent match.
        if (realizedDeltaE < USEFUL_PALETTE_MATCH_DE) usedPaletteEntries.add(entry.paletteIndex);
        const expectedAnchor = options.exactAnchorTargetSet
            ? options.exactAnchorTargetSet.has(entry.target)
            : options.exactAnchorTargets?.some(
                  (target) => optimizerColorDistance(target, entry.target) <= EXACT_ANCHOR_TARGET_DE
              );
        const realizedAnchor = palette[entry.paletteIndex].exactAnchorTargetLab;
        if (
            expectedAnchor &&
            (!realizedAnchor ||
                optimizerColorDistance(realizedAnchor, entry.target) > EXACT_ANCHOR_TARGET_DE)
        ) {
            missingExactAnchorWeight += weight;
        }
        localPreferenceSum +=
            localAppearancePreference(palette[entry.paletteIndex], entry.target) * weight;
        weightedUncertaintySum +=
            (1 - predictionConfidenceValue(palette[entry.paletteIndex])) * weight;
    }

    if (totalWeight <= 0) {
        return {
            score: Infinity,
            printableLayerCount: palette.length,
            ...physicalUsage,
            separation: separation?.report,
        };
    }

    const weightedMean = weightedErrorSum / totalWeight;
    const weightedTail = weightedErrorPercentileInPlace(
        errorSamples,
        REALIZED_ERROR_TAIL_PERCENTILE,
        totalWeight
    );
    let score = weightedMean + REALIZED_ERROR_TAIL_WEIGHT * weightedTail;
    score += (1 - detailCoveredWeight / totalWeight) * DETAIL_COVERAGE_PENALTY;
    score += (missingExactAnchorWeight / totalWeight) * MISSING_EXACT_ANCHOR_PENALTY;
    score += (localPreferenceSum / totalWeight) * LOCAL_APPEARANCE_PREFERENCE_WEIGHT;
    score += (weightedUncertaintySum / totalWeight) * PREDICTION_UNCERTAINTY_PENALTY;

    if (separation && !separation.report.satisfied) {
        const missingDistinct =
            separation.report.requestedColorCount - separation.report.assignedDistinctColorCount;
        const excessError = Math.max(
            0,
            separation.report.maximumDeltaE - separation.report.maximumAllowedDeltaE
        );
        // Keep a scalar energy for simulated-annealing exploration and legacy
        // score reporting. Final candidate ordering uses the explicit
        // lexicographic comparator in optimizer.ts.
        score +=
            missingDistinct * 10_000_000 +
            separation.report.unacceptableColorCount * 1_000_000 +
            excessError * 10_000;
    }

    // 3. Height spread penalty: penalize when distinct image colors
    //    collapse to the same height (leading to flat surfaces).
    if (mapped.length > 1 && palette.length > 1) {
        const totalModelHeight = palette[palette.length - 1].height - palette[0].height;
        if (totalModelHeight > 0) {
            const spreadRatio = bestMatchHeightKeys.size / imageTargets.length;
            score += 1 - spreadRatio;
        }
    }

    // 4. Total layer count penalty: raw palette size reflects actual model height.
    //    A sequence with expensive transitions (dissimilar hues) produces many
    //    layers; smooth transitions (similar hues) produce few.
    //    This is deliberately small so color accuracy remains the deciding factor.
    score += palette.length * LAYER_PENALTY;

    // 5. Transition waste penalty: palette entries not matched by any target.
    //    If a printable palette entry is not the best match for any image target,
    //    the transition height that produced it is wasted model space.
    if (palette.length > 1) {
        const wastedEntries = palette.length - usedPaletteEntries.size;
        score += wastedEntries * WASTED_LAYER_PENALTY;
    }

    return {
        score,
        printableLayerCount: palette.length,
        ...physicalUsage,
        separation: separation?.report,
    };
}
