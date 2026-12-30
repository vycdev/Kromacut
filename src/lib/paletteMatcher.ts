/**
 * The color matching of the filament-order search, which goes on from the last stack it matched.
 *
 * The search scores thousands of stacks, and most add one filament to a stack that was just
 * scored. `mapTargetsToPrintablePalette` walks each one from the bottom up, carrying for every
 * image color the nearest flat zones and the nearest transition so far. This walk is the same, but
 * it keeps its state at each filament change and starts from the highest one that is still valid.
 * It holds one state per filament of a single stack, so its memory does not grow with the search.
 *
 * The mapping is bit-identical by construction. Which state is valid is not worked out from the
 * filaments: the printable layers of both stacks are compared, number by number. From there the
 * same arithmetic runs on the same numbers in the same order. A color difference that is kept
 * depends only on its layer and image color, so it is forgotten when the layer changes.
 */
import {
    collapsePalette,
    exactAnchorMapping,
    HYBRID_GLOBAL_FIRST_STAGE_CANDIDATES as SHORTLIST,
    HYBRID_RERANK_MAX_CANDIDATES,
    MAX_PRINTABLE_AUTO_PAINT_LAYERS as MAX_LAYERS,
    PREDICTION_UNCERTAINTY_PENALTY,
    predictionConfidenceValue,
    type AchievableColor,
    type MappedTarget,
    type PaletteMatcher,
    type PaletteNode,
    type WeightedLab,
} from './autoPaintModel.ts';
import { deltaE2000LabWithChroma, deltaE2000LightnessLowerBound } from './colorDifference.ts';

/** What the walk up a palette knows after its first `nodes` flat zones. */
interface Checkpoint {
    nodes: number;
    /** How many of the lowest layers decide this state. */
    layers: number;
    /** The nearest flat zones of each target, in the order the walk keeps them. */
    shortlist: Int16Array;
    /** The nearest transition of each target, named by the flat zone below it; -1 is none. */
    transition: Int16Array;
}

/** Most bytes of remembered color differences; layers above that are worked out each time. */
const MAX_REMEMBERED_BYTES = 8 * 1024 * 1024;

/** Whether two layers are the same to the color matching. */
const sameLayer = (left: AchievableColor, right: AchievableColor) =>
    Object.is(left.lab.L, right.lab.L) &&
    Object.is(left.lab.a, right.lab.a) &&
    Object.is(left.lab.b, right.lab.b) &&
    left.height === right.height &&
    left.exactAnchorId === right.exactAnchorId &&
    predictionConfidenceValue(left) === predictionConfidenceValue(right);

/**
 * Prepare one image's colors for matching with many palettes from `buildAchievableColorPalette`:
 * heights ascend, and layers that cannot be a surface are at the bottom.
 */
export function createPaletteMatcher(targets: readonly WeightedLab[]): PaletteMatcher & {
    /** Work done so far, for tests that check that candidates share it. */
    readonly work: { nodes: number; colorDifferences: number };
} {
    const targetCount = targets.length;
    const targetL = Float64Array.from(targets, ({ L }) => L);
    const targetA = Float64Array.from(targets, ({ a }) => a);
    const targetB = Float64Array.from(targets, ({ b }) => b);
    const targetChromas = Float64Array.from(targets, ({ a, b }) => Math.hypot(a, b));
    const mapped = targets.map(
        (target): MappedTarget => ({
            target,
            paletteIndex: 0,
            mappedLab: target,
            projectedHeight: 0,
        })
    );
    const realizedErrors = new Float64Array(targetCount);
    const work = { nodes: 0, colorDifferences: 0 };

    // The last palette, its flat zones, and the walk's state below each of its filament changes.
    let palette: readonly AchievableColor[] = [];
    let nodes: PaletteNode[] = [];
    const checkpoints: Checkpoint[] = [];
    const spare: Checkpoint[] = [];
    // The same per layer and per flat zone, as plain numbers.
    const heights = new Float64Array(MAX_LAYERS);
    const chromas = new Float64Array(MAX_LAYERS);
    const uncertainty = new Float64Array(MAX_LAYERS);
    const nodeL = new Float64Array(MAX_LAYERS);
    const nodeA = new Float64Array(MAX_LAYERS);
    const nodeB = new Float64Array(MAX_LAYERS);
    const nodeUncertainty = new Float64Array(MAX_LAYERS);
    /** The last target that considered each layer. */
    const consideredBy = new Int32Array(MAX_LAYERS);
    /** A row per target: its color difference from each layer, or -1 until that is needed. */
    let differences = new Float64Array(0);
    let rowLength = 0;
    const maxRowLength = Math.floor(MAX_REMEMBERED_BYTES / (8 * Math.max(1, targetCount)));

    /** The first layer at or above a height, or else the last. */
    const layerAtOrAbove = (height: number): number => {
        let low = 0;
        let high = palette.length;
        while (low < high) {
            const middle = (low + high) >> 1;
            if (heights[middle] >= height) high = middle;
            else low = middle + 1;
        }
        return low < palette.length ? low : palette.length - 1;
    };

    // What the walk knows about the target it is at: its nearest flat zones and their costs.
    const shortlist = new Int32Array(SHORTLIST);
    const costs = new Float64Array(SHORTLIST);

    /** The slot with the highest cost, or of equals the highest flat zone. */
    const worstSlot = (held: number): number => {
        let worst = 0;
        for (let slot = 1; slot < held; slot++) {
            if (
                costs[slot] > costs[worst] ||
                (costs[slot] === costs[worst] && shortlist[slot] > shortlist[worst])
            ) {
                worst = slot;
            }
        }
        return worst;
    };
    /** The slot with the lowest cost, or of equals the lowest flat zone. */
    const nearestSlot = (held: number): number => {
        let nearest = 0;
        for (let slot = 1; slot < held; slot++) {
            if (
                costs[slot] < costs[nearest] ||
                (costs[slot] === costs[nearest] && shortlist[slot] < shortlist[nearest])
            ) {
                nearest = slot;
            }
        }
        return nearest;
    };

    /** Bring `shortlist` and `costs` up to flat zone `end` for one target. */
    const walkZones = (index: number, base: Checkpoint | undefined, end: number): void => {
        const L = targetL[index];
        const a = targetA[index];
        const b = targetB[index];
        const start = base ? base.nodes : 0;
        const kept = Math.min(start, SHORTLIST);
        let worst = 0;
        // The kept flat zones first, in their old slots, and then the new ones.
        for (let step = 0; step < kept + end - start; step++) {
            const node =
                step < kept ? base!.shortlist[index * SHORTLIST + step] : start + step - kept;
            const dL = nodeL[node] - L;
            const da = nodeA[node] - a;
            const db = nodeB[node] - b;
            const cost = Math.sqrt(dL * dL + da * da + db * db) + nodeUncertainty[node];
            if (step < SHORTLIST) {
                shortlist[step] = node;
                costs[step] = cost;
                if (step === SHORTLIST - 1) worst = worstSlot(SHORTLIST);
            } else if (cost < costs[worst]) {
                shortlist[worst] = node;
                costs[worst] = cost;
                worst = worstSlot(SHORTLIST);
            }
        }
    };

    /** The height of the transition point that `walkTransitions` found. */
    let transitionHeight = 0;
    /**
     * The transition with the nearest point, named by the flat zone below it, or -1 when no point
     * is nearer than the nearest flat zone. Those can never win later either.
     */
    const walkTransitions = (
        index: number,
        base: Checkpoint | undefined,
        end: number,
        zoneCost: number
    ): number => {
        const L = targetL[index];
        const a = targetA[index];
        const b = targetB[index];
        const start = base ? base.nodes - 1 : 0;
        const kept = base ? base.transition[index] : -1;
        let best = -1;
        let bestCost = zoneCost;
        for (let step = kept < 0 ? start : start - 1; step < end - 1; step++) {
            const node = step < start ? kept : step;
            const fromL = nodeL[node];
            const fromA = nodeA[node];
            const fromB = nodeB[node];
            const dL = nodeL[node + 1] - fromL;
            const da = nodeA[node + 1] - fromA;
            const db = nodeB[node + 1] - fromB;
            const lengthSquared = dL * dL + da * da + db * db;
            if (lengthSquared < 0.01) continue;
            const along = ((L - fromL) * dL + (a - fromA) * da + (b - fromB) * db) / lengthSquared;
            const t = Math.max(0, Math.min(1, along));
            const eL = L - (fromL + t * dL);
            const ea = a - (fromA + t * da);
            const eb = b - (fromB + t * db);
            const distance = Math.sqrt(eL * eL + ea * ea + eb * eb);
            if (distance >= bestCost) continue;
            const below = nodes[node].maxHeight;
            const height = below + t * (nodes[node + 1].minHeight - below);
            const cost = distance + uncertainty[layerAtOrAbove(height)];
            if (cost < bestCost) {
                best = node;
                bestCost = cost;
                transitionHeight = height;
            }
        }
        return best;
    };

    // The layers to compare in CIEDE2000, most likely first; some may repeat or not exist.
    const proposed = new Int32Array(3 + SHORTLIST + 9);
    /** Fill `proposed` for one target, and return how many there are. */
    const propose = (index: number, base: Checkpoint | undefined): number => {
        const held = Math.min(nodes.length, SHORTLIST);
        walkZones(index, base, nodes.length);
        const nearest = nearestSlot(held);
        const transition = walkTransitions(index, base, nodes.length, costs[nearest]);
        const zone = shortlist[nearest];
        const generated =
            transition < 0 ? nodes[zone].paletteIndex : layerAtOrAbove(transitionHeight);
        let count = 0;
        proposed[count++] = generated;
        proposed[count++] = generated - 1;
        proposed[count++] = generated + 1;
        for (let slot = 0; slot < held; slot++) {
            proposed[count++] = nodes[shortlist[slot]].paletteIndex;
        }
        for (const node of transition < 0 ? [zone] : [zone, transition, transition + 1]) {
            const { paletteIndex, firstPaletteIndex, lastPaletteIndex } = nodes[node];
            proposed[count++] = paletteIndex;
            proposed[count++] = firstPaletteIndex;
            proposed[count++] = lastPaletteIndex;
        }
        return count;
    };

    /** The proposed layer that prints nearest to one target. */
    const chooseLayer = (index: number, count: number): number => {
        const row = index * rowLength;
        let best = proposed[0];
        let bestCost = Infinity;
        let bestDifference = 0;
        let considered = 0;
        for (let place = 0; place < count; place++) {
            const layer = proposed[place];
            if (layer < 0 || layer >= palette.length || consideredBy[layer] === index) continue;
            if (considered++ === HYBRID_RERANK_MAX_CANDIDATES) break;
            consideredBy[layer] = index;
            let difference = layer < rowLength ? differences[row + layer] : -1;
            if (difference < 0) {
                // Lightness alone often shows that a layer is too far off.
                const least = deltaE2000LightnessLowerBound(palette[layer].lab, targets[index]);
                if (least + uncertainty[layer] > bestCost + 1e-9) continue;
                work.colorDifferences++;
                difference = deltaE2000LabWithChroma(
                    palette[layer].lab,
                    targets[index],
                    chromas[layer],
                    targetChromas[index]
                );
                if (layer < rowLength) differences[row + layer] = difference;
            }
            const cost = difference + uncertainty[layer];
            if (cost < bestCost - 1e-12 || (Math.abs(cost - bestCost) <= 1e-12 && layer < best)) {
                best = layer;
                bestCost = cost;
                bestDifference = difference;
            }
        }
        realizedErrors[index] = bestDifference;
        return best;
    };

    const map = (all: readonly AchievableColor[]): MappedTarget[] => {
        const previous = palette;
        palette = all.filter((entry) => entry.surfaceEligible !== false);
        if (palette.length === 0) return [];
        const hidden = all.length - palette.length;

        // Forget everything above the first layer that differs from the last palette.
        let shared = 0;
        const comparable = Math.min(previous.length, palette.length);
        while (shared < comparable && sameLayer(previous[shared], palette[shared])) shared++;
        if (palette.length > rowLength && rowLength < maxRowLength) {
            rowLength = Math.min(maxRowLength, palette.length + 16);
            differences = new Float64Array(targetCount * rowLength);
            shared = 0;
        }
        while (checkpoints.length > 0 && checkpoints.at(-1)!.layers > shared) {
            spare.push(checkpoints.pop()!);
        }
        for (let layer = shared; layer < palette.length; layer++) {
            const { height, lab } = palette[layer];
            heights[layer] = height;
            chromas[layer] = Math.hypot(lab.a, lab.b);
            uncertainty[layer] =
                (1 - predictionConfidenceValue(palette[layer])) * PREDICTION_UNCERTAINTY_PENALTY;
        }
        const keptNodes = checkpoints.at(-1)?.nodes ?? 0;
        nodes = collapsePalette(palette, nodes.slice(0, keptNodes));
        for (let node = keptNodes; node < nodes.length; node++) {
            const { lab, paletteIndex } = nodes[node];
            nodeL[node] = lab.L;
            nodeA[node] = lab.a;
            nodeB[node] = lab.b;
            nodeUncertainty[node] = uncertainty[paletteIndex];
        }

        // Keep the state below each filament change. The flat zone that reaches the change may
        // still grow, so it stays out. Its first layer decides too: a transition point can round to
        // just above the zone before it.
        for (let node = Math.max(1, keptNodes + 1); node < nodes.length; node++) {
            const { firstPaletteIndex, lastPaletteIndex } = nodes[node];
            const above = palette[lastPaletteIndex + 1] ?? palette[lastPaletteIndex];
            if (above.zoneIndex === palette[firstPaletteIndex].zoneIndex) continue;
            const base = checkpoints.at(-1);
            const checkpoint = spare.pop() ?? {
                nodes: 0,
                layers: 0,
                shortlist: new Int16Array(targetCount * SHORTLIST),
                transition: new Int16Array(targetCount),
            };
            checkpoint.nodes = node;
            checkpoint.layers = firstPaletteIndex + 1;
            const held = Math.min(node, SHORTLIST);
            for (let index = 0; index < targetCount; index++) {
                walkZones(index, base, node);
                for (let slot = 0; slot < held; slot++) {
                    checkpoint.shortlist[index * SHORTLIST + slot] = shortlist[slot];
                }
                const zoneCost = costs[nearestSlot(held)];
                checkpoint.transition[index] = walkTransitions(index, base, node, zoneCost);
            }
            work.nodes += node - (base?.nodes ?? 0);
            checkpoints.push(checkpoint);
        }

        const base = checkpoints.at(-1);
        work.nodes += nodes.length - (base?.nodes ?? 0);
        const hasExactAnchors = palette.some((entry) => entry.exactAnchorTargetLab !== undefined);
        const rememberedLayers = Math.min(palette.length, rowLength);
        consideredBy.fill(-1);
        for (let index = 0; index < targetCount; index++) {
            const row = index * rowLength;
            for (let layer = shared; layer < rememberedLayers; layer++)
                differences[row + layer] = -1;
            const anchored = hasExactAnchors ? exactAnchorMapping(palette, targets[index]) : null;
            let count = 1;
            if (anchored) proposed[0] = anchored.paletteIndex;
            else count = propose(index, base);
            const layer = chooseLayer(index, count);
            const result = mapped[index];
            result.paletteIndex = layer + hidden;
            result.mappedLab = palette[layer].lab;
            result.projectedHeight = palette[layer].height;
        }
        return mapped;
    };
    return { map, realizedErrors, work };
}
