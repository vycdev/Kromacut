/**
 * Dedithering: replace pixels that too few neighbors share with their most frequent
 * different neighbor color. A pre-quantization cleanup pass, kept apart from the quantizers.
 *
 * Pixels are compared as packed RGBA words, so exact RGB and alpha must match. Ties between
 * equally frequent neighbor colors are broken by a hash of the pixel position and pass, so the
 * same input and settings always give the same output, in any processing order.
 */

export interface DeditherSettings {
    /** Matching neighbors needed to keep a pixel (1–9). */
    weight: number;
    /** Number of full passes; each reads the previous pass's result. */
    passes: number;
}

/** Fixed seed for the tie-break hash. Changing it changes dedithered output. */
export const DEDITHER_TIE_SEED = 0x4b524d43;

/** Pixels per worker chunk; progress is reported between chunks. */
const CHUNK_PIXELS = 262_144;

/** A 32-bit hash of a pixel position and pass, mixed with the lowbias32 finalizer. */
export function deditherTieHash(x: number, y: number, pass: number): number {
    let h =
        Math.imul(x, 0x9e3779b1) ^
        Math.imul(y, 0x85ebca77) ^
        Math.imul(pass, 0xc2b2ae3d) ^
        DEDITHER_TIE_SEED;
    h ^= h >>> 16;
    h = Math.imul(h, 0x7feb352d);
    h ^= h >>> 15;
    h = Math.imul(h, 0x846ca68b);
    h ^= h >>> 16;
    return h >>> 0;
}

/**
 * Which of `tieCount` equally frequent candidates (in neighbor scan order) wins. The product is
 * exact in a double (hash < 2^32, count <= 8), so other implementations can match it bit for bit
 * with `(hash * count) >> 32`.
 */
export function deditherTieIndex(x: number, y: number, pass: number, tieCount: number): number {
    return Math.floor((deditherTieHash(x, y, pass) / 4294967296) * tieCount);
}

/** Rows per chunk for an image of this width, at least one. */
export function deditherChunkRows(width: number): number {
    return Math.max(1, Math.floor(CHUNK_PIXELS / Math.max(1, width)));
}

export interface DeditherRun {
    readonly totalRows: number;
    readonly processedRows: number;
    /** Zero-based pass the next row belongs to. */
    readonly pass: number;
    /** Next row to process within the current pass. */
    readonly row: number;
    /** Process up to `maxRows` rows; returns true once every pass is done. */
    step(maxRows: number): boolean;
}

/**
 * Prepare a dedither run that rewrites `pixels` (RGBA, `width * height * 4` bytes, 4-byte
 * aligned) in place, a few rows at a time. Each row is computed from the pass's input: two saved
 * rows stand in for the rows already overwritten, so no second image buffer is needed.
 */
export function createDeditherRun(
    pixels: Uint8ClampedArray,
    width: number,
    height: number,
    settings: DeditherSettings
): DeditherRun {
    if (
        !Number.isInteger(width) ||
        !Number.isInteger(height) ||
        width < 0 ||
        height < 0 ||
        pixels.length !== width * height * 4
    ) {
        throw new RangeError(`Dedither expects ${width}x${height} RGBA pixels`);
    }
    const w = width;
    const h = height;
    const px = new Uint32Array(pixels.buffer, pixels.byteOffset, w * h);
    const weight = settings.weight;
    const passes = w > 0 && h > 0 ? Math.max(0, Math.floor(settings.passes)) : 0;
    const totalRows = passes * h;

    // Input rows y-1 and y of the current pass; row y+1 is still unmodified in `px`.
    let prev = new Uint32Array(w);
    let cur = new Uint32Array(w);
    const neighbors = new Uint32Array(8);
    const keys = new Uint32Array(8);
    const counts = new Uint8Array(8);
    const tied = new Uint32Array(8);
    let pass = 0;
    let row = 0;

    const processRow = (y: number) => {
        const base = y * w;
        const down = base + w;
        const hasUp = y > 0;
        const hasDown = y + 1 < h;
        cur.set(px.subarray(base, base + w));
        for (let x = 0; x < w; x++) {
            const color = cur[x];
            const hasLeft = x > 0;
            const hasRight = x + 1 < w;
            // Same scan order as before: top row, left, right, bottom row.
            let m = 0;
            if (hasUp) {
                if (hasLeft) neighbors[m++] = prev[x - 1];
                neighbors[m++] = prev[x];
                if (hasRight) neighbors[m++] = prev[x + 1];
            }
            if (hasLeft) neighbors[m++] = cur[x - 1];
            if (hasRight) neighbors[m++] = cur[x + 1];
            if (hasDown) {
                if (hasLeft) neighbors[m++] = px[down + x - 1];
                neighbors[m++] = px[down + x];
                if (hasRight) neighbors[m++] = px[down + x + 1];
            }

            let same = 0;
            let distinct = 0;
            for (let k = 0; k < m; k++) {
                const value = neighbors[k];
                if (value === color) {
                    same++;
                    continue;
                }
                let j = 0;
                while (j < distinct && keys[j] !== value) j++;
                if (j === distinct) {
                    keys[distinct] = value;
                    counts[distinct] = 1;
                    distinct++;
                } else {
                    counts[j]++;
                }
            }
            if (same >= weight || distinct === 0) continue;

            // Most frequent different colors, in first-seen order.
            let max = 0;
            let tieCount = 0;
            for (let j = 0; j < distinct; j++) {
                const count = counts[j];
                if (count > max) {
                    max = count;
                    tieCount = 0;
                    tied[tieCount++] = keys[j];
                } else if (count === max) {
                    tied[tieCount++] = keys[j];
                }
            }
            px[base + x] = tieCount === 1 ? tied[0] : tied[deditherTieIndex(x, y, pass, tieCount)];
        }
        const saved = prev;
        prev = cur;
        cur = saved;
    };

    return {
        totalRows,
        get processedRows() {
            return Math.min(totalRows, pass * h + row);
        },
        get pass() {
            return pass;
        },
        get row() {
            return row;
        },
        step(maxRows: number) {
            let budget = Math.max(1, Math.floor(maxRows));
            while (pass < passes && budget > 0) {
                processRow(row);
                row++;
                budget--;
                if (row === h) {
                    row = 0;
                    pass++;
                }
            }
            return pass >= passes;
        },
    };
}

/** Dedither `pixels` in place to completion and return them. */
export function dedither(
    pixels: Uint8ClampedArray,
    width: number,
    height: number,
    settings: DeditherSettings
): Uint8ClampedArray {
    const run = createDeditherRun(pixels, width, height, settings);
    while (!run.step(Number.MAX_SAFE_INTEGER));
    return pixels;
}
