import { applyAdjustments, type Adjustments } from './applyAdjustments.ts';
import { srgbLuma } from './colorSpace.ts';

const BINS = 64;

/**
 * How many pixels have each brightness, dark to bright, after the adjustments. Bars are 0–1 of
 * the tallest and square-rooted, so a few flat colors don't hide everything else. Fully
 * transparent pixels don't count. Clarity is left out: it compares neighbors, and a sample
 * has other neighbors than the image.
 */
export function lightHistogram(rgba: Uint8ClampedArray, adjustments: Adjustments): number[] {
    const pixels = applyAdjustments(
        new ImageData(rgba as Uint8ClampedArray<ArrayBuffer>, rgba.length / 4, 1),
        { ...adjustments, clarity: 0 }
    ).data;
    const counts = new Uint32Array(BINS);
    for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + 3] === 0) continue;
        const luma = srgbLuma(pixels[i], pixels[i + 1], pixels[i + 2]);
        counts[Math.min(BINS - 1, Math.floor((luma / 256) * BINS))]++;
    }
    const tallest = Math.max(1, ...counts);
    return Array.from(counts, (count) => Math.sqrt(count / tallest));
}
