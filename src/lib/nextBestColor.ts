import type { AppearanceEffectiveOpticsModelV1 } from '../types/appearance.ts';
import type { Filament } from '../types/index.ts';
import { blendColors, type RGB } from './autoPaint.ts';
import {
    activeFrontlitCalibration,
    channelHdsForSubstrate,
    type CalibrationRgb,
} from './calibration.ts';
import {
    deltaE76 as deltaELab,
    formatHexRgb,
    labToRgb,
    parseHexRgb,
    srgbChannelToLinear,
    srgbChannelsToLab,
    type Lab,
} from './colorSpace.ts';
import {
    blendEffectiveTransition,
    resolveEffectiveTransitionOptics,
    type EffectiveTransitionOptics,
} from './effectiveOptics.ts';
import { findBestCandidate, type CandidateSearch } from './nextBestColorSearch.ts';

// Color math is the shared `colorSpace` module and blending is Auto-paint's own `blendColors`, so
// a suggestion is scored with the same Lab conversion and optical model Auto-paint prints with.

function hexToRgb(hex: string): RGB {
    const [r, g, b] = parseHexRgb(hex) ?? [0, 0, 0];
    return { r, g, b };
}

function rgbToLab(rgb: RGB): Lab {
    return srgbChannelsToLab(rgb.r, rgb.g, rgb.b);
}

function formatRgb({ r, g, b }: RGB): string {
    return formatHexRgb(r, g, b);
}

function labToHex(lab: Lab): string {
    const [r, g, b] = labToRgb(lab);
    return formatHexRgb(r, g, b);
}

/**
 * How one filament prints over another, resolved the way Auto-paint resolves a transition zone.
 * `transition` is set when the appearance profile has fitted Stack Matrix optics for the pair;
 * otherwise the filament blends with its hiding distances over that substrate.
 */
export interface PairOptics {
    color: RGB;
    hds: CalibrationRgb;
    transmissionExponent: number;
    substrateHdMultiplier: number;
    transition?: EffectiveTransitionOptics;
}

/** Anything with a color and hiding distance; `id` is set for filaments a profile may describe. */
type PairFilament = Pick<Filament, 'color' | 'td' | 'calibration'> & { id?: string };

/**
 * Resolve how `foreground` prints over `substrate`. With an applied appearance profile, a pair
 * both filaments of which it describes uses the profile's optics, as Auto-paint does; any other
 * pair, such as one with a suggested candidate, uses the prior Auto-paint starts from: the
 * filament's own color with its hiding distances over that substrate.
 */
export function resolvePairOptics(
    foreground: PairFilament,
    substrate: PairFilament,
    effectiveOptics?: AppearanceEffectiveOpticsModelV1
): PairOptics {
    const resolved =
        effectiveOptics?.applied &&
        foreground.id !== undefined &&
        substrate.id !== undefined &&
        effectiveOptics.filaments.some((entry) => entry.filamentId === substrate.id)
            ? resolveEffectiveTransitionOptics(effectiveOptics, foreground.id, substrate.id)
            : undefined;
    if (!resolved) {
        return {
            color: hexToRgb(foreground.color),
            hds: channelHdsForSubstrate(foreground, substrate.color),
            transmissionExponent: 1,
            substrateHdMultiplier: 1,
        };
    }
    const fitted = resolved.maxFittedThickness > 0;
    const [r, g, b] = fitted ? resolved.color : resolved.fallbackColor;
    return {
        color: { r, g, b },
        hds: [...(fitted ? resolved.hdChannels : resolved.fallbackHdChannels)],
        transmissionExponent: fitted ? resolved.transmissionExponent : 1,
        substrateHdMultiplier: fitted ? resolved.substrateHdMultiplier : 1,
        ...(fitted ? { transition: resolved } : {}),
    };
}

/**
 * The color of `thickness` mm of a filament printed over `background`: Auto-paint's zone blend.
 * Fitted transitions follow the profile within their measured support and attenuate toward the
 * nominal swatch beyond it; everything else is Auto-paint's Beer-Lambert `blendColors`.
 */
export function blendPair(background: RGB, optics: PairOptics, thickness: number): RGB {
    if (optics.transition) {
        const [r, g, b] = blendEffectiveTransition(
            [background.r, background.g, background.b],
            optics.transition,
            thickness
        );
        return { r, g, b };
    }
    return blendColors(
        background,
        optics.color,
        optics.hds,
        thickness,
        optics.transmissionExponent,
        optics.substrateHdMultiplier
    );
}

const BLEND_CURVE_STEPS = 16;

/**
 * Pre-compute the Lab values along a blend curve (bg→fg over 3× the most transmissive channel
 * HD). Call once per filament pair, then use minCurveDE for each swatch — avoids repeating the
 * expensive rgbToLab conversion M times for the same blend curve.
 */
export function buildBlendCurve(bgRgb: RGB, optics: PairOptics): Lab[] {
    const maxChannelTd = Math.max(
        Math.max(...optics.hds) * optics.substrateHdMultiplier,
        optics.transition ? Math.max(...optics.transition.fallbackHdChannels) : 0
    );
    const maxT = 3 * Math.max(maxChannelTd, 0.01);
    const labs: Lab[] = [rgbToLab(bgRgb)];
    for (let i = 1; i <= BLEND_CURVE_STEPS; i++) {
        labs.push(rgbToLab(blendPair(bgRgb, optics, (i / BLEND_CURVE_STEPS) * maxT)));
    }
    return labs;
}

type LinearRgb = [number, number, number];

export function rgbToLinear({ r, g, b }: RGB): LinearRgb {
    return [srgbChannelToLinear(r), srgbChannelToLinear(g), srgbChannelToLinear(b)];
}

/**
 * How much of the background each channel lets through at every step of `buildBlendCurve`, for
 * optics without a fitted transition: `blendColors` without repeating its powers per color.
 */
export function curveTransmissions(hds: CalibrationRgb): Float64Array {
    const transmissions = new Float64Array(3 * BLEND_CURVE_STEPS);
    // Like `blendColors`, an unusable hiding distance is opaque.
    if (hds.some((hd) => !Number.isFinite(hd) || hd <= 0)) return transmissions;
    const step = (3 * Math.max(...hds, 0.01)) / BLEND_CURVE_STEPS;
    for (let channel = 0; channel < 3; channel++) {
        const perStep = Math.pow(0.1, step / hds[channel]);
        let transmission = 1;
        for (let i = channel; i < transmissions.length; i += 3) {
            transmission *= perStep;
            transmissions[i] = transmission;
        }
    }
    return transmissions;
}

/** The nonlinear part of `srgbChannelsToLab`. */
const labCurve = (t: number) => (t > 0.008856 ? Math.cbrt(t) : (903.3 * t + 16) / 116);

/**
 * Writes the Lab values of `buildBlendCurve` after its background into `out` from `offset`, and
 * returns the offset after them. It stays in linear light instead of converting to sRGB and back,
 * so the values differ in the last digits; `scoreCandidate` has the final say.
 */
export function writeBlendCurve(
    background: LinearRgb,
    foreground: LinearRgb,
    transmissions: Float64Array,
    out: Float64Array,
    offset: number
): number {
    const [r, g, b] = foreground;
    const dr = background[0] - r;
    const dg = background[1] - g;
    const db = background[2] - b;
    let at = offset;
    for (let i = 0; i < transmissions.length; i += 3) {
        const red = r + dr * transmissions[i];
        const green = g + dg * transmissions[i + 1];
        const blue = b + db * transmissions[i + 2];
        const x = labCurve((red * 0.4124564 + green * 0.3575761 + blue * 0.1804375) / 0.95047);
        const y = labCurve(red * 0.2126729 + green * 0.7151522 + blue * 0.072175);
        const z = labCurve((red * 0.0193339 + green * 0.119192 + blue * 0.9503041) / 1.08883);
        out[at++] = 116 * y - 16;
        out[at++] = 500 * (x - y);
        out[at++] = 200 * (y - z);
    }
    return at;
}

/**
 * `curveTransmissions` of an existing filament over a candidate. The candidate's color only
 * matters when the filament was calibrated over that very color, so the rest share one result.
 */
function transmissionsOverCandidates(
    filament: Filament
): (candidate: PairFilament) => Float64Array {
    const over = (candidate: PairFilament) =>
        curveTransmissions(resolvePairOptics(filament, candidate).hds);
    const calibration = activeFrontlitCalibration(filament);
    const calibratedOver = new Set(
        calibration
            ? [calibration, ...(calibration.reads ?? [])].map((read) =>
                  formatRgb(hexToRgb(read.baseColor))
              )
            : []
    );
    let shared: Float64Array | undefined;
    return (candidate) =>
        calibratedOver.size > 0 && calibratedOver.has(formatRgb(hexToRgb(candidate.color)))
            ? over(candidate)
            : (shared ??= over(candidate));
}

function minCurveDE(sLab: Lab, curveLabs: Lab[]): number {
    let best = Infinity;
    for (const cLab of curveLabs) {
        best = Math.min(best, deltaELab(sLab, cLab));
    }
    return best;
}

/**
 * Solves blend(C, anchor, t) = target for C in Lab space.
 * Returns the color that, when blended with `anchor` at ratio `t`, produces `target`.
 */
function extrapolateLab(target: Lab, anchor: Lab, t: number): Lab {
    return {
        L: (target.L - (1 - t) * anchor.L) / t,
        a: (target.a - (1 - t) * anchor.a) / t,
        b: (target.b - (1 - t) * anchor.b) / t,
    };
}

// Blend ratios used when extrapolating candidate colors from underserved swatches.
// t=0.7 → candidate is close to the swatch (gentle extrapolation)
// t=0.5 → candidate is the reflection of the filament through the swatch
// t=0.3 → more aggressive; may push out of gamut but gets clamped to valid hex
const EXTRAP_BLEND_RATIOS = [0.3, 0.5, 0.7];

export interface ColorCandidate {
    hex: string;
    /** Recommended starting hiding distance (mm), borrowed from the nearest existing filament by ΔE. */
    td: number;
    /**
     * % reduction in blend-aware weighted-average ΔE vs current filament set.
     * The baseline estimates existing filament↔filament blend potential, so this
     * reflects the candidate's estimated inventory-planning benefit.
     */
    improvementPct: number;
    /** Number of image pixels whose blend-aware error improves with this candidate. */
    pixelsCaptured: number;
    /** 0–1: nearest-filament ΔE normalised to [0,1] across viable candidates. Informational only — ranking uses blend-aware gain directly. */
    isolationScore: number;
}

export interface NextBestColorResult {
    candidate: ColorCandidate | null;
    /** Blend-aware weighted-average ΔE across all image pixels before adding anything. */
    baselineAvgDeltaE: number;
    totalPixels: number;
}

/**
 * Given the current filament set and image swatches, returns the single color
 * whose addition as a new filament would most reduce the blend-aware weighted-
 * average ΔE between the rendered print and the target image.
 *
 * Candidate generation (two sources):
 *   1. Swatch colors in the p75 most underserved (by blend-aware reachable error).
 *   2. Extrapolated heuristic colors: for each underserved swatch S and filament F,
 *      solve blend(C, F, t) = S in Lab space for C at t ∈ {0.3, 0.5, 0.7}.
 *      These candidates may improve coverage when paired with an existing filament,
 *      and are then scored against the same estimated blend curves.
 *
 * Scoring: for each candidate C, gain = Σ_i max(0, currentReachable_i −
 *   newReachable_i) × count_i, where newReachable_i is the minimum ΔE achievable
 *   from swatch i via any existing blend line or any new C↔filament segment.
 */
export function nextBestColor(
    filaments: Filament[],
    imageSwatches: Array<{ hex: string; count?: number }>,
    effectiveOptics?: AppearanceEffectiveOpticsModelV1
): NextBestColorResult {
    const empty: NextBestColorResult = { candidate: null, baselineAvgDeltaE: 0, totalPixels: 0 };

    if (filaments.length === 0 || imageSwatches.length === 0) return empty;

    // Pre-compute color values for filaments and swatches.
    const filamentRgbs: RGB[] = filaments.map((f) => hexToRgb(f.color));
    const filamentLabs: Lab[] = filamentRgbs.map((rgb) => rgbToLab(rgb));
    const filamentTds: number[] = filaments.map((f) => f.td);
    const swatchLabs: Lab[] = imageSwatches.map((s) => rgbToLab(hexToRgb(s.hex)));
    const counts: number[] = imageSwatches.map((s) => s.count ?? 1);

    // -------------------------------------------------------------------------
    // Baseline: blend-aware reachable error for every swatch.
    // Uses sampled Beer-Lambert-style blend curves as an inventory-planning
    // heuristic. This estimates potential coverage, but does not predict the
    // exact auto-paint stack for the current print settings.
    //
    // Blend curves are pre-computed once per filament pair so the expensive
    // rgbToLab conversion isn't repeated for every swatch.
    // -------------------------------------------------------------------------
    const pairCurves: Lab[][] = [];
    for (let fi = 0; fi < filamentRgbs.length; fi++) {
        for (let fj = fi + 1; fj < filamentRgbs.length; fj++) {
            pairCurves.push(
                buildBlendCurve(
                    filamentRgbs[fi],
                    resolvePairOptics(filaments[fj], filaments[fi], effectiveOptics)
                )
            );
            pairCurves.push(
                buildBlendCurve(
                    filamentRgbs[fj],
                    resolvePairOptics(filaments[fi], filaments[fj], effectiveOptics)
                )
            );
        }
    }

    const currentReachable: number[] = swatchLabs.map((sLab) => {
        let best = Infinity;
        for (const fLab of filamentLabs) {
            best = Math.min(best, deltaELab(sLab, fLab));
        }
        for (const curve of pairCurves) {
            best = Math.min(best, minCurveDE(sLab, curve));
        }
        return best;
    });

    const totalPixels = counts.reduce((s, c) => s + c, 0);

    // Residual error below 1 ΔE is below the just-noticeable difference and is
    // treated as fully covered.  This absorbs Lab↔hex quantisation noise so that
    // blend-line midpoints (which land within ~0.5 ΔE of their segment) don't
    // show up as a meaningful gap.
    const COVERAGE_FLOOR = 1.0;
    const effectiveReachable = currentReachable.map((e) => (e >= COVERAGE_FLOOR ? e : 0));

    const baselineTotal = effectiveReachable.reduce((s, e, i) => s + e * counts[i], 0);
    const baselineAvgDeltaE = totalPixels > 0 ? baselineTotal / totalPixels : 0;

    if (baselineAvgDeltaE === 0) return { candidate: null, baselineAvgDeltaE: 0, totalPixels };

    // -------------------------------------------------------------------------
    // Build candidate pool.
    // For each p75-underserved swatch (by weighted contribution = error × count),
    // include the swatch color itself plus extrapolated Lab positions derived from
    // each filament at each blend ratio. Filtering on weighted contribution means
    // a high-frequency moderate-error swatch isn't excluded just because rarer
    // swatches have larger raw errors.
    // -------------------------------------------------------------------------
    const COVERAGE_THRESHOLD = 3.0; // ΔE — skip near-duplicates of existing filaments

    // Weighted contribution: each swatch's share of the total baseline error.
    const weightedContrib = effectiveReachable.map((e, i) => e * counts[i]);
    const sortedContrib = [...weightedContrib].sort((a, b) => a - b);
    const p75ContribThreshold = sortedContrib[Math.floor(sortedContrib.length * 0.75)];

    // These thresholds are still on raw error, used only for scoring weights (not filtering).
    const sortedReachable = [...effectiveReachable].sort((a, b) => a - b);
    const p90Threshold = sortedReachable[Math.floor(sortedReachable.length * 0.9)];
    const maxReachable = sortedReachable[sortedReachable.length - 1];

    interface LabCandidate {
        lab: Lab;
        hex: string;
    }
    const seen = new Set<string>();
    const pool: LabCandidate[] = [];

    const addCandidate = (hex: string) => {
        if (seen.has(hex)) return;
        // Round-trip through hex so the Lab used for scoring and filtering always
        // matches the actual representable color. labToHex clamps out-of-gamut
        // extrapolations, so using the raw extrapolated Lab would score a phantom
        // color and return an inconsistent hex (the original bug).
        const lab = rgbToLab(hexToRgb(hex));
        for (const fLab of filamentLabs) {
            if (deltaELab(lab, fLab) < COVERAGE_THRESHOLD) return;
        }
        seen.add(hex);
        pool.push({ lab, hex });
    };

    for (let c = 0; c < swatchLabs.length; c++) {
        if (weightedContrib[c] < p75ContribThreshold) continue;

        // The swatch color itself.
        addCandidate(imageSwatches[c].hex);

        // Extrapolated: color that, blended with each filament at ratio t, hits this swatch.
        for (const fLab of filamentLabs) {
            for (const t of EXTRAP_BLEND_RATIOS) {
                addCandidate(labToHex(extrapolateLab(swatchLabs[c], fLab, t)));
            }
        }
    }

    if (pool.length === 0) return { candidate: null, baselineAvgDeltaE, totalPixels };

    // -------------------------------------------------------------------------
    // Score every candidate.
    // -------------------------------------------------------------------------
    // Blend curves between a candidate and every filament. The candidate is a hypothetical
    // uncalibrated filament with the borrowed scalar HD, which no profile describes, so both
    // directions use the prior Auto-paint would start from once it is added.
    const candidateCurves = (hex: string, td: number): Lab[][] => {
        const candidate = { color: hex, td };
        const candidateRgb = hexToRgb(hex);
        const curves: Lab[][] = [];
        for (let fi = 0; fi < filamentRgbs.length; fi++) {
            curves.push(
                buildBlendCurve(filamentRgbs[fi], resolvePairOptics(candidate, filaments[fi]))
            );
            curves.push(buildBlendCurve(candidateRgb, resolvePairOptics(filaments[fi], candidate)));
        }
        return curves;
    };

    // The nearest filament of every candidate lends it its hiding distance.
    const nearestFilaments = pool.map(({ lab }) => {
        let nearestFilamentDE = Infinity;
        let estimatedTd = filaments[0].td;
        for (let fi = 0; fi < filamentLabs.length; fi++) {
            const de = deltaELab(lab, filamentLabs[fi]);
            if (de < nearestFilamentDE) {
                nearestFilamentDE = de;
                estimatedTd = filamentTds[fi];
            }
        }
        return { nearestFilamentDE, estimatedTd };
    });

    const swatchWeight = (i: number) =>
        effectiveReachable[i] >= maxReachable
            ? 3.0
            : effectiveReachable[i] >= p90Threshold
              ? 2.0
              : 1.0;

    const scoreCandidate = (index: number) => {
        const { lab, hex } = pool[index];
        // Pre-compute candidate↔filament blend curves once, then check all swatches against them.
        const candCurves = candidateCurves(hex, nearestFilaments[index].estimatedTd);
        let weightedGain = 0;
        let rawGain = 0;
        for (let i = 0; i < swatchLabs.length; i++) {
            let newReachable = currentReachable[i];
            newReachable = Math.min(newReachable, deltaELab(swatchLabs[i], lab));
            for (const curve of candCurves) {
                newReachable = Math.min(newReachable, minCurveDE(swatchLabs[i], curve));
            }
            const improvement = effectiveReachable[i] - newReachable;
            if (improvement > 0) {
                weightedGain += improvement * counts[i] * swatchWeight(i);
                rawGain += improvement * counts[i];
            }
        }
        return { weightedGain, rawGain };
    };
    const scores = new Map<number, ReturnType<typeof scoreCandidate>>();

    const prepareSearch = (): CandidateSearch => {
        // Covered swatches cannot improve.
        const open = swatchLabs.flatMap((_, i) =>
            effectiveReachable[i] > 0 && counts[i] > 0 ? [i] : []
        );
        const filamentLinear = filamentRgbs.map(rgbToLinear);
        const filamentTransmissions = filaments.map(transmissionsOverCandidates);
        return {
            labs: Float64Array.from(
                open.flatMap((i) => [swatchLabs[i].L, swatchLabs[i].a, swatchLabs[i].b])
            ),
            reachable: Float64Array.from(open, (i) => currentReachable[i]),
            weights: Float64Array.from(open, (i) => counts[i] * swatchWeight(i)),
            // The same colors as `candidateCurves`, without the filaments themselves: every
            // swatch reaches those already.
            writePoints: (index, out) => {
                const { lab, hex } = pool[index];
                const candidate = { color: hex, td: nearestFilaments[index].estimatedTd };
                const linear = rgbToLinear(hexToRgb(hex));
                const own = curveTransmissions(resolvePairOptics(candidate, filaments[0]).hds);
                out[0] = lab.L;
                out[1] = lab.a;
                out[2] = lab.b;
                let at = 3;
                for (let fi = 0; fi < filaments.length; fi++) {
                    const over = filamentTransmissions[fi](candidate);
                    at = writeBlendCurve(filamentLinear[fi], linear, own, out, at);
                    at = writeBlendCurve(linear, filamentLinear[fi], over, out, at);
                }
                return at / 3;
            },
        };
    };

    // Rank by weighted gain; report improvement from unweighted gain so improvementPct ∈ [0,100].
    const winnerIndex = findBestCandidate(
        pool.length,
        1 + filaments.length * 2 * BLEND_CURVE_STEPS,
        (index) => {
            const score = scoreCandidate(index);
            scores.set(index, score);
            return score.weightedGain;
        },
        prepareSearch
    );
    const winner = {
        ...pool[winnerIndex],
        ...nearestFilaments[winnerIndex],
        rawGain: scores.get(winnerIndex)!.rawGain,
    };

    // Isolation score is informational — blend-aware gain already rewards isolated
    // candidates (longer C↔F segments cover more Lab space).
    let maxIsolation = 0;
    for (const { nearestFilamentDE } of nearestFilaments) {
        maxIsolation = Math.max(maxIsolation, nearestFilamentDE);
    }

    // -------------------------------------------------------------------------
    // Build the result for the winning candidate.
    // -------------------------------------------------------------------------

    // Pixel capture: swatches whose blend-aware reachable error improves with the winner.
    const winnerCurves = candidateCurves(winner.hex, winner.estimatedTd);
    let pixelsCaptured = 0;
    for (let i = 0; i < swatchLabs.length; i++) {
        if (effectiveReachable[i] === 0) continue;
        let newReachable = effectiveReachable[i];
        newReachable = Math.min(newReachable, deltaELab(swatchLabs[i], winner.lab));
        for (const curve of winnerCurves) {
            newReachable = Math.min(newReachable, minCurveDE(swatchLabs[i], curve));
        }
        if (newReachable < effectiveReachable[i]) pixelsCaptured += counts[i];
    }

    // Hiding distance: borrow from the nearest existing filament by ΔE. `td` is
    // already the frontlit hiding distance (schema v2), so no scale conversion.
    let nearestFilamentIdx = 0;
    let nearestDE = Infinity;
    for (let fi = 0; fi < filamentLabs.length; fi++) {
        const de = deltaELab(winner.lab, filamentLabs[fi]);
        if (de < nearestDE) {
            nearestDE = de;
            nearestFilamentIdx = fi;
        }
    }
    const recommendedTd = filaments[nearestFilamentIdx].td;

    const isolationScore = winner.nearestFilamentDE / maxIsolation;
    const improvementPct = (winner.rawGain / baselineTotal) * 100;

    return {
        candidate: {
            hex: winner.hex,
            td: recommendedTd,
            improvementPct,
            pixelsCaptured,
            isolationScore,
        },
        baselineAvgDeltaE,
        totalPixels,
    };
}
