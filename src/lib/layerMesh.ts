import { growableFloat32, growableUint32 } from './growable.ts';
import type { RectangleOutline, VertexSet } from './gridRectangles.ts';
import { bitCount, lowestBit, type PixelBits } from './pixelBits.ts';

/** Where a grid vertex goes, in pixels. */
export interface VertexMapper {
    mapX(x: number, y: number): number;
    mapY(x: number, y: number): number;
}

/** Faces of a cap as triples of outline points, or null if it has none that are sound. */
export type OutlineTriangulator = (
    xs: Float32Array,
    ys: Float32Array,
    count: number
) => readonly (readonly [number, number, number])[] | null;

/** The slab one layer prints: its top and bottom vertices and the faces between them. */
export class LayerMesh {
    readonly positions = growableFloat32();
    readonly indices = growableUint32();
    private readonly mapper: VertexMapper | null;
    private readonly pixelSize: number;
    private readonly zTop: number;
    private readonly zBottom: number;

    constructor(mapper: VertexMapper | null, pixelSize: number, zTop: number, zBottom: number) {
        this.mapper = mapper;
        this.pixelSize = pixelSize;
        this.zTop = zTop;
        this.zBottom = zBottom;
    }

    /** Adds grid vertex (x, y) on top and, right after it, on the bottom. Returns the top one. */
    addPair(x: number, y: number) {
        const { positions, mapper, pixelSize } = this;
        const mappedX = (mapper ? mapper.mapX(x, y) : x) * pixelSize;
        const mappedY = (mapper ? mapper.mapY(x, y) : y) * pixelSize;
        positions.reserve(6);
        const { data, length } = positions;
        data[length] = mappedX;
        data[length + 1] = mappedY;
        data[length + 2] = this.zTop;
        data[length + 3] = mappedX;
        data[length + 4] = mappedY;
        data[length + 5] = this.zBottom;
        positions.length = length + 6;
        return length / 3;
    }

    /** Adds vertices at `count` stored positions on top, then the same on the bottom. */
    addLoops(xs: Float32Array, ys: Float32Array, count: number) {
        const { positions } = this;
        positions.reserve(6 * count);
        const { data } = positions;
        let at = positions.length;
        const first = at / 3;
        for (const z of [this.zTop, this.zBottom]) {
            for (let i = 0; i < count; i++) {
                data[at++] = xs[i];
                data[at++] = ys[i];
                data[at++] = z;
            }
        }
        positions.length = at;
        return first;
    }

    /** One triangle on top and its mirror image on the bottom, given both layers' vertices. */
    addCapFace(a: number, b: number, c: number, toBottom: number) {
        const { indices } = this;
        indices.reserve(6);
        const { data, length } = indices;
        data[length] = a;
        data[length + 1] = b;
        data[length + 2] = c;
        data[length + 3] = a + toBottom;
        data[length + 4] = c + toBottom;
        data[length + 5] = b + toBottom;
        indices.length = length + 6;
    }

    /** The two triangles of a quad. */
    addQuad(v0: number, v1: number, v2: number, v3: number) {
        const { indices } = this;
        indices.reserve(6);
        const { data, length } = indices;
        data[length] = v0;
        data[length + 1] = v1;
        data[length + 2] = v2;
        data[length + 3] = v0;
        data[length + 4] = v2;
        data[length + 5] = v3;
        indices.length = length + 6;
    }
}

/** Caps each rectangle on its own, using every corner on its outline. */
export class RectangleCaps {
    private readonly mesh: LayerMesh;
    private readonly outline: RectangleOutline;
    private readonly triangulate: OutlineTriangulator | null;
    /** The top vertex at each corner, plus one, or 0. The bottom one follows it. */
    private readonly tops: Int32Array;
    private next = new Int32Array(64);
    private previous = new Int32Array(64);
    /** The same, but only for points where the outline turns. */
    private nextTurn = new Int32Array(64);
    private previousTurn = new Int32Array(64);
    private loop = new Int32Array(64);
    private outlineXs = new Float32Array(64);
    private outlineYs = new Float32Array(64);

    constructor(
        mesh: LayerMesh,
        outline: RectangleOutline,
        cornerCount: number,
        triangulate: OutlineTriangulator | null
    ) {
        this.mesh = mesh;
        this.outline = outline;
        this.triangulate = triangulate;
        this.tops = new Int32Array(cornerCount);
    }

    /** The top vertex at a corner that has one. */
    topAt(place: number) {
        return this.tops[place] - 1;
    }

    /** Returns false if the rectangle has no sound cap. */
    add(rectangle: number) {
        const { mesh, outline, tops, triangulate } = this;
        const count = outline.collect(rectangle);
        const { xs, ys, places } = outline;
        if (this.loop.length < count) {
            this.loop = new Int32Array(2 * count);
            this.next = new Int32Array(2 * count);
            this.previous = new Int32Array(2 * count);
            this.nextTurn = new Int32Array(2 * count);
            this.previousTurn = new Int32Array(2 * count);
            this.outlineXs = new Float32Array(2 * count);
            this.outlineYs = new Float32Array(2 * count);
        }
        const { loop } = this;
        for (let i = 0; i < count; i++) {
            const place = places[i];
            let top = tops[place];
            if (top === 0) {
                top = mesh.addPair(xs[i], ys[i]) + 1;
                tops[place] = top;
            }
            loop[i] = top - 1;
        }
        if (!triangulate) {
            this.addFlatCap(count);
            return true;
        }
        const { outlineXs, outlineYs } = this;
        const positions = mesh.positions.data;
        for (let i = 0; i < count; i++) {
            outlineXs[i] = positions[3 * loop[i]];
            outlineYs[i] = positions[3 * loop[i] + 1];
        }
        const faces = triangulate(outlineXs, outlineYs, count);
        if (!faces) return false;
        for (const [a, b, c] of faces) mesh.addCapFace(loop[a], loop[b], loop[c], 1);
        return true;
    }

    /**
     * The faces Earcut gives a rectangle with extra points on its sides. It goes round the
     * outline cutting off a point wherever that turns, and moves on two points after each cut.
     * What is left stays convex, so nothing is in the way of a cut unless all other points lie on
     * the line between the two neighbors. Only points where the outline turns are visited: a cut
     * makes both neighbors turn, and no other point changes.
     */
    private addFlatCap(count: number) {
        const { mesh, loop } = this;
        if (count === 4) {
            mesh.addCapFace(loop[2], loop[3], loop[0], 1);
            mesh.addCapFace(loop[0], loop[1], loop[2], 1);
            return;
        }
        const { next, previous, nextTurn, previousTurn } = this;
        const { xs, ys } = this.outline;
        let lastTurn = -1;
        for (let i = 0; i < count; i++) {
            next[i] = i + 1 < count ? i + 1 : 0;
            previous[i] = i > 0 ? i - 1 : count - 1;
            if (xs[previous[i]] === xs[next[i]] || ys[previous[i]] === ys[next[i]]) continue;
            previousTurn[i] = lastTurn;
            if (lastTurn >= 0) nextTurn[lastTurn] = i;
            lastTurn = i;
        }
        // The outline starts at a turn.
        nextTurn[lastTurn] = 0;
        previousTurn[0] = lastTurn;
        const isInLine = (a: number, b: number, c: number) =>
            (ys[b] - ys[a]) * (xs[c] - xs[b]) === (xs[b] - xs[a]) * (ys[c] - ys[b]);
        let ear = lastTurn === count - 1 ? lastTurn : 0;
        for (let left = count; left > 2; ) {
            const before = previous[ear];
            const after = next[ear];
            const beyond = next[after];
            const turnAfter = nextTurn[ear];
            if (beyond !== before && isInLine(before, after, beyond)) {
                ear = turnAfter;
                continue;
            }
            mesh.addCapFace(loop[before], loop[ear], loop[after], 1);
            left--;
            next[before] = after;
            previous[after] = before;
            const turnBefore = previousTurn[ear];
            if (turnBefore !== before) {
                nextTurn[turnBefore] = before;
                previousTurn[before] = turnBefore;
            }
            nextTurn[before] = after;
            previousTurn[after] = before;
            if (turnAfter === after) ear = nextTurn[after];
            else {
                nextTurn[after] = turnAfter;
                previousTurn[turnAfter] = after;
                ear = turnAfter;
            }
        }
    }
}

/** Walls for a mesh of {@link RectangleCaps}: one quad between neighboring corners on an edge. */
export class CornerWalls {
    private readonly mesh: LayerMesh;
    private readonly caps: RectangleCaps;
    private readonly pixels: PixelBits;
    private readonly corners: VertexSet;
    /** Where each column's corners end in `columnCorners`, once collected. */
    private readonly columnEnds: Int32Array;
    /** Each corner's top vertex times 4, plus 1 and 2 if a west or an east wall starts there. */
    private readonly columnCorners: Int32Array;
    /** The columns with west and with east walls, in the order of their first one. */
    readonly westColumns: number[] = [];
    readonly eastColumns: number[] = [];
    private readonly hasWest: Uint8Array;
    private readonly hasEast: Uint8Array;

    constructor(mesh: LayerMesh, caps: RectangleCaps, pixels: PixelBits, corners: VertexSet) {
        this.mesh = mesh;
        this.caps = caps;
        this.pixels = pixels;
        this.corners = corners;
        this.columnEnds = new Int32Array(pixels.width + 1);
        this.hasWest = new Uint8Array(pixels.width + 1);
        this.hasEast = new Uint8Array(pixels.width + 1);
        this.columnCorners = new Int32Array(corners.count);
    }

    /** Walls that face up (`north`) or down the image, in vertex rows [fromY, toY). */
    addRows(north: boolean, fromY: number, toY: number) {
        const { corners, caps } = this;
        const { bits: pixels } = this.pixels;
        const { bits, stride } = corners;
        for (let word = fromY * stride; word < toY * stride; word++) {
            const above = word < stride ? 0 : pixels[word - stride];
            const below = word < pixels.length ? pixels[word] : 0;
            let starts = bits[word] & (north ? below & ~above : above & ~below);
            if (starts === 0) continue;
            const place = corners.placesBefore(word);
            for (; starts !== 0; starts &= starts - 1) {
                const at = place + bitCount(bits[word] & ((starts & -starts) - 1));
                this.addWall(caps.topAt(at), caps.topAt(at + 1), north);
            }
        }
    }

    private addWall(start: number, end: number, reverse: boolean) {
        if (reverse) this.mesh.addQuad(end + 1, end, start, start + 1);
        else this.mesh.addQuad(start + 1, start, end, end + 1);
    }

    /** Counts the corners in each column, for vertex rows [fromY, toY). */
    countColumns(fromY: number, toY: number) {
        const { columnEnds } = this;
        const { bits, stride } = this.corners;
        for (let word = fromY * stride; word < toY * stride; word++) {
            const x = (word % stride) << 5;
            for (let set = bits[word]; set !== 0; set &= set - 1) columnEnds[x + lowestBit(set)]++;
        }
    }

    /** Sorts the corners in vertex rows [fromY, toY) by column; rows must come in order. */
    collectColumns(fromY: number, toY: number) {
        const { columnEnds, columnCorners, westColumns, eastColumns, caps } = this;
        const { bits: pixels } = this.pixels;
        const { bits, stride } = this.corners;
        if (fromY === 0) {
            let total = 0;
            for (let x = 0; x < columnEnds.length; x++) {
                const count = columnEnds[x];
                columnEnds[x] = total;
                total += count;
            }
        }
        for (let y = fromY; y < toY; y++) {
            const row = y * stride;
            let place = this.corners.placesBefore(row);
            let carry = 0;
            for (let i = 0; i < stride; i++) {
                const right = row + i < pixels.length ? pixels[row + i] : 0;
                const left = (right << 1) | carry;
                carry = right >>> 31;
                const west = right & ~left;
                const east = left & ~right;
                for (let set = bits[row + i]; set !== 0; set &= set - 1) {
                    const bit = set & -set;
                    const x = (i << 5) + 31 - Math.clz32(bit);
                    let walls = 0;
                    if (west & bit) {
                        walls = 1;
                        if (!this.hasWest[x]) westColumns.push(x);
                        this.hasWest[x] = 1;
                    } else if (east & bit) {
                        walls = 2;
                        if (!this.hasEast[x]) eastColumns.push(x);
                        this.hasEast[x] = 1;
                    }
                    columnCorners[columnEnds[x]++] = caps.topAt(place++) * 4 + walls;
                }
            }
        }
    }

    /** One column's walls that face left (`west`) or right, once every column is collected. */
    addColumn(west: boolean, x: number) {
        const { columnEnds, columnCorners } = this;
        const wanted = west ? 1 : 2;
        const end = columnEnds[x];
        for (let at = x === 0 ? 0 : columnEnds[x - 1]; at < end; at++) {
            const corner = columnCorners[at];
            if ((corner & 3) !== wanted) continue;
            this.addWall(corner >> 2, columnCorners[at + 1] >> 2, !west);
        }
    }
}
