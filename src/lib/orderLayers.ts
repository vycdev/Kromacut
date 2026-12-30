/**
 * The printable layers of filament orders that mostly start alike, and a lower limit for their scores.
 *
 * `buildAchievableColorPalette` works out every layer of every order. A layer depends only on the
 * filaments up to its own, so this keeps the layers of the last order, filament by filament, and
 * only adds those that the next order does not share. The steps and numbers are the same.
 *
 * The limit lets the search skip orders that cannot win. `evaluateSequenceAgainstImage` prints every
 * image color as one of the order's layers, so none can come nearer than its nearest layer. Each
 * part of the score is taken at its lowest for those distances. Doubles round either way, so each
 * margin below is on the side that lowers the limit and larger than all rounding it covers. A sum
 * over n colors, added in any order, is off by less than n * 1e-15 of it: under 1e-9 for a million.
 */
import {
    calculateTransitionThickness,
    ceilAutoPaintHeightToPrintableStack,
    DETAIL_COVERAGE_DE,
    DETAIL_COVERAGE_PENALTY,
    floorAutoPaintHeightToPrintableStack,
    getIdentityPredictionConfidence,
    hexToRgb,
    isIdentityAppearance,
    LAYER_PENALTY,
    MAX_PRINTABLE_AUTO_PAINT_LAYERS as MAX_LAYERS,
    PREDICTION_UNCERTAINTY_PENALTY,
    PRINTABLE_HEIGHT_EPSILON,
    REALIZED_ERROR_TAIL_PERCENTILE,
    REALIZED_ERROR_TAIL_WEIGHT,
    roundPrintableHeight,
    USEFUL_PALETTE_MATCH_DE,
    WASTED_LAYER_PENALTY,
    type AchievableColor,
    type WeightedLab,
} from './autoPaintModel.ts';
import { createIdentityAppearanceRankModel } from './appearanceModel.ts';
import { srgbChannelsToLab, type Lab } from './colorDifference.ts';
import {
    blendEffectiveTransition,
    createPriorEffectiveOpticsModel,
    minimumOpaqueFoundationThickness,
    resolveEffectiveFilamentOptics,
    resolveEffectiveTransitionOptics,
    type EffectiveTransitionOptics,
} from './effectiveOptics.ts';
import type { AppearanceRankModelV1 } from '../types/appearance';
import type { Filament } from '../types/index.ts';

type Rgb = [number, number, number];

/** One filament of an order, with all that lies below it. */
interface Level {
    filament: Filament;
    /** The color on top, as planned and as rounded to printable layers. */
    planned: Rgb;
    printed: Rgb;
    /** The height on top, likewise. */
    end: number;
    top: number;
    /** How many layers there are up to here. */
    layers: number;
    /** The square of how far each image color is from its nearest layer up to here, once needed. */
    nearest: Float64Array;
    hasNearest: boolean;
}

export interface OrderLayers {
    /** What `buildAchievableColorPalette` gives, until the next call; undefined if it is needed. */
    palette(order: readonly Filament[]): AchievableColor[] | undefined;
    /** A score that the order cannot reach or go below; -Infinity when there is none. */
    atLeast(order: readonly Filament[]): number;
}

const BANDS_PER_UNIT = 4;

/**
 * The least CIEDE2000 difference that a square from `goNearer` can stand for. The difference is the
 * length of (dL, dC, dH), at most 1.4 times longer by the rotation. dH is a root of what is left of
 * numbers up to 1e5, so it is the least exact: 1e-5 off at most. 1e-4 is more than that. The factor
 * is for the rotations left out: at most 1.3e-4 of the square, so 0.65e-4 of the length.
 */
const leastDifference = (square: number) => Math.max(0, Math.sqrt(square) * (1 - 1e-4) - 1e-4);

/**
 * The percentile is the lowest error with at most this share of the weight above it. A little more
 * than that share can only find a lower one. Exactly 5% is common: one of 20 equal colors.
 */
const TAIL_SHARE = 1 - REALIZED_ERROR_TAIL_PERCENTILE + 1e-9;

/** More than the rounding of all other sums in a score, which are of numbers up to about 100. */
const SCORE_MARGIN = 1e-6;

const cosine = (degrees: number) => Math.cos((degrees * Math.PI) / 180);
const sine = (degrees: number) => Math.sin((degrees * Math.PI) / 180);
const COS_30 = cosine(30);
const SIN_30 = sine(30);
const COS_6 = cosine(6);
const SIN_6 = sine(6);
const COS_63 = cosine(63);
const SIN_63 = sine(63);
const COS_275 = cosine(275);
const SIN_275 = sine(275);
const COS_75 = cosine(75);

/** How saturated a color is to CIEDE2000, from 0 to 1. */
const chromaWeight = (chroma: number) => {
    const square = chroma * chroma;
    const seventh = square * square * square * chroma;
    return Math.sqrt(seventh / (seventh + 25 ** 7));
};

/** Undefined when the settings need `buildAchievableColorPalette` for every order. */
export function createOrderLayers(options: {
    imageColors: readonly WeightedLab[];
    layerHeight: number;
    firstLayerHeight: number;
    maxHeight?: number;
    transitionOpacity?: number;
    appearanceModel?: AppearanceRankModelV1;
    baseFilament?: Filament;
}): OrderLayers | undefined {
    const {
        imageColors,
        layerHeight,
        firstLayerHeight,
        transitionOpacity,
        baseFilament,
        appearanceModel = createIdentityAppearanceRankModel(),
    } = options;
    // Measured colors depend on the whole recipe below them. Heights with more decimals than are
    // printed can round to other layers than they add up to.
    if (
        !isIdentityAppearance(appearanceModel) ||
        !(layerHeight > 0) ||
        roundPrintableHeight(layerHeight) !== layerHeight ||
        roundPrintableHeight(firstLayerHeight) !== firstLayerHeight
    ) {
        return undefined;
    }
    const predictionConfidence = getIdentityPredictionConfidence(appearanceModel);
    const givenOptics = appearanceModel.effectiveOptics?.filaments.length
        ? appearanceModel.effectiveOptics
        : undefined;
    const foundationHeight = Math.max(firstLayerHeight, layerHeight);
    const heightLimit =
        options.maxHeight === undefined
            ? Infinity
            : floorAutoPaintHeightToPrintableStack(
                  options.maxHeight,
                  layerHeight,
                  firstLayerHeight
              );

    const count = imageColors.length;
    const targetL = Float64Array.from(imageColors, ({ L }) => L);
    const targetAs = Float64Array.from(imageColors, ({ a }) => a);
    const targetBs = Float64Array.from(imageColors, ({ b }) => b);
    const chromas = Float64Array.from(imageColors, ({ a, b }) => Math.hypot(a, b));
    const weights = Float64Array.from(imageColors, ({ weight }) => weight);
    const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
    const bands = new Float64Array(256);

    const levels: Level[] = [];
    let depth = 0;
    const palette: AchievableColor[] = [];

    const opticsByPair = new Map<string, EffectiveTransitionOptics>();
    const opticsOver = (filament: Filament, below: Filament) => {
        const key = JSON.stringify([filament.id, below.id]);
        let optics = opticsByPair.get(key);
        if (!optics) {
            optics = resolveEffectiveTransitionOptics(
                givenOptics ?? createPriorEffectiveOpticsModel([filament, below]),
                filament.id,
                below.id
            )!;
            opticsByPair.set(key, optics);
        }
        return optics;
    };

    const addLayer = (level: Level, [r, g, b]: Rgb, height: number, surfaceEligible: boolean) => {
        palette[level.layers++] = {
            height,
            lab: srgbChannelsToLab(r, g, b),
            rgb: { r, g, b },
            filamentId: level.filament.id,
            zoneIndex: depth,
            surfaceEligible,
            predictionConfidence,
        };
        level.top = height;
    };

    const addFoundation = (level: Level) => {
        const { filament } = level;
        const optics = givenOptics ?? createPriorEffectiveOpticsModel([filament]);
        const { color } = resolveEffectiveFilamentOptics(givenOptics, filament);
        const { r, g, b } = hexToRgb(filament.color);
        level.planned = [color[0], color[1], color[2]];
        level.printed = [r, g, b];
        level.end = ceilAutoPaintHeightToPrintableStack(
            Math.max(
                foundationHeight,
                filament === baseFilament && startsOnBase
                    ? 0
                    : minimumOpaqueFoundationThickness(optics, filament.id)
            ),
            layerHeight,
            foundationHeight
        );
        level.layers = 0;
        level.top = 0;
        while (level.top < level.end - PRINTABLE_HEIGHT_EPSILON && level.layers < MAX_LAYERS) {
            const height = roundPrintableHeight(
                level.top + (level.layers === 0 ? foundationHeight : layerHeight)
            );
            // Only the last one hides what is under the print.
            const surfaceEligible = height + PRINTABLE_HEIGHT_EPSILON >= level.end;
            addLayer(level, level.printed, height, surfaceEligible);
        }
    };

    const addTransition = (level: Level, below: Level) => {
        const optics = opticsOver(level.filament, below.filament);
        const [r, g, b] = below.planned;
        const [filamentR, filamentG, filamentB] = optics.fallbackColor;
        const thickness = calculateTransitionThickness(
            { r, g, b },
            { r: filamentR, g: filamentG, b: filamentB },
            [optics.hdChannels[0], optics.hdChannels[1], optics.hdChannels[2]],
            layerHeight,
            transitionOpacity,
            optics.transmissionExponent,
            optics.substrateHdMultiplier,
            optics
        );
        level.planned = blendEffectiveTransition(below.planned, optics, thickness);
        level.end = below.end + thickness;
        level.layers = below.layers;
        level.top = below.top;
        let printed = 0;
        while (level.top < level.end - PRINTABLE_HEIGHT_EPSILON && level.layers < MAX_LAYERS) {
            printed += layerHeight;
            level.printed = blendEffectiveTransition(
                below.printed,
                optics,
                roundPrintableHeight(printed)
            );
            addLayer(level, level.printed, roundPrintableHeight(level.top + layerHeight), true);
        }
    };

    let startsOnBase = false;
    /** Bring the levels to an order. False when the layers need the full simulation. */
    const goTo = (order: readonly Filament[]): boolean => {
        const onBase = baseFilament !== undefined && order[0].id !== baseFilament.id;
        if (onBase !== startsOnBase) depth = 0;
        startsOnBase = onBase;
        const offset = onBase ? 1 : 0;
        const length = order.length + offset;
        const filamentAt = (index: number) =>
            index < offset ? baseFilament! : order[index - offset];
        let shared = 0;
        while (
            shared < depth &&
            shared < length &&
            levels[shared].filament === filamentAt(shared)
        ) {
            shared++;
        }
        for (depth = shared; depth < length; depth++) {
            const filament = filamentAt(depth);
            const below = levels[depth - 1];
            // Two zones of one filament on top of each other print as one.
            if (below?.filament.id === filament.id) return false;
            const level = (levels[depth] ??= {
                filament,
                planned: [0, 0, 0],
                printed: [0, 0, 0],
                end: 0,
                top: 0,
                layers: 0,
                nearest: new Float64Array(0),
                hasNearest: false,
            });
            level.filament = filament;
            level.hasNearest = false;
            if (below) addTransition(level, below);
            else addFoundation(level);
        }
        const { layers, end } = levels[depth - 1];
        palette.length = layers;
        // At the very limit the full simulation decides whether the order must get thinner.
        return layers < MAX_LAYERS && end + 1e-6 <= heightLimit;
    };

    /** Lower `nearest` to the squared CIEDE2000 difference of each image color from a layer, or less. */
    const goNearer = (nearest: Float64Array, { L, a, b }: Lab) => {
        const chroma = Math.sqrt(a * a + b * b);
        for (let index = 0; index < count; index++) {
            const most = nearest[index];
            const meanL = (L + targetL[index]) / 2 - 50;
            const offset = meanL * meanL;
            const dL = (targetL[index] - L) / (1 + (0.015 * offset) / Math.sqrt(20 + offset));
            const lightness = dL * dL;
            if (lightness >= most) continue;

            const targetB = targetBs[index];
            const mean = (chroma + chromas[index]) / 2;
            const stretch = 1.5 - 0.5 * chromaWeight(mean);
            const a1 = stretch * a;
            const a2 = stretch * targetAs[index];
            const chroma1 = Math.sqrt(a1 * a1 + b * b);
            const chroma2 = Math.sqrt(a2 * a2 + targetB * targetB);
            const meanChroma = (chroma1 + chroma2) / 2;
            const dC = (chroma2 - chroma1) / (1 + 0.045 * meanChroma);
            // The rotation takes at most 0.75 * dC² from dC² + dH², whatever dH is.
            const known = lightness + 0.25 * dC * dC;
            if (known >= most) continue;

            // The mean hue points along the sum of both unit vectors. Without a clear direction the
            // terms above have to do.
            let square = known;
            const product = chroma1 * chroma2;
            if (product > 1e-6) {
                const x = a1 * chroma2 + a2 * chroma1;
                const y = b * chroma2 + targetB * chroma1;
                const length = Math.sqrt(x * x + y * y);
                if (length > 1e-3 * product) {
                    const cos = x / length;
                    const sin = y / length;
                    const cos2 = cos * cos - sin * sin;
                    const sin2 = 2 * cos * sin;
                    const cos3 = cos2 * cos - sin2 * sin;
                    const sin3 = sin2 * cos + cos2 * sin;
                    const cos4 = cos2 * cos2 - sin2 * sin2;
                    const sin4 = 2 * cos2 * sin2;
                    const weight =
                        1 -
                        0.17 * (cos * COS_30 + sin * SIN_30) +
                        0.24 * cos2 +
                        0.32 * (cos3 * COS_6 - sin3 * SIN_6) -
                        0.2 * (cos4 * COS_63 + sin4 * SIN_63);
                    const hue = Math.max(0, 2 * (product - a1 * a2 - b * targetB));
                    const scale = 1 + 0.015 * meanChroma * weight;
                    square = lightness + dC * dC + hue / (scale * scale);
                    // Only bluish hues turn; `leastDifference` allows for those beyond 75 degrees.
                    if (cos * COS_275 + sin * SIN_275 > COS_75) {
                        const from = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
                        const turn = Math.exp(-(((from - 275) / 25) ** 2));
                        const rotation =
                            -2 * chromaWeight(meanChroma) * Math.sin((Math.PI / 3) * turn);
                        const clockwise = a1 * targetB - a2 * b;
                        const dH = (Math.sign(clockwise) * Math.sqrt(hue)) / scale;
                        square += rotation * dC * dH;
                    }
                }
            }
            if (square < most) nearest[index] = Math.max(0, square);
        }
    };

    /** The lowest score that an order with these distances could have. */
    const lowestScore = ({ nearest, layers }: Level): number => {
        let errors = 0;
        let covered = 0;
        let useful = 0;
        bands.fill(0);
        for (let index = 0; index < count; index++) {
            const error = leastDifference(nearest[index]);
            const weight = weights[index];
            errors += error * weight;
            if (error <= DETAIL_COVERAGE_DE) covered += weight;
            if (error < USEFUL_PALETTE_MATCH_DE) useful++;
            bands[Math.min(bands.length - 1, Math.floor(error * BANDS_PER_UNIT))] += weight;
        }
        // The band that the percentile is in, or one below it. Its lower edge is what counts.
        const tail = totalWeight * TAIL_SHARE;
        let band = bands.length - 1;
        let above = bands[band];
        while (band > 0 && above <= tail) above += bands[--band];
        let score =
            errors / totalWeight +
            REALIZED_ERROR_TAIL_WEIGHT * (band / BANDS_PER_UNIT) +
            (1 - covered / totalWeight) * DETAIL_COVERAGE_PENALTY +
            (1 - predictionConfidence.confidence) * PREDICTION_UNCERTAINTY_PENALTY +
            layers * LAYER_PENALTY;
        if (layers > 1) {
            if (count > 1) score += 1 - Math.min(1, layers / count);
            score += Math.max(0, layers - useful) * WASTED_LAYER_PENALTY;
        }
        return score - SCORE_MARGIN;
    };

    return {
        palette: (order) => (goTo(order) ? palette : undefined),
        atLeast(order) {
            if (!goTo(order)) return -Infinity;
            for (let index = 0; index < depth; index++) {
                const level = levels[index];
                if (level.hasNearest) continue;
                if (level.nearest.length < count) level.nearest = new Float64Array(count);
                if (index === 0) level.nearest.fill(Infinity);
                else level.nearest.set(levels[index - 1].nearest);
                const first = levels[index - 1]?.layers ?? 0;
                for (let layer = first; layer < level.layers; layer++) {
                    if (palette[layer].surfaceEligible) goNearer(level.nearest, palette[layer].lab);
                }
                level.hasNearest = true;
            }
            return lowestScore(levels[depth - 1]);
        },
    };
}
