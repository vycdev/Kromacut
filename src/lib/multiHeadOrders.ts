/**
 * The filament orders the multi-head search visits for one window.
 *
 * An order is a base-K number: digit r is the filament of window run r, run 0 being the least
 * significant digit. The visiting order matters, because the first order wins a tie.
 */

/** Encode a slot entry as its base-K combination index (slot 0 = least significant digit). */
function entryToComboIndex(entry: number[], K: number): number {
    let idx = 0;
    let pow = 1;
    for (let j = 0; j < entry.length; j++) {
        idx += entry[j] * pow;
        pow *= K;
    }
    return idx;
}

/**
 * Assignments that differ from `current` only inside one block of `block`
 * neighbouring slots, each counted once: a block at position p (below the
 * last position) must change slot p, so it never repeats a later block.
 */
function blockNeighborhoodSize(K: number, N: number, block: number): number {
    return (N - block) * (K - 1) * K ** (block - 1) + K ** block - 1;
}

/**
 * Combination indices to evaluate for a K^N window: every index in [0, K^N)
 * when K^N ≤ budget. Otherwise the current entry, then every assignment that
 * changes only the longest block of neighbouring slots fitting in half the
 * budget, then evenly-spaced indices (both endpoints included) for the rest.
 * The evaluation count stays within budget + 1. Deterministic.
 */
export function* windowComboIndices(
    K: number,
    N: number,
    budget: number,
    currentEntry?: number[]
): Generator<number> {
    const total = K ** N;
    const alwaysInclude = currentEntry ? entryToComboIndex(currentEntry, K) : 0;
    yield alwaysInclude;
    if (total <= budget) {
        for (let i = 0; i < total; i++) {
            if (i !== alwaysInclude) yield i;
        }
        return;
    }
    let neighbors = 0;
    if (currentEntry) {
        let block = 0;
        while (block + 1 < N && blockNeighborhoodSize(K, N, block + 1) <= Math.floor(budget / 2))
            block++;
        if (block > 0) {
            neighbors = blockNeighborhoodSize(K, N, block);
            const powers = Array.from({ length: N }, (_, j) => K ** j);
            for (let p = 0; p <= N - block; p++) {
                let base = alwaysInclude;
                for (let t = 0; t < block; t++) base -= currentEntry[p + t] * powers[p + t];
                for (let v = 0; v < K ** block; v++) {
                    let idx = base;
                    let rest = v;
                    for (let t = 0; t < block; t++) {
                        idx += (rest % K) * powers[p + t];
                        rest = Math.floor(rest / K);
                    }
                    if (idx === alwaysInclude) continue;
                    // Below the last block position, only blocks that change their first slot.
                    if (p < N - block && v % K === currentEntry[p]) continue;
                    yield idx;
                }
            }
        }
    }
    const samples = budget - neighbors;
    const span = total - 1;
    const denom = Math.max(1, samples - 1);
    for (let i = 0; i < samples; i++) yield Math.round((i * span) / denom);
}

/**
 * The visited orders as a tree with one window run per level, in depth-first order. Orders that
 * start with the same filaments share the nodes of that start.
 */
export interface OrderTree {
    size: number;
    /** Run index of each node, 0 for the lowest run of the window. */
    run: Uint8Array;
    /** Filament the node gives that run. */
    filament: Uint8Array;
    /** Position in `windowComboIndices` of the first visited order that passes through the node. */
    rank: Int32Array;
    /** The order at a position of `windowComboIndices`. */
    entryAt(rank: number): number[];
}

/**
 * Build the tree of `windowComboIndices(K, N, budget, currentEntry)`, cut after the lowest
 * `depth` runs. Linear in the nodes for an exhaustive window; a sampled one sorts its orders.
 */
export function buildOrderTree(
    K: number,
    N: number,
    budget: number,
    currentEntry: number[] | undefined,
    depth: number
): OrderTree {
    const total = K ** N;
    const current = currentEntry ? entryToComboIndex(currentEntry, K) : 0;
    const exhaustive = total <= budget;
    let visited: Float64Array | undefined;
    if (!exhaustive) {
        visited = new Float64Array(Math.floor(budget) + 1);
        let count = 0;
        for (const combo of windowComboIndices(K, N, budget, currentEntry))
            visited[count++] = combo;
        visited = visited.subarray(0, count);
    }
    const comboAt = (rank: number) =>
        visited ? visited[rank] : rank === 0 ? current : rank <= current ? rank - 1 : rank;
    const entryAt = (rank: number) => {
        const entry: number[] = new Array(N);
        let rest = comboAt(rank);
        for (let r = 0; r < N; r++) {
            entry[r] = rest % K;
            rest = Math.floor(rest / K);
        }
        return entry;
    };

    let capacity = 0;
    for (let r = 1; r <= depth; r++) capacity += Math.min(K ** r, visited?.length ?? Infinity);
    const run = new Uint8Array(capacity);
    const filament = new Uint8Array(capacity);
    const rank = new Int32Array(capacity);
    let size = 0;

    if (!visited) {
        const currentDigits = currentEntry ?? new Array<number>(N).fill(0);
        const visit = (r: number, below: number, power: number, onCurrent: boolean) => {
            for (let f = 0; f < K; f++) {
                // The lowest index through this node leaves the runs above it at filament 0.
                const first = below + f * power;
                const matches = onCurrent && f === currentDigits[r];
                run[size] = r;
                filament[size] = f;
                rank[size++] = matches ? 0 : first < current ? first + 1 : first;
                if (r + 1 < depth) visit(r + 1, first, power * K, matches);
            }
        };
        if (depth > 0) visit(0, 0, 1, true);
        return { size, run, filament, rank, entryAt };
    }

    // Sort by the lowest run first, which is the order of the tree. Each key also holds the
    // position, so K^depth * positions must stay exact: 8 heads need 2^24 * 2^20.
    const positions = visited.length;
    const powers = Array.from({ length: depth }, (_, r) => K ** (depth - 1 - r));
    const keys = new Float64Array(positions);
    for (let position = 0; position < positions; position++) {
        let rest = visited[position];
        let key = 0;
        for (let r = 0; r < depth; r++) {
            key += (rest % K) * powers[r];
            rest = Math.floor(rest / K);
        }
        keys[position] = key * positions + position;
    }
    keys.sort();
    const open = new Int32Array(depth);
    let previous = -1;
    for (const packed of keys) {
        const key = Math.floor(packed / positions);
        if (key === previous) continue;
        const position = packed - key * positions;
        let shared = previous >= 0;
        for (let r = 0; r < depth; r++) {
            const start = Math.floor(key / powers[r]);
            shared &&= start === Math.floor(previous / powers[r]);
            if (shared) {
                rank[open[r]] = Math.min(rank[open[r]], position);
                continue;
            }
            open[r] = size;
            run[size] = r;
            filament[size] = start % K;
            rank[size++] = position;
        }
        previous = key;
    }
    return { size, run, filament, rank, entryAt };
}
