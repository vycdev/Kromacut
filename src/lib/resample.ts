/**
 * Kromacut's own image downscaling, so Resize gives the same pixels in every browser and a
 * project can replay it. Only `+ - * /`, rounding and comparisons are used, which IEEE-754
 * defines exactly, so every JavaScript engine computes the same result.
 *
 * - **Smooth** filters with a Mitchell–Netravali cubic (B = C = 1/3) over premultiplied alpha,
 *   widened by the scale factor so shrinking averages instead of skipping pixels.
 * - **Sharp** gives each output pixel the most common exact color among the source pixels whose
 *   centers fall inside it, so it never creates a new color.
 */

export type ResizeMode = 'smooth' | 'sharp';
export const RESIZE_MODES: readonly ResizeMode[] = ['smooth', 'sharp'];
export const DEFAULT_RESIZE_MODE: ResizeMode = 'smooth';

export function isResizeMode(value: unknown): value is ResizeMode {
    return value === 'smooth' || value === 'sharp';
}

export interface PixelImage {
    data: Uint8ClampedArray;
    width: number;
    height: number;
}

export interface ResampleOptions {
    /** Called between rows; awaiting it lets the browser paint. */
    yieldNow?: () => Promise<void> | void;
    onProgress?: (fraction: number) => void;
}

// Work between yields, so the page stays responsive however few rows the output has.
const YIELD_INTERVAL_MS = 12;

/** Yields to the caller once the time since the last yield passes the interval. */
function yielder(options: ResampleOptions, rows: number) {
    let last = performance.now();
    return async (row: number) => {
        if (performance.now() - last < YIELD_INTERVAL_MS) return;
        options.onProgress?.(row / rows);
        await options.yieldNow?.();
        last = performance.now();
    };
}

/** Mitchell–Netravali with B = C = 1/3. */
function mitchell(x: number): number {
    const t = x < 0 ? -x : x;
    if (t < 1) return (7 * t * t * t - 12 * t * t + 16 / 3) / 6;
    if (t < 2) return ((-7 / 3) * t * t * t + 12 * t * t - 20 * t + 32 / 3) / 6;
    return 0;
}

interface Taps {
    start: Int32Array;
    count: Int32Array;
    weights: Float64Array;
    stride: number;
}

/** Normalized filter taps for each output index along one axis. */
function smoothTaps(src: number, dst: number): Taps {
    // An axis that keeps its size keeps its pixels: Mitchell is not interpolating, so
    // filtering it would blur.
    if (src === dst) {
        return {
            start: Int32Array.from({ length: dst }, (_, i) => i),
            count: new Int32Array(dst).fill(1),
            weights: new Float64Array(dst).fill(1),
            stride: 1,
        };
    }
    const scale = src / dst;
    const filterScale = scale > 1 ? scale : 1;
    const radius = 2 * filterScale;
    const stride = Math.ceil(radius) * 2 + 2;
    const start = new Int32Array(dst);
    const count = new Int32Array(dst);
    const weights = new Float64Array(dst * stride);
    for (let i = 0; i < dst; i++) {
        const center = (i + 0.5) * scale - 0.5;
        let first = Math.ceil(center - radius);
        let last = Math.floor(center + radius);
        if (first < 0) first = 0;
        if (last > src - 1) last = src - 1;
        let sum = 0;
        let n = 0;
        for (let j = first; j <= last; j++) {
            const w = mitchell((j - center) / filterScale);
            weights[i * stride + n] = w;
            sum += w;
            n++;
        }
        if (sum !== 0) {
            for (let k = 0; k < n; k++) weights[i * stride + k] /= sum;
        }
        start[i] = first;
        count[i] = n;
    }
    return { start, count, weights, stride };
}

function clampByte(value: number): number {
    if (!(value > 0)) return 0;
    if (value >= 255) return 255;
    return Math.round(value);
}

async function smoothResample(
    source: PixelImage,
    width: number,
    height: number,
    options: ResampleOptions
): Promise<Uint8ClampedArray> {
    const { data, width: sw, height: sh } = source;
    const pause = yielder(options, height);
    const xTaps = smoothTaps(sw, width);
    const yTaps = smoothTaps(sh, height);
    const out = new Uint8ClampedArray(width * height * 4);
    // Horizontally filtered source rows, premultiplied, kept while the vertical window needs them.
    const rows = new Map<number, Float64Array>();
    const filteredRow = (y: number) => {
        let row = rows.get(y);
        if (row) return row;
        row = new Float64Array(width * 4);
        const base = y * sw * 4;
        for (let x = 0; x < width; x++) {
            const first = xTaps.start[x];
            const n = xTaps.count[x];
            const wBase = x * xTaps.stride;
            let r = 0;
            let g = 0;
            let b = 0;
            let a = 0;
            for (let k = 0; k < n; k++) {
                const w = xTaps.weights[wBase + k];
                const p = base + (first + k) * 4;
                const alpha = data[p + 3];
                const wa = w * alpha;
                r += data[p] * wa;
                g += data[p + 1] * wa;
                b += data[p + 2] * wa;
                a += wa;
            }
            row[x * 4] = r;
            row[x * 4 + 1] = g;
            row[x * 4 + 2] = b;
            row[x * 4 + 3] = a;
        }
        rows.set(y, row);
        return row;
    };
    for (let y = 0; y < height; y++) {
        const first = yTaps.start[y];
        const n = yTaps.count[y];
        for (const cached of rows.keys()) if (cached < first) rows.delete(cached);
        const wBase = y * yTaps.stride;
        const window: Float64Array[] = [];
        for (let k = 0; k < n; k++) window.push(filteredRow(first + k));
        for (let x = 0; x < width; x++) {
            let r = 0;
            let g = 0;
            let b = 0;
            let a = 0;
            for (let k = 0; k < n; k++) {
                const w = yTaps.weights[wBase + k];
                const row = window[k];
                r += row[x * 4] * w;
                g += row[x * 4 + 1] * w;
                b += row[x * 4 + 2] * w;
                a += row[x * 4 + 3] * w;
            }
            const o = (y * width + x) * 4;
            const alpha = clampByte(a);
            if (alpha === 0) continue;
            // Divide by the unrounded alpha, the weight the colors were summed with.
            out[o] = clampByte(r / a);
            out[o + 1] = clampByte(g / a);
            out[o + 2] = clampByte(b / a);
            out[o + 3] = alpha;
        }
        await pause(y + 1);
    }
    return out;
}

/** The output index whose area holds source pixel `j`'s center. */
function blockOf(j: number, src: number, dst: number) {
    return Math.min(dst - 1, Math.floor(((2 * j + 1) * dst) / (2 * src)));
}

async function sharpResample(
    source: PixelImage,
    width: number,
    height: number,
    options: ResampleOptions
): Promise<Uint8ClampedArray> {
    const { data, width: sw, height: sh } = source;
    const out = new Uint8ClampedArray(width * height * 4);
    const pause = yielder(options, height);
    // Source ranges per output column and row.
    const ranges = (src: number, dst: number) => {
        const from = new Int32Array(dst).fill(-1);
        const to = new Int32Array(dst);
        for (let j = 0; j < src; j++) {
            const i = blockOf(j, src, dst);
            if (from[i] < 0) from[i] = j;
            to[i] = j + 1;
        }
        return { from, to };
    };
    const cols = ranges(sw, width);
    const rowsOf = ranges(sh, height);
    const counts = new Map<number, number>();
    const nearest = new Map<number, number>();
    for (let y = 0; y < height; y++) {
        const y0 = rowsOf.from[y];
        const y1 = rowsOf.to[y];
        // Doubled coordinates keep the block center an integer.
        const cy2 = y0 + y1 - 1;
        for (let x = 0; x < width; x++) {
            const x0 = cols.from[x];
            const x1 = cols.to[x];
            const cx2 = x0 + x1 - 1;
            counts.clear();
            nearest.clear();
            for (let sy = y0; sy < y1; sy++) {
                const dy = 2 * sy - cy2;
                for (let sx = x0; sx < x1; sx++) {
                    const p = (sy * sw + sx) * 4;
                    const alpha = data[p + 3];
                    // Every fully transparent pixel is the same color.
                    const key =
                        alpha === 0
                            ? 0
                            : data[p] * 16777216 +
                              data[p + 1] * 65536 +
                              data[p + 2] * 256 +
                              alpha +
                              1;
                    counts.set(key, (counts.get(key) ?? 0) + 1);
                    const dx = 2 * sx - cx2;
                    const distance = dx * dx + dy * dy;
                    const seen = nearest.get(key);
                    if (seen === undefined || distance < seen) nearest.set(key, distance);
                }
            }
            // Most pixels wins; then the color nearest the center; then the smaller key.
            let best = -1;
            let bestCount = -1;
            let bestDistance = Infinity;
            for (const [key, count] of counts) {
                const distance = nearest.get(key)!;
                if (
                    count > bestCount ||
                    (count === bestCount &&
                        (distance < bestDistance || (distance === bestDistance && key < best)))
                ) {
                    best = key;
                    bestCount = count;
                    bestDistance = distance;
                }
            }
            const o = (y * width + x) * 4;
            if (best <= 0) continue;
            const value = best - 1;
            out[o] = Math.floor(value / 16777216) % 256;
            out[o + 1] = Math.floor(value / 65536) % 256;
            out[o + 2] = Math.floor(value / 256) % 256;
            out[o + 3] = value % 256;
        }
        await pause(y + 1);
    }
    return out;
}

/**
 * Shrinks `source` to `width`×`height` (each at most the source size). Returns new RGBA pixels;
 * the source is not changed.
 */
export async function resampleImage(
    source: PixelImage,
    width: number,
    height: number,
    mode: ResizeMode,
    options: ResampleOptions = {}
): Promise<Uint8ClampedArray> {
    if (
        !Number.isInteger(width) ||
        !Number.isInteger(height) ||
        width < 1 ||
        height < 1 ||
        width > source.width ||
        height > source.height
    ) {
        throw new Error('Resize target must be within the source size');
    }
    const result =
        mode === 'sharp'
            ? await sharpResample(source, width, height, options)
            : await smoothResample(source, width, height, options);
    options.onProgress?.(1);
    return result;
}
