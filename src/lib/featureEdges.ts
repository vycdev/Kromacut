/**
 * Finds a mesh's hard and boundary edges for the wireframe view, as `THREE.EdgesGeometry` defines
 * them. The working memory is a few typed arrays, together at most about twice the size of the
 * mesh's indices. Free of three.js, so the worker that runs it stays small.
 */

const FEATURE_EDGE_THRESHOLD_DEGREES = 15;
const THRESHOLD_DOT = Math.cos((Math.PI / 180) * FEATURE_EDGE_THRESHOLD_DEGREES);
const THRESHOLD_DOT_SQUARED = THRESHOLD_DOT * THRESHOLD_DOT;
/** Far wider than the rounding error of a dot product, so only a near tie needs unit normals. */
const NEAR_TIE = 1e-9;
/** Match THREE.EdgesGeometry so split face vertices share one logical edge. */
const VERTEX_WELD_PRECISION = 10_000;
/** Vertices, or indices, handled between two chances to pause. A multiple of 3. */
const STEP_SIZE = 6_144;

type MeshPositions = Float32Array | Float64Array;
type MeshIndices = Uint16Array | Uint32Array;

export interface FeatureEdgeMesh {
    /** x, y and z of each vertex. */
    positions: MeshPositions;
    /** Three per triangle. */
    indices: MeshIndices;
}

/*
 * An edge is known by the index position where its triangle side starts. `links` holds one number
 * per index position: SKIPPED, HARD, or, while the side waits for the triangle on the other side,
 * one more than the bucket entry behind it. A bucket entry is an index position plus 1, or 0.
 */
const SKIPPED = 0;
const HARD = -1;

/** The smallest power of two that is at least `count`, for tables addressed with a bit mask. */
function tableSize(count: number): number {
    let size = 16;
    while (size < count) size *= 2;
    return size;
}

function scramble(value: number): number {
    let hash = Math.imul(value ^ (value >>> 16), 0x85ebca6b);
    hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);
    return hash ^ (hash >>> 16);
}

/** Points each vertex at the first one that rounds to the same place. */
function weldVertices(
    positions: MeshPositions,
    welded: Uint32Array,
    table: Uint32Array,
    from: number,
    to: number
): void {
    const mask = table.length - 1;
    for (let vertex = from; vertex < to; vertex++) {
        const x = Math.round(positions[vertex * 3] * VERTEX_WELD_PRECISION);
        const y = Math.round(positions[vertex * 3 + 1] * VERTEX_WELD_PRECISION);
        const z = Math.round(positions[vertex * 3 + 2] * VERTEX_WELD_PRECISION);
        welded[vertex] = vertex;
        // Triangles with such a vertex have no edges, and it would never match itself.
        if (x !== x || y !== y || z !== z) continue;

        let slot = scramble(scramble(scramble(x | 0) + (y | 0)) + (z | 0)) & mask;
        for (; table[slot] !== 0; slot = (slot + 1) & mask) {
            const other = table[slot] - 1;
            if (
                Math.round(positions[other * 3] * VERTEX_WELD_PRECISION) === x &&
                Math.round(positions[other * 3 + 1] * VERTEX_WELD_PRECISION) === y &&
                Math.round(positions[other * 3 + 2] * VERTEX_WELD_PRECISION) === z
            ) {
                welded[vertex] = other;
                break;
            }
        }
        if (table[slot] === 0) table[slot] = vertex + 1;
    }
}

/** Whether a triangle meets the one starting at `other` at more than the threshold angle. */
function isHardEdge(
    { positions, indices }: FeatureEdgeMesh,
    normalX: number,
    normalY: number,
    normalZ: number,
    other: number
): boolean {
    const a = indices[other] * 3;
    const b = indices[other + 1] * 3;
    const c = indices[other + 2] * 3;
    const ax = positions[a];
    const ay = positions[a + 1];
    const az = positions[a + 2];
    const abx = positions[b] - ax;
    const aby = positions[b + 1] - ay;
    const abz = positions[b + 2] - az;
    const acx = positions[c] - ax;
    const acy = positions[c + 1] - ay;
    const acz = positions[c + 2] - az;
    const otherX = aby * acz - abz * acy;
    const otherY = abz * acx - abx * acz;
    const otherZ = abx * acy - aby * acx;

    // Comparing squares answers nearly every edge without two square roots and six divisions.
    const dot = normalX * otherX + normalY * otherY + normalZ * otherZ;
    const lengths =
        (normalX * normalX + normalY * normalY + normalZ * normalZ) *
        (otherX * otherX + otherY * otherY + otherZ * otherZ);
    if (lengths < Infinity) {
        if (dot < 0) return true;
        const limit = THRESHOLD_DOT_SQUARED * lengths;
        if (dot * dot > limit * (1 + NEAR_TIE)) return false;
        if (dot * dot < limit * (1 - NEAR_TIE)) return true;
    }

    const length = Math.hypot(normalX, normalY, normalZ);
    const otherLength = Math.hypot(otherX, otherY, otherZ);
    return (
        (normalX / length) * (otherX / otherLength) +
            (normalY / length) * (otherY / otherLength) +
            (normalZ / length) * (otherZ / otherLength) <=
        THRESHOLD_DOT
    );
}

/**
 * Pairs the sides of the triangles between two index positions with those before them. Returns how
 * many more edges there are to draw now.
 */
function matchEdges(
    mesh: FeatureEdgeMesh,
    welded: Uint32Array,
    buckets: Uint32Array,
    links: Int32Array,
    from: number,
    to: number
): number {
    const { positions, indices } = mesh;
    const mask = buckets.length - 1;
    let added = 0;
    for (let triangle = from; triangle < to; triangle += 3) {
        const a = indices[triangle] * 3;
        const b = indices[triangle + 1] * 3;
        const c = indices[triangle + 2] * 3;
        const ax = positions[a];
        const ay = positions[a + 1];
        const az = positions[a + 2];
        const abx = positions[b] - ax;
        const aby = positions[b + 1] - ay;
        const abz = positions[b + 2] - az;
        const acx = positions[c] - ax;
        const acy = positions[c + 1] - ay;
        const acz = positions[c + 2] - az;
        const normalX = aby * acz - abz * acy;
        const normalY = abz * acx - abx * acz;
        const normalZ = abx * acy - aby * acx;
        // A triangle without an area has no edges. The square alone settles all but the thinnest.
        if (
            !(normalX * normalX + normalY * normalY + normalZ * normalZ > 1e-31) &&
            !(Math.hypot(normalX, normalY, normalZ) > Number.EPSILON)
        ) {
            continue;
        }

        for (let corner = 0; corner < 3; corner++) {
            const side = triangle + corner;
            const start = welded[indices[side]];
            const end = welded[indices[corner === 2 ? triangle : side + 1]];
            if (start === end) continue;

            // Both directions share a bucket, and only one of them can be waiting. Neighbouring
            // edges mostly get neighbouring buckets, which keeps large meshes in the CPU's cache.
            const low = start < end ? start : end;
            const bucket = (low + scramble(start < end ? end - start : start - end)) & mask;
            let previous = -1;
            let entry = buckets[bucket];
            while (entry !== 0) {
                const waiting = entry - 1;
                const waitingCorner = waiting % 3;
                const waitingStart = welded[indices[waiting]];
                const waitingEnd = welded[indices[waitingCorner === 2 ? waiting - 2 : waiting + 1]];
                if (waitingStart === end && waitingEnd === start) {
                    if (previous < 0) buckets[bucket] = links[waiting] - 1;
                    else links[previous] = links[waiting];
                    links[waiting] = SKIPPED;
                    if (isHardEdge(mesh, normalX, normalY, normalZ, waiting - waitingCorner)) {
                        links[side] = HARD;
                    } else {
                        added--;
                    }
                    break;
                }
                // The same side twice counts once.
                if (waitingStart === start && waitingEnd === end) break;
                previous = waiting;
                entry = links[waiting] - 1;
            }
            if (entry === 0) {
                links[side] = buckets[bucket] + 1;
                buckets[bucket] = side + 1;
                added++;
            }
        }
    }
    return added;
}

/** Writes the hard edges, or those still waiting for a second triangle. Returns the new end. */
function writeEdges(
    { positions, indices }: FeatureEdgeMesh,
    links: Int32Array,
    hard: boolean,
    edges: Float32Array,
    offset: number,
    from: number,
    to: number
): number {
    for (let side = from; side < to; side++) {
        const link = links[side];
        if (hard ? link !== HARD : link <= SKIPPED) continue;
        const start = indices[side] * 3;
        const end = indices[side % 3 === 2 ? side - 2 : side + 1] * 3;
        edges[offset++] = positions[start];
        edges[offset++] = positions[start + 1];
        edges[offset++] = positions[start + 2];
        edges[offset++] = positions[end];
        edges[offset++] = positions[end + 1];
        edges[offset++] = positions[end + 2];
    }
    return offset;
}

/**
 * The feature edges of a mesh as line segments, 6 numbers each: first the hard edges, then the
 * open ones. It pauses often, so the page can keep drawing while it runs there.
 */
export function* featureEdgeSteps(mesh: FeatureEdgeMesh): Generator<void, Float32Array> {
    const vertexCount = Math.floor(mesh.positions.length / 3);
    const sideCount = mesh.indices.length - (mesh.indices.length % 3);

    const welded = new Uint32Array(vertexCount);
    let table: Uint32Array | undefined = new Uint32Array(tableSize(vertexCount * 1.5));
    for (let from = 0; from < vertexCount; from += STEP_SIZE) {
        weldVertices(mesh.positions, welded, table, from, Math.min(from + STEP_SIZE, vertexCount));
        yield;
    }
    table = undefined;

    const buckets = new Uint32Array(tableSize(sideCount / 3));
    const links = new Int32Array(sideCount);
    let edgeCount = 0;
    for (let from = 0; from < sideCount; from += STEP_SIZE) {
        const to = Math.min(from + STEP_SIZE, sideCount);
        edgeCount += matchEdges(mesh, welded, buckets, links, from, to);
        yield;
    }

    const edges = new Float32Array(edgeCount * 6);
    let offset = 0;
    for (const hard of [true, false]) {
        for (let from = 0; from < sideCount; from += STEP_SIZE) {
            const to = Math.min(from + STEP_SIZE, sideCount);
            offset = writeEdges(mesh, links, hard, edges, offset, from, to);
            yield;
        }
    }
    return edges;
}

/** {@link featureEdgeSteps} in one go. */
export function findFeatureEdges(mesh: FeatureEdgeMesh): Float32Array {
    const steps = featureEdgeSteps(mesh);
    for (;;) {
        const step = steps.next();
        if (step.done) return step.value;
    }
}
