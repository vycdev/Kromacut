/**
 * Keep shading (#449): match color first, then spend what is left on keeping apart the image
 * colors that touch. Matching color alone gives neighboring shades the same nearest printable
 * color, so faces and skies print flat. Here two touching colors should still differ after
 * printing, the same way round as in the image, while each stays near its closest color.
 * React-free and deterministic.
 */
import {
    deltaE2000Lab,
    exactAnchorMapping,
    PREDICTION_UNCERTAINTY_PENALTY,
    predictionConfidenceValue,
    type AchievableColor,
    type Lab,
    type MappedTarget,
    type WeightedLab,
} from './autoPaintModel.ts';
import type { ShadingBorders } from './shadingBorders.ts';

/** How much further than its closest printable color a color may print, in CIEDE2000. */
const MAX_EXTRA_COLOR_ERROR = 18;
/** What a border that vanishes costs, in the same units as a color error. */
const LOST_BORDER_COST = 20;
/** A printed difference of this size counts as a border fully kept. */
const KEPT_DIFFERENCE = 6;
/** A border printed the wrong way round costs up to this many vanished ones. */
const MAX_REVERSED_BORDER = 3;
/** Cost of each unit a printed difference is larger than the image's. */
const EXAGGERATION_WEIGHT = 0.1;
/** Cost of each unit of difference in some other direction, such as an unrelated hue. */
const FALSE_COLOR_WEIGHT = 0.4;
const MAX_FALSE_COLOR = 40;
/** Hue and chroma carry less of a shape than lightness does. */
const CHROMA_SCALE = 0.6;
/** Two filaments cannot match hues, so shading counts for more there. */
const SHADING_WEIGHT = 1;
const TWO_FILAMENT_SHADING_WEIGHT = 1.5;

/** Lightness shifts to start from, so one poor starting point does not decide the result. */
const SCORE_STARTS = [0, -20, 20];
const FINAL_STARTS = [0, -30, -20, -10, 10, 20, 30];
const MAX_ROUNDS = 40;

/** Small costs that settle near ties in favor of the simpler print. */
const LAYER_COST = 0.01;
const SWAP_COST = 0.05;
/** Most stacks tried when refining an order, so many filaments cannot stall a build. */
const MAX_CANDIDATES = 400;
const TIE = 1e-9;

export interface ShadingTarget extends WeightedLab {
    hex: string;
}

export interface ShadingMatcher {
    /** The grouped image colors, which stand in for all of them in the filament-order search. */
    groups: readonly WeightedLab[];
    /** What a stack loses in color and shading together; lower is better. */
    score(palette: readonly AchievableColor[], swaps: number): number;
    /** The printed color of each target, in target order. */
    map(palette: AchievableColor[]): MappedTarget[];
}

/** From one color to another, with chroma scaled down. */
function difference(from: Lab, to: Lab) {
    const L = from.L - to.L;
    const a = CHROMA_SCALE * (from.a - to.a);
    const b = CHROMA_SCALE * (from.b - to.b);
    return { L, a, b, size: Math.sqrt(L * L + a * a + b * b) };
}
type Difference = ReturnType<typeof difference>;

/** What a border loses when its image difference `wanted` prints as `from` next to `to`. */
function borderCost(wanted: Difference, from: Lab, to: Lab): number {
    const { size } = wanted;
    if (size < 1) return 0;
    const L = from.L - to.L;
    const a = CHROMA_SCALE * (from.a - to.a);
    const b = CHROMA_SCALE * (from.b - to.b);
    const kept = (L * wanted.L + a * wanted.a + b * wanted.b) / size;
    const missing = 1 - kept / Math.min(size, KEPT_DIFFERENCE);
    const lost =
        Math.min(MAX_REVERSED_BORDER, Math.max(0, missing)) * Math.min(1, size / KEPT_DIFFERENCE);
    const falseL = L - (kept * wanted.L) / size;
    const falseA = a - (kept * wanted.a) / size;
    const falseB = b - (kept * wanted.b) / size;
    const falseColor = Math.sqrt(falseL * falseL + falseA * falseA + falseB * falseB);
    return (
        LOST_BORDER_COST * lost +
        EXAGGERATION_WEIGHT * Math.max(0, kept - size) +
        FALSE_COLOR_WEIGHT * Math.min(MAX_FALSE_COLOR, falseColor)
    );
}

const colorErrors = (palette: readonly AchievableColor[], color: Lab) =>
    palette.map(
        (entry) =>
            deltaE2000Lab(entry.lab, color) +
            (1 - predictionConfidenceValue(entry)) * PREDICTION_UNCERTAINTY_PENALTY
    );

/** Palette entries near enough to the closest one to consider. */
function nearClosest(errors: readonly number[]): number[] {
    const limit = Math.min(...errors) + MAX_EXTRA_COLOR_ERROR;
    return errors.flatMap((error, index) => (error <= limit ? [index] : []));
}

/** The candidate with the lowest cost, the first of equals. */
function cheapest(candidates: readonly number[], cost: (index: number) => number): number {
    let best = candidates[0];
    let bestCost = Infinity;
    for (const candidate of candidates) {
        const value = cost(candidate);
        if (value < bestCost - TIE) {
            bestCost = value;
            best = candidate;
        }
    }
    return best;
}

/** Prepare one image's colors for scoring and mapping. */
export function createShadingMatcher(
    targets: readonly ShadingTarget[],
    borders: ShadingBorders,
    filamentCount: number
): ShadingMatcher {
    const shadingWeight = filamentCount <= 2 ? TWO_FILAMENT_SHADING_WEIGHT : SHADING_WEIGHT;

    // Only the groups these targets use, each at the average color of its targets.
    const sourceGroups = targets.map(
        (target) => borders.groupByHex.get(target.hex.toLowerCase()) ?? -1
    );
    const used = [...new Set(sourceGroups)].sort((left, right) => left - right);
    const indexOfGroup = new Map(used.map((group, index) => [group, index]));
    const groupOf = sourceGroups.map((group) => indexOfGroup.get(group)!);
    const groups: WeightedLab[] = used.map(() => ({ L: 0, a: 0, b: 0, weight: 0 }));
    const memberCounts = used.map(() => 0);
    const totalWeight = targets.reduce((sum, target) => sum + target.weight, 0);
    targets.forEach((target, index) => {
        const group = groups[groupOf[index]];
        group.L += target.L * target.weight;
        group.a += target.a * target.weight;
        group.b += target.b * target.weight;
        group.weight += target.weight;
        memberCounts[groupOf[index]]++;
    });
    for (const group of groups) {
        group.L /= group.weight;
        group.a /= group.weight;
        group.b /= group.weight;
        group.weight /= totalWeight;
    }

    const wanted = groups.map((from) => groups.map((to) => difference(from, to)));
    /** The weight of each border, by its share of the visible border length. */
    const weightsOf = (lengths: Float64Array) => {
        const lengthBetween = (from: number, to: number) =>
            from === to || used[from] < 0 || used[to] < 0
                ? 0
                : lengths[used[from] * borders.groupCount + used[to]];
        // A photo's many faint steps must not drown its visible edges.
        let visibleLength = 0;
        groups.forEach((_, from) =>
            groups.forEach((__, to) => {
                visibleLength +=
                    lengthBetween(from, to) * Math.min(1, wanted[from][to].size / KEPT_DIFFERENCE);
            })
        );
        return visibleLength > 0
            ? (from: number, to: number) =>
                  (shadingWeight * lengthBetween(from, to)) / visibleLength
            : undefined;
    };
    const usualWeights = weightsOf(borders.lengths);
    // Marked colors weigh more (#451), so the borders there must too, or a marked face prints flat.
    const markedShare = borders.markedShare ?? 0;
    const markedWeights =
        markedShare > 0 && borders.marked ? weightsOf(borders.marked.lengths) : undefined;
    const weightBetween = (from: number, to: number) => {
        const weight = usualWeights?.(from, to) ?? 0;
        return markedWeights
            ? (1 - markedShare) * weight + markedShare * markedWeights(from, to)
            : weight;
    };
    /** Each group's neighbors, with the weight of their shared border. */
    const neighbors = groups.map((_, from) =>
        groups.flatMap((__, to) => {
            const weight = weightBetween(from, to);
            return weight > 0 ? [{ to, weight }] : [];
        })
    );

    // What each border costs with every layer on this side, for the layer its other side has. Most
    // sides keep theirs from one round to the next, so this is worked out again only when it changes.
    const borderCosts = neighbors.map((around) =>
        around.map(() => ({ layer: -1, costs: new Float64Array(0) }))
    );

    /** Choose a printed color per group: settle one at a time until none can improve. */
    const solve = (palette: readonly AchievableColor[], starts: readonly number[]) => {
        const errors = groups.map((group) => colorErrors(palette, group));
        const allowed = errors.map(nearClosest);
        for (const around of borderCosts) {
            for (const known of around) {
                known.layer = -1;
                if (known.costs.length < palette.length) {
                    known.costs = new Float64Array(palette.length);
                }
            }
        }
        const sums = new Float64Array(palette.length);
        let best: number[] = [];
        let bestTotal = Infinity;
        for (const shift of starts) {
            const choice = groups.map((group, index) => {
                if (shift === 0) return cheapest(allowed[index], (entry) => errors[index][entry]);
                const shifted = { ...group, L: Math.min(100, Math.max(0, group.L + shift)) };
                return cheapest(allowed[index], (entry) =>
                    deltaE2000Lab(palette[entry].lab, shifted)
                );
            });
            /** Set `sums` to what a group's borders cost with each layer it may print. */
            const sumBorders = (group: number) => {
                const entries = allowed[group];
                for (const entry of entries) sums[entry] = 0;
                neighbors[group].forEach(({ to, weight }, border) => {
                    const known = borderCosts[group][border];
                    const { costs } = known;
                    if (known.layer !== choice[to]) {
                        known.layer = choice[to];
                        const { lab } = palette[choice[to]];
                        for (const entry of entries) {
                            costs[entry] = borderCost(wanted[group][to], palette[entry].lab, lab);
                        }
                    }
                    for (const entry of entries) sums[entry] += weight * costs[entry];
                });
            };
            for (let round = 0; round < MAX_ROUNDS; round++) {
                let changed = false;
                for (let group = 0; group < groups.length; group++) {
                    sumBorders(group);
                    // Each border counts once from either side.
                    const next = cheapest(
                        allowed[group],
                        (entry) => groups[group].weight * errors[group][entry] + 2 * sums[entry]
                    );
                    if (next !== choice[group]) {
                        choice[group] = next;
                        changed = true;
                    }
                }
                if (!changed) break;
            }
            const total = choice.reduce((sum, entry, group) => {
                sumBorders(group);
                return sum + groups[group].weight * errors[group][entry] + sums[entry];
            }, 0);
            if (total < bestTotal - TIE) {
                bestTotal = total;
                best = choice;
            }
        }
        return { choice: best, total: bestTotal };
    };

    const printable = (palette: readonly AchievableColor[]) =>
        palette.flatMap((entry, index) => (entry.surfaceEligible === false ? [] : [index]));

    return {
        groups,
        score(palette, swaps) {
            const surfaces = printable(palette).map((index) => palette[index]);
            if (surfaces.length === 0 || groups.length === 0) return Infinity;
            return (
                solve(surfaces, SCORE_STARTS).total +
                palette.length * LAYER_COST +
                swaps * SWAP_COST
            );
        },
        map(palette) {
            const indices = printable(palette);
            if (indices.length === 0) return [];
            const surfaces = indices.map((index) => palette[index]);
            const { choice } = solve(surfaces, FINAL_STARTS);
            return targets.map((target, index) => {
                // A color calibrated on this very stack prints as measured.
                const anchor = exactAnchorMapping(surfaces, target);
                if (anchor) return { ...anchor, paletteIndex: indices[anchor.paletteIndex] };
                const group = groupOf[index];
                let entry = choice[group];
                if (memberCounts[group] > 1) {
                    // Set each color against its group's neighbors, so similar ones move together.
                    const errors = colorErrors(surfaces, target);
                    const toNeighbors = neighbors[group].map(({ to, weight }) => ({
                        weight,
                        wanted: difference(target, groups[to]),
                        lab: surfaces[choice[to]].lab,
                    }));
                    entry = cheapest(nearClosest(errors), (candidate) =>
                        toNeighbors.reduce(
                            (cost, border) =>
                                cost +
                                2 *
                                    border.weight *
                                    borderCost(border.wanted, surfaces[candidate].lab, border.lab),
                            groups[group].weight * errors[candidate]
                        )
                    );
                }
                return {
                    target,
                    paletteIndex: indices[entry],
                    mappedLab: surfaces[entry].lab,
                    projectedHeight: surfaces[entry].height,
                };
            });
        },
    };
}

/**
 * Improve a filament order for color and shading together. From each starting order, move, remove
 * or insert one filament at a time while that helps; the best stack found wins.
 */
export function refineOrderForShading<T extends { id: string }>(
    starts: readonly (readonly T[])[],
    filaments: readonly T[],
    maxExtraRepeats: number,
    score: (order: readonly T[]) => number,
    /** A Base layer lies under the order, so either of two filaments may be left out. */
    onBase = false
): { order: T[]; score: number; candidates: number } {
    const scores = new Map<string, number>();
    const evaluate = (order: readonly T[]) => {
        const key = JSON.stringify(order.map(({ id }) => id));
        let value = scores.get(key);
        if (value === undefined) {
            if (scores.size >= MAX_CANDIDATES) return Infinity;
            value = score(order);
            scores.set(key, value);
        }
        return value;
    };
    const isValid = (order: readonly T[]) =>
        order.length > 0 &&
        order.every(({ id }, index) => id !== order[index - 1]?.id) &&
        order.length - new Set(order.map(({ id }) => id)).size <= maxExtraRepeats;
    const insert = (order: readonly T[], at: number, filament: T) => [
        ...order.slice(0, at),
        filament,
        ...order.slice(at),
    ];
    // Two filaments shade well only with the dark one below: dark over light hides the light one
    // within a layer or two.
    const canReorder = filaments.length > 2;

    let best = { order: [...starts[0]], score: Infinity };
    for (const start of starts) {
        let current = { order: [...start], score: evaluate(start) };
        for (;;) {
            let next = current;
            const consider = (order: T[]) => {
                if (!isValid(order)) return;
                const value = evaluate(order);
                if (value < next.score - TIE) next = { order, score: value };
            };
            const { order } = current;
            order.forEach((filament, from) => {
                const rest = order.filter((_, index) => index !== from);
                if (canReorder || onBase) consider(rest);
                if (!canReorder) return;
                for (let to = 0; to < order.length; to++) {
                    if (to !== from) consider(insert(rest, to, filament));
                }
            });
            for (const filament of filaments) {
                for (let at = canReorder ? 0 : 1; at <= order.length; at++) {
                    consider(insert(order, at, filament));
                }
            }
            if (next === current) break;
            current = next;
        }
        if (current.score < best.score - TIE) best = current;
    }
    return { ...best, candidates: scores.size };
}
