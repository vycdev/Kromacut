/**
 * Finds the candidate color with the largest gain without comparing every candidate with every
 * image color. Next Best Color calls it with tens of thousands of both for a photo.
 *
 * A candidate is a set of Lab points: its own color and the samples of its blend curves. Its gain
 * is Σ weight × max(0, reachable − distance to the nearest point) over the image colors. The
 * search groups the image colors in a tree and bounds the gain of a whole group from its center,
 * radius and spread. Candidates start with the few largest groups; only groups whose bound is
 * still too loose are split, and a candidate is dropped as soon as its bound falls below the best
 * gain found so far. The result is exact: bounds only ever drop candidates that cannot win, and
 * whatever comes within rounding distance of the best is scored again by the caller's own formula.
 */
export interface CandidateSearch {
    /** L, a and b of every image color. */
    labs: Float64Array;
    /** The error of each image color today. A distance above it is no improvement. */
    reachable: Float64Array;
    /** What one ΔE of improvement of each image color is worth; above zero. */
    weights: Float64Array;
    /**
     * Writes a candidate's points as L, a, b triples and returns how many there are. They may
     * differ from the points the exact score uses by up to `POINT_TOLERANCE` ΔE.
     */
    writePoints(candidate: number, out: Float64Array): number;
}

/** Covers the difference between written and exact points and the rounding inside the bounds. */
export const POINT_TOLERANCE = 1e-4;
/** Groups this small are compared color by color. */
const LEAF_COLORS = 16;
/** How many groups every candidate is bounded with first. */
const ROOT_GROUPS = 8;

/** With this few candidate points in all, scoring every candidate takes no longer than a search. */
const FEW_POINTS = 5000;

const GROUP_FIELDS = 11;

interface ColorTree {
    /** Image colors, reordered so that each group is a range of it. */
    order: Uint32Array;
    start: Uint32Array;
    end: Uint32Array;
    /** The first of a group's two halves, which are next to each other; 0 for a leaf. */
    child: Uint32Array;
    /** Per group: see `addGroup`. */
    fields: Float64Array;
    roots: number[];
    groupCount: number;
}

function buildColorTree({ labs, reachable, weights }: CandidateSearch): ColorTree {
    const count = reachable.length;
    const order = Uint32Array.from({ length: count }, (_, index) => index);
    const capacity = 2 * count;
    const start = new Uint32Array(capacity);
    const end = new Uint32Array(capacity);
    const child = new Uint32Array(capacity);
    const fields = new Float64Array(capacity * GROUP_FIELDS);
    let groupCount = 0;

    const addGroup = (from: number, to: number): number => {
        let weight = 0;
        let L = 0;
        let a = 0;
        let b = 0;
        let error = 0;
        let minError = Infinity;
        let maxError = 0;
        for (let i = from; i < to; i++) {
            const color = order[i];
            const w = weights[color];
            const e = reachable[color];
            weight += w;
            L += w * labs[3 * color];
            a += w * labs[3 * color + 1];
            b += w * labs[3 * color + 2];
            error += w * e;
            if (e < minError) minError = e;
            if (e > maxError) maxError = e;
        }
        L /= weight;
        a /= weight;
        b /= weight;
        error /= weight;
        let radius = 0;
        let meanOffset = 0;
        let meanSquare = 0;
        let errorVariance = 0;
        for (let i = from; i < to; i++) {
            const color = order[i];
            const w = weights[color];
            const dL = labs[3 * color] - L;
            const da = labs[3 * color + 1] - a;
            const db = labs[3 * color + 2] - b;
            const square = dL * dL + da * da + db * db;
            const offset = Math.sqrt(square);
            if (offset > radius) radius = offset;
            meanOffset += w * offset;
            meanSquare += w * square;
            errorVariance += w * (reachable[color] - error) ** 2;
        }
        meanOffset /= weight;
        meanSquare /= weight;
        errorVariance /= weight;
        // The weighted mean color, and how far the group reaches around it.
        const at = groupCount * GROUP_FIELDS;
        fields[at] = L;
        fields[at + 1] = a;
        fields[at + 2] = b;
        fields[at + 3] = radius + 1e-9;
        fields[at + 4] = meanOffset;
        fields[at + 5] = Math.max(0, meanSquare - meanOffset * meanOffset);
        // Today's error: mean, smallest and largest.
        fields[at + 6] = error;
        fields[at + 7] = minError;
        fields[at + 8] = maxError;
        // The most the improvement can deviate: error and distance both follow the color.
        fields[at + 9] = Math.sqrt(meanSquare) + Math.sqrt(errorVariance);
        fields[at + 10] = weight;
        start[groupCount] = from;
        end[groupCount] = to;
        return groupCount++;
    };

    /** Halves the group's box across its longest side. */
    const split = (group: number): boolean => {
        const from = start[group];
        const to = end[group];
        if (to - from <= LEAF_COLORS) return false;
        let axis = 0;
        let middle = 0;
        let longest = 0;
        for (let side = 0; side < 3; side++) {
            let low = Infinity;
            let high = -Infinity;
            for (let i = from; i < to; i++) {
                const value = labs[3 * order[i] + side];
                if (value < low) low = value;
                if (value > high) high = value;
            }
            if (high - low > longest) {
                longest = high - low;
                middle = (low + high) / 2;
                axis = side;
            }
        }
        let left = from;
        let right = to;
        while (left < right) {
            const color = order[left];
            if (labs[3 * color + axis] < middle) {
                left++;
            } else {
                order[left] = order[--right];
                order[right] = color;
            }
        }
        if (left === from || left === to) return false;
        child[group] = addGroup(from, left);
        addGroup(left, to);
        return true;
    };

    const roots = [addGroup(0, count)];
    const looseness = (group: number) =>
        fields[group * GROUP_FIELDS + 3] * fields[group * GROUP_FIELDS + 10];
    while (roots.length < ROOT_GROUPS) {
        let loosest = 0;
        for (let i = 1; i < roots.length; i++) {
            if (looseness(roots[i]) > looseness(roots[loosest])) loosest = i;
        }
        const group = roots[loosest];
        if (!split(group)) break;
        roots[loosest] = child[group];
        roots.push(child[group] + 1);
    }
    const firstUnsplit = roots.length > 1 ? 1 : 0;
    for (let group = firstUnsplit; group < groupCount; group++) {
        if (child[group] === 0) split(group);
    }
    return { order, start, end, child, fields, roots, groupCount };
}

/** The groups a candidate is currently bounded with. */
class Frontier {
    length = 0;
    readonly group: Uint32Array;
    /** The range of `lists` with the points that can be nearest to a color of the group. */
    readonly from: Uint32Array;
    readonly to: Uint32Array;
    readonly bound: Float64Array;
    /** The gain if every color of the group sat at its center. */
    readonly estimate: Float64Array;

    constructor(capacity: number) {
        this.group = new Uint32Array(capacity);
        this.from = new Uint32Array(capacity);
        this.to = new Uint32Array(capacity);
        this.bound = new Float64Array(capacity);
        this.estimate = new Float64Array(capacity);
    }
}

/** The candidates whose gain is within rounding distance of the largest one. */
function findContenders(
    candidateCount: number,
    maxPoints: number,
    search: CandidateSearch
): number[] {
    const { labs, reachable, weights } = search;
    const { order, start, end, child, fields, roots, groupCount } = buildColorTree(search);
    const points = new Float64Array(3 * maxPoints);
    const everyPoint = Uint32Array.from({ length: maxPoints }, (_, index) => index);
    const squares = new Float64Array(maxPoints);
    const nearby = new Float64Array(3 * maxPoints);
    let lists = new Uint32Array(4 * roots.length * maxPoints);
    let used = 0;
    let frontier = new Frontier(groupCount);
    let next = new Frontier(groupCount);

    /**
     * Bounds the gain of one group for the current candidate from the listed points and, unless it
     * is zero, adds the group to `out` with the points that still matter to it.
     */
    const addBound = (
        out: Frontier,
        group: number,
        source: Uint32Array,
        from: number,
        to: number
    ): void => {
        const at = group * GROUP_FIELDS;
        const L = fields[at];
        const a = fields[at + 1];
        const b = fields[at + 2];
        const radius = fields[at + 3];
        const maxError = fields[at + 8];
        let nearestSquare = Infinity;
        let nearest = 0;
        for (let i = from; i < to; i++) {
            const point = 3 * source[i];
            const dL = points[point] - L;
            const da = points[point + 1] - a;
            const db = points[point + 2] - b;
            const square = dL * dL + da * da + db * db;
            squares[i - from] = square;
            if (square < nearestSquare) {
                nearestSquare = square;
                nearest = point;
            }
        }
        const distance = Math.sqrt(nearestSquare);
        if (distance - radius >= maxError) return;

        // For a color at offset s from the center, a point at distance t in direction u is at
        // least t + u·s away. Measured along the nearest point's direction, whose u·s averages to
        // zero, the average distance to the nearest point is at least `distance` less the average
        // of max(0, turn × |s| − gap), with turn = |u − u nearest| and gap = t − distance.
        const reach = (maxError + radius) * (maxError + radius);
        const diameterSquare = 4 * radius * radius;
        const nearestL = points[nearest];
        const nearestA = points[nearest + 1];
        const nearestB = points[nearest + 2];
        const listStart = used;
        let write = used;
        let maxTurnSquare = 0;
        let firstOffset = Infinity;
        let maxLoss = 0;
        for (let i = from; i < to; i++) {
            const square = squares[i - from];
            if (square > reach) continue;
            const index = source[i];
            const point = 3 * index;
            if (point === nearest) {
                lists[write++] = index;
                continue;
            }
            const dL = points[point] - nearestL;
            const da = points[point + 1] - nearestA;
            const db = points[point + 2] - nearestB;
            const apart = dL * dL + da * da + db * db;
            // The whole group is on the nearest point's side of the plane between the two.
            const farther = square - nearestSquare;
            if (farther * farther >= diameterSquare * apart) continue;
            lists[write++] = index;
            const t = Math.sqrt(square);
            const gap = t - distance;
            const turnSquare = distance > 0 ? (apart - gap * gap) / (t * distance) : 1;
            if (!(turnSquare > 0)) continue;
            const turn = Math.sqrt(turnSquare);
            if (turnSquare > maxTurnSquare) maxTurnSquare = turnSquare;
            if (gap < firstOffset * turn) firstOffset = gap / turn;
            const loss = turn * radius - gap;
            if (loss > maxLoss) maxLoss = loss;
        }
        used = write;

        const meanOffset = fields[at + 4];
        const meanError = fields[at + 6];
        const weight = fields[at + 10];
        let meanDistance = distance;
        if (maxTurnSquare > 0) {
            // Two bounds of that average: its value at the radius scaled down (it is convex and
            // zero at the center), and Scarf's bound from the mean and variance of |s|.
            const beyond = firstOffset - meanOffset;
            const spread = Math.sqrt(fields[at + 5] + beyond * beyond) - beyond;
            meanDistance -= Math.min(
                (maxLoss * meanOffset) / radius,
                (Math.sqrt(maxTurnSquare) * spread) / 2
            );
            if (meanDistance < 0) meanDistance = 0;
        }
        const improvement = meanError - meanDistance;
        const least = fields[at + 7] - distance - radius;
        let bound = improvement;
        if (least < 0) {
            // Some colors may not improve and count as zero: bound the average of max(0, x) for an
            // x with this mean between `least` and `most`, and by its deviation.
            const most = maxError - Math.max(0, distance - radius);
            const deviation = fields[at + 9];
            bound = Math.min(
                meanError,
                most,
                (most * (improvement - least)) / (most - least),
                (Math.sqrt(deviation * deviation + improvement * improvement) + improvement) / 2
            );
        }
        const slot = out.length++;
        out.group[slot] = group;
        out.from[slot] = listStart;
        out.to[slot] = write;
        out.bound[slot] = weight * bound;
        out.estimate[slot] = weight * Math.max(0, meanError - distance);
    };

    const reserveLists = (extra: number) => {
        if (lists.length >= used + extra) return;
        const grown = new Uint32Array(2 * (used + extra));
        grown.set(lists);
        lists = grown;
    };

    /** The gain of the colors of one group, compared one by one with the listed points. */
    const groupGain = (group: number, from: number, to: number): number => {
        let length = 0;
        for (let i = from; i < to; i++) {
            const point = 3 * lists[i];
            nearby[length++] = points[point];
            nearby[length++] = points[point + 1];
            nearby[length++] = points[point + 2];
        }
        let gain = 0;
        for (let i = start[group]; i < end[group]; i++) {
            const color = order[i];
            const L = labs[3 * color];
            const a = labs[3 * color + 1];
            const b = labs[3 * color + 2];
            const error = reachable[color];
            let square = error * error;
            for (let j = 0; j < length; j += 3) {
                const dL = nearby[j] - L;
                const da = nearby[j + 1] - a;
                const db = nearby[j + 2] - b;
                const candidate = dL * dL + da * da + db * db;
                if (candidate < square) square = candidate;
            }
            gain += weights[color] * (error - Math.sqrt(square));
        }
        return gain;
    };

    const boundRoots = (candidate: number): void => {
        const pointCount = search.writePoints(candidate, points);
        used = 0;
        reserveLists(roots.length * pointCount);
        frontier.length = 0;
        for (const root of roots) addBound(frontier, root, everyPoint, 0, pointCount);
    };

    const sum = (values: Float64Array, length: number): number => {
        let total = 0;
        for (let i = 0; i < length; i++) total += values[i];
        return total;
    };

    /** The candidate's gain, or -1 as soon as it is certain to be below `floor`. */
    const gainAbove = (candidate: number, floor: number): number => {
        boundRoots(candidate);
        let settled = 0;
        let progressed = true;
        while (frontier.length > 0) {
            const { length } = frontier;
            if (settled + sum(frontier.bound, length) < floor) return -1;
            // Splitting every group looser than this leaves the rest too tight to keep a candidate
            // whose estimate is right. Some group always is, but for rounding, or the bound would
            // be below the floor.
            const missing = floor - settled - sum(frontier.estimate, length);
            const tolerated = missing > 0 && progressed ? missing / length : -Infinity;
            progressed = false;
            next.length = 0;
            for (let i = 0; i < length; i++) {
                const group = frontier.group[i];
                const from = frontier.from[i];
                const to = frontier.to[i];
                if (frontier.bound[i] - frontier.estimate[i] <= tolerated) {
                    const slot = next.length++;
                    next.group[slot] = group;
                    next.from[slot] = from;
                    next.to[slot] = to;
                    next.bound[slot] = frontier.bound[i];
                    next.estimate[slot] = frontier.estimate[i];
                    continue;
                }
                progressed = true;
                if (child[group] === 0) {
                    settled += groupGain(group, from, to);
                } else {
                    reserveLists(2 * (to - from));
                    addBound(next, child[group], lists, from, to);
                    addBound(next, child[group] + 1, lists, from, to);
                }
            }
            [frontier, next] = [next, frontier];
        }
        return settled;
    };

    // Bound every candidate roughly, then take them from the most promising down, so that the best
    // gain is known early and drops most of the others at once.
    const bounds = new Float64Array(candidateCount);
    const estimates = new Float64Array(candidateCount);
    for (let candidate = 0; candidate < candidateCount; candidate++) {
        boundRoots(candidate);
        bounds[candidate] = sum(frontier.bound, frontier.length);
        estimates[candidate] = sum(frontier.estimate, frontier.length);
    }
    const ranked = Uint32Array.from(estimates, (_, index) => index);
    ranked.sort((left, right) => estimates[right] - estimates[left]);

    const margin = 2 * POINT_TOLERANCE * sum(weights, weights.length);
    let best = 0;
    const contenders: Array<{ candidate: number; gain: number }> = [];
    for (const candidate of ranked) {
        const floor = best - margin;
        if (bounds[candidate] < floor) continue;
        const gain = gainAbove(candidate, floor);
        if (gain < floor) continue;
        contenders.push({ candidate, gain });
        if (gain > best) best = gain;
    }

    return contenders.filter(({ gain }) => gain >= best - margin).map(({ candidate }) => candidate);
}

/**
 * The candidate `scoreExactly` gives the largest gain; the first of them when several share it.
 * No candidate has more than `maxPoints` points. `prepare` describes the search, and only runs when
 * there is enough to search.
 */
export function findBestCandidate(
    candidateCount: number,
    maxPoints: number,
    scoreExactly: (candidate: number) => number,
    prepare: () => CandidateSearch
): number {
    const contenders =
        candidateCount * maxPoints <= FEW_POINTS
            ? Array.from({ length: candidateCount }, (_, index) => index)
            : findContenders(candidateCount, maxPoints, prepare());
    let winner = 0;
    let winnerGain = -Infinity;
    for (const candidate of contenders) {
        const gain = scoreExactly(candidate);
        if (gain > winnerGain || (gain === winnerGain && candidate < winner)) {
            winner = candidate;
            winnerGain = gain;
        }
    }
    return winner;
}
