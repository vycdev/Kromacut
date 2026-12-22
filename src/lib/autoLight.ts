import { srgbLuma } from './colorSpace.ts';

export interface AutoLight {
    /** Stops, in the Exposure slider's 0.01 steps. */
    exposure: number;
    /** Percent, in the Contrast slider's whole steps. */
    contrast: number;
}

/** Share of the pixels ignored at each end, so a few stray pixels don't set the range. */
const CLIP_SHARE = 0.005;
const NEAR_END = 2;
/** Auto stays moderate: a nearly flat image is brought toward full range, not forced to it. */
const MAX_CONTRAST = 50;
const MAX_EXPOSURE = 2;

function percentile(histogram: Uint32Array, rank: number): number {
    let seen = 0;
    for (let value = 0; value < histogram.length; value++) {
        seen += histogram[value];
        if (seen > rank) return value;
    }
    return histogram.length - 1;
}

/**
 * The Exposure and Contrast that spread an image over the full brightness range. The dark end is
 * read from luma and the bright end from each pixel's strongest channel, so a bright saturated
 * color is not clipped. It solves the two steps `applyAdjustments` runs: multiply by 2^exposure,
 * then scale around 128 by 1 + contrast. An image that already uses the full range, or that is
 * one flat color, gives 0 and 0. Fully transparent pixels don't count.
 */
export function autoLight(rgba: Uint8ClampedArray): AutoLight {
    const luma = new Uint32Array(256);
    const peak = new Uint32Array(256);
    let count = 0;
    for (let i = 0; i < rgba.length; i += 4) {
        if (rgba[i + 3] === 0) continue;
        luma[Math.round(srgbLuma(rgba[i], rgba[i + 1], rgba[i + 2]))]++;
        peak[Math.max(rgba[i], rgba[i + 1], rgba[i + 2])]++;
        count++;
    }
    if (count === 0) return { exposure: 0, contrast: 0 };
    const lowRank = Math.floor(count * CLIP_SHARE);
    const highRank = Math.ceil(count * (1 - CLIP_SHARE)) - 1;
    // One flat color has no range to spread, though its luma and strongest channel differ.
    const spans = [luma, peak].map((h) => percentile(h, highRank) - percentile(h, lowRank));
    if (Math.max(...spans) <= NEAR_END) return { exposure: 0, contrast: 0 };
    let low = percentile(luma, lowRank);
    let high = percentile(peak, highRank);
    // Close enough to black and white: don't nudge an image that is already full range.
    if (low <= NEAR_END) low = 0;
    if (high >= 255 - NEAR_END) high = 255;
    if (high <= low) return { exposure: 0, contrast: 0 };

    // low → 0 and high → 255 needs gain = 2^exposure × (1 + contrast).
    const gain = 255 / (high - low);
    const wanted = (low * gain) / 128;
    const contrast = Math.min(MAX_CONTRAST, Math.round(wanted * 100));
    // With contrast at its limit, keep the middle of the range in the middle instead.
    const multiplier =
        wanted * 100 > MAX_CONTRAST ? 255 / (low + high) : gain / (1 + contrast / 100);
    const stops = Math.max(-MAX_EXPOSURE, Math.min(MAX_EXPOSURE, Math.log2(multiplier)));
    // `+ 0` turns a rounded -0 into 0.
    return { exposure: Math.round(stops * 100) / 100 + 0, contrast };
}
