/**
 * The Auto "Number of Colors" step: merges the colors of an image down to a target count (Ward).
 */
import { srgbToLab } from './paletteMapping.ts';

/** One color of the image: its packed RGB key, its channels, and how many pixels have it. */
export interface WardColor {
    key: number;
    r: number;
    g: number;
    b: number;
    count: number;
}

/** At most this many colors per tree leaf. */
const LEAF_COLORS = 8;
/** Partner searches or merges between two yields; each search takes microseconds. */
const STEPS_PER_YIELD = 256;

/**
 * Reorders `order[start..end)` so that every color before `middle` is at or below the ones from
 * `middle` on, along one channel of `lab`. The pivots come from a fixed random sequence, so no
 * image can make it slow on purpose and the same image always gives the same order.
 */
function splitAt(
    order: Uint32Array,
    lab: Float64Array,
    channel: number,
    start: number,
    middle: number,
    end: number
) {
    let low = start;
    let high = end - 1;
    let random = 1;
    while (low < high) {
        random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
        const at = low + Math.floor((random / 2 ** 32) * (high - low + 1));
        const pivot = lab[order[at] * 3 + channel];
        let i = low;
        let j = high;
        while (i <= j) {
            while (lab[order[i] * 3 + channel] < pivot) i++;
            while (lab[order[j] * 3 + channel] > pivot) j--;
            if (i > j) break;
            const swapped = order[i];
            order[i++] = order[j];
            order[j--] = swapped;
        }
        if (middle <= j) high = j;
        else if (middle >= i) low = i;
        else return;
    }
}

/**
 * Ward merge. Repeatedly merges the two color clusters with the smallest Ward cost
 *
 *     nᵢ·nⱼ / (nᵢ + nⱼ) · ΔE²      (n = pixel count, ΔE = Lab distance between the cluster colors)
 *
 * until `target` clusters remain. Rare colors (anti-aliasing and blur tones) merge first, and two
 * large regions merge only when nothing cheaper is left. A merged cluster keeps the color of its
 * heavier member, so no new averaged color appears. Each source color then takes the nearest
 * surviving color in Lab.
 *
 * Deterministic: a cost tie goes to the pair with the lowest color indices (histogram order, which
 * is first appearance in the image), and an equal-weight pair keeps the lower index.
 *
 * The result is the same as checking every pair on every merge, without doing so. Every cluster
 * remembers its cheapest partner, and a heap keeps the clusters sorted by (cost, lower index,
 * higher index) of that pair. Merges leave the remembered pairs alone, so some go stale, but a
 * stale one never sorts after the cluster's real cheapest pair:
 *
 * - A merge removes one cluster and makes another heavier; nothing moves and nothing gets lighter.
 *   So a pair can disappear, or keep its indices and get a new cost.
 * - The new cost is never below the old one, as computed and not only in theory. Both counts are
 *   whole numbers, so their sum is exact, and so is their product up to 2⁵³. The quotient, and its
 *   product with ΔE² (which stays the same number), are then one correctly rounded operation each,
 *   and those never reverse an order: at worst the new cost rounds to the same number. Only an
 *   image of more than 189 million pixels can have a larger product, which is rounded too. But one
 *   more pixel then raises the quotient by at least 2⁵³ / pixels³ of itself, far more than the
 *   2⁻⁵¹ or so that rounding can take away, for any image a browser can hold.
 *
 * So when the pair on top of the heap still exists at its remembered cost, no pair sorts before it
 * and it is the one to merge (a pair costs the same from either side). Otherwise its cluster looks for its cheapest partner again.
 *
 * That search walks a tree over the colors and skips every branch whose lower bound is above the
 * best cost so far. The bound is the cost of a color with the branch's smallest count at the
 * nearest point of its Lab box, computed with the same operations in the same order as a real
 * cost, so by the same argument it never rounds above one. Branches that could tie are visited.
 *
 * Generator: yields the number of merges done, every few hundred steps, so the async caller can
 * report progress and give the browser a frame. Returns source color key → output RGB.
 * `stats.costs` counts the pair costs worked out, for tests.
 */
export function* wardMergeSteps(
    entries: WardColor[],
    target: number,
    stats?: { costs: number }
): Generator<number, Map<number, [number, number, number]>> {
    const n = entries.length;
    const lab = new Float64Array(3 * n);
    for (let i = 0; i < n; i++) {
        const e = entries[i];
        lab.set(srgbToLab(e.r, e.g, e.b), 3 * i);
    }

    // A k-d tree over the colors: a complete binary tree where node 1 is the root, node k has the
    // children 2k and 2k + 1, and the leaves share the colors evenly. Every node splits its colors
    // at the median of the longest side of its Lab box.
    let leaves = 1;
    while (leaves * LEAF_COLORS < n) leaves *= 2;
    const leafStart = Uint32Array.from({ length: leaves + 1 }, (_, leaf) =>
        Math.floor((leaf * n) / leaves)
    );
    const box = new Float64Array(12 * leaves); // per node: lowest L, a, b, then highest L, a, b
    // Clusters are numbered by their place in the tree, so the ones a search reads together are
    // next to each other in memory. `index` is a cluster's color index, which decides ties.
    const index = Uint32Array.from({ length: n }, (_, i) => i);
    for (let level = 1; level <= leaves; level *= 2) {
        const span = leaves / level;
        for (let k = 0; k < level; k++) {
            const start = leafStart[k * span];
            const end = leafStart[(k + 1) * span];
            const o = (level + k) * 6;
            box.fill(Infinity, o, o + 3).fill(-Infinity, o + 3, o + 6);
            for (let i = start; i < end; i++) {
                for (let c = 0; c < 3; c++) {
                    const v = lab[index[i] * 3 + c];
                    if (v < box[o + c]) box[o + c] = v;
                    if (v > box[o + 3 + c]) box[o + 3 + c] = v;
                }
            }
            if (span === 1) continue;
            let longest = 0;
            for (let c = 1; c < 3; c++) {
                if (box[o + 3 + c] - box[o + c] > box[o + 3 + longest] - box[o + longest]) {
                    longest = c;
                }
            }
            splitAt(index, lab, longest, start, leafStart[k * span + span / 2], end);
        }
        yield 0;
    }

    const labL = new Float64Array(n);
    const labA = new Float64Array(n);
    const labB = new Float64Array(n);
    // Pixel count of each cluster; Infinity once it has merged into another one.
    const mass = new Float64Array(n);
    for (let i = 0; i < n; i++) {
        labL[i] = lab[3 * index[i]];
        labA[i] = lab[3 * index[i] + 1];
        labB[i] = lab[3 * index[i] + 2];
        mass[i] = entries[index[i]].count;
    }
    const leafOf = new Uint32Array(n);
    for (let leaf = 0; leaf < leaves; leaf++) {
        leafOf.fill(leaves + leaf, leafStart[leaf], leafStart[leaf + 1]);
    }
    // The smallest count in each node.
    const nodeMass = new Float64Array(2 * leaves);
    const leafMass = (node: number) => {
        let min = Infinity;
        const end = leafStart[node - leaves + 1];
        for (let i = leafStart[node - leaves]; i < end; i++) if (mass[i] < min) min = mass[i];
        return min;
    };
    for (let node = 2 * leaves - 1; node > 0; node--) {
        nodeMass[node] =
            node >= leaves ? leafMass(node) : Math.min(nodeMass[2 * node], nodeMass[2 * node + 1]);
    }
    const updateMass = (i: number) => {
        let node = leafOf[i];
        let min = leafMass(node);
        while (nodeMass[node] !== min) {
            nodeMass[node] = min;
            if (node === 1) break;
            min = Math.min(min, nodeMass[node ^ 1]);
            node >>= 1;
        }
    };

    const cost = (i: number, j: number) => {
        const dl = labL[i] - labL[j];
        const da = labA[i] - labA[j];
        const db = labB[i] - labB[j];
        return ((mass[i] * mass[j]) / (mass[i] + mass[j])) * (dl * dl + da * da + db * db);
    };
    // Below every cost of cluster i with a cluster in the node; Infinity when none is left there.
    const lowerBound = (node: number, i: number) => {
        const m = nodeMass[node];
        if (m === Infinity) return Infinity;
        const o = node * 6;
        const l = labL[i];
        const a = labA[i];
        const b = labB[i];
        const dl = l < box[o] ? box[o] - l : l > box[o + 3] ? l - box[o + 3] : 0;
        const da = a < box[o + 1] ? box[o + 1] - a : a > box[o + 4] ? a - box[o + 4] : 0;
        const db = b < box[o + 2] ? box[o + 2] - b : b > box[o + 5] ? b - box[o + 5] : 0;
        return ((mass[i] * m) / (mass[i] + m)) * (dl * dl + da * da + db * db);
    };

    // Whether the pair (i, j) sorts before (p, q) when both cost the same.
    const pairBefore = (i: number, j: number, p: number, q: number) => {
        const low = Math.min(index[i], index[j]);
        const otherLow = Math.min(index[p], index[q]);
        if (low !== otherLow) return low < otherLow;
        return Math.max(index[i], index[j]) < Math.max(index[p], index[q]);
    };
    const partner = new Int32Array(n);
    const partnerCost = new Float64Array(n);
    // Branches still to visit in a search, with their lower bounds; at most one per tree level.
    const stack = new Uint32Array(32);
    const stackBound = new Float64Array(32);
    const findPartner = (i: number) => {
        let best = -1;
        let bestCost = Infinity;
        let costs = 0;
        stack[0] = 1;
        stackBound[0] = 0;
        let depth = 1;
        while (depth > 0) {
            depth--;
            if (stackBound[depth] > bestCost) continue;
            let node = stack[depth];
            // Follow the cheaper child down to a leaf and leave the other one for later.
            while (node < leaves) {
                node *= 2;
                const first = lowerBound(node, i);
                const second = lowerBound(node + 1, i);
                stack[depth] = first <= second ? node + 1 : node;
                stackBound[depth] = first <= second ? second : first;
                if (stackBound[depth] <= bestCost && stackBound[depth] !== Infinity) depth++;
                if (first > second) node++;
                if (Math.min(first, second) > bestCost) {
                    node = 0;
                    break;
                }
            }
            if (node === 0) continue;
            const end = leafStart[node - leaves + 1];
            for (let j = leafStart[node - leaves]; j < end; j++) {
                if (j === i || mass[j] === Infinity) continue;
                costs++;
                const c = cost(i, j);
                if (c < bestCost || (c === bestCost && pairBefore(i, j, i, best))) {
                    bestCost = c;
                    best = j;
                }
            }
        }
        if (stats) stats.costs += costs;
        partner[i] = best;
        partnerCost[i] = bestCost;
    };

    let steps = 0;
    for (let i = 0; i < n; i++) {
        findPartner(i);
        if (++steps % STEPS_PER_YIELD === 0) yield 0;
    }

    // Binary heap of clusters, the one with the first pair on top.
    const heap = Uint32Array.from({ length: n }, (_, i) => i);
    let heapSize = n;
    const before = (i: number, j: number) =>
        partnerCost[i] !== partnerCost[j]
            ? partnerCost[i] < partnerCost[j]
            : pairBefore(i, partner[i], j, partner[j]);
    const siftDown = (at: number) => {
        const moved = heap[at];
        for (;;) {
            let child = 2 * at + 1;
            if (child >= heapSize) break;
            if (child + 1 < heapSize && before(heap[child + 1], heap[child])) child++;
            if (!before(heap[child], moved)) break;
            heap[at] = heap[child];
            at = child;
        }
        heap[at] = moved;
    };
    for (let at = (n >> 1) - 1; at >= 0; at--) siftDown(at);

    let merges = 0;
    while (n - merges > target) {
        const i = heap[0];
        const j = partner[i];
        if (mass[i] === Infinity) {
            heap[0] = heap[--heapSize];
        } else if (mass[j] === Infinity || cost(i, j) !== partnerCost[i]) {
            findPartner(i);
        } else {
            const keepFirst = mass[i] !== mass[j] ? mass[i] > mass[j] : index[i] < index[j];
            const keep = keepFirst ? i : j;
            const drop = keepFirst ? j : i;
            mass[keep] += mass[drop];
            mass[drop] = Infinity;
            updateMass(drop);
            updateMass(keep);
            merges++;
            // The top is stale now; the next round sorts it out.
            continue;
        }
        siftDown(0);
        if (++steps % STEPS_PER_YIELD === 0) yield merges;
    }

    // Map every source color to the nearest surviving color in Lab (lowest index on a tie), not
    // to the cluster it merged into: a noise tone merged early can belong to a cluster whose color
    // is far from it, which would leave speckles in flat areas.
    const place = new Uint32Array(n);
    for (let i = 0; i < n; i++) place[index[i]] = i;
    const survivors = place.filter((i) => mass[i] !== Infinity);
    const lookup = new Map<number, [number, number, number]>();
    for (let e = 0; e < n; e++) {
        const i = place[e];
        let best = survivors[0];
        let bestDist = Infinity;
        for (const s of survivors) {
            const dl = labL[i] - labL[s];
            const da = labA[i] - labA[s];
            const db = labB[i] - labB[s];
            const dist = dl * dl + da * da + db * db;
            if (dist < bestDist) {
                bestDist = dist;
                best = s;
            }
        }
        const rep = entries[index[best]];
        lookup.set(entries[e].key, [rep.r, rep.g, rep.b]);
        if (++steps % STEPS_PER_YIELD === 0) yield merges;
    }
    return lookup;
}
