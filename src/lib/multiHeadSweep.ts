/**
 * Broad search over the filament orders of one multi-head window.
 *
 * Simulating every order layer by layer repeats almost all of the work: orders that start with
 * the same filaments have the same colors up to where they differ, and a layer changes the color
 * under its run by factors that depend only on the two filaments and the run's height. The sweep
 * therefore walks the orders as a tree, one window run per level, and computes the factors of
 * each run once.
 *
 * The result decides what is printed, so it is exactly the ranking of a plain loop over
 * `windowComboIndices` with `appendColorStackLayer`: the same floating-point errors, and the
 * first visited order wins a tie. Errors are first estimated in linear light. Every order whose
 * estimate comes within `ESTIMATE_MARGIN` of the shortlist gets the exact arithmetic.
 */

import type { AppearanceEffectiveOpticsModelV1 } from '../types/appearance';
import type { RGB } from './autoPaint.ts';
import {
    deltaE76,
    linearChannelToSrgb,
    srgbChannelToLinear,
    srgbChannelsToLab,
    type Lab,
} from './colorSpace.ts';
import { effectiveTransmission, resolveEffectiveTransitionOptics } from './effectiveOptics.ts';
import {
    appendColorStackLayer,
    assignedLayer,
    startColorStack,
    type PrinterLayer,
    type WindowFilament,
} from './multiHeadAnalysis.ts';
import { buildOrderTree } from './multiHeadOrders.ts';

/** A group of image colors that shares one printed surface. */
export interface SweepTarget {
    layerIdx: number;
    count: number;
    /** Color the broad search aims for. */
    lab: Lab;
}

export interface RankedOrder {
    /** Window filament index per run. */
    entry: number[];
    error: number;
}

interface WindowSweepInput {
    windowRuns: { startLayerIdx: number; endLayerIdx: number }[];
    /** Last layer of the window. */
    wEnd: number;
    layers: PrinterLayer[];
    /** Color of the stack just below the window. */
    baseColor: RGB;
    windowFilaments: WindowFilament[];
    targets: SweepTarget[];
    /** Max K^N orders to visit; see `windowComboIndices`. */
    comboBudget: number;
    currentEntry?: number[];
    model?: AppearanceEffectiveOpticsModelV1;
    /** Orders to keep per ranking. */
    shortlistSize: number;
    /** Also rank the orders by the summed error of all targets. */
    rankShared: boolean;
}

/**
 * Largest difference between an estimated and an exact ΔE, with room to spare. The estimate
 * skips the round trip through sRGB. That moves a channel by rounding, or by up to 3e-9 where
 * the two published sRGB thresholds disagree. It can also land on the other side of the Lab
 * threshold, where f jumps by 3e-7. Together that is below 4e-4.
 */
const ESTIMATE_MARGIN = 1e-3;

/** The best orders by error, then by visiting position. */
class Shortlist {
    /** Error of the last kept order once the list is full. A larger one cannot enter. */
    limit = Infinity;
    private readonly errors: number[] = [];
    private readonly ranks: number[] = [];
    private readonly size: number;

    constructor(size: number) {
        this.size = size;
    }

    add(error: number, rank: number): void {
        const { errors, ranks } = this;
        let at = errors.length;
        while (
            at > 0 &&
            (error < errors[at - 1] || (error === errors[at - 1] && rank < ranks[at - 1]))
        ) {
            at--;
        }
        if (at >= this.size) return;
        errors.splice(at, 0, error);
        ranks.splice(at, 0, rank);
        if (errors.length > this.size) {
            errors.pop();
            ranks.pop();
        }
        if (errors.length === this.size) this.limit = errors[this.size - 1];
    }

    orders(entryAt: (rank: number) => number[]): RankedOrder[] {
        return this.errors.map((error, i) => ({ entry: entryAt(this.ranks[i]), error }));
    }
}

/**
 * How a run up to some layer changes the color below it. `factors` holds up to two blends of six
 * numbers, each `own light + background * transmission` per channel in linear light. A blend
 * starts from the sRGB result of the one before, as in `blendEffectiveTransition`.
 */
interface Transfer {
    factors: Float64Array;
    /** The color no matter what lies below: the foundation, or an opaque filament. */
    fixed: RGB | null;
}

const NO_BLEND = new Float64Array(0);

function writeBlend(
    out: Float64Array,
    at: number,
    foreground: readonly number[],
    hds: readonly number[],
    thickness: number,
    exponent?: number,
    substrateHdMultiplier?: number
): void {
    for (let c = 0; c < 3; c++) {
        const transmission = effectiveTransmission(
            thickness,
            hds[c],
            exponent,
            substrateHdMultiplier
        );
        out[at + c] = srgbChannelToLinear(foreground[c]) * (1 - transmission);
        out[at + 3 + c] = transmission;
    }
}

/** The color of `appendColorStackLayer` for a run of this thickness, as factors. */
function runTransfer(run: PrinterLayer, thickness: number): Transfer {
    const optics = run.transitionOptics;
    if (optics) {
        if (!(thickness > 0)) return { factors: NO_BLEND, fixed: null };
        const supported = Math.min(thickness, optics.maxFittedThickness);
        const remainder = thickness - supported;
        const factors = new Float64Array((supported > 0 ? 6 : 0) + (remainder > 0 ? 6 : 0));
        if (supported > 0) {
            writeBlend(
                factors,
                0,
                optics.color,
                optics.hdChannels,
                supported,
                optics.transmissionExponent,
                optics.substrateHdMultiplier
            );
        }
        if (remainder > 0) {
            writeBlend(
                factors,
                factors.length - 6,
                optics.fallbackColor,
                optics.fallbackHdChannels,
                remainder
            );
        }
        return { factors, fixed: null };
    }
    if (thickness <= 0) return { factors: NO_BLEND, fixed: null };
    const hds = typeof run.td === 'number' ? [run.td, run.td, run.td] : run.td;
    if (hds.some((hd) => !Number.isFinite(hd) || hd <= 0)) {
        return { factors: NO_BLEND, fixed: run.filamentRgb };
    }
    const { r, g, b } = run.filamentRgb;
    const factors = new Float64Array(6);
    writeBlend(
        factors,
        0,
        [r, g, b],
        hds,
        thickness,
        run.transmissionExponent,
        run.substrateHdMultiplier
    );
    return { factors, fixed: null };
}

/** Neighbouring layers of one filament: a window run, or a run above the window. */
interface Section {
    from: number;
    to: number;
}

/** One section printed with one filament over one history. */
interface Step {
    /** First layer of the physical run this section belongs to; the run may start further down. */
    run: PrinterLayer;
    startsRun: boolean;
    foundation: boolean;
    /** Thickness of the run at the top of the section. */
    thickness: number;
    /** Colors at the surfaces that have targets, bottom up. */
    surfaces: { transfer: Transfer; targets: number[] }[];
    /** Color at the top of the section. */
    top: Transfer;
    /** The step after this one, per filament choice. */
    next: (Step | undefined)[];
}

const labF = (value: number) => (value > 0.008856 ? Math.cbrt(value) : (903.3 * value + 16) / 116);

/**
 * Rank the orders of a window by CIE76 error, per target and for all targets together. Orders
 * that differ only above a target's surface print it the same, so they count once.
 */
export function sweepWindowOrders(input: WindowSweepInput): {
    shared: RankedOrder[];
    regional: RankedOrder[][];
} {
    const { windowRuns, wEnd, layers, windowFilaments, targets, model, shortlistSize, rankShared } =
        input;
    const wStart = windowRuns[0].startLayerIdx;

    const targetsAt = new Map<number, number[]>();
    let lastLayer = wStart - 1;
    let totalCount = 0;
    targets.forEach((target, t) => {
        if (target.layerIdx < wStart) return;
        lastLayer = Math.max(lastLayer, target.layerIdx);
        totalCount += target.count;
        const bucket = targetsAt.get(target.layerIdx);
        if (bucket) bucket.push(t);
        else targetsAt.set(target.layerIdx, [t]);
    });

    const sections: Section[] = windowRuns
        .filter((run) => run.startLayerIdx <= lastLayer)
        .map((run) => ({ from: run.startLayerIdx, to: run.endLayerIdx }));
    /** Runs whose filament is a choice; the sections above them are the same in every order. */
    const depth = sections.length;
    for (let i = wEnd + 1; i <= lastLayer; i++) {
        const last = sections[sections.length - 1];
        if (i > wEnd + 1 && layers[i].filamentIdx === layers[i - 1].filamentIdx) last.to = i;
        else sections.push({ from: i, to: i });
    }

    const regional = targets.map(() => new Shortlist(shortlistSize));
    const shared = new Shortlist(shortlistSize);
    const tree = buildOrderTree(
        windowFilaments.length,
        windowRuns.length,
        input.comboBudget,
        input.currentEntry,
        depth
    );

    // -----------------------------------------------------------------------
    // Steps, built when an order first needs them
    // -----------------------------------------------------------------------

    const below = startColorStack(layers[0]);
    for (let i = 1; i < wStart; i++) appendColorStackLayer(below, layers[i], model);
    const foundationTransfer: Transfer = { factors: NO_BLEND, fixed: input.baseColor };

    const buildStep = (
        section: Section,
        run: PrinterLayer,
        startsRun: boolean,
        foundation: boolean,
        startThickness: number
    ): Step => {
        const surfaces: Step['surfaces'] = [];
        let thickness = startThickness;
        let top = foundationTransfer;
        for (let i = section.from; i <= section.to; i++) {
            thickness = Number((thickness + layers[i].thickness).toFixed(8));
            const bucket = targetsAt.get(i);
            if (!bucket && i < section.to) continue;
            if (!foundation) top = runTransfer(run, thickness);
            if (bucket) surfaces.push({ transfer: top, targets: bucket });
        }
        return { run, startsRun, foundation, thickness, surfaces, top, next: [] };
    };

    /** Runs that start in a section, by filament choice and the filament below them. */
    const started = new Map<string, Step>();
    const nextStep = (from: Step, level: number, choice: number): Step => {
        const section = sections[level];
        const layer =
            level < depth
                ? assignedLayer(layers[section.from], windowFilaments[choice], choice)
                : layers[section.from];
        if (layer.filamentIdx === from.run.filamentIdx) {
            return buildStep(section, from.run, false, from.foundation, from.thickness);
        }
        const key = `${level} ${choice} ${from.run.filamentId}`;
        let step = started.get(key);
        if (!step) {
            const transitionOptics =
                model && layer.filamentId && from.run.filamentId
                    ? resolveEffectiveTransitionOptics(model, layer.filamentId, from.run.filamentId)
                    : undefined;
            const run = { ...layer, transitionOptics: transitionOptics ?? layer.transitionOptics };
            step = buildStep(section, run, true, false, 0);
            started.set(key, step);
        }
        return step;
    };

    // -----------------------------------------------------------------------
    // Current path through the tree, one slot per section
    // -----------------------------------------------------------------------

    const steps: Step[] = [
        {
            run: below.run,
            startsRun: false,
            foundation: below.foundation,
            thickness: below.runThickness,
            surfaces: [],
            top: foundationTransfer,
            next: [],
        },
    ];
    /** Color under the run at each level, in sRGB and linear light. */
    const background = new Float64Array((sections.length + 1) * 3);
    const backgroundLinear = new Float64Array(background.length);
    /** Color at the top of each level. */
    const top = new Float64Array(background.length);
    const topLinear = new Float64Array(background.length);
    [below.runBackground, input.baseColor].forEach((color, i) => {
        const [srgb, linear] = i === 0 ? [background, backgroundLinear] : [top, topLinear];
        [color.r, color.g, color.b].forEach((channel, c) => {
            srgb[c] = channel;
            linear[c] = srgbChannelToLinear(channel);
        });
    });
    /** Summed error below each level: estimated, and exact up to `exactLevels`. */
    const estimatedSum = new Float64Array(sections.length + 1);
    const exactSum = new Float64Array(sections.length + 1);
    let exactLevels = 0;

    /** Linear light of the last evaluated transfer. */
    const light = new Float64Array(3);
    const evaluate = (transfer: Transfer, level: number) => {
        const { factors, fixed } = transfer;
        if (fixed) {
            light[0] = srgbChannelToLinear(fixed.r);
            light[1] = srgbChannelToLinear(fixed.g);
            light[2] = srgbChannelToLinear(fixed.b);
            return;
        }
        for (let c = 0; c < 3; c++) {
            let channel = backgroundLinear[level * 3 + c];
            for (let i = c; i < factors.length; i += 6) {
                if (i > c) channel = srgbChannelToLinear(linearChannelToSrgb(channel));
                channel = factors[i] + channel * factors[i + 3];
            }
            light[c] = channel;
        }
    };
    /** Exact Lab of the last evaluated transfer. */
    const exactLab = (transfer: Transfer, level: number): Lab => {
        if (transfer.fixed) {
            return srgbChannelsToLab(transfer.fixed.r, transfer.fixed.g, transfer.fixed.b);
        }
        if (transfer.factors.length === 0) {
            const at = level * 3;
            return srgbChannelsToLab(background[at], background[at + 1], background[at + 2]);
        }
        return srgbChannelsToLab(
            linearChannelToSrgb(light[0]),
            linearChannelToSrgb(light[1]),
            linearChannelToSrgb(light[2])
        );
    };

    const targetL = Float64Array.from(targets, (target) => target.lab.L);
    const targetA = Float64Array.from(targets, (target) => target.lab.a);
    const targetB = Float64Array.from(targets, (target) => target.lab.b);
    const counts = Float64Array.from(targets, (target) => target.count);
    /** Squared estimate up to which a target's shortlist may still change. */
    const limits = new Float64Array(targets.length).fill(Infinity);

    const scoreStep = (step: Step, level: number, rank: number) => {
        let sum = estimatedSum[level - 1];
        for (const { transfer, targets: bucket } of step.surfaces) {
            evaluate(transfer, level);
            const red = light[0];
            const green = light[1];
            const blue = light[2];
            const x = labF((red * 0.4124564 + green * 0.3575761 + blue * 0.1804375) / 0.95047);
            const y = labF(red * 0.2126729 + green * 0.7151522 + blue * 0.072175);
            const z = labF((red * 0.0193339 + green * 0.119192 + blue * 0.9503041) / 1.08883);
            const L = 116 * y - 16;
            const a = 500 * (x - y);
            const b = 200 * (y - z);
            let exact: Lab | undefined;
            for (let i = 0; i < bucket.length; i++) {
                const t = bucket[i];
                const dL = targetL[t] - L;
                const da = targetA[t] - a;
                const db = targetB[t] - b;
                const squared = dL * dL + da * da + db * db;
                if (rankShared) sum += Math.sqrt(squared) * counts[t];
                if (squared > limits[t]) continue;
                exact ??= exactLab(transfer, level);
                const shortlist = regional[t];
                shortlist.add(deltaE76(targets[t].lab, exact), rank);
                limits[t] = (shortlist.limit + ESTIMATE_MARGIN) ** 2;
            }
        }
        estimatedSum[level] = sum;
    };

    /** Exact summed error of the current path, adding the targets bottom up. */
    const exactTotal = (): number => {
        for (; exactLevels < sections.length; exactLevels++) {
            const level = exactLevels + 1;
            let sum = exactSum[exactLevels];
            for (const { transfer, targets: bucket } of steps[level].surfaces) {
                evaluate(transfer, level);
                const exact = exactLab(transfer, level);
                for (const t of bucket) sum += deltaE76(targets[t].lab, exact) * counts[t];
            }
            exactSum[level] = sum;
        }
        return exactSum[sections.length];
    };

    /** Move the path to `choice` at `level` (1-based) and score the section's targets. */
    const enter = (level: number, choice: number, rank: number) => {
        const from = steps[level - 1];
        const step = (from.next[choice] ??= nextStep(from, level - 1, choice));
        steps[level] = step;
        const at = level * 3;
        for (let c = 0; c < 3; c++) {
            background[at + c] = step.startsRun ? top[at - 3 + c] : background[at - 3 + c];
            backgroundLinear[at + c] = step.startsRun
                ? topLinear[at - 3 + c]
                : backgroundLinear[at - 3 + c];
        }
        exactLevels = Math.min(exactLevels, level - 1);
        scoreStep(step, level, rank);
        if (level === sections.length) return;
        const { fixed, factors } = step.top;
        if (fixed) {
            top[at] = fixed.r;
            top[at + 1] = fixed.g;
            top[at + 2] = fixed.b;
        } else if (factors.length === 0) {
            top[at] = background[at];
            top[at + 1] = background[at + 1];
            top[at + 2] = background[at + 2];
        } else {
            evaluate(step.top, level);
            top[at] = linearChannelToSrgb(light[0]);
            top[at + 1] = linearChannelToSrgb(light[1]);
            top[at + 2] = linearChannelToSrgb(light[2]);
        }
        for (let c = 0; c < 3; c++) topLinear[at + c] = srgbChannelToLinear(top[at + c]);
    };

    const sharedMargin = ESTIMATE_MARGIN * totalCount;
    for (let node = 0; node < tree.size; node++) {
        const rank = tree.rank[node];
        const level = tree.run[node] + 1;
        enter(level, tree.filament[node], rank);
        if (level < depth) continue;
        for (let above = depth + 1; above <= sections.length; above++) enter(above, 0, rank);
        if (!rankShared) continue;
        const estimate = estimatedSum[sections.length];
        // The relative part covers the rounding of a long sum.
        if (estimate <= shared.limit + sharedMargin + estimate * 1e-9)
            shared.add(exactTotal(), rank);
    }

    return {
        shared: shared.orders(tree.entryAt),
        regional: regional.map((shortlist) => shortlist.orders(tree.entryAt)),
    };
}
