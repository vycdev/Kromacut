import { YIELD_CHECK_EVERY } from './flatPaintTessellation.ts';
import { growableInt32 } from './growable.ts';

/** A half-edge whose edge is pinched, before its mate is chosen. */
const PINCHED = -2;

const nextCorner = (h: number) => (h % 3 === 2 ? h - 2 : h + 1);

/** Counts half-edges `from` up to `to` by lower vertex, one place on. */
function countByLowerVertex(indices: Int32Array, from: number, to: number, starts: Int32Array) {
    for (let h = from; h < to; h++) {
        const start = indices[h];
        const end = indices[nextCorner(h)];
        starts[(start < end ? start : end) + 1]++;
    }
}

/**
 * Lists those half-edges under their lower vertex. `uppers` gets the other vertex doubled, plus
 * one when the half-edge runs from the lower to the upper vertex.
 */
function groupByLowerVertex(
    indices: Int32Array,
    from: number,
    to: number,
    filled: Int32Array,
    grouped: Int32Array,
    uppers: Int32Array
) {
    for (let h = from; h < to; h++) {
        const start = indices[h];
        const end = indices[nextCorner(h)];
        const up = start < end;
        const slot = filled[up ? start : end]++;
        grouped[slot] = h;
        uppers[slot] = up ? end * 2 + 1 : start * 2;
    }
}

/**
 * Gives each sheet its own vertex copies where a closed surface touches itself
 * along an edge or at a point, so every edge joins exactly two triangles.
 * Input vertices must be unique per position. The four triangles on a pinched
 * edge pair up around each filled wedge, which keeps solids that only touch
 * apart. Where the solid also connects around both ends of such an edge, that
 * leaves both pairs on the same two vertices; those edges pair around the empty
 * wedges instead, which splits the vertex at one end.
 *
 * Triangles are ordered around an edge by their normals, with caps taken as
 * exactly up or down (`capSides`: 1, -1, or 0 for walls). A sliver cap
 * triangle's third vertex can lie on either side of the edge.
 *
 * Only the first `corners` indices count. Copies are numbered in corner order.
 */
export async function splitPinchedVertices(
    positions: Float64Array,
    vertexCount: number,
    indices: Int32Array,
    corners: number,
    capSides: Int8Array,
    maybeYield: () => Promise<void>,
    onProgress?: (fraction: number) => void
): Promise<{ positions: Float32Array; indices: Uint32Array }> {
    /** Runs `step` over [0, end) in chunks of whole triangles, with a yield check after each. */
    const inChunks = async (
        end: number,
        from: number,
        to: number,
        step: (start: number, stop: number) => void
    ) => {
        const size = YIELD_CHECK_EVERY * 3;
        for (let start = 0; start < end; start += size) {
            step(start, Math.min(end, start + size));
            onProgress?.(from + ((to - from) * Math.min(end, start + size)) / end);
            await maybeYield();
        }
    };

    // Half-edge h runs from corner h to the next one in its triangle; its mate runs back.
    const mate = new Int32Array(corners).fill(-1);
    // Half-edges that share an edge with two others already, each after that edge's first one.
    const extras = growableInt32();
    // Edges whose first two half-edges run the same way: right only for a pinched edge.
    const sameWay: number[] = [];
    let unmatched = 0;
    {
        const starts = new Int32Array(vertexCount + 1);
        await inChunks(corners, 0, 0.08, (from, to) =>
            countByLowerVertex(indices, from, to, starts)
        );
        await inChunks(vertexCount, 0.08, 0.1, (from, to) => {
            for (let u = from; u < to; u++) starts[u + 1] += starts[u];
        });
        const grouped = new Int32Array(corners);
        const uppers = new Int32Array(corners);
        const filled = starts.slice(0, vertexCount);
        await inChunks(corners, 0.1, 0.25, (from, to) =>
            groupByLowerVertex(indices, from, to, filled, grouped, uppers)
        );
        // Where the first half-edge to each upper vertex is, plus one. Groups ascend, so a place
        // from an earlier lower vertex never lies in this one's group.
        const firstTo = filled.fill(0);
        await inChunks(vertexCount, 0.25, 0.45, (from, to) => {
            for (let u = from; u < to; u++) {
                const start = starts[u];
                const end = starts[u + 1];
                for (let i = start; i < end; i++) {
                    const upper = uppers[i];
                    const v = upper >> 1;
                    const place = firstTo[v] - 1;
                    if (place < start) {
                        firstTo[v] = i + 1;
                        unmatched++;
                        continue;
                    }
                    const h = grouped[i];
                    const first = grouped[place];
                    if (mate[first] !== -1) {
                        extras.push(first);
                        extras.push(h);
                        continue;
                    }
                    mate[first] = h;
                    mate[h] = first;
                    unmatched--;
                    if (((upper ^ uppers[place]) & 1) === 0) sameWay.push(first);
                }
            }
        });
    }

    // Four half-edges on one edge, by the first one's corner; each list newest first.
    const pinched = new Map<number, number[]>();
    for (let i = 0; i < extras.length; i += 2) {
        const first = extras.data[i];
        const edges = pinched.get(first);
        if (edges) edges.unshift(extras.data[i + 1]);
        else pinched.set(first, [extras.data[i + 1], mate[first], first]);
        if (i % YIELD_CHECK_EVERY === 0) await maybeYield();
    }
    let unpaired = unmatched !== 0;
    for (let i = 0; i < sameWay.length; i++) {
        if (!pinched.has(sameWay[i])) unpaired = true;
        if (i % YIELD_CHECK_EVERY === 0) await maybeYield();
    }
    if (unpaired) {
        throw new Error('Flat Paint solid has an edge without two opposite triangles');
    }

    const radialOrder = (edges: number[]) => {
        const a = Math.min(indices[edges[0]], indices[nextCorner(edges[0])]);
        const b = Math.max(indices[edges[0]], indices[nextCorner(edges[0])]);
        const d = [0, 1, 2].map((k) => positions[b * 3 + k] - positions[a * 3 + k]);
        const length = Math.hypot(d[0], d[1], d[2]);
        for (let k = 0; k < 3; k++) d[k] /= length;
        const axis = [0, 1, 2].reduce((best, k) => (Math.abs(d[k]) < Math.abs(d[best]) ? k : best));
        const u = [0, 0, 0];
        u[axis] = 1;
        for (let k = 0; k < 3; k++) u[k] -= d[axis] * d[k];
        const uLength = Math.hypot(u[0], u[1], u[2]);
        for (let k = 0; k < 3; k++) u[k] /= uLength;
        const w = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
        // A triangle lies on the side n × e of an edge it runs along e.
        const angle = (h: number) => {
            const from = indices[h] * 3;
            const to = indices[nextCorner(h)] * 3;
            const e = [0, 1, 2].map((k) => positions[to + k] - positions[from + k]);
            let n = [0, 0, capSides[Math.floor(h / 3)]];
            if (n[2] === 0) {
                const c = indices[nextCorner(nextCorner(h))] * 3;
                const f = [0, 1, 2].map((k) => positions[c + k] - positions[from + k]);
                n = [
                    e[1] * f[2] - e[2] * f[1],
                    e[2] * f[0] - e[0] * f[2],
                    e[0] * f[1] - e[1] * f[0],
                ];
            }
            const t = [
                n[1] * e[2] - n[2] * e[1],
                n[2] * e[0] - n[0] * e[2],
                n[0] * e[1] - n[1] * e[0],
            ];
            return Math.atan2(
                t[0] * w[0] + t[1] * w[1] + t[2] * w[2],
                t[0] * u[0] + t[1] * u[1] + t[2] * u[2]
            );
        };
        const angles = new Map(edges.map((h) => [h, angle(h)]));
        const sorted = [...edges].sort((p, q) => angles.get(p)! - angles.get(q)!);
        // Turning from a triangle running b→a toward the next one crosses
        // filled space: outward normals face the other way.
        const start = sorted.findIndex((h) => indices[h] === b);
        const order = sorted.map((_, k) => sorted[(start + k) % 4]);
        if (order.some((h, k) => (indices[h] === b) !== (k % 2 === 0))) {
            throw new Error('Flat Paint solid has a pinched edge without alternating sheets');
        }
        return order;
    };
    // Four corners per pinched edge, in order around it.
    // Their first corners ascend: marked in `mate`, which `pair` writes again, and found by a
    // scan, because sorting could not pause.
    const firsts: number[] = [];
    let marked = 0;
    for (const first of pinched.keys()) {
        mate[first] = PINCHED;
        if (++marked % YIELD_CHECK_EVERY === 0) await maybeYield();
    }
    await inChunks(marked > 0 ? corners : 0, 0.45, 0.5, (from, to) => {
        for (let h = from; h < to; h++) if (mate[h] === PINCHED) firsts.push(h);
    });
    const pinches = new Int32Array(firsts.length * 4);
    for (let i = 0; i < firsts.length; i++) {
        const edges = pinched.get(firsts[i])!;
        if (edges.length !== 4) {
            throw new Error('Flat Paint solid has an edge without two opposite triangles');
        }
        pinches.set(radialOrder(edges), i * 4);
        if (i % 1024 === 0) await maybeYield();
    }
    pinched.clear();
    onProgress?.(0.6);
    await maybeYield();

    // Corners that turn around one vertex of one sheet form a ring: from a corner, over its
    // half-edge into the neighboring triangle, to that triangle's corner at the same vertex.
    const sheets = new Int32Array(corners).fill(-1);
    let walked = 0;
    const labelRing = (corner: number, sheet: number) => {
        let h = corner;
        do {
            sheets[h] = sheet;
            h = nextCorner(mate[h]);
            walked++;
        } while (h !== corner);
    };
    /** A number for the sheet at a corner, the same for its whole ring. */
    const sheetAt = (corner: number) => {
        if (sheets[corner] === -1) labelRing(corner, corner);
        return sheets[corner];
    };

    // 0 pairs around filled wedges, 1 around empty ones.
    const modes = new Uint8Array(firsts.length);
    const pair = (i: number) => {
        for (let k = 0; k < 4; k += 2) {
            const p = pinches[i * 4 + k + modes[i]];
            const q = pinches[i * 4 + ((k + modes[i] + 1) % 4)];
            mate[p] = q;
            mate[q] = p;
        }
    };
    for (let i = 0; i < firsts.length; i++) {
        pair(i);
        if (i % YIELD_CHECK_EVERY === 0) await maybeYield();
    }
    for (let round = 0; firsts.length > 0; round++) {
        // Flip one shared edge per vertex sheet a round: each flip splits it.
        const claimed = new Set<number>();
        const flipped: number[] = [];
        for (let i = 0; i < firsts.length; i++) {
            if (walked >= YIELD_CHECK_EVERY || i % 1024 === 0) {
                walked = 0;
                await maybeYield();
            }
            // The first triangle of each pair runs the edge the same way.
            const p = pinches[i * 4 + modes[i]];
            const q = pinches[i * 4 + modes[i] + 2];
            const from = sheetAt(p);
            if (from !== sheetAt(q)) continue;
            const to = sheetAt(nextCorner(p));
            if (to !== sheetAt(nextCorner(q))) continue;
            if (claimed.has(from) || claimed.has(to)) continue;
            claimed.add(from);
            claimed.add(to);
            flipped.push(i);
        }
        sheets.fill(-1);
        if (flipped.length === 0) break;
        if (round > 64) throw new Error('Unable to separate a pinched Flat Paint solid');
        for (let i = 0; i < flipped.length; i++) {
            modes[flipped[i]] ^= 1;
            pair(flipped[i]);
            if (i % YIELD_CHECK_EVERY === 0) await maybeYield();
        }
        // Rounds rarely run long; approach the split pass without reaching it.
        onProgress?.(0.75 - 0.15 / (round + 2));
        await maybeYield();
    }
    onProgress?.(0.75);

    // Number the copies in corner order, then fill their positions.
    const copySources = growableInt32();
    await inChunks(corners, 0.75, 0.95, (from, to) => {
        for (let h = from; h < to; h++) {
            if (sheets[h] !== -1) continue;
            labelRing(h, copySources.length);
            copySources.push(indices[h]);
        }
    });
    const splitPositions = new Float32Array(copySources.length * 3);
    await inChunks(copySources.length, 0.95, 1, (from, to) => {
        for (let copy = from; copy < to; copy++) {
            const source = copySources.data[copy] * 3;
            splitPositions[copy * 3] = positions[source];
            splitPositions[copy * 3 + 1] = positions[source + 1];
            splitPositions[copy * 3 + 2] = positions[source + 2];
        }
    });
    return { positions: splitPositions, indices: new Uint32Array(sheets.buffer) };
}
