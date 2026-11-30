import { createHash } from 'node:crypto';
import type { MeshData } from '../../src/lib/meshing.ts';

export interface PrintedShape {
    /** Hash of the top cap's outline loops, straight-through vertices removed. */
    outline: string;
    /** Number of outline loops (outer outlines plus holes). */
    loopCount: number;
    /** Outline vertices where the outline turns. */
    outlineVertexCount: number;
    /** Distinct vertices of the top cap, on its outline or inside it. */
    capVertexCount: number;
    volume: number;
    /** Cap area at the top of the slab. */
    topArea: number;
    bounds: [number, number, number, number, number, number];
}

/**
 * What a layer slab prints, independent of how its caps are triangulated:
 * the top cap's outline as closed polylines, the volume, the top area and the
 * bounds. Two closed slabs with the same outline and height are the same
 * solid; the volume and area cross-check that the caps fill that outline.
 */
export function printedShape(mesh: MeshData): PrintedShape {
    const { positions, indices } = mesh;
    const point = (vertex: number) =>
        [positions[vertex * 3], positions[vertex * 3 + 1], positions[vertex * 3 + 2]] as const;
    let maxZ = -Infinity;
    const bounds: PrintedShape['bounds'] = [
        Infinity,
        Infinity,
        Infinity,
        -Infinity,
        -Infinity,
        -Infinity,
    ];
    for (let vertex = 0; vertex * 3 < positions.length; vertex++) {
        const p = point(vertex);
        for (let axis = 0; axis < 3; axis++) {
            bounds[axis] = Math.min(bounds[axis], p[axis]);
            bounds[axis + 3] = Math.max(bounds[axis + 3], p[axis]);
        }
        maxZ = Math.max(maxZ, p[2]);
    }

    let volume = 0;
    let topArea = 0;
    // Directed top-cap edges, keyed by exact endpoint coordinates.
    const key = (vertex: number) => `${positions[vertex * 3]},${positions[vertex * 3 + 1]}`;
    const topEdges = new Map<string, string>();
    for (let offset = 0; offset + 2 < indices.length; offset += 3) {
        const [a, b, c] = [indices[offset], indices[offset + 1], indices[offset + 2]];
        const [ax, ay, az] = point(a);
        const [bx, by, bz] = point(b);
        const [cx, cy, cz] = point(c);
        volume +=
            (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
        if (az !== maxZ || bz !== maxZ || cz !== maxZ) continue;
        topArea += ((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)) / 2;
        for (const [from, to] of [
            [a, b],
            [b, c],
            [c, a],
        ]) {
            const forward = `${key(from)}>${key(to)}`;
            const backward = `${key(to)}>${key(from)}`;
            if (topEdges.has(backward)) topEdges.delete(backward);
            else topEdges.set(forward, key(to));
        }
    }

    const next = new Map<string, string>();
    for (const [edge, to] of topEdges) next.set(edge.slice(0, edge.indexOf('>')), to);
    const loops: string[] = [];
    const visited = new Set<string>();
    let outlineVertexCount = 0;
    const capVertices = new Set<string>();
    for (let offset = 0; offset < indices.length; offset++) {
        if (positions[indices[offset] * 3 + 2] === maxZ) capVertices.add(key(indices[offset]));
    }
    for (const start of next.keys()) {
        if (visited.has(start)) continue;
        const loop: number[][] = [];
        let cursor = start;
        while (!visited.has(cursor)) {
            visited.add(cursor);
            loop.push(cursor.split(',').map(Number));
            cursor = next.get(cursor)!;
        }
        // Drop vertices that lie straight between their neighbors.
        for (let changed = true; changed && loop.length > 3; ) {
            changed = false;
            for (let index = 0; index < loop.length && loop.length > 3; index++) {
                const [px, py] = loop[(index - 1 + loop.length) % loop.length];
                const [x, y] = loop[index];
                const [nx, ny] = loop[(index + 1) % loop.length];
                const cross = (x - px) * (ny - y) - (y - py) * (nx - x);
                const dot = (x - px) * (nx - x) + (y - py) * (ny - y);
                if (cross === 0 && dot > 0) {
                    loop.splice(index, 1);
                    changed = true;
                    index--;
                }
            }
        }
        outlineVertexCount += loop.length;
        let first = 0;
        for (let index = 1; index < loop.length; index++) {
            const [x, y] = loop[index];
            const [fx, fy] = loop[first];
            if (x < fx || (x === fx && y < fy)) first = index;
        }
        loops.push(JSON.stringify([...loop.slice(first), ...loop.slice(0, first)]));
    }
    loops.sort();
    return {
        outline: createHash('sha256').update(loops.join('\n')).digest('hex').slice(0, 16),
        loopCount: loops.length,
        outlineVertexCount,
        capVertexCount: capVertices.size,
        volume,
        topArea,
        bounds,
    };
}
