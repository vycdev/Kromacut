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
    loopStarts: number[]
): Int32Array | null {
    const count = xs.length;
    const next = new Int32Array(count);
    const prev = new Int32Array(count);
    for (let loop = 0; loop < loopStarts.length; loop++) {
        const start = loopStarts[loop];
        const end = loop + 1 < loopStarts.length ? loopStarts[loop + 1] : count;
        if (end - start < 3) return null;
        for (let index = start; index < end; index++) {
            next[index] = index + 1 < end ? index + 1 : start;
            prev[index] = index > start ? index - 1 : end - 1;
        }
    }

    const diagonals = monotoneDiagonals(xs, ys, next, prev);
    if (!diagonals) return null;
    const pieces = tracePieces(xs, ys, next, prev, diagonals);
    if (!pieces) return null;

    // A triangulation of n vertices around h holes has n + 2h - 2 triangles.
    const triangles = new Int32Array(3 * (count - 2 + 2 * (loopStarts.length - 1)));
    let written = 0;
    for (const piece of pieces) {
        written = triangulateMonotone(xs, ys, piece, triangles, written);
        if (written < 0) return null;
    }
    return written === triangles.length ? triangles : null;
}

/** Twice the signed area of a, b, c: positive when c lies left of a -> b. */
function orient(xs: ArrayLike<number>, ys: ArrayLike<number>, a: number, b: number, c: number) {
    return (xs[b] - xs[a]) * (ys[c] - ys[a]) - (ys[b] - ys[a]) * (xs[c] - xs[a]);
}

/** Sweep order: higher first, and on equal heights left first, as if tilted. */
function above(xs: ArrayLike<number>, ys: ArrayLike<number>, a: number, b: number) {
    return ys[a] > ys[b] || (ys[a] === ys[b] && xs[a] < xs[b]);
}

const START = 1;
const END = 2;
const SPLIT = 3;
const MERGE = 4;
const REGULAR = 5;

/** Diagonals that remove every split and merge vertex, as vertex pairs. */
function monotoneDiagonals(
    xs: ArrayLike<number>,
    ys: ArrayLike<number>,
    next: Int32Array,
    prev: Int32Array
): number[] | null {
    const count = xs.length;
    const order = Array.from({ length: count }, (_, index) => index).sort((a, b) =>
        ys[a] !== ys[b] ? ys[b] - ys[a] : xs[a] - xs[b]
    );

    const type = new Uint8Array(count);
    for (let vertex = 0; vertex < count; vertex++) {
        const p = prev[vertex];
        const n = next[vertex];
        const turn = orient(xs, ys, p, vertex, n);
        const pAbove = above(xs, ys, p, vertex);
        const nAbove = above(xs, ys, n, vertex);
        if (pAbove === nAbove && turn === 0) return null; // The two edges overlap.
        if (!pAbove && !nAbove) type[vertex] = turn > 0 ? START : SPLIT;
        else if (pAbove && nAbove) type[vertex] = turn > 0 ? END : MERGE;
        else type[vertex] = REGULAR;
    }

    // Edges running downward, so with the interior to their right, ordered
    // left to right along the sweep line. Edge `e` runs from e to next[e].
    const status: number[] = [];
    const helper = new Int32Array(count);
    // A point right of a downward edge lies left of its direction of travel.
    const rightOf = (vertex: number, edge: number) => orient(xs, ys, edge, next[edge], vertex) > 0;
    const edgesLeftOf = (vertex: number) => {
        let lo = 0;
        let hi = status.length;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (rightOf(vertex, status[mid])) lo = mid + 1;
            else hi = mid;
        }
        return lo;
    };
    const insert = (edge: number) => {
        status.splice(edgesLeftOf(edge), 0, edge);
        helper[edge] = edge;
    };
    const remove = (edge: number) => {
        // The edge's lower end lies on it, so exactly the edges left of it count.
        let position = edgesLeftOf(next[edge]);
        if (status[position] !== edge) position = status.indexOf(edge);
        if (position < 0) return false;
        status.splice(position, 1);
        return true;
    };
    const edgeLeftOf = (vertex: number) => {
        const position = edgesLeftOf(vertex) - 1;
        return position >= 0 ? status[position] : -1;
    };

    const diagonals: number[] = [];
    const connectIfMerge = (vertex: number, edge: number) => {
        if (type[helper[edge]] === MERGE) diagonals.push(vertex, helper[edge]);
    };
    for (const vertex of order) {
        const kind = type[vertex];
        if (kind === START) {
            insert(vertex);
        } else if (kind === END) {
            connectIfMerge(vertex, prev[vertex]);
            if (!remove(prev[vertex])) return null;
        } else if (kind === SPLIT) {
            const left = edgeLeftOf(vertex);
            if (left < 0) return null;
            diagonals.push(vertex, helper[left]);
            helper[left] = vertex;
            insert(vertex);
        } else if (kind === MERGE) {
            connectIfMerge(vertex, prev[vertex]);
            if (!remove(prev[vertex])) return null;
            const left = edgeLeftOf(vertex);
            if (left < 0) return null;
            connectIfMerge(vertex, left);
            helper[left] = vertex;
        } else if (above(xs, ys, prev[vertex], vertex)) {
            // The boundary runs down through the vertex; the interior is to its right.
            connectIfMerge(vertex, prev[vertex]);
            if (!remove(prev[vertex])) return null;
            insert(vertex);
        } else {
            const left = edgeLeftOf(vertex);
            if (left < 0) return null;
            connectIfMerge(vertex, left);
            helper[left] = vertex;
        }
    }
    return diagonals;
}

/**
 * Splits the polygon along the diagonals into pieces, each listed
 * counter-clockwise. A walk turns, at every vertex, onto the next edge
 * clockwise from the one it arrived on, which keeps its piece on the left.
 */
function tracePieces(
    xs: ArrayLike<number>,
    ys: ArrayLike<number>,
    next: Int32Array,
    prev: Int32Array,
    diagonals: number[]
): number[][] | null {
    const count = xs.length;
    // Neighbors of every vertex that has diagonals, sorted counter-clockwise.
    const fans = new Map<number, number[]>();
    const seen = new Set<number>();
    const fanOf = (vertex: number) => {
        let fan = fans.get(vertex);
        if (!fan) {
            fan = [next[vertex], prev[vertex]];
            fans.set(vertex, fan);
        }
        return fan;
    };
    for (let index = 0; index < diagonals.length; index += 2) {
        const a = Math.min(diagonals[index], diagonals[index + 1]);
        const b = Math.max(diagonals[index], diagonals[index + 1]);
        if (a === b || next[a] === b || prev[a] === b) return null;
        if (seen.has(a * count + b)) continue;
        seen.add(a * count + b);
        fanOf(a).push(b);
        fanOf(b).push(a);
    }
    for (const [vertex, fan] of fans) {
        const half = (other: number) => {
            const dy = ys[other] - ys[vertex];
            return dy > 0 || (dy === 0 && xs[other] > xs[vertex]) ? 0 : 1;
        };
        fan.sort((a, b) => half(a) - half(b) || -orient(xs, ys, vertex, a, b));
        for (let index = 0; index < fan.length; index++) {
            const a = fan[index];
            const b = fan[(index + 1) % fan.length];
            if (half(a) === half(b) && orient(xs, ys, vertex, a, b) === 0) return null;
        }
    }

    const boundaryUsed = new Uint8Array(count);
    const diagonalUsed = new Set<number>();
    // Where each neighbor sits in its vertex's fan, for fans too long to search.
    const fanSlots = new Map<number, Map<number, number>>();
    for (const [vertex, fan] of fans) {
        if (fan.length > 8) fanSlots.set(vertex, new Map(fan.map((other, slot) => [other, slot])));
    }
    const turn = (from: number, at: number) => {
        const fan = fans.get(at);
        if (!fan) return next[at];
        const slot = fanSlots.get(at)?.get(from) ?? fan.indexOf(from);
        return fan[(slot - 1 + fan.length) % fan.length];
    };
    // Walks only diagonals, and boundary edges in their own direction.
    const take = (from: number, to: number) => {
        if (next[from] === to) {
            if (boundaryUsed[from]) return false;
            boundaryUsed[from] = 1;
            return true;
        }
        const key = from * count + to;
        if (prev[from] === to || diagonalUsed.has(key)) return false;
        diagonalUsed.add(key);
        return true;
    };
    const walk = (from: number, to: number) => {
        if (!take(from, to)) return null;
        const piece = [from];
        let a = from;
        let b = to;
        for (let guard = 0; guard < count; guard++) {
            if (b === from) return turn(a, b) === to ? piece : null;
            piece.push(b);
            const c = turn(a, b);
            if (!take(b, c)) return null;
            a = b;
            b = c;
        }
        return null;
    };

    const pieces: number[][] = [];
    for (let vertex = 0; vertex < count; vertex++) {
        if (boundaryUsed[vertex]) continue;
        const piece = walk(vertex, next[vertex]);
        if (!piece) return null;
        pieces.push(piece);
    }
    for (const key of seen) {
        const a = Math.floor(key / count);
        const b = key - a * count;
        for (const [from, to] of [
            [a, b],
            [b, a],
        ]) {
            if (diagonalUsed.has(from * count + to)) continue;
            const piece = walk(from, to);
            if (!piece) return null;
            pieces.push(piece);
        }
    }
    return pieces;
}

/**
 * Triangulates one counter-clockwise piece that is monotone in sweep order,
 * writing triangles into `out` from `written`. Returns the new write
 * position, or -1 if the piece is not monotone or needs a zero-area triangle.
 */
function triangulateMonotone(
    xs: ArrayLike<number>,
    ys: ArrayLike<number>,
    piece: number[],
    out: Int32Array,
    written: number
): number {
    const size = piece.length;
    if (size < 3) return -1;
    const emit = (a: number, b: number, c: number) => {
        const area = orient(xs, ys, a, b, c);
        if (area === 0 || written + 3 > out.length) return false;
        out[written++] = a;
        out[written++] = area > 0 ? b : c;
        out[written++] = area > 0 ? c : b;
        return true;
    };

    let top = 0;
    let bottom = 0;
    for (let index = 1; index < size; index++) {
        if (above(xs, ys, piece[index], piece[top])) top = index;
        if (above(xs, ys, piece[bottom], piece[index])) bottom = index;
    }
    // Counter-clockwise from the top runs down the left chain, clockwise down the right.
    const leftCount = ((bottom - top + size) % size) - 1;
    const rightCount = ((top - bottom + size) % size) - 1;
    const sorted: number[] = [piece[top]];
    const onLeft: boolean[] = [false];
    for (let left = 0, right = 0; left < leftCount || right < rightCount; ) {
        const leftVertex = piece[(top + 1 + left) % size];
        const rightVertex = piece[(top - 1 - right + 2 * size) % size];
        if (right >= rightCount || (left < leftCount && above(xs, ys, leftVertex, rightVertex))) {
            sorted.push(leftVertex);
            onLeft.push(true);
            left++;
        } else {
            sorted.push(rightVertex);
            onLeft.push(false);
            right++;
        }
    }
    sorted.push(piece[bottom]);
    onLeft.push(false);
    // Merging two descending chains descends throughout only if the piece is monotone.
    for (let index = 1; index < size; index++) {
        if (!above(xs, ys, sorted[index - 1], sorted[index])) return -1;
    }

    const stack: number[] = [0, 1];
    for (let index = 2; index < size - 1; index++) {
        const vertex = sorted[index];
        if (onLeft[index] !== onLeft[stack[stack.length - 1]]) {
            for (let k = 0; k + 1 < stack.length; k++) {
                if (!emit(vertex, sorted[stack[k]], sorted[stack[k + 1]])) return -1;
            }
            stack.length = 0;
            stack.push(index - 1, index);
        } else {
            let last = stack.pop()!;
            while (stack.length > 0) {
                const candidate = stack[stack.length - 1];
                const turn = orient(xs, ys, sorted[candidate], sorted[last], vertex);
                // The diagonal is inside only where the chain turns toward the interior.
                if (onLeft[index] ? turn <= 0 : turn >= 0) break;
                if (!emit(vertex, sorted[last], sorted[candidate])) return -1;
                last = stack.pop()!;
            }
            stack.push(last, index);
        }
    }
    const lowest = sorted[size - 1];
    for (let k = 0; k + 1 < stack.length; k++) {
        if (!emit(lowest, sorted[stack[k]], sorted[stack[k + 1]])) return -1;
    }
    return written;
}
