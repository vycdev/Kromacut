import { applyAdjustments, isAllDefault, type Adjustments } from './applyAdjustments.ts';
import { srgbLuma } from './colorSpace.ts';

export const HISTOGRAM_LEVELS = 256;

/** The height of each level, 0–1, from dark to bright. All four share one scale. */
export interface ImageHistogram {
    red: Float64Array;
    green: Float64Array;
    blue: Float64Array;
    luma: Float64Array;
}

/** Spreads each level a little: a flat color stays visible, and gaps between levels close. */
const KERNEL = [1, 2, 3, 4, 5, 4, 3, 2, 1].map((weight) => weight / 25);
/** Levels this many times higher than the average used level are cut off at the top. */
const HEADROOM = 4;

function smooth(counts: Uint32Array): Float64Array {
    const reach = KERNEL.length >> 1;
    const out = new Float64Array(counts.length);
    for (let level = 0; level < counts.length; level++) {
        for (let k = -reach; k <= reach; k++) {
            // What would fall off an end stays on it.
            const to = Math.max(0, Math.min(counts.length - 1, level + k));
            out[to] += counts[level] * KERNEL[k + reach];
        }
    }
    return out;
}

/**
 * The red, green, blue and brightness histogram of RGBA pixels after the adjustments. Fully
 * transparent pixels don't count. Clarity is left out: it compares neighbors, and a sample has
 * other neighbors than the image.
 */
export function imageHistogram(rgba: Uint8ClampedArray, adjustments: Adjustments): ImageHistogram {
    const tones = { ...adjustments, clarity: 0 };
    const pixels = isAllDefault(tones)
        ? rgba
        : applyAdjustments(
              new ImageData(rgba as Uint8ClampedArray<ArrayBuffer>, rgba.length / 4, 1),
              tones
          ).data;
    const counts = [0, 1, 2, 3].map(() => new Uint32Array(HISTOGRAM_LEVELS));
    const [red, green, blue, luma] = counts;
    for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + 3] === 0) continue;
        red[pixels[i]]++;
        green[pixels[i + 1]]++;
        blue[pixels[i + 2]]++;
        luma[Math.round(srgbLuma(pixels[i], pixels[i + 1], pixels[i + 2]))]++;
    }
    const curves = counts.map(smooth);
    // One flat background would otherwise press everything else against the bottom.
    let total = 0;
    let used = 0;
    let tallest = 0;
    for (const curve of curves) {
        for (const height of curve) {
            if (height === 0) continue;
            total += height;
            used++;
            tallest = Math.max(tallest, height);
        }
    }
    const top = Math.min(tallest, used ? (total / used) * HEADROOM : 0) || 1;
    // An image of a few colors uses few levels; a root keeps the small ones in sight.
    const power = 0.5 + 0.5 * (used / (curves.length * HISTOGRAM_LEVELS));
    const [r, g, b, l] = curves.map((curve) =>
        curve.map((height) => Math.min(1, height / top) ** power)
    );
    return { red: r, green: g, blue: b, luma: l };
}

/**
 * How many samples to take along a side so they don't fall in step with a repeating pattern: every
 * 16th pixel of a dithered area can be the same one of its two colors.
 */
export function sampleCount(length: number, most: number): number {
    if (length <= most) return length;
    for (let count = most; count > most / 2; count--) {
        const rest = length % count;
        if (Math.min(rest, count - rest) >= 8) return count;
    }
    return most;
}
