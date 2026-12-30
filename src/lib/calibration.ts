/**
 * Frontlit filament calibration.
 *
 * Camera-free workflow: the user prints a wedge of 1..N filament layers over a
 * black base plus a fully-opaque reference patch, then reports the single layer
 * count at which the wedge first becomes indistinguishable from the reference.
 * That one integer is converted to a frontlit Transmission Distance (TD) here.
 *
 * The "indistinguishable" judgment is a perceptual just-noticeable difference, so
 * opacity is defined the same way: the transmission `T*` at which the over-black
 * blend sits exactly `jnd` ΔE00 from the opaque filament color. `T*` depends only
 * on the filament color and the JND (not on TD), so it is a per-color "effective
 * opacity transmission" — `TD = -d_opaque / log10(T*)` recovers the Beer-Lambert
 * form with a principled, color-aware constant instead of a hand-picked number.
 */

import {
    blendSrgbChannel,
    linearChannelToSrgb,
    parseHexRgb,
    rgbToLab,
    srgbChannelToLinear,
    srgbChannelsToLab,
} from './colorSpace.ts';
import { deltaE2000, deltaE2000LabWithinRadius } from './colorDifference.ts';
import { messageCode } from './messageCode.ts';
import { createYielder } from './yield.ts';
import type { MessageCode } from '../types/index.ts';
import type {
    CalibrationRgb,
    FrontlitCalibration,
    FrontlitCalibrationFitDiagnostics,
    FrontlitCalibrationRead,
    FrontlitChannelSource,
    FrontlitOpticsSource,
} from '../types/index.ts';

/** Defined in src/types so the shared types module never imports from lib. */
export type {
    CalibrationRgb,
    FrontlitCalibration,
    FrontlitCalibrationFitDiagnostics,
    FrontlitCalibrationRead,
    FrontlitChannelSource,
    FrontlitOpticsSource,
};

export type FrontlitCalibrationResult =
    | { ok: true; calibration: FrontlitCalibration }
    | { ok: false; error: MessageCode };

export interface FrontlitCalibrationInput {
    filamentColor: string;
    opacityLayers?: number;
    layerHeight: number;
    firstLayerHeight: number;
    /** Base color the wedge prints over (hex). Defaults to black. */
    baseColor?: string;
    /** Multi-base reads for the same filament. The first read is the compatibility anchor. */
    reads?: FrontlitCalibrationRead[];
    /** Highest layer count printed on the wedge; used to flag clipped reads. */
    maxLayers?: number;
    jnd?: number;
    jndSource?: 'default' | 'session-fit';
    notes?: string;
}

export interface FrontlitCalibrationSessionInput {
    filaments: FrontlitCalibrationInput[];
    /** Highest layer count printed on the wedge; used for JND fit bounds and confidence. */
    maxLayers?: number;
}

export interface FrontlitCalibrationSessionResult {
    jnd: number;
    jndSource: 'default' | 'session-fit';
    results: FrontlitCalibrationResult[];
    residual: number;
}

export interface FrontlitCalibrationReadDiagnostics {
    baseColor: string;
    observedOpacityLayers: number;
    predictedOpacityThreshold: number | null;
    predictedOpacityLayers: number | null;
    observedMergeLayers?: number;
    predictedMergeLayers?: number;
}

export interface FrontlitCalibrationDiagnostics {
    active: boolean;
    channelSource: FrontlitChannelSource | 'none';
    storedChannelSource?: FrontlitChannelSource;
    quickTd: CalibrationRgb;
    resolvedTd: CalibrationRgb;
    selectivityStrength?: number;
    selectivityRange?: [number, number];
    opacityRmsLayers?: number;
    mergeRmsLayers?: number;
    reads: FrontlitCalibrationReadDiagnostics[];
}

// ============================================================================
// Constants
// ============================================================================

/** Default base the calibration wedge prints on (black). */
export const FRONTLIT_BASE: CalibrationRgb = [0, 0, 0];
export const FRONTLIT_BASE_HEX = '#000000';

/**
 * Perceptual just-noticeable difference (CIEDE2000) defining "indistinguishable
 * from the opaque reference patch." ~1 is the textbook JND; 2 is forgiving for
 * real room-light viewing. This is a human-vision constant, NOT fit to any
 * filament — per-filament optics come from the read. Tune against physical
 * frontlit prints.
 */
export const OPACITY_JND = 2.0;

/**
 * Conversion factor between conventional (backlit/lithophane) Transmission
 * Distance values and the frontlit hiding distance the app stores and
 * simulates with. Used only when converting user-entered conventional TD
 * values and when migrating pre-v2 persisted profiles; the runtime pipeline
 * consumes hiding distances directly. Empirically validated: measured hiding
 * distances of a physical 8-filament set landed at ≈ backlit TD × 0.1.
 */
export const FRONTLIT_TD_SCALE = 0.1;

/**
 * Smallest hiding distance a user can type. Uncalibrated filaments are simulated
 * with the typed value, so this is also the floor for their channel HDs.
 */
export const MIN_HIDING_DISTANCE = 0.01;
/**
 * Calibration fit bound, kept for wedge fits and stored calibrations, which
 * stay at or above it. Typed values are not raised to it.
 */
const FRONTLIT_TD_MIN = 0.05;
const FRONTLIT_TD_MAX = 12.0;
const JND_FIT_MIN = 1.0;
const JND_FIT_MAX = 3.0;
const DEFAULT_PREDICT_MAX_LAYERS = 240;
const QUICK_SELECTIVITY_STRENGTH = 0.5;
const MAX_WEDGE_SELECTIVITY_STRENGTH = 1.25;
/** Residual, in layers, of a read whose base the filament cannot be told apart from. */
const UNUSABLE_READ_RESIDUAL = 50;
/** Coarse grid points this close to the best residual count towards the selectivity range. */
const FEASIBLE_RESIDUAL_MARGIN = 0.01;
/**
 * A session fit asks for about 20 fits per filament, one for each JND it tries. They all have to
 * stay cached, or changing one reading fits every other filament again. This holds roughly 200
 * filaments, a few hundred bytes per fit.
 */
const MAX_CALIBRATION_FIT_CACHE_ENTRIES = 4096;
/** How long the sliced session fit works before it lets the page respond. */
const SESSION_FIT_SLICE_MS = 12;

const CONFIDENCE_THRESHOLD_EXCELLENT = 0.9;
const CONFIDENCE_THRESHOLD_GOOD = 0.7;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/**
 * A calibration records filament colors as the profile writes them, so `#rgb` counts as its
 * `#rrggbb` form. Unlike the shared `parseHexRgb`, stored colors may not have spaces around them.
 */
function hexToRgb(hex: string): CalibrationRgb | null {
    return hex === hex.trim() ? parseHexRgb(hex) : null;
}

const isFinitePositive = (value: unknown): value is number =>
    typeof value === 'number' && Number.isFinite(value) && value > 0;

const isFiniteFrontlitTd = (value: unknown): value is number =>
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= FRONTLIT_TD_MIN &&
    value <= FRONTLIT_TD_MAX;

type ReadResidualMode = 'interval' | 'center';

function sanitizeCalibrationRgb(value: unknown): CalibrationRgb | undefined {
    if (!Array.isArray(value) || value.length !== 3) return undefined;
    const [r, g, b] = value;
    if (!isFiniteFrontlitTd(r) || !isFiniteFrontlitTd(g) || !isFiniteFrontlitTd(b)) {
        return undefined;
    }
    return [r, g, b];
}

function sanitizeCalibrationRead(value: unknown): FrontlitCalibrationRead | undefined {
    if (!value || typeof value !== 'object') return undefined;
    const candidate = value as Record<string, unknown>;
    if (
        typeof candidate.baseColor !== 'string' ||
        !hexToRgb(candidate.baseColor) ||
        typeof candidate.opacityLayers !== 'number' ||
        !Number.isFinite(candidate.opacityLayers) ||
        candidate.opacityLayers < 1
    ) {
        return undefined;
    }
    const read: FrontlitCalibrationRead = {
        baseColor: candidate.baseColor,
        opacityLayers: candidate.opacityLayers,
    };
    if (candidate.mergeLayers !== undefined) {
        if (
            typeof candidate.mergeLayers !== 'number' ||
            !Number.isFinite(candidate.mergeLayers) ||
            candidate.mergeLayers < 1
        ) {
            return undefined;
        }
        read.mergeLayers = candidate.mergeLayers;
    }
    return read;
}

/**
 * Accept only the camera-free frontlit calibration shape. Older backlit photo
 * calibrations are intentionally stripped on load rather than migrated.
 */
export function sanitizeFrontlitCalibration(value: unknown): FrontlitCalibration | undefined {
    if (!value || typeof value !== 'object') return undefined;
    const candidate = value as Record<string, unknown>;
    if (candidate.basis !== 'frontlit') return undefined;
    if (
        typeof candidate.opacityLayers !== 'number' ||
        !Number.isFinite(candidate.opacityLayers) ||
        candidate.opacityLayers < 1
    ) {
        return undefined;
    }
    if (!isFinitePositive(candidate.layerHeight)) return undefined;
    if (!isFinitePositive(candidate.firstLayerHeight)) return undefined;
    if (!isFiniteFrontlitTd(candidate.tdSingleValue)) return undefined;
    if (!isFinitePositive(candidate.jnd)) return undefined;
    if (typeof candidate.baseColor !== 'string' || !hexToRgb(candidate.baseColor)) {
        return undefined;
    }
    if (typeof candidate.confidence !== 'number' || !Number.isFinite(candidate.confidence)) {
        return undefined;
    }
    if (
        typeof candidate.calibrationDate !== 'string' ||
        !Number.isFinite(new Date(candidate.calibrationDate).getTime())
    ) {
        return undefined;
    }

    const td = sanitizeCalibrationRgb(candidate.td);
    if (!td) return undefined;

    const sanitized: FrontlitCalibration = {
        opacityLayers: candidate.opacityLayers,
        layerHeight: candidate.layerHeight,
        firstLayerHeight: candidate.firstLayerHeight,
        td,
        tdSingleValue: candidate.tdSingleValue,
        jnd: candidate.jnd,
        baseColor: candidate.baseColor,
        confidence: clamp(candidate.confidence, 0, 1),
        basis: 'frontlit',
        calibrationDate: candidate.calibrationDate,
    };
    if (candidate.reads !== undefined) {
        if (!Array.isArray(candidate.reads)) return undefined;
        const reads = candidate.reads.map(sanitizeCalibrationRead);
        if (reads.some((read) => !read)) return undefined;
        sanitized.reads = reads as FrontlitCalibrationRead[];
        if (sanitized.reads.length === 0) return undefined;
    }
    if (
        candidate.channelSource === 'heuristic' ||
        candidate.channelSource === 'constrained' ||
        candidate.channelSource === 'measured'
    ) {
        sanitized.channelSource = candidate.channelSource;
    } else if (candidate.channelSource !== undefined) {
        return undefined;
    }
    if (candidate.jndSource === 'default' || candidate.jndSource === 'session-fit') {
        sanitized.jndSource = candidate.jndSource;
    } else if (candidate.jndSource !== undefined) {
        return undefined;
    }
    if (candidate.fitModelVersion !== undefined) {
        if (candidate.fitModelVersion !== 'selectivity-v1') return undefined;
        sanitized.fitModelVersion = candidate.fitModelVersion;
    }
    if (candidate.fitDiagnostics !== undefined) {
        if (!candidate.fitDiagnostics || typeof candidate.fitDiagnostics !== 'object') {
            return undefined;
        }
        const diagnostics = candidate.fitDiagnostics as Record<string, unknown>;
        const range = diagnostics.selectivityRange;
        if (
            diagnostics.modelVersion !== 'selectivity-v1' ||
            typeof diagnostics.quickSelectivityStrength !== 'number' ||
            !Number.isFinite(diagnostics.quickSelectivityStrength) ||
            typeof diagnostics.selectivityStrength !== 'number' ||
            !Number.isFinite(diagnostics.selectivityStrength) ||
            !Array.isArray(range) ||
            range.length !== 2 ||
            range.some((entry) => typeof entry !== 'number' || !Number.isFinite(entry)) ||
            typeof diagnostics.opacityRmsLayers !== 'number' ||
            !Number.isFinite(diagnostics.opacityRmsLayers) ||
            typeof diagnostics.mergeReadCount !== 'number' ||
            !Number.isInteger(diagnostics.mergeReadCount) ||
            diagnostics.mergeReadCount < 0 ||
            (diagnostics.mergeRmsLayers !== undefined &&
                (typeof diagnostics.mergeRmsLayers !== 'number' ||
                    !Number.isFinite(diagnostics.mergeRmsLayers)))
        ) {
            return undefined;
        }
        sanitized.fitDiagnostics = {
            modelVersion: 'selectivity-v1',
            quickSelectivityStrength: diagnostics.quickSelectivityStrength,
            selectivityStrength: diagnostics.selectivityStrength,
            selectivityRange: [range[0] as number, range[1] as number],
            opacityRmsLayers: diagnostics.opacityRmsLayers,
            mergeReadCount: diagnostics.mergeReadCount,
            ...(typeof diagnostics.mergeRmsLayers === 'number'
                ? { mergeRmsLayers: diagnostics.mergeRmsLayers }
                : {}),
        };
    }
    if (candidate.filamentColor !== undefined) {
        if (typeof candidate.filamentColor !== 'string' || !hexToRgb(candidate.filamentColor)) {
            return undefined;
        }
        sanitized.filamentColor = candidate.filamentColor;
    }
    if (typeof candidate.notes === 'string') sanitized.notes = candidate.notes;
    return sanitized;
}

/**
 * The calibration that currently applies to a filament: a valid frontlit
 * record whose calibrated swatch color still matches the filament's color.
 * Editing the swatch deactivates the calibration (measurements belong to the
 * previous material) and reverting the color reactivates it. Records without
 * a stored color (pre-field) are treated as matching.
 */
export function activeFrontlitCalibration(filament: {
    color: string;
    calibration?: unknown;
}): FrontlitCalibration | undefined {
    const calibration = sanitizeFrontlitCalibration(filament.calibration);
    if (!calibration) return undefined;
    if (calibration.filamentColor === undefined) return calibration;
    const calibrated = hexToRgb(calibration.filamentColor);
    const current = hexToRgb(filament.color);
    if (!calibrated || !current) return undefined;
    return calibrated[0] === current[0] &&
        calibrated[1] === current[1] &&
        calibrated[2] === current[2]
        ? calibration
        : undefined;
}

// ============================================================================
// Opacity-read calibration
// ============================================================================

function blendOverBase(
    filamentRgb: CalibrationRgb,
    transmission: number,
    base: CalibrationRgb = FRONTLIT_BASE
): CalibrationRgb {
    return [
        blendSrgbChannel(base[0], filamentRgb[0], transmission),
        blendSrgbChannel(base[1], filamentRgb[1], transmission),
        blendSrgbChannel(base[2], filamentRgb[2], transmission),
    ];
}

function blendOverBaseWithTds(
    filamentRgb: CalibrationRgb,
    td: CalibrationRgb,
    thickness: number,
    base: CalibrationRgb
): CalibrationRgb {
    return [0, 1, 2].map((channel) => {
        const transmission = Math.pow(10, -thickness / td[channel]);
        return blendSrgbChannel(base[channel], filamentRgb[channel], transmission);
    }) as CalibrationRgb;
}

/**
 * Whether `thickness` of a filament over a base still differs from the opaque filament by more
 * than `jnd`. The same arithmetic as `deltaE2000(blendOverBaseWithTds(…), filamentRgb) > jnd`,
 * with the parts that do not depend on the hiding distances worked out once. Returns undefined
 * when even the bare base is within the JND.
 */
function createDifferenceTest(
    filamentRgb: CalibrationRgb,
    base: CalibrationRgb,
    jnd: number
): ((td: CalibrationRgb, thickness: number) => boolean) | undefined {
    if (deltaE2000(blendOverBase(filamentRgb, 1, base), filamentRgb) < jnd) return undefined;
    const opaque = rgbToLab(filamentRgb);
    const [filamentR, filamentG, filamentB] = filamentRgb.map(srgbChannelToLinear);
    const [baseR, baseG, baseB] = base.map(srgbChannelToLinear);
    return (td, thickness) => {
        const tR = clamp(Math.pow(10, -thickness / td[0]), 0, 1);
        const tG = clamp(Math.pow(10, -thickness / td[1]), 0, 1);
        const tB = clamp(Math.pow(10, -thickness / td[2]), 0, 1);
        const blended = srgbChannelsToLab(
            linearChannelToSrgb(filamentR * (1 - tR) + baseR * tR),
            linearChannelToSrgb(filamentG * (1 - tG) + baseG * tG),
            linearChannelToSrgb(filamentB * (1 - tB) + baseB * tB)
        );
        return deltaE2000LabWithinRadius(blended, opaque, jnd) > jnd;
    };
}

/**
 * The layer count at which a wedge stops looking different, by bisection. `canStop` sees the
 * bracket the answer is in, in layers, after every step, and can end the search early.
 */
function searchOpacityThreshold(
    isDifferent: (thickness: number) => boolean,
    layerHeight: number,
    maxLayers: number,
    canStop?: (lowLayers: number, highLayers: number) => boolean
): number {
    let hi = Math.max(layerHeight, maxLayers * layerHeight);
    let different = isDifferent(hi);
    for (let guard = 0; different && guard < 8; guard++) {
        hi *= 1.8;
        different = isDifferent(hi);
    }
    if (different) return maxLayers + 1;

    let lo = 0;
    for (let i = 0; i < 36; i++) {
        const mid = (lo + hi) / 2;
        if (isDifferent(mid)) lo = mid;
        else hi = mid;
        if (canStop?.(lo / layerHeight, hi / layerHeight)) break;
    }
    return hi / layerHeight;
}

function opacityLayerThreshold(
    filamentRgb: CalibrationRgb,
    td: CalibrationRgb,
    layerHeight: number,
    jnd: number,
    base: CalibrationRgb,
    maxLayers = DEFAULT_PREDICT_MAX_LAYERS
): number | undefined {
    const isDifferent = createDifferenceTest(filamentRgb, base, jnd);
    if (!isDifferent) return undefined;
    return searchOpacityThreshold(
        (thickness) => isDifferent(td, thickness),
        layerHeight,
        maxLayers
    );
}

/**
 * Sum of squared read residuals, in layers, for a set of channel hiding distances.
 *
 * A read of N layers fits any threshold in (N - 1, N] in `interval` mode, and only N - 0.5 in
 * `center` mode. The residual is how far the predicted threshold is from that range.
 *
 * The scorer gives up on a candidate once its sum is certain to end above `limit`, and then
 * returns a lower bound that is itself above `limit`. This cannot change a decision: a bisection
 * only narrows its bracket, so the final threshold lies in the current one, and its residual is
 * at least the distance from the bracket to the range. Later reads only add to the sum. Dividing,
 * subtracting, squaring and adding never reverse an order when rounded, so this also holds for the
 * rounded numbers and needs no tolerance.
 */
function createReadScorer(
    filamentRgb: CalibrationRgb,
    reads: readonly FrontlitCalibrationRead[],
    layerHeight: number,
    jnd: number,
    maxLayers: number | undefined,
    mode: ReadResidualMode
): (td: CalibrationRgb, limit: number) => number {
    const prepared = reads.map(({ baseColor, opacityLayers }) => {
        const base = hexToRgb(baseColor);
        return {
            isDifferent: base ? createDifferenceTest(filamentRgb, base, jnd) : undefined,
            maxLayers: Math.max(maxLayers ?? 0, opacityLayers + 24, DEFAULT_PREDICT_MAX_LAYERS),
            from: mode === 'center' ? opacityLayers - 0.5 : Math.max(0, opacityLayers - 1),
            to: mode === 'center' ? opacityLayers - 0.5 : opacityLayers,
        };
    });
    return (td, limit) => {
        let sum = 0;
        for (const { isDifferent, maxLayers, from, to } of prepared) {
            if (!isDifferent) {
                sum += UNUSABLE_READ_RESIDUAL * UNUSABLE_READ_RESIDUAL;
                continue;
            }
            /** Smallest squared residual of any threshold in a bracket; exact when both ends meet. */
            const leastSquared = (low: number, high: number) => {
                const least = low > to ? low - to : high < from ? from - high : 0;
                return least * least;
            };
            let bound = sum;
            const threshold = searchOpacityThreshold(
                (thickness) => isDifferent(td, thickness),
                layerHeight,
                maxLayers,
                (low, high) => {
                    bound = sum + leastSquared(low, high);
                    // A bracket inside the range has a residual of 0 wherever it ends.
                    return bound > limit || (low >= from && high <= to);
                }
            );
            if (bound > limit) return bound;
            sum += leastSquared(threshold, threshold);
        }
        return sum;
    };
}

function scalarTdFromRead(
    filamentColor: string,
    read: FrontlitCalibrationRead,
    layerHeight: number,
    jnd: number
): number | undefined {
    const tStar = solveOpacityTransmission(filamentColor, jnd, read.baseColor);
    if (tStar === undefined || tStar <= 0 || tStar >= 1) return undefined;
    return clamp(
        -(read.opacityLayers * layerHeight) / Math.log10(tStar),
        FRONTLIT_TD_MIN,
        FRONTLIT_TD_MAX
    );
}

interface OpacityFit {
    td: CalibrationRgb;
    residual: number;
    dataResidual: number;
    rmsLayers: number;
    prior: CalibrationRgb;
    tdSingleValue: number;
    selectivityStrength: number;
    selectivityRange: [number, number];
}

interface ChannelFit extends OpacityFit {
    mergeReadCount: number;
    mergeRmsLayers?: number;
}

interface SelectivityCandidate {
    scalar: number;
    strength: number;
    td: CalibrationRgb;
    /** A lower bound above `residualLimit` when the scorer gave up on this candidate. */
    dataResidual: number;
    residualLimit: number;
    adjustment: number;
}

const calibrationFitCache = new Map<string, OpacityFit | null>();

function cachedChannelFit(
    filamentColor: string,
    reads: FrontlitCalibrationRead[],
    layerHeight: number,
    jnd: number,
    maxLayers?: number,
    residualMode: ReadResidualMode = 'interval'
): OpacityFit | undefined {
    // Merge reads never change the fit, so they are not part of the key.
    const key = JSON.stringify([
        filamentColor.toLowerCase(),
        reads.map((read) => [read.baseColor.toLowerCase(), read.opacityLayers]),
        layerHeight,
        jnd,
        maxLayers ?? null,
        residualMode,
    ]);
    if (calibrationFitCache.has(key)) return calibrationFitCache.get(key) ?? undefined;
    const fit = fitChannelTdsForReadsUncached(
        filamentColor,
        reads,
        layerHeight,
        jnd,
        maxLayers,
        residualMode
    );
    if (calibrationFitCache.size >= MAX_CALIBRATION_FIT_CACHE_ENTRIES) {
        const oldest = calibrationFitCache.keys().next().value;
        if (oldest !== undefined) calibrationFitCache.delete(oldest);
    }
    calibrationFitCache.set(key, fit ?? null);
    return fit;
}

/** Residuals this close are a tie, which the smaller change from the quick estimate wins. */
const RESIDUAL_TIE = 1e-9;

function candidateIsBetter(left: SelectivityCandidate, right: SelectivityCandidate): boolean {
    if (left.dataResidual + RESIDUAL_TIE < right.dataResidual) return true;
    if (right.dataResidual + RESIDUAL_TIE < left.dataResidual) return false;
    if (left.adjustment + 1e-9 < right.adjustment) return true;
    if (right.adjustment + 1e-9 < left.adjustment) return false;
    if (left.strength + 1e-9 < right.strength) return true;
    if (right.strength + 1e-9 < left.strength) return false;
    return left.scalar < right.scalar;
}

function predictLastDifferentLayer(
    filamentRgb: CalibrationRgb,
    td: CalibrationRgb,
    read: FrontlitCalibrationRead,
    layerHeight: number,
    jnd: number,
    maxLayers: number
): number | undefined {
    const base = hexToRgb(read.baseColor);
    if (!base) return undefined;
    let previous = blendOverBaseWithTds(filamentRgb, td, layerHeight, base);
    let lastDifferent = 1;
    for (let layer = 2; layer <= maxLayers; layer++) {
        const current = blendOverBaseWithTds(filamentRgb, td, layer * layerHeight, base);
        if (deltaE2000(previous, current) <= jnd) return lastDifferent;
        lastDifferent = layer;
        previous = current;
    }
    return maxLayers;
}

function mergeFitMetrics(
    filamentRgb: CalibrationRgb,
    td: CalibrationRgb,
    reads: readonly FrontlitCalibrationRead[],
    layerHeight: number,
    jnd: number,
    maxLayers?: number
): { count: number; rms?: number } {
    let squaredResidual = 0;
    let count = 0;
    for (const read of reads) {
        if (read.mergeLayers === undefined) continue;
        const predicted = predictLastDifferentLayer(
            filamentRgb,
            td,
            read,
            layerHeight,
            jnd,
            Math.max(maxLayers ?? 0, read.mergeLayers + 24, DEFAULT_PREDICT_MAX_LAYERS)
        );
        if (predicted === undefined) continue;
        squaredResidual += (predicted - read.mergeLayers) ** 2;
        count++;
    }
    return count > 0 ? { count, rms: Math.sqrt(squaredResidual / count) } : { count: 0 };
}

function fitChannelTdsForReadsUncached(
    filamentColor: string,
    reads: FrontlitCalibrationRead[],
    layerHeight: number,
    jnd: number,
    maxLayers?: number,
    residualMode: ReadResidualMode = 'interval'
): OpacityFit | undefined {
    const filamentRgb = hexToRgb(filamentColor);
    if (!filamentRgb || reads.length === 0) return undefined;

    const anchorScalar = scalarTdFromRead(filamentColor, reads[0], layerHeight, jnd);
    if (!anchorScalar) return undefined;
    const prior = deriveChannelTds(filamentColor, anchorScalar, QUICK_SELECTIVITY_STRENGTH);
    const scoreReads = createReadScorer(
        filamentRgb,
        reads,
        layerHeight,
        jnd,
        maxLayers,
        residualMode
    );
    const evaluate = (
        scalar: number,
        strength: number,
        residualLimit = Infinity
    ): SelectivityCandidate => {
        const td = deriveChannelTds(filamentColor, scalar, strength);
        const scalarOffset = Math.log(scalar / anchorScalar);
        const strengthOffset = strength - QUICK_SELECTIVITY_STRENGTH;
        return {
            scalar,
            strength,
            td,
            dataResidual: scoreReads(td, residualLimit),
            residualLimit,
            adjustment: scalarOffset * scalarOffset + strengthOffset * strengthOffset,
        };
    };

    let best = evaluate(anchorScalar, QUICK_SELECTIVITY_STRENGTH);
    const feasibleStrengths: number[] = [];
    const strengthSteps = reads.length === 1 ? [QUICK_SELECTIVITY_STRENGTH] : undefined;
    const scalarOffsets = Array.from({ length: 33 }, (_, index) => -0.8 + index * 0.05);
    const strengths =
        strengthSteps ??
        Array.from({ length: 26 }, (_, index) =>
            Math.min(MAX_WEDGE_SELECTIVITY_STRENGTH, index * 0.05)
        );
    const coarseCandidates: SelectivityCandidate[] = [];
    for (const strength of strengths) {
        for (const scalarOffset of scalarOffsets) {
            const scalar = clamp(
                anchorScalar * Math.exp(scalarOffset),
                FRONTLIT_TD_MIN,
                FRONTLIT_TD_MAX
            );
            const candidate = evaluate(
                scalar,
                strength,
                best.dataResidual + FEASIBLE_RESIDUAL_MARGIN
            );
            coarseCandidates.push(candidate);
            if (candidateIsBetter(candidate, best)) best = candidate;
        }
    }

    for (let step = 0.08; step >= 0.005; step *= 0.5) {
        let improved = true;
        let passes = 0;
        while (improved && passes < 6) {
            improved = false;
            passes++;
            for (const scalarOffset of [-step, 0, step]) {
                for (const strengthOffset of reads.length === 1 ? [0] : [-step, 0, step]) {
                    if (scalarOffset === 0 && strengthOffset === 0) continue;
                    const candidate = evaluate(
                        clamp(
                            best.scalar * Math.exp(scalarOffset),
                            FRONTLIT_TD_MIN,
                            FRONTLIT_TD_MAX
                        ),
                        clamp(best.strength + strengthOffset, 0, MAX_WEDGE_SELECTIVITY_STRENGTH),
                        best.dataResidual + RESIDUAL_TIE
                    );
                    if (candidateIsBetter(candidate, best)) {
                        best = candidate;
                        improved = true;
                    }
                }
            }
        }
    }

    const feasibleLimit = best.dataResidual + FEASIBLE_RESIDUAL_MARGIN;
    for (const { scalar, strength, dataResidual, residualLimit } of coarseCandidates) {
        if (dataResidual > feasibleLimit) continue;
        // Accepted ties can raise the best residual a hair. If that lifts the limit over a lower
        // bound, only the full residual can tell.
        const exact = dataResidual <= residualLimit;
        if (exact || evaluate(scalar, strength).dataResidual <= feasibleLimit) {
            feasibleStrengths.push(strength);
        }
    }
    feasibleStrengths.push(best.strength);
    const selectivityRange: [number, number] = [
        Math.min(...feasibleStrengths),
        Math.max(...feasibleStrengths),
    ];

    return {
        td: best.td,
        residual: best.dataResidual + best.adjustment,
        dataResidual: best.dataResidual,
        rmsLayers: Math.sqrt(best.dataResidual / reads.length),
        prior,
        tdSingleValue: Math.max(...best.td),
        selectivityStrength: best.strength,
        selectivityRange,
    };
}

function fitChannelTdsForReads(
    filamentColor: string,
    reads: FrontlitCalibrationRead[],
    layerHeight: number,
    jnd: number,
    maxLayers?: number
): ChannelFit | undefined {
    const fit = cachedChannelFit(filamentColor, reads, layerHeight, jnd, maxLayers);
    const filamentRgb = hexToRgb(filamentColor);
    if (!fit || !filamentRgb) return undefined;
    const merge = mergeFitMetrics(filamentRgb, fit.td, reads, layerHeight, jnd, maxLayers);
    return {
        ...fit,
        mergeReadCount: merge.count,
        ...(merge.rms !== undefined ? { mergeRmsLayers: merge.rms } : {}),
    };
}

/**
 * Solve for the transmission `T*` at which the over-base blend is exactly `jnd`
 * ΔE00 from the opaque filament color. ΔE00 grows monotonically with T (more
 * base shows through), so a bisection converges to a unique value.
 *
 * Returns undefined when even full background (T=1, pure base) is within the JND
 * of the filament — i.e. the filament has too little contrast with the base to be
 * opacity-calibrated (e.g. a black filament over a black base; switch to a lighter
 * base).
 */
export function solveOpacityTransmission(
    filamentColor: string,
    jnd = OPACITY_JND,
    baseColor: string = FRONTLIT_BASE_HEX
): number | undefined {
    const rgb = hexToRgb(filamentColor);
    const base = hexToRgb(baseColor) ?? FRONTLIT_BASE;
    if (!rgb) return undefined;

    const deltaAt = (t: number) => deltaE2000(blendOverBase(rgb, t, base), rgb);

    // Not enough contrast with the base to ever reach the JND.
    if (deltaAt(1) < jnd) return undefined;

    let lo = 0; // ΔE = 0 at T=0 (pure filament)
    let hi = 1; // ΔE maximal at T=1 (pure base)
    for (let i = 0; i < 48; i++) {
        const mid = (lo + hi) / 2;
        if (deltaAt(mid) < jnd) lo = mid;
        else hi = mid;
    }
    return (lo + hi) / 2;
}

/**
 * Predict the first wedge patch that should match the reference rail for a set
 * of per-channel TDs. Returns maxLayers + 1 when it would not converge within
 * the printed wedge.
 */
export function predictOpacityLayersForTds(
    filamentColor: string,
    td: CalibrationRgb,
    layerHeight: number,
    jnd = OPACITY_JND,
    baseColor: string = FRONTLIT_BASE_HEX,
    maxLayers = DEFAULT_PREDICT_MAX_LAYERS
): number | undefined {
    const filamentRgb = hexToRgb(filamentColor);
    const base = hexToRgb(baseColor);
    if (!filamentRgb || !base) return undefined;
    const threshold = opacityLayerThreshold(filamentRgb, td, layerHeight, jnd, base, maxLayers);
    if (threshold === undefined) return undefined;
    if (threshold > maxLayers) return maxLayers + 1;
    return Math.max(1, Math.ceil(threshold - 1e-9));
}

/**
 * Derive per-channel TDs from the single measured TD, modulated by the filament
 * color. Uses a `1 + value*5.8` shape per channel (the per-channel form of the
 * estimateHidingDistanceFromColor luminance heuristic): a brighter channel is more
 * transmissive (larger TD). The brightest channel — which governs the opacity
 * the eye reads — is anchored to `tdSingle`, so darker (more absorptive) channels
 * scale down from there.
 */
export function deriveChannelTds(
    filamentColor: string,
    tdSingle: number,
    selectivityStrength = 1,
    minHd = FRONTLIT_TD_MIN
): CalibrationRgb {
    const rgb = hexToRgb(filamentColor) ?? [128, 128, 128];
    const raw = rgb.map((c) => 1 + (c / 255) * 5.8) as CalibrationRgb;
    const anchor = Math.max(raw[0], raw[1], raw[2]);
    const strength = Math.max(0, selectivityStrength);
    return raw.map((value) =>
        clamp(tdSingle * Math.pow(value / anchor, strength), minHd, FRONTLIT_TD_MAX)
    ) as CalibrationRgb;
}

/** Channel HDs for an uncalibrated filament: the typed HD, floored only at the input minimum. */
export function typedChannelHds(filament: { color: string; td: number }): CalibrationRgb {
    return deriveChannelTds(filament.color, filament.td, 1, MIN_HIDING_DISTANCE);
}

function resolveCalibrationChannelHds(
    calibration: FrontlitCalibration,
    filamentColor: string
): CalibrationRgb {
    if (calibration.fitModelVersion === 'selectivity-v1') return calibration.td;
    if (calibration.channelSource !== 'measured' || !calibration.reads?.length) {
        return calibration.td;
    }
    const fit = cachedChannelFit(
        filamentColor,
        calibration.reads,
        calibration.layerHeight,
        calibration.jnd
    );
    return fit?.td ?? calibration.td;
}

function quickCalibrationChannelHds(
    calibration: FrontlitCalibration,
    filamentColor: string
): CalibrationRgb {
    if (!calibration.reads?.length && calibration.fitModelVersion !== 'selectivity-v1') {
        return calibration.td;
    }
    return deriveChannelTds(filamentColor, calibration.tdSingleValue, QUICK_SELECTIVITY_STRENGTH);
}

/** Every read behind a calibration. A single-base record stores its one read on itself. */
function recordedReads(calibration: FrontlitCalibration): FrontlitCalibrationRead[] {
    return (
        calibration.reads ?? [
            { baseColor: calibration.baseColor, opacityLayers: calibration.opacityLayers },
        ]
    );
}

function sameHexColor(left: string, right: string): boolean {
    const leftRgb = hexToRgb(left);
    const rightRgb = hexToRgb(right);
    return (
        !!leftRgb &&
        !!rightRgb &&
        leftRgb[0] === rightRgb[0] &&
        leftRgb[1] === rightRgb[1] &&
        leftRgb[2] === rightRgb[2]
    );
}

/**
 * Per-channel hiding distances for a filament: a constrained wedge estimate
 * when a valid frontlit calibration exists, otherwise a swatch-derived estimate
 * around the scalar hiding distance. Every blend consumer should go through this
 * so calibrated and uncalibrated filaments share one channel model.
 */
export function channelHds(filament: {
    color: string;
    td: number;
    calibration?: unknown;
}): CalibrationRgb {
    const calibration = activeFrontlitCalibration(filament);
    return calibration
        ? resolveCalibrationChannelHds(calibration, filament.color)
        : typedChannelHds(filament);
}

/** Conservative channel prior used when stronger substrate evidence is unavailable. */
export function quickFrontlitChannelHds(filament: {
    color: string;
    td: number;
    calibration?: unknown;
}): CalibrationRgb {
    const calibration = activeFrontlitCalibration(filament);
    return calibration
        ? quickCalibrationChannelHds(calibration, filament.color)
        : typedChannelHds(filament);
}

/**
 * Resolve wedge optics for a known immediate substrate. Multi-base refinement is
 * effective evidence, not a substrate-independent spectral measurement, so use
 * it only for bases that were actually compared on the wedge. Other substrates
 * retain the quick swatch-derived estimate until Palette Proof or Stack Matrix
 * evidence supplies stronger local support.
 */
export function channelHdsForSubstrate(
    filament: { color: string; td: number; calibration?: unknown },
    substrateColor: string
): CalibrationRgb {
    const calibration = activeFrontlitCalibration(filament);
    if (!calibration) {
        return typedChannelHds(filament);
    }
    const reads = recordedReads(calibration);
    if (!calibration.reads?.length && calibration.fitModelVersion !== 'selectivity-v1') {
        return resolveCalibrationChannelHds(calibration, filament.color);
    }
    return reads.some((read) => sameHexColor(read.baseColor, substrateColor))
        ? resolveCalibrationChannelHds(calibration, filament.color)
        : quickCalibrationChannelHds(calibration, filament.color);
}

/** Explain which non-Matrix optical tier is valid for an immediate substrate. */
export function frontlitOpticsSourceForSubstrate(
    filament: { color: string; td: number; calibration?: unknown },
    substrateColor: string
): FrontlitOpticsSource {
    const calibration = activeFrontlitCalibration(filament);
    if (!calibration) return 'swatch-heuristic';
    const reads = recordedReads(calibration);
    const supportsSubstrate = reads.some((read) => sameHexColor(read.baseColor, substrateColor));
    if (!supportsSubstrate || reads.length === 1) return 'wedge-quick';
    return 'wedge-constrained';
}

/** Serializable calibration evidence and predictions for desktop diagnostic traces. */
export function frontlitCalibrationDiagnostics(filament: {
    color: string;
    td: number;
    calibration?: unknown;
}): FrontlitCalibrationDiagnostics {
    const calibration = activeFrontlitCalibration(filament);
    if (!calibration) {
        const td = typedChannelHds(filament);
        return {
            active: false,
            channelSource: 'none',
            quickTd: td,
            resolvedTd: td,
            reads: [],
        };
    }

    const reads = recordedReads(calibration);
    const quickFit = fitChannelTdsForReads(
        filament.color,
        [reads[0]],
        calibration.layerHeight,
        calibration.jnd
    );
    const resolvedFit = fitChannelTdsForReads(
        filament.color,
        reads,
        calibration.layerHeight,
        calibration.jnd
    );
    const quickTd = quickFit?.td ?? quickCalibrationChannelHds(calibration, filament.color);
    const resolvedTd = resolveCalibrationChannelHds(calibration, filament.color);
    const filamentRgb = hexToRgb(filament.color);
    const readDiagnostics: FrontlitCalibrationReadDiagnostics[] = reads.map((read) => {
        const base = hexToRgb(read.baseColor);
        const threshold =
            filamentRgb && base
                ? opacityLayerThreshold(
                      filamentRgb,
                      resolvedTd,
                      calibration.layerHeight,
                      calibration.jnd,
                      base,
                      Math.max(read.opacityLayers + 24, DEFAULT_PREDICT_MAX_LAYERS)
                  )
                : undefined;
        const predictedMerge =
            filamentRgb && read.mergeLayers !== undefined
                ? predictLastDifferentLayer(
                      filamentRgb,
                      resolvedTd,
                      read,
                      calibration.layerHeight,
                      calibration.jnd,
                      Math.max(read.mergeLayers + 24, DEFAULT_PREDICT_MAX_LAYERS)
                  )
                : undefined;
        return {
            baseColor: read.baseColor,
            observedOpacityLayers: read.opacityLayers,
            predictedOpacityThreshold:
                threshold === undefined ? null : Math.round(threshold * 1_000_000) / 1_000_000,
            predictedOpacityLayers:
                threshold === undefined ? null : Math.max(1, Math.ceil(threshold - 1e-9)),
            ...(read.mergeLayers !== undefined ? { observedMergeLayers: read.mergeLayers } : {}),
            ...(predictedMerge !== undefined ? { predictedMergeLayers: predictedMerge } : {}),
        };
    });

    return {
        active: true,
        channelSource:
            calibration.fitModelVersion === 'selectivity-v1' ||
            (calibration.channelSource === 'measured' && reads.length > 0)
                ? reads.length > 1
                    ? 'constrained'
                    : 'heuristic'
                : (calibration.channelSource ?? (reads.length > 1 ? 'constrained' : 'heuristic')),
        ...(calibration.channelSource ? { storedChannelSource: calibration.channelSource } : {}),
        quickTd,
        resolvedTd,
        ...(resolvedFit
            ? {
                  selectivityStrength: resolvedFit.selectivityStrength,
                  selectivityRange: resolvedFit.selectivityRange,
                  opacityRmsLayers: resolvedFit.rmsLayers,
                  ...(resolvedFit.mergeRmsLayers !== undefined
                      ? { mergeRmsLayers: resolvedFit.mergeRmsLayers }
                      : {}),
              }
            : {}),
        reads: readDiagnostics,
    };
}

function frontlitConfidence(opacityLayers: number, tdSingle: number, maxLayers?: number): number {
    let confidence = 0.9;
    // Reads pinned at either extreme of the wedge are less trustworthy: the true
    // opacity point may lie outside the printed range.
    if (opacityLayers <= 1) confidence -= 0.3;
    if (maxLayers !== undefined && opacityLayers >= maxLayers) confidence -= 0.3;
    // A TD against either clamp edge means the read fell outside the model's band.
    if (tdSingle <= FRONTLIT_TD_MIN * 1.5 || tdSingle >= FRONTLIT_TD_MAX * 0.9) {
        confidence -= 0.2;
    }
    return clamp(confidence, 0.1, 1);
}

function multiReadConfidence(
    reads: FrontlitCalibrationRead[],
    fit: ChannelFit,
    maxLayers?: number
): number {
    let confidence = reads.length > 1 ? 0.96 : 0.9;
    for (const read of reads) {
        if (read.opacityLayers <= 1) confidence -= 0.12;
        if (maxLayers !== undefined && read.opacityLayers >= maxLayers) confidence -= 0.12;
    }
    if (fit.td.some((td) => td <= FRONTLIT_TD_MIN * 1.5 || td >= FRONTLIT_TD_MAX * 0.9)) {
        confidence -= 0.16;
    }
    if (reads.length > 1) {
        confidence -= clamp(fit.rmsLayers * 0.16, 0, 0.35);
        const selectivitySpan = fit.selectivityRange[1] - fit.selectivityRange[0];
        confidence -= clamp((selectivitySpan / MAX_WEDGE_SELECTIVITY_STRENGTH) * 0.2, 0, 0.2);
    }
    if (fit.mergeRmsLayers !== undefined) {
        confidence -= clamp(fit.mergeRmsLayers * 0.1, 0, 0.3);
    }
    return clamp(confidence, 0.1, 1);
}

function normalizeInputReads(
    input: FrontlitCalibrationInput
): { ok: true; reads: FrontlitCalibrationRead[] } | { ok: false; error: MessageCode } {
    const rawReads =
        input.reads && input.reads.length > 0
            ? input.reads
            : input.opacityLayers !== undefined
              ? [
                    {
                        baseColor: input.baseColor ?? FRONTLIT_BASE_HEX,
                        opacityLayers: input.opacityLayers,
                    },
                ]
              : [];

    if (rawReads.length === 0) {
        return { ok: false, error: messageCode('messages:calibration.readRequired') };
    }

    const reads: FrontlitCalibrationRead[] = [];
    for (const raw of rawReads) {
        const read = sanitizeCalibrationRead(raw);
        if (!read) {
            return {
                ok: false,
                error: messageCode('messages:calibration.invalidRead'),
            };
        }
        reads.push(read);
    }
    return { ok: true, reads };
}

function appendCalibrationNote(existing: string | undefined, note: string): string {
    return existing ? `${existing} ${note}` : note;
}

/**
 * Convert a single opacity-layer read into a frontlit calibration.
 *
 * The color wedge prints on top of the black base, so every color layer is a
 * regular layer — `d_opaque = opacityLayers * layerHeight`. `firstLayerHeight`
 * is stored (it governs the black base bottom layer and keeps auto-paint's
 * thickness model consistent) but does not enter the color thickness.
 */
export function computeFrontlitCalibration(
    input: FrontlitCalibrationInput
): FrontlitCalibrationResult {
    const { filamentColor, layerHeight, firstLayerHeight } = input;
    const jnd = input.jnd ?? OPACITY_JND;
    const normalized = normalizeInputReads(input);
    if (!normalized.ok) return normalized;
    const { reads } = normalized;
    const anchorRead = reads[0];
    const opacityLayers = anchorRead.opacityLayers;
    const baseColor = anchorRead.baseColor;

    if (!Number.isFinite(opacityLayers) || opacityLayers < 1) {
        return { ok: false, error: messageCode('messages:calibration.layerCount') };
    }
    if (!Number.isFinite(layerHeight) || layerHeight <= 0) {
        return { ok: false, error: messageCode('messages:calibration.layerHeight') };
    }
    if (!Number.isFinite(firstLayerHeight) || firstLayerHeight <= 0) {
        return { ok: false, error: messageCode('messages:calibration.firstLayerHeight') };
    }

    for (const read of reads) {
        const tStar = solveOpacityTransmission(filamentColor, jnd, read.baseColor);
        if (tStar === undefined || tStar <= 0 || tStar >= 1) {
            return {
                ok: false,
                error: messageCode('messages:calibration.contrast'),
            };
        }
    }

    const fit = fitChannelTdsForReads(filamentColor, reads, layerHeight, jnd, input.maxLayers);
    if (!fit) {
        return { ok: false, error: messageCode('messages:calibration.fitFailed') };
    }
    const channelSource: FrontlitChannelSource = reads.length > 1 ? 'constrained' : 'heuristic';
    const td = fit.td;
    const tdSingleValue = fit.tdSingleValue;
    let confidence =
        reads.length > 1
            ? multiReadConfidence(reads, fit, input.maxLayers)
            : frontlitConfidence(opacityLayers, tdSingleValue, input.maxLayers);
    if (reads.length === 1 && fit.mergeRmsLayers !== undefined) {
        confidence = clamp(confidence - fit.mergeRmsLayers * 0.1, 0.1, 1);
    }
    let notes = input.notes;
    if (reads.length > 1 && fit.rmsLayers > 0.75) {
        notes = appendCalibrationNote(
            notes,
            `Multi-base reads disagree by about ${fit.rmsLayers.toFixed(1)} layers under the best fit.`
        );
    }
    if (fit.mergeRmsLayers !== undefined && fit.mergeRmsLayers > 1) {
        notes = appendCalibrationNote(
            notes,
            `The fitted transition misses adjacent-step merge reads by about ${fit.mergeRmsLayers.toFixed(1)} layers.`
        );
    }

    return {
        ok: true,
        calibration: {
            opacityLayers,
            layerHeight,
            firstLayerHeight,
            td,
            tdSingleValue,
            jnd,
            baseColor,
            confidence,
            basis: 'frontlit',
            calibrationDate: new Date().toISOString(),
            reads:
                reads.length > 1 || reads.some((read) => read.mergeLayers !== undefined)
                    ? reads
                    : undefined,
            channelSource,
            fitModelVersion: 'selectivity-v1',
            fitDiagnostics: {
                modelVersion: 'selectivity-v1',
                quickSelectivityStrength: QUICK_SELECTIVITY_STRENGTH,
                selectivityStrength: fit.selectivityStrength,
                selectivityRange: fit.selectivityRange,
                opacityRmsLayers: fit.rmsLayers,
                mergeReadCount: fit.mergeReadCount,
                ...(fit.mergeRmsLayers !== undefined ? { mergeRmsLayers: fit.mergeRmsLayers } : {}),
            },
            jndSource: input.jndSource ?? 'default',
            filamentColor,
            notes,
        },
    };
}

function calibrationFitResidualForJnd(input: FrontlitCalibrationInput, jnd: number): number {
    const normalized = normalizeInputReads(input);
    if (!normalized.ok || normalized.reads.length < 2) return 0;
    const fit = cachedChannelFit(
        input.filamentColor,
        normalized.reads,
        input.layerHeight,
        jnd,
        input.maxLayers,
        'center'
    );
    return fit ? fit.dataResidual : 1_000;
}

/** Yields after every filament it fitted, so the caller can pause in between. */
function* fitSessionJnd(
    inputs: FrontlitCalibrationInput[],
    maxLayers?: number
): Generator<void, { jnd: number; residual: number } | undefined, void> {
    const eligible = inputs.filter((input) => {
        const normalized = normalizeInputReads({
            ...input,
            maxLayers: input.maxLayers ?? maxLayers,
        });
        return normalized.ok && normalized.reads.length >= 2;
    });
    if (eligible.length < 2) return undefined;

    const residualCache = new Map<number, number>();
    const evaluate = function* (jnd: number): Generator<void, number, void> {
        const key = Number(jnd.toFixed(6));
        const cached = residualCache.get(key);
        if (cached !== undefined) return cached;
        let residual = 0;
        for (const input of eligible) {
            residual += calibrationFitResidualForJnd(
                { ...input, maxLayers: input.maxLayers ?? maxLayers },
                key
            );
            yield;
        }
        residualCache.set(key, residual);
        return residual;
    };

    let bestJnd = OPACITY_JND;
    let bestResidual = yield* evaluate(OPACITY_JND);
    const defaultResidual = bestResidual;
    for (let jnd = JND_FIT_MIN; jnd <= JND_FIT_MAX + 1e-9; jnd += 0.2) {
        const rounded = Number(jnd.toFixed(2));
        const residual = yield* evaluate(rounded);
        if (residual < bestResidual) {
            bestJnd = rounded;
            bestResidual = residual;
        }
    }
    const fineStart = Math.max(JND_FIT_MIN, bestJnd - 0.16);
    const fineEnd = Math.min(JND_FIT_MAX, bestJnd + 0.16);
    for (let jnd = fineStart; jnd <= fineEnd + 1e-9; jnd += 0.04) {
        const rounded = Number(jnd.toFixed(2));
        const residual = yield* evaluate(rounded);
        if (residual < bestResidual) {
            bestJnd = rounded;
            bestResidual = residual;
        }
    }

    const improvement = defaultResidual - bestResidual;
    if (improvement < Math.max(0.1, eligible.length * 0.04)) return undefined;
    if (bestJnd <= JND_FIT_MIN + 1e-9 || bestJnd >= JND_FIT_MAX - 1e-9) return undefined;
    return { jnd: bestJnd, residual: bestResidual };
}

function* calibrationSessionSteps(
    input: FrontlitCalibrationSessionInput
): Generator<void, FrontlitCalibrationSessionResult, void> {
    const jndFit = yield* fitSessionJnd(input.filaments, input.maxLayers);
    const jnd = jndFit?.jnd ?? OPACITY_JND;
    const jndSource = jndFit ? 'session-fit' : 'default';
    const results: FrontlitCalibrationResult[] = [];
    for (const filament of input.filaments) {
        results.push(
            computeFrontlitCalibration({
                ...filament,
                maxLayers: filament.maxLayers ?? input.maxLayers,
                jnd,
                jndSource,
            })
        );
        yield;
    }
    let residual = jndFit?.residual;
    if (residual === undefined) {
        residual = 0;
        for (const filament of input.filaments) {
            residual += calibrationFitResidualForJnd(
                { ...filament, maxLayers: filament.maxLayers ?? input.maxLayers },
                jnd
            );
            yield;
        }
    }
    return { jnd, jndSource, results, residual };
}

export function computeFrontlitCalibrationSession(
    input: FrontlitCalibrationSessionInput
): FrontlitCalibrationSessionResult {
    const steps = calibrationSessionSteps(input);
    for (;;) {
        const step = steps.next();
        if (step.done) return step.value;
    }
}

/**
 * The same session fit in short slices, so the page keeps responding. Resolves to null as soon as
 * `isCancelled` says the result is no longer wanted; the fits it finished stay cached.
 */
export async function computeFrontlitCalibrationSessionSliced(
    input: FrontlitCalibrationSessionInput,
    isCancelled: () => boolean,
    yieldNow?: () => Promise<void>
): Promise<FrontlitCalibrationSessionResult | null> {
    const yieldWhenDue = createYielder(SESSION_FIT_SLICE_MS, yieldNow);
    const steps = calibrationSessionSteps(input);
    while (!isCancelled()) {
        const step = steps.next();
        if (step.done) return step.value;
        await yieldWhenDue();
    }
    return null;
}

/**
 * Predict the displayed color of `layers` of filament over the base, using
 * per-channel TDs. Mirrors the auto-paint blend so calibration previews match.
 */
export function predictFrontlitColor(
    filamentColor: string,
    layers: number,
    layerHeight: number,
    td: CalibrationRgb,
    baseColor: string = FRONTLIT_BASE_HEX
): CalibrationRgb {
    const rgb = hexToRgb(filamentColor);
    const base = hexToRgb(baseColor) ?? FRONTLIT_BASE;
    if (!rgb) return [...base] as CalibrationRgb;

    const thickness = layers * layerHeight;
    return [0, 1, 2].map((channel) => {
        const transmission = Math.pow(10, -thickness / td[channel]);
        return Math.round(blendSrgbChannel(base[channel], rgb[channel], transmission));
    }) as CalibrationRgb;
}

// ============================================================================
// Confidence scoring (consumed by auto-paint + filament UI)
// ============================================================================

/**
 * Compute confidence for a filament profile: calibration quality with an age
 * decay, or a TD-plausibility heuristic when uncalibrated.
 */
export function computeProfileConfidence(profile: {
    calibration?: unknown;
    transmissionDistance: number;
}): number {
    const cal = sanitizeFrontlitCalibration(profile.calibration);
    if (!cal) {
        // Plausibility bands for an uncalibrated hiding distance (mm, frontlit).
        const td = profile.transmissionDistance;
        if (td >= 0.1 && td <= 0.5) return 0.5;
        if (td >= 0.05 && td <= 1.0) return 0.3;
        return 0.1;
    }

    let confidence = cal.confidence;

    const ageMs = Date.now() - new Date(cal.calibrationDate).getTime();
    const ageMonths = ageMs / (1000 * 60 * 60 * 24 * 30);
    if (ageMonths > 6) {
        confidence *= Math.max(0.7, 1 - (ageMonths - 6) / 24); // decay over 2 years
    }

    return clamp(confidence, 0, 1);
}

export type ConfidenceLevel = 'excellent' | 'good' | 'fair' | 'low';

export function getConfidenceLevel(confidence: number): ConfidenceLevel {
    if (confidence >= CONFIDENCE_THRESHOLD_EXCELLENT) return 'excellent';
    if (confidence >= CONFIDENCE_THRESHOLD_GOOD) return 'good';
    if (confidence >= 0.5) return 'fair';
    return 'low';
}

const CONFIDENCE_LABELS: Record<ConfidenceLevel, 'Excellent' | 'Good' | 'Fair' | 'Low'> = {
    excellent: 'Excellent',
    good: 'Good',
    fair: 'Fair',
    low: 'Low',
};

/** English confidence label, as the command line and result summaries report it. */
export function getConfidenceLabel(confidence: number): 'Excellent' | 'Good' | 'Fair' | 'Low' {
    return CONFIDENCE_LABELS[getConfidenceLevel(confidence)];
}

/** Confidence label for UI display. */
export function confidenceLabelMessage(confidence: number): MessageCode {
    return messageCode(`messages:confidence.${getConfidenceLevel(confidence)}`);
}

/** Confidence color (Tailwind classes) for UI display. */
export function getConfidenceColor(confidence: number): string {
    if (confidence >= CONFIDENCE_THRESHOLD_EXCELLENT) return 'text-green-600';
    if (confidence >= CONFIDENCE_THRESHOLD_GOOD) return 'text-blue-600';
    if (confidence >= 0.5) return 'text-yellow-600';
    return 'text-red-600';
}
