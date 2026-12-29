/**
 * The vertices and triangles of one exported 3MF object, collected from its meshes: vertices in the
 * order the triangles first use them, welded by coordinate within each mesh unless it asks to keep
 * its own indexing, without the triangles that have no area.
 */
import { VertexWelder } from './vertexWelder.ts';

/** Indices per chunk of triangles. */
const CHUNK_INDICES = 300_000;
/** Most vertices whose points are worked out at once. */
const AHEAD = 256;

export type ToCoordUnits = (value: number) => number;

/** An indexed mesh to collect, and how far that has got. */
export interface IndexedSource {
    positions: ArrayLike<number>;
    indices: ArrayLike<number>;
    itemSize: number;
    /** Column-major 4×4 transform. */
    matrix: ArrayLike<number>;
    welder: VertexWelder | null;
    /** For each vertex of the mesh, the exported one plus one; 0 not met yet, -1 left out. */
    exported: Int32Array;
    /** The points of the mesh's vertices `from` to `to` in export units, and room for one more. */
    ahead: { from: number; to: number; points: Float64Array };
}

export class ExportGeometry {
    /** Vertex coordinates in export units, three each; entries past `length` are unused. */
    coords = new Float64Array(3 * 1024);
    length = 0;
    triangleCount = 0;
    private readonly chunks: Uint32Array[] = [];
    private chunk = new Uint32Array(CHUNK_INDICES);
    private chunkLength = 0;
    private readonly toUnits: ToCoordUnits;

    constructor(toUnits: ToCoordUnits) {
        this.toUnits = toUnits;
    }

    private reserve(vertices: number) {
        const needed = this.length + 3 * vertices;
        if (needed <= this.coords.length) return;
        // The first mesh gets what it asks for; more of them share the cost of growing.
        const grown = new Float64Array(
            this.length === 0 ? needed : Math.max(needed, 2 * this.length)
        );
        grown.set(this.coords.subarray(0, this.length));
        this.coords = grown;
    }

    /** Starts an indexed mesh. */
    source(
        positions: ArrayLike<number>,
        indices: ArrayLike<number>,
        itemSize: number,
        matrix: ArrayLike<number>,
        keepIndices: boolean
    ): IndexedSource {
        const vertices = Math.floor(positions.length / itemSize);
        // At most this many are used, so a large mesh needs no growing and no spare room.
        const most = Math.min(vertices, indices.length);
        this.reserve(most);
        return {
            positions,
            indices,
            itemSize,
            matrix,
            welder: keepIndices ? null : new VertexWelder(most),
            exported: new Int32Array(vertices),
            ahead: { from: 0, to: 0, points: new Float64Array(3 * (AHEAD + 1)) },
        };
    }

    /** Adds triangles `from` to `to` of an indexed mesh. */
    addIndexed(source: IndexedSource, from: number, to: number) {
        const { indices, exported } = source;
        for (let i = 3 * from; i < 3 * to; i += 3) {
            // Anything but the index of a vertex reads as undefined.
            const a = exported[indices[i]] || this.addVertex(source, indices[i]);
            const b = exported[indices[i + 1]] || this.addVertex(source, indices[i + 1]);
            const c = exported[indices[i + 2]] || this.addVertex(source, indices[i + 2]);
            if (a > 0 && b > 0 && c > 0) this.addTriangle(a - 1, b - 1, c - 1);
        }
    }

    /** The exported vertex for a mesh's vertex, plus one, or -1 to leave it out. */
    private addVertex(source: IndexedSource, index: number): number {
        const { exported, ahead, welder } = source;
        if (exported[index] === undefined) return -1;
        // Triangles mostly use a mesh's vertices in order. No vertex is worked out ahead twice, so
        // ones used in another order cost little.
        if (welder && index >= ahead.to && index < ahead.to + AHEAD) {
            this.workAhead(source, welder, index);
        }
        let at = index - ahead.from;
        if (at < 0 || index >= ahead.to) {
            at = AHEAD;
            this.workOut(source, index, at);
        }
        if (exported[index] < 0) return -1;
        const { points } = ahead;
        const vertex =
            this.addPoint(welder, points[3 * at], points[3 * at + 1], points[3 * at + 2]) + 1;
        exported[index] = vertex;
        return vertex;
    }

    /** Works out the points of a mesh's vertices from `index` on, so they can be looked up together. */
    private workAhead(source: IndexedSource, welder: VertexWelder, index: number) {
        const { exported, ahead } = source;
        const count = Math.min(AHEAD, exported.length - index);
        for (let i = 0; i < count; i++) this.workOut(source, index + i, i);
        ahead.from = index;
        ahead.to = index + count;
        welder.expect(this.coords, ahead.points, count);
    }

    /** Puts a vertex's point `at` that place, or leaves the vertex out if it is not finite. */
    private workOut(source: IndexedSource, index: number, at: number) {
        const { positions, itemSize, matrix: m, exported } = source;
        const { points } = source.ahead;
        const x = positions[index * itemSize];
        const y = positions[index * itemSize + 1];
        const z = positions[index * itemSize + 2];
        if (!(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z))) {
            exported[index] = -1;
            return;
        }
        points[3 * at] = this.toUnits(m[0] * x + m[4] * y + m[8] * z + m[12]);
        points[3 * at + 1] = this.toUnits(m[1] * x + m[5] * y + m[9] * z + m[13]);
        points[3 * at + 2] = this.toUnits(m[2] * x + m[6] * y + m[10] * z + m[14]);
    }

    /** The vertex at a point in export units: a new one, or the welder's. */
    addPoint(welder: VertexWelder | null, x: number, y: number, z: number): number {
        const next = this.length / 3;
        if (welder) {
            const same = welder.find(this.coords, x, y, z, next);
            if (same >= 0) return same;
        }
        this.reserve(1);
        this.coords[this.length++] = x;
        this.coords[this.length++] = y;
        this.coords[this.length++] = z;
        return next;
    }

    /** Adds a triangle of vertices already added, unless it has no area. */
    addTriangle(a: number, b: number, c: number) {
        if (a === b || b === c || a === c) return;
        const { coords } = this;
        const abx = coords[3 * b] - coords[3 * a];
        const aby = coords[3 * b + 1] - coords[3 * a + 1];
        const abz = coords[3 * b + 2] - coords[3 * a + 2];
        const acx = coords[3 * c] - coords[3 * a];
        const acy = coords[3 * c + 1] - coords[3 * a + 1];
        const acz = coords[3 * c + 2] - coords[3 * a + 2];
        if (
            aby * acz - abz * acy === 0 &&
            abz * acx - abx * acz === 0 &&
            abx * acy - aby * acx === 0
        ) {
            return;
        }
        if (this.chunkLength === CHUNK_INDICES) {
            this.chunks.push(this.chunk);
            this.chunk = new Uint32Array(CHUNK_INDICES);
            this.chunkLength = 0;
        }
        this.chunk[this.chunkLength++] = a;
        this.chunk[this.chunkLength++] = b;
        this.chunk[this.chunkLength++] = c;
        this.triangleCount++;
    }

    /** The vertex indices of the triangles, three each. */
    triangleChunks(): Uint32Array[] {
        return [...this.chunks, this.chunk.subarray(0, this.chunkLength)];
    }
}
