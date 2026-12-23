import { labelRegions, traceLabelBoundaries, triangulateCapRegion } from './capRegions.ts';

const COORD_SCALE = 100_000;

export interface HeightfieldFaceStats {
    topFaces: number;
    bottomFaces: number;
    horizontalWallFaces: number;
    verticalWallFaces: number;
}

/**
 * Triangle corners as x, y, z doubles, nine per triangle, in fixed-size typed chunks. A plain
 * array of a large photo's corners passes V8's array length limit and fills the JS heap, which
 * crashed the tab during STL export; typed chunks keep the same values outside it.
 */
export class TriangleCorners {
    static readonly CHUNK_VALUES = 9 * 65536;
    readonly chunks: Float64Array[] = [];
    /** Values written, nine per triangle. */
    length = 0;
    private chunk: Float64Array | null = null;
    private offset = 0;

    push(x: number, y: number, z: number) {
        // Chunks hold whole triangles, as CHUNK_VALUES is a multiple of nine.
        if (!this.chunk || this.offset === TriangleCorners.CHUNK_VALUES) {
            this.chunk = new Float64Array(TriangleCorners.CHUNK_VALUES);
            this.chunks.push(this.chunk);
            this.offset = 0;
        }
        this.chunk[this.offset] = x;
        this.chunk[this.offset + 1] = y;
        this.chunk[this.offset + 2] = z;
        this.offset += 3;
        this.length += 3;
    }

    /** The values of each chunk that were written. */
    *filled(): Generator<Float64Array> {
        let left = this.length;
        for (const chunk of this.chunks) {
            if (left <= 0) return;
            yield left >= chunk.length ? chunk : chunk.subarray(0, left);
            left -= chunk.length;
        }
    }

    /** Every value as one Float32Array, for tests and small meshes. */
    toFloat32Array(): Float32Array {
        const out = new Float32Array(this.length);
        let at = 0;
        for (const values of this.filled()) {
            out.set(values, at);
            at += values.length;
        }
        return out;
    }
}

/**
 * How high to raise a pixel where the four pixels from `topLeft` touch only at their corner: the
 * lower of the two diagonal pixels standing above both others. Returns 0 if they do not.
 */
function cornerContactHeight(heightUnits: Int32Array, width: number, topLeft: number) {
    const a = heightUnits[topLeft];
    const b = heightUnits[topLeft + 1];
    if (a === b) return 0;
    const bottomLeft = topLeft + width;
    const c = heightUnits[bottomLeft];
    const d = heightUnits[bottomLeft + 1];
    const down = a < d ? a : d;
    if (down > b && down > c) return down;
    const up = b < c ? b : c;
    return up > a && up > d ? up : 0;
}

/** Raise the higher of the two lower pixels of a corner contact to `target`, and return it. */
function closeCornerContact(
    heightUnits: Int32Array,
    width: number,
    topLeft: number,
    target: number
) {
    let first = topLeft + 1;
    let second = topLeft + width;
    if (heightUnits[first] >= target) {
        first = topLeft;
        second = topLeft + width + 1;
    }
    const pixel = heightUnits[first] >= heightUnits[second] ? first : second;
    heightUnits[pixel] = target;
    return pixel;
}

/**
 * Close the corner contacts around the `raised` pixels and every contact that follows from them.
 * The highest go first: a raise can only cause contacts up to its own height, so no pixel is
 * raised twice.
 */
function settleCornerContacts(
    heightUnits: Int32Array,
    width: number,
    height: number,
    raised: readonly number[]
) {
    const waiting = new Map<number, number[]>();
    const lookAround = (pixel: number) => {
        const x = pixel % width;
        const y = (pixel - x) / width;
        for (let top = Math.max(0, y - 1); top <= Math.min(y, height - 2); top++) {
            for (let left = Math.max(0, x - 1); left <= Math.min(x, width - 2); left++) {
                const corner = top * width + left;
                const target = cornerContactHeight(heightUnits, width, corner);
                if (target === 0) continue;
                const corners = waiting.get(target);
                if (corners) corners.push(corner);
                else waiting.set(target, [corner]);
            }
        }
    };
    for (const pixel of raised) lookAround(pixel);
    while (waiting.size > 0) {
        let highest = 0;
        for (const target of waiting.keys()) highest = Math.max(highest, target);
        const corners = waiting.get(highest)!;
        for (let corner = corners.pop(); corner !== undefined; corner = corners.pop()) {
            // Another raise may have closed it or changed its height; then it waits there.
            if (cornerContactHeight(heightUnits, width, corner) !== highest) continue;
            lookAround(closeCornerContact(heightUnits, width, corner, highest));
        }
        waiting.delete(highest);
    }
}

/**
 * Raise a pixel wherever two columns touch only along a vertical edge, which would put four walls
 * on that edge, so the STL stays manifold.
 */
export function repairHeightfieldCornerContacts(
    heightUnits: Int32Array,
    width: number,
    height: number
) {
    const maxPasses = 8;
    /** Pixels raised in the last pass. */
    const raised: number[] = [];
    let changed = true;
    for (let pass = 1; changed && pass <= maxPasses; pass++) {
        changed = false;
        for (let y = 0; y < height - 1; y++) {
            const end = y * width + width - 1;
            for (let corner = y * width; corner < end; corner++) {
                const target = cornerContactHeight(heightUnits, width, corner);
                if (target === 0) continue;
                const pixel = closeCornerContact(heightUnits, width, corner, target);
                changed = true;
                if (pass === maxPasses) raised.push(pixel);
            }
        }
    }
    // Contacts climb a zigzag one row per pass, so some can be left. The passes stay so that
    // every relief they settle keeps its shape.
    settleCornerContacts(heightUnits, width, height, raised);
}

/**
 * Integer corner coordinates grouped by line key, in one typed array: count every corner, then
 * allocate, then add them, then sort. Each line ends up sorted with duplicates removed.
 */
class LineCorners {
    private readonly starts: Int32Array;
    private readonly ends: Int32Array;
    private cursor: Int32Array;
    values: Int32Array = new Int32Array(0);

    constructor(keys: number) {
        this.starts = new Int32Array(keys + 1);
        this.ends = new Int32Array(keys);
        this.cursor = new Int32Array(0);
    }

    count(key: number) {
        this.starts[key + 1]++;
    }

    allocate() {
        const { starts } = this;
        for (let key = 1; key < starts.length; key++) starts[key] += starts[key - 1];
        this.values = new Int32Array(starts[starts.length - 1]);
        this.cursor = starts.slice(0, starts.length - 1);
    }

    add(key: number, value: number) {
        this.values[this.cursor[key]++] = value;
    }

    sortLines() {
        const { starts, ends, values } = this;
        for (let key = 0; key < ends.length; key++) {
            const first = starts[key];
            const last = starts[key + 1];
            if (last - first > 1) values.subarray(first, last).sort();
            let write = first;
            for (let read = first; read < last; read++) {
                if (read === first || values[read] !== values[read - 1]) {
                    values[write++] = values[read];
                }
            }
            ends[key] = write;
        }
        this.cursor = new Int32Array(0);
    }

    start(key: number): number {
        return key >= 0 && key < this.ends.length ? this.starts[key] : 0;
    }

    end(key: number): number {
        return key >= 0 && key < this.ends.length ? this.ends[key] : 0;
    }
}

/** A flat face: outline loops in its own plane, with the region on the left. */
interface Face {
    kind: 'top' | 'bottom' | 'wall-x' | 'wall-y';
    /** Height units for top and bottom faces; the grid line for walls. */
    plane: number;
    /** Reverse the face's winding so its normal points out of the solid. */
    flip: boolean;
    /** Loops of [u, v] pairs; the first is the outer outline. */
    loops: number[][];
}

/**
 * Meshes the solid under a heightfield (one height per pixel, in 1e-5 mm
 * units, 0 for empty) with one polygon per flat face: each top level's
 * regions, the footprint underneath, and each run of coplanar wall. A face
 * keeps every vertex of a neighboring face that lies on its outline, so the
 * mesh has no T-junctions, and is triangulated from those outline vertices
 * alone. The surface is the same as one built from greedy rectangles.
 *
 * Diagonal-only contacts must already be repaired. Returns null if any face
 * cannot be triangulated exactly, so the caller can fall back.
 */
export function buildHeightfieldTriangles(
    heightUnits: Int32Array,
    width: number,
    height: number,
    pixelSize: number
): { triangles: TriangleCorners; stats: HeightfieldFaceStats } | null {
    const faces: Face[] = [];
    const heightAt = (x: number, y: number) =>
        x >= 0 && y >= 0 && x < width && y < height ? heightUnits[y * width + x] : 0;

    // Horizontal faces: regions of one height on top, the footprint below.
    const addHorizontalFaces = (keys: Int32Array, kind: 'top' | 'bottom') => {
        const { labels, regionCount } = labelRegions(keys, width, height);
        const loops = traceLabelBoundaries(labels, width, height, () => false);
        if (!loops) return false;
        const regionLoops: number[][][] = Array.from({ length: regionCount }, () => []);
        const regionPlane = new Int32Array(regionCount);
        for (const loop of loops) {
            const points: number[] = [];
            for (let index = 0; index < loop.xs.length; index++) {
                points.push(loop.xs[index], loop.ys[index]);
            }
            if (loop.area2 > 0) regionLoops[loop.region].unshift(points);
            else regionLoops[loop.region].push(points);
        }
        for (let index = 0; index < labels.length; index++) {
            if (labels[index] >= 0) regionPlane[labels[index]] = heightUnits[index];
        }
        for (let region = 0; region < regionCount; region++) {
            faces.push({
                kind,
                plane: kind === 'top' ? regionPlane[region] : 0,
                flip: kind === 'bottom',
                loops: regionLoops[region],
            });
        }
        return true;
    };
    const topKeys = new Int32Array(width * height);
    const footprintKeys = new Int32Array(width * height);
    for (let index = 0; index < topKeys.length; index++) {
        topKeys[index] = heightUnits[index] > 0 ? heightUnits[index] : -1;
        footprintKeys[index] = heightUnits[index] > 0 ? 0 : -1;
    }
    if (!addHorizontalFaces(topKeys, 'top') || !addHorizontalFaces(footprintKeys, 'bottom')) {
        return null;
    }

    // Walls: along each grid line, unit walls that face the same way and share
    // part of a vertical edge form one face, outlined in (along-line, height).
    const addWallFaces = (kind: 'wall-x' | 'wall-y', lines: number, steps: number) => {
        let start = 0;
        const lows: number[] = [];
        const highs: number[] = [];
        let facingLow = false;
        const flush = (line: number) => {
            if (lows.length === 0) return;
            const end = start + lows.length;
            const outline: number[] = [start, lows[0]];
            for (let k = 0; k + 1 < lows.length; k++) {
                if (lows[k] !== lows[k + 1])
                    outline.push(start + k + 1, lows[k], start + k + 1, lows[k + 1]);
            }
            outline.push(end, lows[lows.length - 1], end, highs[highs.length - 1]);
            for (let k = highs.length - 1; k > 0; k--) {
                if (highs[k] !== highs[k - 1])
                    outline.push(start + k, highs[k], start + k, highs[k - 1]);
            }
            outline.push(start, highs[0]);
            // Counter-clockwise in (along-line, height) faces -y for x walls and +x for y walls.
            faces.push({
                kind,
                plane: line,
                flip: kind === 'wall-x' ? !facingLow : facingLow,
                loops: [outline],
            });
            lows.length = 0;
            highs.length = 0;
        };
        for (let line = 0; line <= lines; line++) {
            for (let step = 0; step < steps; step++) {
                // Heights on the low and high side of the line.
                const below =
                    kind === 'wall-x' ? heightAt(step, line - 1) : heightAt(line - 1, step);
                const above = kind === 'wall-x' ? heightAt(step, line) : heightAt(line, step);
                if (below === above) {
                    flush(line);
                    continue;
                }
                const low = Math.min(below, above);
                const high = Math.max(below, above);
                // The wall faces the lower side.
                const facesLowSide = above > below;
                const joins =
                    lows.length > 0 &&
                    facesLowSide === facingLow &&
                    Math.min(high, highs[highs.length - 1]) > Math.max(low, lows[lows.length - 1]);
                if (!joins) {
                    flush(line);
                    start = step;
                    facingLow = facesLowSide;
                }
                lows.push(low);
                highs.push(high);
            }
            flush(line);
        }
    };
    addWallFaces('wall-x', height, width);
    addWallFaces('wall-y', width, height);

    // Every face corner, indexed by the axis-parallel line through it. Lines have dense integer
    // keys, so each axis keeps its corners in one typed array, grouped by line, rather than a
    // Map of small arrays: a large photo has millions of lines, and the arrays alone filled the
    // JS heap during STL export.
    const levels = new Map<number, number>();
    const levelOf = (units: number) => {
        let level = levels.get(units);
        if (level === undefined) {
            level = levels.size;
            levels.set(units, level);
        }
        return level;
    };
    const toPoint = (face: Face, u: number, v: number): [number, number, number] =>
        face.kind === 'top' || face.kind === 'bottom'
            ? [u, v, face.plane]
            : face.kind === 'wall-x'
              ? [u, face.plane, v]
              : [face.plane, u, v];
    const forEachCorner = (visit: (x: number, y: number, z: number) => void) => {
        for (const face of faces) {
            const horizontal = face.kind === 'top' || face.kind === 'bottom';
            const wallX = face.kind === 'wall-x';
            for (const loop of face.loops) {
                for (let index = 0; index < loop.length; index += 2) {
                    const u = loop[index];
                    const v = loop[index + 1];
                    if (horizontal) visit(u, v, face.plane);
                    else if (wallX) visit(u, face.plane, v);
                    else visit(face.plane, u, v);
                }
            }
        }
    };
    forEachCorner((_x, _y, z) => levelOf(z));
    const lineKeyX = (y: number, z: number) => levelOf(z) * (height + 1) + y;
    const lineKeyY = (x: number, z: number) => levelOf(z) * (width + 1) + x;
    const lineKeyZ = (x: number, y: number) => y * (width + 1) + x;
    const alongX = new LineCorners(levels.size * (height + 1));
    const alongY = new LineCorners(levels.size * (width + 1));
    const alongZ = new LineCorners((width + 1) * (height + 1));
    forEachCorner((x, y, z) => {
        alongX.count(lineKeyX(y, z));
        alongY.count(lineKeyY(x, z));
        alongZ.count(lineKeyZ(x, y));
    });
    alongX.allocate();
    alongY.allocate();
    alongZ.allocate();
    forEachCorner((x, y, z) => {
        alongX.add(lineKeyX(y, z), x);
        alongY.add(lineKeyY(x, z), y);
        alongZ.add(lineKeyZ(x, y), z);
    });
    alongX.sortLines();
    alongY.sortLines();
    alongZ.sortLines();
    // Corners strictly between two outline vertices, in walking order.
    const between = (lines: LineCorners, key: number, from: number, to: number, out: number[]) => {
        const { values } = lines;
        const low = Math.min(from, to);
        const high = Math.max(from, to);
        const first = lines.start(key);
        const last = lines.end(key);
        let lo = first;
        let hi = last;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (values[mid] <= low) lo = mid + 1;
            else hi = mid;
        }
        let stop = lo;
        while (stop < last && values[stop] < high) stop++;
        if (from > to) for (let index = stop - 1; index >= lo; index--) out.push(values[index]);
        else for (let index = lo; index < stop; index++) out.push(values[index]);
    };

    const triangles = new TriangleCorners();
    const stats: HeightfieldFaceStats = {
        topFaces: 0,
        bottomFaces: 0,
        horizontalWallFaces: 0,
        verticalWallFaces: 0,
    };
    const floatAreaEpsilon = Math.max(Number.EPSILON, 1e-8 * pixelSize * pixelSize);
    const scaleAlong = (value: number) => Math.fround(value * pixelSize);
    for (const face of faces) {
        const horizontal = face.kind === 'top' || face.kind === 'bottom';
        const us: number[] = [];
        const vs: number[] = [];
        const loopStarts: number[] = [];
        for (const loop of face.loops) {
            loopStarts.push(us.length);
            for (let index = 0; index < loop.length; index += 2) {
                const u = loop[index];
                const v = loop[index + 1];
                const nextIndex = (index + 2) % loop.length;
                const nextU = loop[nextIndex];
                const nextV = loop[nextIndex + 1];
                us.push(u);
                vs.push(v);
                const [x, y, z] = toPoint(face, u, v);
                const inserted: number[] = [];
                if (v === nextV) {
                    // Runs along u: x for tops, bottoms and x walls; y for y walls.
                    if (face.kind === 'wall-y') between(alongY, lineKeyY(x, z), u, nextU, inserted);
                    else between(alongX, lineKeyX(y, z), u, nextU, inserted);
                    for (const value of inserted) {
                        us.push(value);
                        vs.push(v);
                    }
                } else {
                    // Runs along v: y for tops and bottoms; height for walls.
                    if (horizontal) between(alongY, lineKeyY(x, z), v, nextV, inserted);
                    else between(alongZ, lineKeyZ(x, y), v, nextV, inserted);
                    for (const value of inserted) {
                        us.push(u);
                        vs.push(value);
                    }
                }
            }
        }

        const floatXs = us.map(scaleAlong);
        const floatYs = horizontal
            ? vs.map(scaleAlong)
            : vs.map((v) => Math.fround(v / COORD_SCALE));
        const faceTriangles = triangulateCapRegion(
            {
                xs: floatXs.map((value) => Math.round(value * COORD_SCALE)),
                ys: horizontal ? floatYs.map((value) => Math.round(value * COORD_SCALE)) : vs,
                floatXs,
                floatYs,
                loopStarts,
            },
            floatAreaEpsilon
        );
        if (!faceTriangles) return null;

        const pushVertex = (index: number) => {
            const [x, y, z] = toPoint(face, us[index], vs[index]);
            triangles.push(x * pixelSize, y * pixelSize, z / COORD_SCALE);
        };
        for (let offset = 0; offset < faceTriangles.length; offset += 3) {
            pushVertex(faceTriangles[offset]);
            pushVertex(faceTriangles[offset + (face.flip ? 2 : 1)]);
            pushVertex(faceTriangles[offset + (face.flip ? 1 : 2)]);
        }
        if (face.kind === 'top') stats.topFaces++;
        else if (face.kind === 'bottom') stats.bottomFaces++;
        else if (face.kind === 'wall-x') stats.horizontalWallFaces++;
        else stats.verticalWallFaces++;
    }
    return { triangles, stats };
}
