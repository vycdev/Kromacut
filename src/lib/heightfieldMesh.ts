import { CapTriangulator } from './capRegions.ts';
import {
    HeightfieldOutlines,
    NORTH_EAST,
    SOUTH_EAST,
    SOUTH_WEST,
    wallsJoin,
} from './heightfieldOutlines.ts';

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
    private chunk = new Float64Array(0);
    private offset = 0;

    push(x: number, y: number, z: number) {
        // Chunks hold whole triangles, as CHUNK_VALUES is a multiple of nine.
        if (this.offset === this.chunk.length) this.addChunk();
        this.chunk[this.offset] = x;
        this.chunk[this.offset + 1] = y;
        this.chunk[this.offset + 2] = z;
        this.offset += 3;
        this.length += 3;
    }

    /** Three corners at once. Don't mix it with `push` inside a triangle. */
    pushTriangle(
        ax: number,
        ay: number,
        az: number,
        bx: number,
        by: number,
        bz: number,
        cx: number,
        cy: number,
        cz: number
    ) {
        if (this.offset === this.chunk.length) this.addChunk();
        const { chunk, offset } = this;
        chunk[offset] = ax;
        chunk[offset + 1] = ay;
        chunk[offset + 2] = az;
        chunk[offset + 3] = bx;
        chunk[offset + 4] = by;
        chunk[offset + 5] = bz;
        chunk[offset + 6] = cx;
        chunk[offset + 7] = cy;
        chunk[offset + 8] = cz;
        this.offset += 9;
        this.length += 9;
    }

    private addChunk() {
        this.chunk = new Float64Array(TriangleCorners.CHUNK_VALUES);
        this.chunks.push(this.chunk);
        this.offset = 0;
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
    if (waiting.size === 0) return;
    const levels = Int32Array.from(new Set(heightUnits)).sort().reverse();
    for (const level of levels) {
        const corners = waiting.get(level);
        if (!corners) continue;
        for (let corner = corners.pop(); corner !== undefined; corner = corners.pop()) {
            // Another raise may have closed it or changed its height; then it waits there.
            if (cornerContactHeight(heightUnits, width, corner) !== level) continue;
            lookAround(closeCornerContact(heightUnits, width, corner, level));
        }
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
    const field = new HeightfieldOutlines(heightUnits, width, height);
    const writer = new FaceWriter(Math.max(width, height), pixelSize);
    const topFaces = writeFlatFaces(field, writer, 'top');
    if (topFaces < 0) return null;
    const bottomFaces = writeFlatFaces(field, writer, 'bottom');
    if (bottomFaces < 0) return null;
    const horizontalWallFaces = writeWalls(field, writer, 'wall-x');
    if (horizontalWallFaces < 0) return null;
    const verticalWallFaces = writeWalls(field, writer, 'wall-y');
    if (verticalWallFaces < 0) return null;
    return {
        triangles: writer.triangles,
        stats: { topFaces, bottomFaces, horizontalWallFaces, verticalWallFaces },
    };
}

type FaceKind = 'top' | 'bottom' | 'wall-x' | 'wall-y';

/** Triangulates one flat face at a time, given by its outline in its own plane. */
class FaceWriter {
    readonly triangles = new TriangleCorners();
    private readonly cap = new CapTriangulator();
    private readonly floatAreaEpsilon: number;
    // Every grid line's place: in mm, as the mesh stores it, and in exported units.
    private readonly gridPlaces: Float64Array;
    private readonly gridFloats: Float64Array;
    private readonly gridUnits: Float64Array;
    /** The outline's points in mm, along the face's two axes. */
    private us = new Float64Array(0);
    private vs = new Float64Array(0);

    constructor(lines: number, pixelSize: number) {
        this.floatAreaEpsilon = Math.max(Number.EPSILON, 1e-8 * pixelSize * pixelSize);
        this.gridPlaces = Float64Array.from({ length: lines + 1 }, (_, line) => line * pixelSize);
        this.gridFloats = this.gridPlaces.map(Math.fround);
        this.gridUnits = this.gridFloats.map((place) => Math.round(place * COORD_SCALE));
    }

    /** Starts a face; `points` is the most its loops can have. */
    begin(points: number) {
        this.cap.clear();
        this.cap.reserve(points);
        if (this.us.length < points) {
            this.us = new Float64Array(2 * points);
            this.vs = new Float64Array(2 * points);
        }
    }

    /** Starts a loop: the outer outline first, then holes, with the face on the left. */
    startLoop() {
        this.cap.startLoop();
    }

    /** Adds a point of a horizontal face, at two grid lines. */
    addGridPoint(x: number, y: number) {
        const { cap, gridPlaces, gridFloats, gridUnits } = this;
        const at = cap.count++;
        cap.xs[at] = gridUnits[x];
        cap.ys[at] = gridUnits[y];
        cap.floatXs[at] = gridFloats[x];
        cap.floatYs[at] = gridFloats[y];
        this.us[at] = gridPlaces[x];
        this.vs[at] = gridPlaces[y];
    }

    /** Adds a point of a wall, at a grid line along it and a height. */
    addWallPoint(line: number, units: number) {
        const { cap } = this;
        const at = cap.count++;
        const z = units / COORD_SCALE;
        cap.xs[at] = this.gridUnits[line];
        cap.ys[at] = units;
        cap.floatXs[at] = this.gridFloats[line];
        cap.floatYs[at] = Math.fround(z);
        this.us[at] = this.gridPlaces[line];
        this.vs[at] = z;
    }

    /**
     * Writes the face's triangles, or returns false if it has no exact ones. Its plane is a height
     * for horizontal faces and a grid line for walls; `flip` reverses the winding so that its
     * normal points out of the solid.
     */
    write(kind: FaceKind, plane: number, flip: boolean): boolean {
        const { cap, triangles, us, vs } = this;
        const length = cap.triangulate(this.floatAreaEpsilon);
        if (length < 0) return false;
        const corners = cap.triangles;
        const isWall = kind === 'wall-x' || kind === 'wall-y';
        const place = isWall ? this.gridPlaces[plane] : plane / COORD_SCALE;
        for (let first = 0; first < length; first += 3) {
            const a = corners[first];
            const b = corners[flip ? first + 2 : first + 1];
            const c = corners[flip ? first + 1 : first + 2];
            const [ua, ub, uc] = [us[a], us[b], us[c]];
            const [va, vb, vc] = [vs[a], vs[b], vs[c]];
            if (!isWall) triangles.pushTriangle(ua, va, place, ub, vb, place, uc, vc, place);
            else if (kind === 'wall-x')
                triangles.pushTriangle(ua, place, va, ub, place, vb, uc, place, vc);
            else triangles.pushTriangle(place, ua, va, place, ub, vb, place, uc, vc);
        }
        return true;
    }
}

/** Writes all horizontal faces on one side. Returns how many, or -1 if one cannot be written. */
function writeFlatFaces(field: HeightfieldOutlines, writer: FaceWriter, side: 'top' | 'bottom') {
    const { vertices, loopStarts, planes, faceStarts, faceLoops } = field.flatFaces(side);
    for (let face = 0; face < planes.length; face++) {
        let points = 0;
        for (let at = faceStarts[face]; at < faceStarts[face + 1]; at++) {
            points += loopStarts[faceLoops[at] + 1] - loopStarts[faceLoops[at]];
        }
        writer.begin(points);
        for (let at = faceStarts[face]; at < faceStarts[face + 1]; at++) {
            const loop = faceLoops[at];
            writer.startLoop();
            for (let index = loopStarts[loop]; index < loopStarts[loop + 1]; index++) {
                const y = Math.floor(vertices[index] / field.stride);
                writer.addGridPoint(vertices[index] - y * field.stride, y);
            }
        }
        if (!writer.write(side, planes[face], side === 'bottom')) return -1;
    }
    return planes.length;
}

/**
 * Writes the walls along the grid lines in one direction, `wall-x` for the lines along x. Unit
 * walls of a line that face the same way and share part of a vertical edge form one face,
 * outlined in (along-line, height). Returns how many faces, or -1 if one cannot be written.
 */
function writeWalls(field: HeightfieldOutlines, writer: FaceWriter, kind: 'wall-x' | 'wall-y') {
    const { heights, stride, width, height } = field;
    const alongX = kind === 'wall-x';
    const lines = alongX ? height : width;
    const steps = alongX ? width : height;
    const step = alongX ? 1 : stride;
    // From the vertex at the start of a unit wall to the pixels on the low and high side of its line.
    const toBefore = alongX ? 1 : stride;
    const toAfter = stride + 1;
    const beforePixel = alongX ? NORTH_EAST : SOUTH_WEST;
    const afterPixel = SOUTH_EAST;
    const between = new Int32Array(5);
    let faces = 0;

    /** Writes the face of the unit walls from vertex `first` to `last`. */
    const writeFace = (line: number, start: number, end: number, first: number) => {
        // A vertex has at most four corners, on both edges.
        writer.begin(8 * (end - start + 1));
        writer.startLoop();
        const facesBefore = heights[first + toAfter] > heights[first + toBefore];
        const toLow = facesBefore ? toBefore : toAfter;
        const toHigh = facesBefore ? toAfter : toBefore;
        const lowPixel = facesBefore ? beforePixel : afterPixel;
        const highPixel = facesBefore ? afterPixel : beforePixel;
        const addRise = (at: number, vertex: number, from: number, to: number) => {
            writer.addWallPoint(at, from);
            const count = field.cornersBetween(vertex, from, to, between);
            for (let index = 0; index < count; index++) writer.addWallPoint(at, between[index]);
            writer.addWallPoint(at, to);
        };
        // Along the lower edge and back along the upper one.
        const last = first + (end - start) * step;
        const low = heights[first + toLow];
        const high = heights[first + toHigh];
        writer.addWallPoint(start, low);
        for (let at = start + 1, vertex = first + step; at < end; at++, vertex += step) {
            const before = heights[vertex - step + toLow];
            const after = heights[vertex + toLow];
            if (before !== after) addRise(at, vertex, before, after);
            else if (field.hasCorner(vertex, lowPixel)) writer.addWallPoint(at, after);
        }
        addRise(end, last, heights[last - step + toLow], heights[last - step + toHigh]);
        for (let at = end - 1, vertex = last - step; at > start; at--, vertex -= step) {
            const before = heights[vertex + toHigh];
            const after = heights[vertex - step + toHigh];
            if (before !== after) addRise(at, vertex, before, after);
            else if (field.hasCorner(vertex, highPixel)) writer.addWallPoint(at, after);
        }
        writer.addWallPoint(start, high);
        const count = field.cornersBetween(first, high, low, between);
        for (let index = 0; index < count; index++) writer.addWallPoint(start, between[index]);
        // Counter-clockwise in (along-line, height) faces -y for x walls and +x for y walls.
        faces++;
        return writer.write(kind, line, alongX !== facesBefore);
    };

    for (let line = 0; line <= lines; line++) {
        const origin = alongX ? line * stride : line;
        let start = -1;
        // The last unit wall's heights, equal where there is none.
        let lastBefore = 0;
        let lastAfter = 0;
        for (let at = 0, vertex = origin; at <= steps; at++, vertex += step) {
            // One past the line's end lies outside the image, where there is no wall.
            const before = heights[vertex + toBefore];
            const after = heights[vertex + toAfter];
            if (before === after) {
                if (start >= 0 && !writeFace(line, start, at, origin + start * step)) return -1;
                start = -1;
            } else if (start < 0) start = at;
            else if (!wallsJoin(lastBefore, lastAfter, before, after)) {
                if (!writeFace(line, start, at, origin + start * step)) return -1;
                start = at;
            }
            lastBefore = before;
            lastAfter = after;
        }
    }
    return faces;
}
