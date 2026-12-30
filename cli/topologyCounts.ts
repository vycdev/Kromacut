/** What the topology check counts; all zero on a closed, consistently wound mesh. */
export interface TopologyCounts {
    boundaryEdges: number;
    nonManifoldEdges: number;
    inconsistentWindingEdges: number;
    degenerateTriangles: number;
    duplicateTriangles: number;
}

/** Longest list sorted by insertion; a vertex has about six edges. */
const SHORT_LIST = 24;

function sortRange(values: Uint32Array | Float64Array, from: number, to: number) {
    if (to - from > SHORT_LIST) {
        values.subarray(from, to).sort();
        return;
    }
    for (let i = from + 1; i < to; i++) {
        const value = values[i];
        let at = i;
        while (at > from && values[at - 1] > value) {
            values[at] = values[at - 1];
            at--;
        }
        values[at] = value;
    }
}

/** Turns how many values each list has into where each starts. */
function countsToStarts(counts: Uint32Array) {
    let start = 0;
    for (let i = 0; i < counts.length; i++) {
        const count = counts[i];
        counts[i] = start;
        start += count;
    }
}

/**
 * Counts what slicers care about by listing each vertex's edges to higher vertices, and the
 * triangles it is the lowest vertex of. The lists are short, so this takes time in proportion to
 * the triangles, and about 24 bytes for each. Null when an index is not the number of a vertex, or
 * the mesh is too large for the numbers used here.
 */
export function countTopologyByVertex(
    indices: ArrayLike<number>,
    vertexCount: number,
    triangleCount: number
): TopologyCounts | null {
    // Triangles are listed as mid*V+hi, exact below 2^53, and edges as 2*hi+1 in 32 bits.
    if (vertexCount * vertexCount > Number.MAX_SAFE_INTEGER) return null;
    if (triangleCount * 3 > 0xffffffff) return null;
    const edgeEnds = new Uint32Array(vertexCount);
    const triangleEnds = new Uint32Array(vertexCount);
    let degenerateTriangles = 0;
    for (let i = 0; i < triangleCount * 3; i += 3) {
        const a = indices[i];
        const b = indices[i + 1];
        const c = indices[i + 2];
        if (a >>> 0 !== a || b >>> 0 !== b || c >>> 0 !== c) return null;
        if (a >= vertexCount || b >= vertexCount || c >= vertexCount) return null;
        if (a === b || b === c || a === c) {
            degenerateTriangles++;
            continue;
        }
        edgeEnds[a < b ? a : b]++;
        edgeEnds[b < c ? b : c]++;
        edgeEnds[c < a ? c : a]++;
        triangleEnds[Math.min(a, b, c)]++;
    }
    const kept = triangleCount - degenerateTriangles;
    // Each edge as twice its higher vertex, plus one when the triangle goes down it.
    const edges = new Uint32Array(kept * 3);
    const triangles = new Float64Array(kept);
    countsToStarts(edgeEnds);
    countsToStarts(triangleEnds);
    // Adding to a list moves its start along, to where the next list starts once all are full.
    const addEdge = (from: number, to: number) => {
        if (from < to) edges[edgeEnds[from]++] = 2 * to;
        else edges[edgeEnds[to]++] = 2 * from + 1;
    };
    for (let i = 0; i < triangleCount * 3; i += 3) {
        const a = indices[i];
        const b = indices[i + 1];
        const c = indices[i + 2];
        if (a === b || b === c || a === c) continue;
        addEdge(a, b);
        addEdge(b, c);
        addEdge(c, a);
        const lo = Math.min(a, b, c);
        const hi = Math.max(a, b, c);
        triangles[triangleEnds[lo]++] = (a + b + c - lo - hi) * vertexCount + hi;
    }

    let boundaryEdges = 0;
    let nonManifoldEdges = 0;
    let inconsistentWindingEdges = 0;
    let duplicateTriangles = 0;
    let edge = 0;
    let triangle = 0;
    for (let vertex = 0; vertex < vertexCount; vertex++) {
        const edgeEnd = edgeEnds[vertex];
        sortRange(edges, edge, edgeEnd);
        while (edge < edgeEnd) {
            const up = edges[edge] & ~1;
            const start = edge;
            while (edge < edgeEnd && edges[edge] === up >>> 0) edge++;
            const ups = edge - start;
            while (edge < edgeEnd && edges[edge] === (up | 1) >>> 0) edge++;
            const downs = edge - start - ups;
            if (ups + downs === 1) boundaryEdges++;
            else if (ups + downs > 2) nonManifoldEdges++;
            if (ups > 1) inconsistentWindingEdges++;
            if (downs > 1) inconsistentWindingEdges++;
        }
        const triangleEnd = triangleEnds[vertex];
        sortRange(triangles, triangle, triangleEnd);
        for (triangle++; triangle < triangleEnd; triangle++) {
            if (triangles[triangle] === triangles[triangle - 1]) duplicateTriangles++;
        }
        triangle = triangleEnd;
    }
    return {
        boundaryEdges,
        nonManifoldEdges,
        inconsistentWindingEdges,
        degenerateTriangles,
        duplicateTriangles,
    };
}
