/**
 * Lower envelope of squared distances to sites on a line. Each site q adds
 * values[q] to its squared distance. Infinity means there is no site.
 * On ties the earlier site wins. The caller reuses both scratch arrays.
 */
export function buildDistanceEnvelope(
    values: Float64Array,
    locations: Int32Array,
    intersections: Float64Array,
    length: number
): boolean {
    let last = -1;
    for (let q = 0; q < length; q++) {
        if (values[q] === Infinity) continue;
        let start = -Infinity;
        while (last >= 0) {
            const p = locations[last];
            start = (values[q] + q * q - (values[p] + p * p)) / (2 * (q - p));
            if (start > intersections[last]) break;
            last--;
        }
        last++;
        locations[last] = q;
        intersections[last] = start;
    }
    intersections[last + 1] = Infinity;
    return last >= 0;
}

/**
 * Squared Euclidean distance from every cell to the nearest source cell, capped at `cap`
 * (Felzenszwalb & Huttenlocher, linear in the cell count). Cells beyond the grid are never
 * sources. The cap keeps the grid in 16 bits: the Border and Round edges tools stay well below 255².
 */
export function squaredDistance(
    sources: Uint8Array,
    width: number,
    height: number,
    cap: number,
    onProgress?: (fraction: number) => void,
    into?: Uint16Array
): Uint16Array {
    if (cap > 0xffff) throw new Error('distance cap too large');
    const n = width * height;
    // Column pass, row by row: vertical distance to the nearest source, capped at `far` (whose
    // square reaches the cap).
    const far = Math.ceil(Math.sqrt(cap));
    const grid = into ?? new Uint16Array(n);
    for (let x = 0; x < width; x++) grid[x] = sources[x] ? 0 : far;
    for (let i = width; i < n; i++) {
        const above = grid[i - width] + 1;
        grid[i] = sources[i] ? 0 : above < far ? above : far;
    }
    for (let i = n - width - 1; i >= 0; i--) {
        const below = grid[i + width] + 1;
        if (below < grid[i]) grid[i] = below;
    }
    onProgress?.(0.3);
    const f = new Int32Array(width);
    const v = new Int32Array(width);
    const z = new Float64Array(width + 1);
    // Row pass: the lower envelope of the squared column distances (one 1D transform), run only
    // over spans within `far` of a column distance below it, since nothing else drops below the
    // cap.
    let row = 0;
    const transform = (a: number, b: number) => {
        let j = 0;
        v[0] = a;
        z[0] = -Infinity;
        z[1] = Infinity;
        for (let q = a + 1; q < b; q++) {
            // Inside a run of sources only the run's ends shape the envelope.
            if (f[q] === 0 && f[q - 1] === 0 && q + 1 < b && f[q + 1] === 0) continue;
            const fq = f[q] + q * q;
            let s = (fq - (f[v[j]] + v[j] * v[j])) / (2 * q - 2 * v[j]);
            while (s <= z[j]) {
                j--;
                s = (fq - (f[v[j]] + v[j] * v[j])) / (2 * q - 2 * v[j]);
            }
            j++;
            v[j] = q;
            z[j] = s;
            z[j + 1] = Infinity;
        }
        j = 0;
        for (let q = a; q < b; q++) {
            while (z[j + 1] < q) j++;
            if (f[q] === 0) {
                grid[row + q] = 0;
                continue;
            }
            const dq = q - v[j];
            const value = dq * dq + f[v[j]];
            grid[row + q] = value < cap ? value : cap;
        }
    };
    for (let y = 0; y < height; y++) {
        if (onProgress && (y & 63) === 0) onProgress(0.3 + (0.7 * y) / height);
        row = y * width;
        let start = -1;
        let end = -1;
        for (let x = 0; x < width; x++) {
            const c = grid[row + x];
            if (c >= far) {
                f[x] = cap;
                grid[row + x] = cap;
                continue;
            }
            const square = c * c;
            f[x] = square < cap ? square : cap;
            const a = x > far ? x - far : 0;
            if (a > end) {
                if (end > start) transform(start, end);
                start = a;
            }
            end = x + far + 1 < width ? x + far + 1 : width;
        }
        if (end > start) transform(start, end);
    }
    onProgress?.(1);
    return grid;
}
