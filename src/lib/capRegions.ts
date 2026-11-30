import { triangulatePolygon } from './polygonTriangulation.ts';

type PixelMask = Uint8Array | Uint8ClampedArray | boolean[];

/**
 * One closed outline of a labeled pixel grid, traced with its region on the
 * left. Outer outlines therefore run counter-clockwise (positive area) and
 * hole outlines clockwise, in the usual x-right, y-up sense, with pixel
 * (x, y) covering [x, x + 1] x [y, y + 1].
 */
export interface BoundaryLoop {
    /** Grid vertices kept on the outline, in order. */
    xs: number[];
    ys: number[];
    /** Twice the signed area of the traced outline, in square pixels. */
    area2: number;
    /** 4-connected region the loop bounds. */
    region: number;
}

export interface MaskBoundary {
    loops: BoundaryLoop[];
    /** Region of every pixel, -1 for empty pixels. */
    labels: Int32Array;
    regionCount: number;
}

/**
 * Labels the 4-connected regions of equal non-negative `keys`; negative keys
 * stay unlabeled (-1).
 */
export function labelRegions(keys: Int32Array, width: number, height: number) {
    return finish(labelRegionSteps(keys, width, height));
}

/** Runs a stepped computation without pausing. */
function finish<T>(steps: Generator<void, T>): T {
    let step = steps.next();
    while (!step.done) step = steps.next();
    return step.value;
}

/** `labelRegions`, pausing after every row of each full-grid pass. */
function* labelRegionSteps(
    keys: Int32Array,
    width: number,
    height: number
): Generator<void, { labels: Int32Array; regionCount: number }> {
    // Union equal-key runs of each row with the touching runs of the row above.
    const runOf = new Int32Array(width * height).fill(-1);
    const parent: number[] = [];
    const find = (run: number) => {
        while (parent[run] !== run) {
            parent[run] = parent[parent[run]];
            run = parent[run];
        }
        return run;
    };
    for (let y = 0; y < height; y++) {
        const row = y * width;
        for (let x = 0; x < width; ) {
            const key = keys[row + x];
            let end = x + 1;
            while (end < width && keys[row + end] === key) end++;
            if (key >= 0) {
                const run = parent.length;
                parent.push(run);
                runOf.fill(run, row + x, row + end);
                if (y > 0) {
                    for (let above = row - width + x; above < row - width + end; above++) {
                        if (keys[above] !== key) continue;
                        const a = find(runOf[above]);
                        const b = find(run);
                        if (a !== b) parent[Math.max(a, b)] = Math.min(a, b);
                        // Skip the rest of that run above.
                        while (above + 1 < row - width + end && runOf[above + 1] === runOf[above]) {
                            above++;
                        }
                    }
                }
            }
            x = end;
        }
        yield;
    }
    // Number regions in order of their first pixel.
    const regionOfRoot = new Int32Array(parent.length).fill(-1);
    const labels = runOf;
    let regionCount = 0;
    for (let index = 0; index < labels.length; index++) {
        const run = labels[index];
        if (run < 0) continue;
        const root = find(run);
        if (regionOfRoot[root] < 0) regionOfRoot[root] = regionCount++;
        labels[index] = regionOfRoot[root];
        if ((index + 1) % width === 0) yield;
    }
    return { labels, regionCount };
}

// Outline directions 1..4: +x, +y, -x, -y. Direction d leaves a vertex with
// the pixel at offset (LEFT_DX[d], LEFT_DY[d]) on its left.
const DIRECTION_DX = [0, 1, 0, -1, 0];
const DIRECTION_DY = [0, 0, 1, 0, -1];
const LEFT_DX = [0, 0, -1, -1, 0];
const LEFT_DY = [0, 0, 0, -1, -1];

/**
 * Traces the outline of every region in a label grid. Where two pixels of a
 * region touch only diagonally, the outline turns to keep them apart, so a
 * loop may pass through one vertex twice; `rejectPinches` returns null for
 * such grids instead.
 *
 * `keepVertex` decides which straight-through vertices stay on a loop; turns
 * are always kept.
 */
export function traceLabelBoundaries(
    labels: Int32Array,
    width: number,
    height: number,
    keepVertex: (x: number, y: number) => boolean,
    rejectPinches = false
): BoundaryLoop[] | null {
    return finish(traceLabelSteps(labels, width, height, keepVertex, rejectPinches));
}

/** `traceLabelBoundaries`, pausing after every row and every few thousand outline steps. */
function* traceLabelSteps(
    labels: Int32Array,
    width: number,
    height: number,
    keepVertex: (x: number, y: number) => boolean,
    rejectPinches: boolean
): Generator<void, BoundaryLoop[] | null> {
    const stride = width + 1;
    const labelAt = (x: number, y: number) =>
        x >= 0 && y >= 0 && x < width && y < height ? labels[y * width + x] : -1;
    // Bit d - 1 set: an outline edge leaves this vertex in direction d.
    const outgoing = new Uint8Array(stride * (height + 1));
    for (let y = 0; y < height; y++) {
        const row = y * width;
        const vertexRow = y * stride;
        for (let x = 0; x < width; x++) {
            const index = row + x;
            const label = labels[index];
            if (label < 0) continue;
            if (y === 0 || labels[index - width] !== label) outgoing[vertexRow + x] |= 1;
            if (x + 1 === width || labels[index + 1] !== label) outgoing[vertexRow + x + 1] |= 2;
            if (y + 1 === height || labels[index + width] !== label) {
                outgoing[vertexRow + stride + x + 1] |= 4;
            }
            if (x === 0 || labels[index - 1] !== label) outgoing[vertexRow + stride + x] |= 8;
        }
        yield;
    }
    if (rejectPinches) {
        for (let key = 0; key < outgoing.length; key++) {
            if (outgoing[key] & (outgoing[key] - 1)) return null;
            if (key % stride === 0) yield;
        }
    }

    const loops: BoundaryLoop[] = [];
    const walkX: number[] = [];
    const walkY: number[] = [];
    const walkDirection: number[] = [];
    let walked = 0;
    for (let start = 0; start < outgoing.length; start++) {
        if (start % stride === 0) yield;
        while (outgoing[start] !== 0) {
            const startX = start % stride;
            const startY = (start - startX) / stride;
            const firstDirection = 31 - Math.clz32(outgoing[start] & -outgoing[start]) + 1;
            const region = labelAt(
                startX + LEFT_DX[firstDirection],
                startY + LEFT_DY[firstDirection]
            );
            const loop: BoundaryLoop = { xs: [], ys: [], area2: 0, region };
            walkX.length = 0;
            walkY.length = 0;
            walkDirection.length = 0;

            let x = startX;
            let y = startY;
            let direction = firstDirection;
            for (;;) {
                outgoing[y * stride + x] &= ~(1 << (direction - 1));
                const nextX = x + DIRECTION_DX[direction];
                const nextY = y + DIRECTION_DY[direction];
                loop.area2 += x * nextY - nextX * y;
                walkX.push(x);
                walkY.push(y);
                walkDirection.push(direction);
                x = nextX;
                y = nextY;

                // Turn left onto the same pixel first, so diagonal neighbors stay
                // apart; else go straight or turn right along the same region.
                const bits =
                    y * stride + x === start
                        ? outgoing[start] | (1 << (firstDirection - 1))
                        : outgoing[y * stride + x];
                const left = (direction % 4) + 1;
                const right = ((direction + 2) % 4) + 1;
                const follows = (candidate: number) =>
                    (bits & (1 << (candidate - 1))) !== 0 &&
                    labelAt(x + LEFT_DX[candidate], y + LEFT_DY[candidate]) === region;
                if (follows(left)) direction = left;
                else if (!follows(direction)) {
                    if (!follows(right)) return null;
                    direction = right;
                }
                if (x === startX && y === startY && direction === firstDirection) break;
                if (++walked % 4096 === 0) yield;
            }

            for (let index = 0; index < walkX.length; index++) {
                const entering = walkDirection[index === 0 ? walkX.length - 1 : index - 1];
                const isCorner = entering !== walkDirection[index];
                if (!isCorner && !keepVertex(walkX[index], walkY[index])) continue;
                loop.xs.push(walkX[index]);
                loop.ys.push(walkY[index]);
            }
            loops.push(loop);
        }
    }
    return loops;
}

/**
 * Traces every outline of a binary mask whose diagonal-only contacts were
 * already repaired, so outlines are simple and never share a vertex. Returns
 * null when a pinch remains, so the caller can keep its per-rectangle caps.
 */
export function traceMaskBoundary(
    pixels: PixelMask,
    width: number,
    height: number,
    keepVertex: (x: number, y: number) => boolean
): MaskBoundary | null {
    return finish(traceMaskBoundarySteps(pixels, width, height, keepVertex));
}

/** `traceMaskBoundary`, pausing after every row, so a caller can yield between steps. */
export function* traceMaskBoundarySteps(
    pixels: PixelMask,
    width: number,
    height: number,
    keepVertex: (x: number, y: number) => boolean
): Generator<void, MaskBoundary | null> {
    const keys = new Int32Array(width * height);
    for (let index = 0; index < keys.length; index++) {
        keys[index] = pixels[index] ? 0 : -1;
        if ((index + 1) % width === 0) yield;
    }
    const { labels, regionCount } = yield* labelRegionSteps(keys, width, height);
    const loops = yield* traceLabelSteps(labels, width, height, keepVertex, true);
    return loops ? { loops, labels, regionCount } : null;
}

export interface CapPolygon {
    /** Exact integer coordinates (exported 3MF units) of every polygon vertex. */
    xs: ArrayLike<number>;
    ys: ArrayLike<number>;
    /** Same vertices as the mesh stores them, for a float-precision area check. */
    floatXs: ArrayLike<number>;
    floatYs: ArrayLike<number>;
    /** Start offset of each loop; the first loop is the outer outline, the rest holes. */
    loopStarts: number[];
}

/**
 * Triangulates one solid region's cap, outer outline plus holes, using only
 * the outline vertices. Loops must run with the solid on their left.
 *
 * A sweep-line triangulation alone leaves long slivers across a region, so
 * edges are then flipped toward a Delaunay triangulation. The result is
 * returned only if `tilesCapExactly` proves it; otherwise this returns null.
 */
export function triangulateCapRegion(
    polygon: CapPolygon,
    floatAreaEpsilon: number
): Int32Array | null {
    const { xs, ys, loopStarts } = polygon;
    if (!withinExactRange(polygon)) return null;
    const triangles = triangulatePolygon(xs, ys, loopStarts);
    if (!triangles) return null;
    const neighbors = linkTriangles(triangles, xs.length);
    if (!neighbors) return null;
    const valid = validTriangle(polygon, floatAreaEpsilon);
    flipTowardDelaunay(triangles, neighbors, xs, ys, valid);
    // Verify from scratch: flips keep a valid triangulation valid, not an invalid one.
    return tilesCapExactly(polygon, triangles, floatAreaEpsilon) ? triangles : null;
}

/**
 * Coordinates in [0, 2^26) keep every product of two coordinate differences
 * below 2^52, so orientation tests are exact in doubles. In exported units of
 * 1e-5 mm that is 671 mm; anything larger keeps its rectangle caps.
 */
function withinExactRange({ xs, ys }: CapPolygon) {
    for (let index = 0; index < xs.length; index++) {
        if (!(xs[index] >= 0 && xs[index] < 2 ** 26 && ys[index] >= 0 && ys[index] < 2 ** 26)) {
            return false;
        }
    }
    return true;
}

function validTriangle(polygon: CapPolygon, floatAreaEpsilon: number) {
    const { xs, ys, floatXs, floatYs } = polygon;
    return (a: number, b: number, c: number) =>
        (xs[b] - xs[a]) * (ys[c] - ys[a]) - (ys[b] - ys[a]) * (xs[c] - xs[a]) > 0 &&
        (floatXs[b] - floatXs[a]) * (floatYs[c] - floatYs[a]) -
            (floatYs[b] - floatYs[a]) * (floatXs[c] - floatXs[a]) >
            floatAreaEpsilon;
}

/**
 * Whether counter-clockwise `triangles` tile the polygon exactly. Every
 * triangle must be positive in exact integer coordinates and above
 * `floatAreaEpsilon` at stored precision, and every edge must pair with its
 * exact reverse except the outline's own edges, each used once in its own
 * direction. Positive triangles whose edges cancel down to the outline cover
 * every point inside it exactly once, so there are no gaps, overlaps,
 * dropped vertices or T-junctions. That relies on the loops themselves being
 * simple and nested as outer outline and holes, as traced pixel outlines are
 * and as smoothing keeps them (every vertex moves under half a pixel).
 */
export function tilesCapExactly(
    polygon: CapPolygon,
    triangles: Int32Array,
    floatAreaEpsilon: number
): boolean {
    const { xs, loopStarts } = polygon;
    const count = xs.length;
    if (!withinExactRange(polygon)) return false;
    for (let index = 0; index < triangles.length; index++) {
        if (!(triangles[index] >= 0 && triangles[index] < count)) return false;
    }
    const neighbors = linkTriangles(triangles, count);
    if (!neighbors) return false;
    const valid = validTriangle(polygon, floatAreaEpsilon);
    const loopNext = new Int32Array(count);
    const outlineUsed = new Uint8Array(count);
    for (let loop = 0; loop < loopStarts.length; loop++) {
        const start = loopStarts[loop];
        const end = loop + 1 < loopStarts.length ? loopStarts[loop + 1] : count;
        if (end - start < 3) return false;
        for (let index = start; index < end; index++) {
            loopNext[index] = index + 1 < end ? index + 1 : start;
        }
    }
    let outlineEdges = 0;
    for (let edge = 0; edge < triangles.length; edge++) {
        if (edge % 3 === 0 && !valid(triangles[edge], triangles[edge + 1], triangles[edge + 2])) {
            return false;
        }
        const from = triangles[edge];
        const to = edgeEnd(triangles, edge);
        if (loopNext[from] === to) {
            if (neighbors[edge] >= 0 || outlineUsed[from]) return false;
            outlineUsed[from] = 1;
            outlineEdges++;
        } else if (loopNext[to] === from || neighbors[edge] < 0) {
            return false;
        }
    }
    return outlineEdges === count;
}

/** Corner `k` of triangle `t` is edge `3t + k`, from that corner to the next. */
function edgeEnd(triangles: Int32Array, edge: number) {
    return triangles[edge - (edge % 3) + ((edge + 1) % 3)];
}

/**
 * For every edge, the edge running the other way in the neighboring
 * triangle, or -1 on the outline. Null if a directed edge repeats.
 */
function linkTriangles(triangles: Int32Array, count: number): Int32Array | null {
    const edgeCount = triangles.length;
    // Open-addressing table of directed edges, keyed by their two vertices.
    let capacity = 16;
    while (capacity < edgeCount * 2) capacity *= 2;
    const mask = capacity - 1;
    const slots = new Int32Array(capacity).fill(-1);
    const slotOf = (from: number, to: number) => {
        let slot = (Math.imul(from, 0x9e3779b1) ^ Math.imul(to + count, 0x85ebca77)) & mask;
        for (;;) {
            const edge = slots[slot];
            if (edge < 0 || (triangles[edge] === from && edgeEnd(triangles, edge) === to)) {
                return slot;
            }
            slot = (slot + 1) & mask;
        }
    };
    for (let edge = 0; edge < edgeCount; edge++) {
        const slot = slotOf(triangles[edge], edgeEnd(triangles, edge));
        if (slots[slot] >= 0) return null;
        slots[slot] = edge;
    }
    const neighbors = new Int32Array(edgeCount);
    for (let edge = 0; edge < edgeCount; edge++) {
        neighbors[edge] = slots[slotOf(edgeEnd(triangles, edge), triangles[edge])];
    }
    return neighbors;
}

/**
 * Lawson flips: an interior edge whose opposite vertex lies inside the other
 * triangle's circumcircle is swapped for the quad's other diagonal, when both
 * new triangles stay `valid`. Every flip keeps a valid triangulation valid.
 */
function flipTowardDelaunay(
    triangles: Int32Array,
    neighbors: Int32Array,
    xs: ArrayLike<number>,
    ys: ArrayLike<number>,
    valid: (a: number, b: number, c: number) => boolean
) {
    const pending: number[] = [];
    for (let edge = 0; edge < triangles.length; edge++) {
        if (neighbors[edge] > edge) pending.push(edge);
    }
    const link = (edge: number, other: number) => {
        neighbors[edge] = other;
        if (other >= 0) neighbors[other] = edge;
    };

    // Rounding can leave cocircular quads flipping back and forth; bound the work.
    let budget = triangles.length * 2 + 64;
    while (pending.length > 0 && budget > 0) {
        const edge = pending.pop()!;
        const twin = neighbors[edge];
        if (twin < 0) continue;
        // Triangle (a, b, c) holds edge a -> b; its neighbor (b, a, d) holds b -> a.
        const first = edge - (edge % 3);
        const second = twin - (twin % 3);
        const a = triangles[edge];
        const b = triangles[first + ((edge + 1) % 3)];
        const c = triangles[first + ((edge + 2) % 3)];
        const d = triangles[second + ((twin + 2) % 3)];
        if (!inCircumcircle(xs, ys, a, b, c, d) || !valid(a, d, c) || !valid(d, b, c)) continue;

        budget--;
        const outerBC = neighbors[first + ((edge + 1) % 3)];
        const outerCA = neighbors[first + ((edge + 2) % 3)];
        const outerAD = neighbors[second + ((twin + 1) % 3)];
        const outerDB = neighbors[second + ((twin + 2) % 3)];
        triangles[first] = a;
        triangles[first + 1] = d;
        triangles[first + 2] = c;
        triangles[second] = d;
        triangles[second + 1] = b;
        triangles[second + 2] = c;
        link(first, outerAD);
        link(first + 1, second + 2);
        link(first + 2, outerCA);
        link(second, outerDB);
        link(second + 1, outerBC);
        pending.push(first, first + 2, second, second + 1);
    }
}

/** Whether d lies strictly inside the circumcircle of counter-clockwise a, b, c. */
function inCircumcircle(
    xs: ArrayLike<number>,
    ys: ArrayLike<number>,
    a: number,
    b: number,
    c: number,
    d: number
) {
    const adx = xs[a] - xs[d];
    const ady = ys[a] - ys[d];
    const bdx = xs[b] - xs[d];
    const bdy = ys[b] - ys[d];
    const cdx = xs[c] - xs[d];
    const cdy = ys[c] - ys[d];
    const aLift = adx * adx + ady * ady;
    const bLift = bdx * bdx + bdy * bdy;
    const cLift = cdx * cdx + cdy * cdy;
    const first = aLift * (bdx * cdy - cdx * bdy);
    const second = bLift * (cdx * ady - adx * cdy);
    const third = cLift * (adx * bdy - bdx * ady);
    const scale = Math.abs(first) + Math.abs(second) + Math.abs(third);
    // Doubles are inexact here; only flip clearly non-Delaunay edges.
    return first + second + third > scale * 1e-12;
}
