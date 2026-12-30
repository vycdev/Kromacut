/**
 * The wireframe's feature edges as v4.6.0 found them, with string and number keyed Maps: a slow,
 * plain reference for `src/lib/featureEdges.ts`, which must give the same bytes.
 */
const THRESHOLD_DOT = Math.cos((Math.PI / 180) * 15);
const VERTEX_WELD_PRECISION = 10_000;

interface PendingEdge {
    start: number;
    end: number;
    normal: number[];
}

export function legacyFeatureEdges(
    positions: Float32Array,
    indices: Uint16Array | Uint32Array
): Float32Array {
    const stride = positions.length / 3 + 1;
    const pending = new Map<number, PendingEdge>();
    const ids = new Map<string, number>();
    const vertices: number[] = [];
    const point = (vertex: number) => Array.from(positions.subarray(vertex * 3, vertex * 3 + 3));
    const canonical = (vertex: number) => {
        const key = point(vertex)
            .map((value) => `${Math.round(value * VERTEX_WELD_PRECISION)}`)
            .join(',');
        if (!ids.has(key)) ids.set(key, ids.size);
        return ids.get(key)!;
    };
    const register = (start: number, end: number, normal: number[]) => {
        const from = canonical(start);
        const to = canonical(end);
        if (from === to) return;
        const key = from * stride + to;
        const reverseKey = to * stride + from;
        const sibling = pending.get(reverseKey);
        if (sibling) {
            const dot =
                normal[0] * sibling.normal[0] +
                normal[1] * sibling.normal[1] +
                normal[2] * sibling.normal[2];
            if (dot <= THRESHOLD_DOT) vertices.push(...point(start), ...point(end));
            pending.delete(reverseKey);
        } else if (!pending.has(key)) {
            pending.set(key, { start, end, normal });
        }
    };

    for (let i = 0; i + 2 < indices.length; i += 3) {
        const [ax, ay, az] = point(indices[i]);
        const [bx, by, bz] = point(indices[i + 1]);
        const [cx, cy, cz] = point(indices[i + 2]);
        const ab = [bx - ax, by - ay, bz - az];
        const ac = [cx - ax, cy - ay, cz - az];
        const normal = [
            ab[1] * ac[2] - ab[2] * ac[1],
            ab[2] * ac[0] - ab[0] * ac[2],
            ab[0] * ac[1] - ab[1] * ac[0],
        ];
        const length = Math.hypot(...normal);
        if (!(length > Number.EPSILON)) continue;
        const unit = normal.map((value) => value / length);
        register(indices[i], indices[i + 1], unit);
        register(indices[i + 1], indices[i + 2], unit);
        register(indices[i + 2], indices[i], unit);
    }
    for (const { start, end } of pending.values()) vertices.push(...point(start), ...point(end));
    return new Float32Array(vertices);
}
