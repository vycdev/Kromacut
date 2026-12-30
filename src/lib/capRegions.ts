import { PolygonTriangulator, roomFor } from './polygonTriangulation.ts';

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

// Stepped passes pause after about this many pixels or outline steps. The
// loops themselves live in plain functions, which run faster than generators.
const PAUSE_WORK = 1 << 18;

/** Runs a stepped computation without pausing. */
function finish<T>(steps: Generator<void, T>): T {
    let step = steps.next();
    while (!step.done) step = steps.next();
    return step.value;
}

function rowsPerStep(width: number, pauseWork: number) {
    return Math.max(1, Math.floor(pauseWork / Math.max(1, width)));
}

interface RunUnion {
    /** Run of every pixel, -1 for negative keys; becomes the region labels. */
    runOf: Int32Array;
    parent: number[];
}

function findRun(parent: number[], run: number) {
    while (parent[run] !== run) {
        parent[run] = parent[parent[run]];
        run = parent[run];
    }
    return run;
}

/** Unions equal-key runs of rows [fromY, toY) with the touching runs of the row above. */
function unionRows(keys: Int32Array, width: number, union: RunUnion, fromY: number, toY: number) {
    const { runOf, parent } = union;
    for (let y = fromY; y < toY; y++) {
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
                        const a = findRun(parent, runOf[above]);
                        const b = findRun(parent, run);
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
    }
}

/** Replaces runs in [from, to) with region numbers, in order of first pixel. */
function numberRegions(
    union: RunUnion,
    regionOfRoot: Int32Array,
    regionCount: number,
    from: number,
    to: number
) {
    const { runOf, parent } = union;
    for (let index = from; index < to; index++) {
        const run = runOf[index];
        if (run < 0) continue;
        const root = findRun(parent, run);
        if (regionOfRoot[root] < 0) regionOfRoot[root] = regionCount++;
        runOf[index] = regionOfRoot[root];
    }
    return regionCount;
}

/** `labelRegions` in steps of about `pauseWork` pixels. */
function* labelRegionSteps(
    keys: Int32Array,
    width: number,
    height: number,
    pauseWork = PAUSE_WORK
): Generator<void, { labels: Int32Array; regionCount: number }> {
    const union: RunUnion = { runOf: new Int32Array(width * height).fill(-1), parent: [] };
    const rows = rowsPerStep(width, pauseWork);
    for (let y = 0; y < height; y += rows) {
        unionRows(keys, width, union, y, Math.min(height, y + rows));
        yield;
    }
    const regionOfRoot = new Int32Array(union.parent.length).fill(-1);
    let regionCount = 0;
    for (let from = 0; from < union.runOf.length; from += pauseWork) {
        const to = Math.min(union.runOf.length, from + pauseWork);
        regionCount = numberRegions(union, regionOfRoot, regionCount, from, to);
        yield;
    }
    return { labels: union.runOf, regionCount };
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

/** Sets bit d - 1 of a vertex for each outline edge leaving it in direction d, for rows [fromY, toY). */
function markOutgoing(
    labels: Int32Array,
    width: number,
    height: number,
    outgoing: Uint8Array,
    fromY: number,
    toY: number
) {
    const stride = width + 1;
    for (let y = fromY; y < toY; y++) {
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
    }
}

/** Whether a vertex in [from, to) has two outgoing edges. */
function hasPinch(outgoing: Uint8Array, from: number, to: number) {
    for (let key = from; key < to; key++) {
        if (outgoing[key] & (outgoing[key] - 1)) return true;
    }
    return false;
}

/** The first vertex in [from, to) with an outgoing edge left, or `to`. */
function nextStart(outgoing: Uint8Array, from: number, to: number) {
    while (from < to && outgoing[from] === 0) from++;
    return from;
}

/** One outline being walked, so a long walk can pause and resume. */
interface Walk {
    start: number;
    startX: number;
    startY: number;
    firstDirection: number;
    region: number;
    x: number;
    y: number;
    direction: number;
    area2: number;
    walkX: number[];
    walkY: number[];
    walkDirection: number[];
}

function beginWalk(
    labels: Int32Array,
    width: number,
    height: number,
    outgoing: Uint8Array,
    start: number
): Walk {
    const stride = width + 1;
    const startX = start % stride;
    const startY = (start - startX) / stride;
    const firstDirection = 31 - Math.clz32(outgoing[start] & -outgoing[start]) + 1;
    const leftX = startX + LEFT_DX[firstDirection];
    const leftY = startY + LEFT_DY[firstDirection];
    return {
        start,
        startX,
        startY,
        firstDirection,
        region:
            leftX >= 0 && leftY >= 0 && leftX < width && leftY < height
                ? labels[leftY * width + leftX]
                : -1,
        x: startX,
        y: startY,
        direction: firstDirection,
        area2: 0,
        walkX: [],
        walkY: [],
        walkDirection: [],
    };
}

/**
 * Walks up to `maxSteps` unit steps of an outline, clearing its edges.
 * Returns 1 when the outline closed, 0 when it has further to go, and -1 if
 * the grid is inconsistent.
 */
function advanceWalk(
    walk: Walk,
    labels: Int32Array,
    width: number,
    height: number,
    outgoing: Uint8Array,
    maxSteps: number
): number {
    const stride = width + 1;
    const labelAt = (x: number, y: number) =>
        x >= 0 && y >= 0 && x < width && y < height ? labels[y * width + x] : -1;
    const { start, startX, startY, firstDirection, region, walkX, walkY, walkDirection } = walk;
    let { x, y, direction } = walk;
    for (let step = 0; step < maxSteps; step++) {
        outgoing[y * stride + x] &= ~(1 << (direction - 1));
        const nextX = x + DIRECTION_DX[direction];
        const nextY = y + DIRECTION_DY[direction];
        walk.area2 += x * nextY - nextX * y;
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
            if (!follows(right)) return -1;
            direction = right;
        }
        if (x === startX && y === startY && direction === firstDirection) return 1;
    }
    walk.x = x;
    walk.y = y;
    walk.direction = direction;
    return 0;
}

/** The closed outline of a finished walk, keeping its turns and the vertices asked for. */
function endWalk(walk: Walk, keepVertex: (x: number, y: number) => boolean): BoundaryLoop {
    const { walkX, walkY, walkDirection } = walk;
    const loop: BoundaryLoop = { xs: [], ys: [], area2: walk.area2, region: walk.region };
    for (let index = 0; index < walkX.length; index++) {
        const entering = walkDirection[index === 0 ? walkX.length - 1 : index - 1];
        const isCorner = entering !== walkDirection[index];
        if (!isCorner && !keepVertex(walkX[index], walkY[index])) continue;
        loop.xs.push(walkX[index]);
        loop.ys.push(walkY[index]);
    }
    return loop;
}

/** `traceLabelBoundaries` in steps of about `pauseWork` pixels or outline steps. */
function* traceLabelSteps(
    labels: Int32Array,
    width: number,
    height: number,
    keepVertex: (x: number, y: number) => boolean,
    rejectPinches: boolean,
    pauseWork = PAUSE_WORK
): Generator<void, BoundaryLoop[] | null> {
    const outgoing = new Uint8Array((width + 1) * (height + 1));
    const rows = rowsPerStep(width, pauseWork);
    for (let y = 0; y < height; y += rows) {
        markOutgoing(labels, width, height, outgoing, y, Math.min(height, y + rows));
        yield;
    }
    if (rejectPinches) {
        for (let from = 0; from < outgoing.length; from += pauseWork) {
            if (hasPinch(outgoing, from, Math.min(outgoing.length, from + pauseWork))) {
                return null;
            }
            yield;
        }
    }

    const loops: BoundaryLoop[] = [];
    let work = 0;
    for (let start = 0; start < outgoing.length; ) {
        const limit = Math.min(outgoing.length, start + pauseWork - work);
        const found = nextStart(outgoing, start, limit);
        work += found - start;
        start = found;
        if (work >= pauseWork || start === limit) {
            work = 0;
            yield;
            if (start === limit) continue;
        }
        while (outgoing[start] !== 0) {
            const walk = beginWalk(labels, width, height, outgoing, start);
            for (;;) {
                const before = walk.walkX.length;
                const status = advanceWalk(walk, labels, width, height, outgoing, pauseWork - work);
                if (status < 0) return null;
                work += walk.walkX.length - before;
                if (work >= pauseWork) {
                    work = 0;
                    yield;
                }
                if (status > 0) break;
            }
            loops.push(endWalk(walk, keepVertex));
        }
        start++;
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

function fillMaskKeys(pixels: PixelMask, keys: Int32Array, from: number, to: number) {
    for (let index = from; index < to; index++) keys[index] = pixels[index] ? 0 : -1;
}

/**
 * `traceMaskBoundary` in steps of about `pauseWork` pixels or outline steps,
 * so a caller can yield between them.
 */
export function* traceMaskBoundarySteps(
    pixels: PixelMask,
    width: number,
    height: number,
    keepVertex: (x: number, y: number) => boolean,
    pauseWork = PAUSE_WORK
): Generator<void, MaskBoundary | null> {
    const keys = new Int32Array(width * height);
    for (let from = 0; from < keys.length; from += pauseWork) {
        fillMaskKeys(pixels, keys, from, Math.min(keys.length, from + pauseWork));
        yield;
    }
    const { labels, regionCount } = yield* labelRegionSteps(keys, width, height, pauseWork);
    const loops = yield* traceLabelSteps(labels, width, height, keepVertex, true, pauseWork);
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

let shared: CapTriangulator | null = null;

/** A triangulator with a polygon in it. One is kept for the next call, unless it grew large. */
function loadPolygon({ xs, ys, floatXs, floatYs, loopStarts }: CapPolygon) {
    const cap = shared ?? new CapTriangulator();
    shared = xs.length > 4096 ? null : cap;
    cap.clear();
    cap.reserve(xs.length);
    let loop = 0;
    for (let index = 0; index < xs.length; index++) {
        for (; loopStarts[loop] === index; loop++) cap.startLoop();
        cap.xs[index] = xs[index];
        cap.ys[index] = ys[index];
        cap.floatXs[index] = floatXs[index];
        cap.floatYs[index] = floatYs[index];
        cap.count++;
    }
    for (; loop < loopStarts.length; loop++) cap.startLoop();
    return cap;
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
    const cap = loadPolygon(polygon);
    const length = cap.triangulate(floatAreaEpsilon);
    return length < 0 ? null : cap.triangles.slice(0, length);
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
    return loadPolygon(polygon).tiles(triangles, floatAreaEpsilon);
}

/** Up to this many vertices, a table of all pairs finds an edge faster than hashing. */
const MAX_TABLE_VERTICES = 64;

/** {@link triangulateCapRegion} for many caps, keeping its working arrays between them. */
export class CapTriangulator {
    /** The polygon's vertices: exact integers, and as the mesh stores them. */
    xs = new Float64Array(0);
    ys = new Float64Array(0);
    floatXs = new Float64Array(0);
    floatYs = new Float64Array(0);
    count = 0;
    private loopStarts = new Int32Array(8);
    private loopCount = 0;

    private readonly polygon = new PolygonTriangulator();
    private triangleValues: Int32Array = RECTANGLE;
    /**
     * For every edge, the edge running the other way in the neighboring triangle, or -1 on the
     * outline. Corner k of triangle t starts edge 3t + k, which runs to the next corner.
     */
    private neighbors = new Int32Array(0);
    private pending = new Int32Array(64);
    /** Edges by their two vertices, -1 where there is none. */
    private readonly table = new Int32Array(MAX_TABLE_VERTICES ** 2).fill(-1);
    private slots = new Int32Array(0);
    private loopNext = new Int32Array(0);

    /** The triangles of the last cap, as vertex index triples; the rest is unused. */
    get triangles() {
        return this.triangleValues;
    }

    /** Forgets the polygon, for the next one. */
    clear() {
        this.count = 0;
        this.loopCount = 0;
    }

    /** Vertices added from here on belong to a new loop: the outer outline first, then holes. */
    startLoop() {
        if (this.loopCount === this.loopStarts.length) {
            const grown = new Int32Array(2 * this.loopCount);
            grown.set(this.loopStarts);
            this.loopStarts = grown;
        }
        this.loopStarts[this.loopCount++] = this.count;
    }

    /** Makes room for `added` more vertices, which the caller then writes and counts itself. */
    reserve(added: number) {
        const needed = this.count + added;
        if (needed <= this.xs.length) return;
        const grow = (values: Float64Array) => {
            const grown = new Float64Array(roomFor(needed));
            grown.set(values.subarray(0, this.count));
            return grown;
        };
        this.xs = grow(this.xs);
        this.ys = grow(this.ys);
        this.floatXs = grow(this.floatXs);
        this.floatYs = grow(this.floatYs);
    }

    /**
     * Returns how many values of `triangles` it wrote, or -1 if the cap is not proven exact. With
     * `sliversAllowed`, for small polygons, which have no long slivers, it flips no more edges
     * than it takes to leave no triangle empty at stored precision.
     */
    triangulate(floatAreaEpsilon: number, sliversAllowed = false): number {
        if (!this.withinExactRange()) return -1;
        if (this.isRectangle()) {
            this.triangleValues = RECTANGLE;
            return this.isValid(0, 1, 2, floatAreaEpsilon) &&
                this.isValid(0, 2, 3, floatAreaEpsilon)
                ? 6
                : -1;
        }
        const { polygon, xs, ys, count, loopStarts, loopCount } = this;
        const length = polygon.triangulate(xs, ys, count, loopStarts, loopCount);
        this.triangleValues = polygon.triangles;
        if (length < 0 || !this.linkTriangles(this.triangleValues, length)) return -1;
        // Rounding can leave cocircular quads flipping back and forth; bound the work.
        const budget = length * 2 + 64;
        if (sliversAllowed) {
            this.flipTowardDelaunay(length, floatAreaEpsilon, budget, true);
            if (this.linksTile(this.triangleValues, length, floatAreaEpsilon)) return length;
            // Rare, and a small polygon has time for more: all flips, also past empty triangles.
            this.flipTowardDelaunay(length, -Infinity, 16 * budget);
        } else this.flipTowardDelaunay(length, floatAreaEpsilon, budget);
        // Verify from scratch: flips keep a valid triangulation valid, not an invalid one.
        return this.linksTile(this.triangleValues, length, floatAreaEpsilon) ? length : -1;
    }

    tiles(triangles: Int32Array, floatAreaEpsilon: number) {
        if (!this.withinExactRange()) return false;
        for (let index = 0; index < triangles.length; index++) {
            if (!(triangles[index] >= 0 && triangles[index] < this.count)) return false;
        }
        return (
            this.linkTriangles(triangles, triangles.length) &&
            this.linksTile(triangles, triangles.length, floatAreaEpsilon)
        );
    }

    /**
     * Coordinates in [0, 2^26) keep every product of two coordinate differences
     * below 2^52, so orientation tests are exact in doubles. In exported units of
     * 1e-5 mm that is 671 mm; anything larger keeps its rectangle caps.
     */
    private withinExactRange() {
        const { xs, ys, count } = this;
        for (let index = 0; index < count; index++) {
            const x = xs[index];
            const y = ys[index];
            if (!(x >= 0 && x < 2 ** 26 && y >= 0 && y < 2 ** 26)) return false;
        }
        return true;
    }

    /** Whether it is an upright rectangle listed counter-clockwise from its lowest x and y. */
    private isRectangle() {
        const { xs, ys, floatXs, floatYs, count, loopCount } = this;
        return (
            count === 4 &&
            loopCount === 1 &&
            xs[0] === xs[3] &&
            xs[1] === xs[2] &&
            xs[0] < xs[1] &&
            ys[0] === ys[1] &&
            ys[2] === ys[3] &&
            ys[0] < ys[2] &&
            floatXs[0] === floatXs[3] &&
            floatXs[1] === floatXs[2] &&
            floatYs[0] === floatYs[1] &&
            floatYs[2] === floatYs[3]
        );
    }

    private isValid(a: number, b: number, c: number, floatAreaEpsilon: number) {
        const { xs, ys, floatXs, floatYs } = this;
        return (
            (xs[b] - xs[a]) * (ys[c] - ys[a]) - (ys[b] - ys[a]) * (xs[c] - xs[a]) > 0 &&
            (floatXs[b] - floatXs[a]) * (floatYs[c] - floatYs[a]) -
                (floatYs[b] - floatYs[a]) * (floatXs[c] - floatXs[a]) >
                floatAreaEpsilon
        );
    }

    /** Finds every edge's neighbor. False if a directed edge repeats. */
    private linkTriangles(triangles: Int32Array, length: number): boolean {
        if (this.neighbors.length < length) this.neighbors = new Int32Array(roomFor(length));
        return this.count <= MAX_TABLE_VERTICES
            ? this.linkByTable(triangles, length)
            : this.linkByHash(triangles, length);
    }

    private linkByTable(triangles: Int32Array, length: number) {
        const { neighbors, table } = this;
        let unique = true;
        for (let first = 0; first < length; first += 3) {
            const a = triangles[first];
            const b = triangles[first + 1];
            const c = triangles[first + 2];
            const ab = a * MAX_TABLE_VERTICES + b;
            const bc = b * MAX_TABLE_VERTICES + c;
            const ca = c * MAX_TABLE_VERTICES + a;
            if (table[ab] >= 0) unique = false;
            table[ab] = first;
            if (table[bc] >= 0) unique = false;
            table[bc] = first + 1;
            if (table[ca] >= 0) unique = false;
            table[ca] = first + 2;
        }
        for (let first = 0; first < length; first += 3) {
            const a = triangles[first];
            const b = triangles[first + 1];
            const c = triangles[first + 2];
            neighbors[first] = table[b * MAX_TABLE_VERTICES + a];
            neighbors[first + 1] = table[c * MAX_TABLE_VERTICES + b];
            neighbors[first + 2] = table[a * MAX_TABLE_VERTICES + c];
        }
        for (let first = 0; first < length; first += 3) {
            const a = triangles[first];
            const b = triangles[first + 1];
            const c = triangles[first + 2];
            table[a * MAX_TABLE_VERTICES + b] = -1;
            table[b * MAX_TABLE_VERTICES + c] = -1;
            table[c * MAX_TABLE_VERTICES + a] = -1;
        }
        return unique;
    }

    private linkByHash(triangles: Int32Array, length: number) {
        const { neighbors, count } = this;
        // Open-addressing table of directed edges, keyed by their two vertices.
        let capacity = 16;
        while (capacity < length * 2) capacity *= 2;
        if (this.slots.length < capacity) this.slots = new Int32Array(capacity);
        const slots = this.slots.fill(-1, 0, capacity);
        const mask = capacity - 1;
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
        for (let edge = 0; edge < length; edge++) {
            const slot = slotOf(triangles[edge], edgeEnd(triangles, edge));
            if (slots[slot] >= 0) return false;
            slots[slot] = edge;
        }
        for (let edge = 0; edge < length; edge++) {
            neighbors[edge] = slots[slotOf(edgeEnd(triangles, edge), triangles[edge])];
        }
        return true;
    }

    /** {@link tilesCapExactly} for linked triangles, checking the links too. */
    private linksTile(triangles: Int32Array, length: number, floatAreaEpsilon: number) {
        const { neighbors, loopStarts, loopCount, count } = this;
        if (this.loopNext.length < count) this.loopNext = new Int32Array(roomFor(count));
        const { loopNext } = this;
        for (let loop = 0; loop < loopCount; loop++) {
            const start = loopStarts[loop];
            const end = loop + 1 < loopCount ? loopStarts[loop + 1] : count;
            if (end - start < 3) return false;
            for (let index = start; index < end; index++) loopNext[index] = index + 1;
            loopNext[end - 1] = start;
        }
        let outlineEdges = 0;
        for (let first = 0; first < length; first += 3) {
            const a = triangles[first];
            const b = triangles[first + 1];
            const c = triangles[first + 2];
            if (!this.isValid(a, b, c, floatAreaEpsilon)) return false;
            for (let k = 0; k < 3; k++) {
                const edge = first + k;
                const from = k === 0 ? a : k === 1 ? b : c;
                const to = k === 0 ? b : k === 1 ? c : a;
                const neighbor = neighbors[edge];
                if (loopNext[from] === to) {
                    // Clearing it makes a second use fail.
                    if (neighbor >= 0) return false;
                    loopNext[from] = -1;
                    outlineEdges++;
                } else if (
                    neighbor < 0 ||
                    neighbors[neighbor] !== edge ||
                    triangles[neighbor] !== to ||
                    edgeEnd(triangles, neighbor) !== from
                ) {
                    return false;
                }
            }
        }
        return outlineEdges === count;
    }

    /**
     * Lawson flips: an interior edge whose opposite vertex lies inside the other
     * triangle's circumcircle is swapped for the quad's other diagonal, when both
     * new triangles stay valid. Every flip keeps a valid triangulation valid.
     */
    private flipTowardDelaunay(
        length: number,
        floatAreaEpsilon: number,
        budget: number,
        onlyEmpty = false
    ) {
        const { neighbors, triangleValues: triangles, xs, ys } = this;
        // Each flip takes one edge off the list and puts four on it.
        if (this.pending.length < length) this.pending = new Int32Array(roomFor(length));
        let { pending } = this;
        let waiting = 0;
        /** Whether an edge's triangle has an area at stored precision. */
        const isWhole = (edge: number) => {
            const first = edge - (edge % 3);
            const [a, b, c] = [triangles[first], triangles[first + 1], triangles[first + 2]];
            return this.isValid(a, b, c, floatAreaEpsilon);
        };
        for (let edge = 0; edge < length; edge++) {
            if (neighbors[edge] <= edge) continue;
            if (onlyEmpty && isWhole(edge) && isWhole(neighbors[edge])) continue;
            pending[waiting++] = edge;
        }
        const link = (edge: number, other: number) => {
            neighbors[edge] = other;
            if (other >= 0) neighbors[other] = edge;
        };

        while (waiting > 0 && budget > 0) {
            const edge = pending[--waiting];
            const twin = neighbors[edge];
            if (twin < 0) continue;
            // Triangle (a, b, c) holds edge a -> b; its neighbor (b, a, d) holds b -> a.
            const first = edge - (edge % 3);
            const second = twin - (twin % 3);
            const nextEdge = edge - first === 2 ? first : edge + 1;
            const lastEdge = edge === first ? first + 2 : edge - 1;
            const nextTwin = twin - second === 2 ? second : twin + 1;
            const lastTwin = twin === second ? second + 2 : twin - 1;
            const a = triangles[edge];
            const b = triangles[nextEdge];
            const c = triangles[lastEdge];
            const d = triangles[lastTwin];
            if (
                !inCircumcircle(xs, ys, a, b, c, d) ||
                !this.isValid(a, d, c, floatAreaEpsilon) ||
                !this.isValid(d, b, c, floatAreaEpsilon)
            ) {
                continue;
            }

            budget--;
            const outerBC = neighbors[nextEdge];
            const outerCA = neighbors[lastEdge];
            const outerAD = neighbors[nextTwin];
            const outerDB = neighbors[lastTwin];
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
            if (waiting + 4 > pending.length) {
                const grown = new Int32Array(2 * pending.length);
                grown.set(pending);
                this.pending = pending = grown;
            }
            pending[waiting] = first;
            pending[waiting + 1] = first + 2;
            pending[waiting + 2] = second;
            pending[waiting + 3] = second + 1;
            waiting += 4;
        }
    }
}

// An upright rectangle's faces. Its corners lie on one circle, so no edge is flipped.
const RECTANGLE = Int32Array.of(0, 2, 3, 1, 2, 0);

function edgeEnd(triangles: Int32Array, edge: number) {
    return triangles[edge % 3 === 2 ? edge - 2 : edge + 1];
}

/** Whether d lies strictly inside the circumcircle of counter-clockwise a, b, c. */
function inCircumcircle(
    xs: Float64Array,
    ys: Float64Array,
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
