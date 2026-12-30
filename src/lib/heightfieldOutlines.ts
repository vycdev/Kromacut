import { growableInt32 } from './growable.ts';

// The four pixels around a grid vertex, as bits: above left, above right, below left, below right.
const NORTH_WEST = 1;
export const NORTH_EAST = 2;
export const SOUTH_WEST = 4;
export const SOUTH_EAST = 8;
const ALL_PIXELS = 15;
// Outline edges leaving a vertex to the right and down that a loop already passed.
const PASSED = { top: [16, 32], bottom: [64, 128] } as const;

/** The outlines of the horizontal faces on one side of the solid. */
export interface FlatFaceLoops {
    /** Vertices of every loop, one loop after the other. */
    vertices: Int32Array;
    /** Where each loop starts in `vertices`, and where the last one ends. */
    loopStarts: Int32Array;
    /** Every face's height, in order of its first pixel. */
    planes: Int32Array;
    /** Each face's loops, its outer outline first, between these places in `faceLoops`. */
    faceStarts: Int32Array;
    faceLoops: Int32Array;
}

/**
 * The solid under a heightfield, with one height per pixel, as the outlines of its flat faces.
 *
 * Only the heights of the four pixels around a grid vertex decide at which heights a face has a
 * corner there, so one look at each vertex finds all of them. An outline then takes along every
 * corner it passes, which is what keeps neighboring faces free of T-junctions.
 */
export class HeightfieldOutlines {
    readonly width: number;
    readonly height: number;
    /** Vertices in one row. Vertex (x, y) is number `y * stride + x`. */
    readonly stride: number;
    /**
     * The heights with an empty pixel all around, so nothing needs a bounds check. The pixel above
     * left of a vertex has the vertex's own number.
     */
    readonly heights: Int32Array;
    /** For every vertex, the pixels at whose height there is a corner, and the passed edges. */
    private readonly marks: Uint8Array;

    constructor(heightUnits: Int32Array, width: number, height: number) {
        this.width = width;
        this.height = height;
        this.stride = width + 2;
        this.heights = new Int32Array(this.stride * (height + 2));
        for (let y = 0; y < height; y++) {
            const row = heightUnits.subarray(y * width, (y + 1) * width);
            this.heights.set(row, (y + 1) * this.stride + 1);
        }
        this.marks = new Uint8Array(this.heights.length);
        this.markCorners();
    }

    private markCorners() {
        const { heights, marks, stride, width, height } = this;
        for (let y = 0; y <= height; y++) {
            const row = y * stride;
            for (let vertex = row; vertex <= row + width; vertex++) {
                const northWest = heights[vertex];
                const northEast = heights[vertex + 1];
                const southWest = heights[vertex + stride];
                const southEast = heights[vertex + stride + 1];
                // Nothing turns where the heights only change across one straight line.
                if (northWest === northEast && southWest === southEast) continue;
                if (northWest === southWest && northEast === southEast) continue;
                marks[vertex] = cornerPixels(northWest, northEast, southWest, southEast);
            }
        }
    }

    /** The heights strictly between two others that have a corner at a vertex, from `from` on. */
    cornersBetween(vertex: number, from: number, to: number, out: Int32Array): number {
        const { heights, stride } = this;
        const mark = this.marks[vertex];
        const low = Math.min(from, to);
        const high = Math.max(from, to);
        let count = 0;
        for (let pixel = 0; pixel < 4; pixel++) {
            if (!(mark & (1 << pixel))) continue;
            const value = heights[vertex + (pixel & 1) + (pixel >> 1) * stride];
            if (value <= low || value >= high) continue;
            let at = count;
            while (at > 0 && (from < to ? out[at - 1] > value : out[at - 1] < value)) at--;
            if (at > 0 && out[at - 1] === value) continue;
            out.copyWithin(at + 1, at, count++);
            out[at] = value;
        }
        return count;
    }

    /**
     * The outlines of each region of one height (`top`), or of the solid's footprint (`bottom`),
     * with the region on the left of a loop when x points right and y up.
     */
    flatFaces(side: 'top' | 'bottom'): FlatFaceLoops {
        const { heights, marks, stride, width, height } = this;
        const isTop = side === 'top';
        const [passedRight, passedDown] = PASSED[side];
        const vertices = growableInt32();
        const loopStarts = growableInt32();
        const loopFaces = growableInt32();
        const planes = growableInt32();
        /** The face whose outline runs up along the left of a pixel, by the vertex below it. */
        const faceAtLeft = new Int32Array(heights.length);

        // An outline runs along +x, +y, -x and -y; these are in that order.
        const steps = [1, stride, -1, -stride];
        // From a vertex to the pixels on the left and right of the edge leaving it.
        const toLeft = [stride + 1, stride, 0, 1];
        const toRight = [1, stride + 1, stride, 0];
        // A top's own height, and the footprint's empty side, mark the corners it passes.
        const cornerMarks = isTop
            ? [SOUTH_EAST, SOUTH_WEST, NORTH_WEST, NORTH_EAST]
            : [NORTH_EAST, SOUTH_EAST, SOUTH_WEST, NORTH_WEST];

        // Every loop has its first vertex, in reading order, at a corner.
        for (let y = 0; y <= height; y++) {
            const row = y * stride;
            for (let start = row; start <= row + width; start++) {
                if (!(marks[start] & ALL_PIXELS)) continue;
                const southWest = heights[start + stride];
                const southEast = heights[start + stride + 1];
                const northEast = heights[start + 1];
                if (
                    southEast > 0 &&
                    (isTop ? northEast !== southEast : northEast === 0) &&
                    !(marks[start] & passedRight)
                ) {
                    planes.push(isTop ? southEast : 0);
                    trace(start, 0, southEast, planes.length - 1);
                }
                if (
                    southWest > 0 &&
                    (isTop ? southEast !== southWest : southEast === 0) &&
                    !(marks[start] & passedDown)
                ) {
                    // A hole. The left end of the pixels before it is on an outline found earlier.
                    let pixel = start + stride;
                    while (isTop ? heights[pixel - 1] === southWest : heights[pixel - 1] > 0) {
                        pixel--;
                    }
                    trace(start, 1, southWest, faceAtLeft[pixel - 1]);
                }
            }
        }
        loopStarts.push(vertices.length);

        /** Walks one loop from a corner. */
        function trace(start: number, firstDirection: number, plane: number, face: number) {
            loopStarts.push(vertices.length);
            loopFaces.push(face);
            let vertex = start;
            let direction = firstDirection;
            vertices.push(vertex);
            do {
                if (direction === 0) marks[vertex] |= passedRight;
                else if (direction === 1) marks[vertex] |= passedDown;
                else if (direction === 3) faceAtLeft[vertex] = face;
                vertex += steps[direction];
                const left = heights[vertex + toLeft[direction]];
                const right = heights[vertex + toRight[direction]];
                // Turning left first keeps pixels apart that only touch at the vertex.
                if (isTop ? left !== plane : left === 0) direction = (direction + 1) & 3;
                else if (isTop ? right === plane : right > 0) direction = (direction + 3) & 3;
                else if (!(marks[vertex] & cornerMarks[direction])) continue;
                vertices.push(vertex);
            } while (vertex !== start || direction !== firstDirection);
            // The start came up again at the end.
            vertices.length--;
        }

        const faceCount = planes.length;
        const loopCount = loopFaces.length;
        const faceStarts = new Int32Array(faceCount + 1);
        for (let loop = 0; loop < loopCount; loop++) faceStarts[loopFaces.data[loop] + 1]++;
        for (let face = 0; face < faceCount; face++) faceStarts[face + 1] += faceStarts[face];
        const faceLoops = new Int32Array(loopCount);
        const nextPlaces = faceStarts.slice(0, faceCount);
        for (let loop = 0; loop < loopCount; loop++) {
            faceLoops[nextPlaces[loopFaces.data[loop]]++] = loop;
        }
        return {
            vertices: vertices.data,
            loopStarts: loopStarts.data,
            planes: planes.data.subarray(0, faceCount),
            faceStarts,
            faceLoops,
        };
    }

    /** Whether a face has a corner at a vertex, at the height of one of the pixels around it. */
    hasCorner(vertex: number, pixel: number) {
        return (this.marks[vertex] & pixel) !== 0;
    }
}

/** The pixels around a vertex at whose heights some face has a corner there. */
function cornerPixels(
    northWest: number,
    northEast: number,
    southWest: number,
    southEast: number
): number {
    // For each pixel, all that share its height.
    let nw = NORTH_WEST;
    let ne = NORTH_EAST;
    let sw = SOUTH_WEST;
    let se = SOUTH_EAST;
    if (northWest === northEast) [nw, ne] = [nw | NORTH_EAST, ne | NORTH_WEST];
    if (southWest === southEast) [sw, se] = [sw | SOUTH_EAST, se | SOUTH_WEST];
    if (northWest === southWest) [nw, sw] = [nw | SOUTH_WEST, sw | NORTH_WEST];
    if (northEast === southEast) [ne, se] = [ne | SOUTH_EAST, se | NORTH_EAST];
    if (northWest === southEast) [nw, se] = [nw | SOUTH_EAST, se | NORTH_WEST];
    if (northEast === southWest) [ne, sw] = [ne | SOUTH_WEST, sw | NORTH_EAST];
    // Horizontal faces turn unless their pixels fill one side of a straight line. Empty pixels
    // stand for the footprint, which turns where they do.
    let corners = 0;
    if (!isSide(nw)) corners |= nw;
    if (!isSide(ne)) corners |= ne;
    if (!isSide(sw)) corners |= sw;
    if (!isSide(se)) corners |= se;
    return (
        corners |
        wallCorners(northWest, southWest, northEast, southEast, nw, sw, ne, se) |
        wallCorners(northWest, northEast, southWest, southEast, nw, ne, sw, se)
    );
}

function isSide(pixels: number) {
    return (
        pixels === (NORTH_WEST | NORTH_EAST) ||
        pixels === (SOUTH_WEST | SOUTH_EAST) ||
        pixels === (NORTH_WEST | SOUTH_WEST) ||
        pixels === (NORTH_EAST | SOUTH_EAST)
    );
}

/**
 * Where a vertex splits a line into two unit walls, the first between heights `a` and `b` and the
 * second between `c` and `d`, the pixels at whose heights they have corners. The last four are the
 * pixels that share each height.
 */
function wallCorners(
    a: number,
    b: number,
    c: number,
    d: number,
    atA: number,
    atB: number,
    atC: number,
    atD: number
) {
    if (a === b) return c === d ? 0 : atC | atD;
    if (c === d) return atA | atB;
    // One face, then, with a corner only where its lower or upper edge steps.
    if (wallsJoin(a, b, c, d)) return (a === c ? 0 : atA | atC) | (b === d ? 0 : atB | atD);
    return atA | atB | atC | atD;
}

/** Whether two unit walls, between `a` and `b` and next to it `c` and `d`, are one face. */
export function wallsJoin(a: number, b: number, c: number, d: number) {
    return (
        a < b === c < d &&
        Math.min(Math.max(a, b), Math.max(c, d)) > Math.max(Math.min(a, b), Math.min(c, d))
    );
}
