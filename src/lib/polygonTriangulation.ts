/**
 * Triangulates a polygon with holes using only its own vertices: a sweep
 * line splits it into y-monotone pieces with diagonals (de Berg et al.,
 * Computational Geometry, ch. 3), and each piece is then triangulated in
 * linear time. Sorting dominates on outlines; the sweep
 * status is a plain array, so each event also moves up to the number of
 * edges crossing the sweep line.
 *
 * Coordinates must be integers in [0, 2^26), so products of two coordinate
 * differences stay exact in a double and every predicate is exact (callers
 * check this). Loops run with the interior on their left: the outer
 * loop counter-clockwise, holes clockwise, in the usual x-right, y-up sense.
 * Vertices may be collinear, but loops must not touch or cross.
 *
 * Returns counter-clockwise triangles as vertex index triples, or null for
 * input it cannot handle. Callers still verify the result.
 */
export function triangulatePolygon(
    xs: ArrayLike<number>,
    ys: ArrayLike<number>,
    loopStarts: ArrayLike<number>
): Int32Array | null {
    const triangulator = new PolygonTriangulator();
    const written = triangulator.triangulate(
        Float64Array.from(xs),
        Float64Array.from(ys),
        xs.length,
        loopStarts,
        loopStarts.length
    );
    return written < 0 ? null : triangulator.triangles.slice(0, written);
}

/** Twice the signed area of a, b, c: positive when c lies left of a -> b. */
function orient(xs: Float64Array, ys: Float64Array, a: number, b: number, c: number) {
    return (xs[b] - xs[a]) * (ys[c] - ys[a]) - (ys[b] - ys[a]) * (xs[c] - xs[a]);
}

/** Sweep order: higher first, and on equal heights left first, as if tilted. */
function above(xs: Float64Array, ys: Float64Array, a: number, b: number) {
    return ys[a] > ys[b] || (ys[a] === ys[b] && xs[a] < xs[b]);
}

const START = 1;
const END = 2;
const SPLIT = 3;
const MERGE = 4;
const REGULAR = 5;

// What a fan holds besides half diagonals: the vertex's own neighbors on the outline.
const NEXT = -1;
const PREV = -2;

/** Large arrays get only the room they need; small ones twice that, so they rarely grow. */
export function roomFor(count: number) {
    return count > 1 << 14 ? count : 2 * count;
}

/** {@link triangulatePolygon} for many polygons, keeping its working arrays between them. */
export class PolygonTriangulator {
    /** The triangles of the last polygon, as vertex index triples; the rest is unused. */
    triangles = new Int32Array(0);

    private xs: Float64Array = new Float64Array(0);
    private ys: Float64Array = new Float64Array(0);
    private count = 0;
    /** The vertices before and after each one on its loop. */
    private next = new Int32Array(0);
    private prev = new Int32Array(0);
    private order = new Int32Array(0);
    private spare = new Int32Array(0);
    private type = new Uint8Array(0);
    private helper = new Int32Array(0);
    /** The edges crossing the sweep line. Edge `e` runs from e to next[e]. */
    private status = new Int32Array(0);
    private statusLength = 0;

    /** Vertex pairs. Diagonal d has the halves 2d, from its first vertex, and 2d + 1, back. */
    private diagonals = new Int32Array(0);
    private diagonalCount = 0;
    /** Where a vertex's fan starts, or -1, and how many neighbors it has. */
    private fanStart = new Int32Array(0);
    private fanLength = new Int32Array(0);
    private fans = new Int32Array(0);
    /** Where each half diagonal, and each vertex's edge to the one before it, sits in its fan. */
    private halfSlot = new Int32Array(0);
    private prevSlot = new Int32Array(0);
    private outlineUsed = new Uint8Array(0);
    private halfUsed = new Uint8Array(0);

    private piece = new Int32Array(0);
    private pieceLength = 0;
    private sorted = new Int32Array(0);
    private onLeft = new Uint8Array(0);
    private stack = new Int32Array(0);

    /** Returns how many values of `triangles` it wrote, or -1 for input it cannot handle. */
    triangulate(
        xs: Float64Array,
        ys: Float64Array,
        count: number,
        loopStarts: ArrayLike<number>,
        loopCount: number
    ): number {
        this.xs = xs;
        this.ys = ys;
        this.count = count;
        // A triangulation of n vertices around h holes has n + 2h - 2 triangles.
        const expected = 3 * (count - 2 + 2 * (loopCount - 1));
        this.reserve(count, Math.max(0, expected));
        const { next, prev } = this;
        for (let loop = 0; loop < loopCount; loop++) {
            const start = loopStarts[loop];
            const end = loop + 1 < loopCount ? loopStarts[loop + 1] : count;
            if (end - start < 3) return -1;
            for (let index = start; index < end; index++) {
                next[index] = index + 1;
                prev[index] = index - 1;
            }
            next[end - 1] = start;
            prev[start] = end - 1;
        }

        if (!this.findDiagonals() || !this.sortFans()) return -1;
        const { outlineUsed, halfUsed, diagonalCount } = this;
        let written = 0;
        for (let vertex = 0; vertex < count; vertex++) {
            if (outlineUsed[vertex]) continue;
            if (!this.walkPiece(vertex, NEXT)) return -1;
            written = this.triangulatePiece(written, expected);
            if (written < 0) return -1;
        }
        for (let half = 0; half < 2 * diagonalCount; half++) {
            if (halfUsed[half]) continue;
            if (!this.walkPiece(this.diagonals[half], half)) return -1;
            written = this.triangulatePiece(written, expected);
            if (written < 0) return -1;
        }
        return written === expected ? written : -1;
    }

    private reserve(count: number, triangleValues: number) {
        if (this.triangles.length < triangleValues) {
            this.triangles = new Int32Array(roomFor(triangleValues));
        }
        if (this.next.length >= count) return;
        const room = roomFor(count);
        this.next = new Int32Array(room);
        this.prev = new Int32Array(room);
        this.order = new Int32Array(room);
        this.spare = new Int32Array(room);
        this.type = new Uint8Array(room);
        this.helper = new Int32Array(room);
        this.status = new Int32Array(room);
        this.fanStart = new Int32Array(room);
        this.fanLength = new Int32Array(room);
        this.prevSlot = new Int32Array(room);
        this.outlineUsed = new Uint8Array(room);
        this.piece = new Int32Array(room);
        this.sorted = new Int32Array(room);
        this.onLeft = new Uint8Array(room);
        this.stack = new Int32Array(room);
    }

    /** Makes room for a number of half diagonals. */
    private reserveDiagonals(halves: number) {
        if (this.diagonals.length >= halves) return;
        const room = roomFor(halves);
        this.diagonals = new Int32Array(room);
        this.halfUsed = new Uint8Array(room);
        this.halfSlot = new Int32Array(room);
        this.fans = new Int32Array(3 * room);
    }

    /** Puts the vertices in sweep order; those at one place stay in index order. */
    private sortVertices(): Int32Array {
        const { xs, ys, count } = this;
        let from = this.order;
        let to = this.spare;
        const RUN = 12;
        for (let start = 0; start < count; start += RUN) {
            const end = Math.min(count, start + RUN);
            for (let index = start; index < end; index++) {
                let at = index;
                for (; at > start && above(xs, ys, index, from[at - 1]); at--) {
                    from[at] = from[at - 1];
                }
                from[at] = index;
            }
        }
        for (let run = RUN; run < count; run *= 2) {
            for (let start = 0; start < count; start += 2 * run) {
                const middle = Math.min(count, start + run);
                const end = Math.min(count, middle + run);
                let left = start;
                let right = middle;
                for (let at = start; at < end; at++) {
                    if (left < middle && (right >= end || !above(xs, ys, from[right], from[left])))
                        to[at] = from[left++];
                    else to[at] = from[right++];
                }
            }
            [from, to] = [to, from];
        }
        return from;
    }

    /** How many edges crossing the sweep line lie left of a vertex. */
    private edgesLeftOf(vertex: number) {
        const { xs, ys, next, status } = this;
        let lo = 0;
        let hi = this.statusLength;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            const edge = status[mid];
            // A point right of a downward edge lies left of its direction of travel.
            if (orient(xs, ys, edge, next[edge], vertex) > 0) lo = mid + 1;
            else hi = mid;
        }
        return lo;
    }

    private insertEdge(edge: number) {
        const { status } = this;
        const position = this.edgesLeftOf(edge);
        const end = this.statusLength++;
        // Moving a few by hand is faster than a call.
        if (end - position > 32) status.copyWithin(position + 1, position, end);
        else for (let at = end; at > position; at--) status[at] = status[at - 1];
        status[position] = edge;
        this.helper[edge] = edge;
    }

    private removeEdge(edge: number) {
        const { status } = this;
        // The edge's lower end lies on it, so exactly the edges left of it count.
        let position = this.edgesLeftOf(this.next[edge]);
        if (position >= this.statusLength || status[position] !== edge) {
            position = status.subarray(0, this.statusLength).indexOf(edge);
        }
        if (position < 0) return false;
        const end = this.statusLength--;
        if (end - position > 32) status.copyWithin(position, position + 1, end);
        else for (let at = position + 1; at < end; at++) status[at - 1] = status[at];
        return true;
    }

    private addDiagonal(vertex: number, other: number) {
        const { diagonals } = this;
        const a = Math.min(vertex, other);
        const b = Math.max(vertex, other);
        const last = 2 * this.diagonalCount;
        // Only the last one can repeat, as each vertex adds diagonals to vertices before it.
        if (last > 0 && diagonals[last - 2] === a && diagonals[last - 1] === b) return;
        diagonals[last] = a;
        diagonals[last + 1] = b;
        this.diagonalCount++;
    }

    private connectIfMerge(vertex: number, edge: number) {
        const helper = this.helper[edge];
        if (this.type[helper] === MERGE) this.addDiagonal(vertex, helper);
    }

    /** Finds diagonals that remove every split and merge vertex. */
    private findDiagonals(): boolean {
        const { xs, ys, next, prev, type, helper, status, count } = this;
        this.diagonalCount = 0;
        this.statusLength = 0;
        let turns = 0;
        for (let vertex = 0; vertex < count; vertex++) {
            const p = prev[vertex];
            const n = next[vertex];
            const pAbove = above(xs, ys, p, vertex);
            const nAbove = above(xs, ys, n, vertex);
            if (pAbove !== nAbove) {
                type[vertex] = REGULAR;
                continue;
            }
            const turn = orient(xs, ys, p, vertex, n);
            if (turn === 0) return false; // The two edges overlap.
            if (turn < 0) turns++;
            if (pAbove) type[vertex] = turn > 0 ? END : MERGE;
            else type[vertex] = turn > 0 ? START : SPLIT;
        }
        // Without split and merge vertices it is monotone already.
        if (turns === 0) return true;
        // Each of them gets one diagonal: a merge vertex is a helper only until it is connected.
        this.reserveDiagonals(2 * turns);

        const order = this.sortVertices();
        for (let index = 0; index < count; index++) {
            const vertex = order[index];
            const kind = type[vertex];
            if (kind === START) {
                this.insertEdge(vertex);
                continue;
            }
            const comesDown = kind === REGULAR && above(xs, ys, prev[vertex], vertex);
            if (kind === END || kind === MERGE || comesDown) {
                this.connectIfMerge(vertex, prev[vertex]);
                if (!this.removeEdge(prev[vertex])) return false;
                if (kind === END) continue;
                if (comesDown) {
                    // The boundary runs down through the vertex; the interior is to its right.
                    this.insertEdge(vertex);
                    continue;
                }
            }
            const position = this.edgesLeftOf(vertex) - 1;
            if (position < 0) return false;
            const left = status[position];
            if (kind === SPLIT) this.addDiagonal(vertex, helper[left]);
            else this.connectIfMerge(vertex, left);
            helper[left] = vertex;
            if (kind === SPLIT) this.insertEdge(vertex);
        }
        return true;
    }

    /** The vertex at the other end of a vertex's fan entry. */
    private fanEnd(vertex: number, entry: number) {
        if (entry >= 0) return this.diagonals[entry ^ 1];
        return entry === NEXT ? this.next[vertex] : this.prev[vertex];
    }

    /** Sort order of two neighbors of a vertex, counter-clockwise from its right. */
    private compareInFan(vertex: number, entryA: number, entryB: number) {
        const { xs, ys } = this;
        const a = this.fanEnd(vertex, entryA);
        const b = this.fanEnd(vertex, entryB);
        const ax = xs[a] - xs[vertex];
        const ay = ys[a] - ys[vertex];
        const bx = xs[b] - xs[vertex];
        const by = ys[b] - ys[vertex];
        const lowerA = ay > 0 || (ay === 0 && ax > 0) ? 0 : 1;
        const lowerB = by > 0 || (by === 0 && bx > 0) ? 0 : 1;
        return lowerA - lowerB || ay * bx - ax * by;
    }

    /** Sorts the neighbors of every vertex that has diagonals counter-clockwise. */
    private sortFans(): boolean {
        const { xs, ys, next, prev, count, diagonals, diagonalCount } = this;
        const { fanStart, fanLength, fans, halfSlot, prevSlot } = this;
        const halves = 2 * diagonalCount;
        this.outlineUsed.fill(0, 0, count);
        this.halfUsed.fill(0, 0, halves);
        fanStart.fill(-1, 0, count);
        for (let half = 0; half < halves; half++) {
            const vertex = diagonals[half];
            const other = diagonals[half ^ 1];
            if (vertex === other || next[vertex] === other || prev[vertex] === other) return false;
            // A diagonal without length has no direction, nor a triangle with area.
            if (xs[vertex] === xs[other] && ys[vertex] === ys[other]) return false;
            if (fanStart[vertex] < 0) {
                fanStart[vertex] = 0;
                fanLength[vertex] = 2;
            }
            fanLength[vertex]++;
        }
        let used = 0;
        for (let half = 0; half < halves; half++) {
            const vertex = diagonals[half];
            if (fanStart[vertex] === 0) {
                // Places are 1 too high until every fan has one.
                fanStart[vertex] = used + 1;
                fans[used] = NEXT;
                fans[used + 1] = PREV;
                used += fanLength[vertex];
                fanLength[vertex] = 2;
            }
            fans[fanStart[vertex] - 1 + fanLength[vertex]++] = half;
        }
        for (let start = 0; start < used; ) {
            // Every fan has a diagonal, right after the vertex's own neighbors.
            const vertex = diagonals[fans[start + 2]];
            const end = start + fanLength[vertex];
            fanStart[vertex] = start;
            if (end - start > 16) {
                fans.subarray(start, end).sort((a, b) => this.compareInFan(vertex, a, b));
            } else {
                for (let index = start + 1; index < end; index++) {
                    const entry = fans[index];
                    let at = index;
                    for (; at > start && this.compareInFan(vertex, entry, fans[at - 1]) < 0; at--) {
                        fans[at] = fans[at - 1];
                    }
                    fans[at] = entry;
                }
            }
            for (let index = start; index < end; index++) {
                const entry = fans[index];
                const after = fans[index + 1 < end ? index + 1 : start];
                if (this.compareInFan(vertex, entry, after) === 0) return false;
                if (entry >= 0) halfSlot[entry] = index - start;
                else if (entry === PREV) prevSlot[vertex] = index - start;
            }
            start = end;
        }
        return true;
    }

    /**
     * Walks round one piece counter-clockwise into `piece`, from a vertex along its outline
     * (`NEXT`) or a half diagonal. It turns, at every vertex, onto the next edge clockwise from the
     * one it arrived on, which keeps the piece on the left.
     */
    private walkPiece(first: number, firstEdge: number): boolean {
        const { next, piece, count, diagonals, outlineUsed, halfUsed } = this;
        const { fanStart, fanLength, fans, halfSlot, prevSlot } = this;
        let vertex = first;
        let edge = firstEdge;
        for (let length = 0; length < count; ) {
            piece[length++] = vertex;
            // Each half diagonal, and each outline edge in its own direction, is on one piece.
            if (edge === NEXT) {
                if (outlineUsed[vertex]) return false;
                outlineUsed[vertex] = 1;
                vertex = next[vertex];
            } else {
                if (edge === PREV || halfUsed[edge]) return false;
                halfUsed[edge] = 1;
                vertex = diagonals[edge ^ 1];
            }
            const start = fanStart[vertex];
            if (start < 0) edge = NEXT;
            else {
                const slot = edge === NEXT ? prevSlot[vertex] : halfSlot[edge ^ 1];
                edge = fans[start + (slot > 0 ? slot : fanLength[vertex]) - 1];
            }
            if (vertex === first) {
                this.pieceLength = length;
                return edge === firstEdge;
            }
        }
        return false;
    }

    /**
     * Triangulates the piece, which must be monotone in sweep order, writing into `triangles` from
     * `written`. Returns the new write position, or -1 if the piece is not monotone, needs a
     * zero-area triangle or does not fit before `limit`.
     */
    private triangulatePiece(written: number, limit: number): number {
        const { xs, ys, piece, sorted, onLeft, stack, triangles: out } = this;
        const size = this.pieceLength;
        // Whatever happens below, it takes this many triangles.
        if (size < 3 || written + 3 * (size - 2) > limit) return -1;

        let top = 0;
        let bottom = 0;
        for (let index = 1; index < size; index++) {
            if (above(xs, ys, piece[index], piece[top])) top = index;
            if (above(xs, ys, piece[bottom], piece[index])) bottom = index;
        }
        // Counter-clockwise from the top runs down the left chain, clockwise down the right.
        sorted[0] = piece[top];
        onLeft[0] = 0;
        let left = top + 1 < size ? top + 1 : 0;
        let right = top > 0 ? top - 1 : size - 1;
        for (let index = 1; index < size - 1; index++) {
            if (right === bottom || (left !== bottom && above(xs, ys, piece[left], piece[right]))) {
                sorted[index] = piece[left];
                onLeft[index] = 1;
                left = left + 1 < size ? left + 1 : 0;
            } else {
                sorted[index] = piece[right];
                onLeft[index] = 0;
                right = right > 0 ? right - 1 : size - 1;
            }
        }
        sorted[size - 1] = piece[bottom];
        // Merging two descending chains descends throughout only if the piece is monotone.
        for (let index = 1; index < size; index++) {
            if (!above(xs, ys, sorted[index - 1], sorted[index])) return -1;
        }

        stack[0] = 0;
        stack[1] = 1;
        let depth = 2;
        for (let index = 2; index < size; index++) {
            const vertex = sorted[index];
            // The lowest vertex sees all that is left.
            if (index === size - 1 || onLeft[index] !== onLeft[stack[depth - 1]]) {
                for (let k = 0; k + 1 < depth; k++) {
                    const b = sorted[stack[k]];
                    const c = sorted[stack[k + 1]];
                    const area = orient(xs, ys, vertex, b, c);
                    if (area === 0) return -1;
                    out[written] = vertex;
                    out[written + 1] = area > 0 ? b : c;
                    out[written + 2] = area > 0 ? c : b;
                    written += 3;
                }
                stack[0] = index - 1;
                stack[1] = index;
                depth = 2;
                continue;
            }
            let last = stack[--depth];
            while (depth > 0) {
                const candidate = stack[depth - 1];
                const b = sorted[last];
                const c = sorted[candidate];
                const area = orient(xs, ys, vertex, b, c);
                // The diagonal is inside only where the chain turns toward the interior.
                if (onLeft[index] ? area >= 0 : area <= 0) break;
                out[written] = vertex;
                out[written + 1] = area > 0 ? b : c;
                out[written + 2] = area > 0 ? c : b;
                written += 3;
                last = candidate;
                depth--;
            }
            stack[depth++] = last;
            stack[depth++] = index;
        }
        return written;
    }
}
