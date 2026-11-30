/**
 * Automatic "Algorithm Weight": the size of the intermediate palette the first-stage quantizer
 * reduces to before the final step (Auto's Number of Colors, or fixed-palette mapping).
 *
 * The value is no longer a user setting. It was measured per algorithm on line art and a photo:
 * with today's Auto step (nearest-pair merge), K-means and Wu give their best result when they
 * reduce straight to Number of Colors; anything larger only adds a lossy merge step and, for
 * K-means, time. Median-cut and Octree are weak at small counts and do better with about 4×
 * the target (Median-cut never below 128). Posterize needs a fine channel grid. Fixed palettes
 * gain nothing above 64 intermediate colors while K-means keeps getting slower.
 */

export const WEIGHT_MIN = 2;
export const WEIGHT_MAX = 256;

/** Intermediate size when a fixed palette is mapped afterwards. */
export const FIXED_PALETTE_WEIGHT = 64;
/** Posterize's channel grid needs many levels to keep tones; 128 was the old default. */
export const POSTERIZE_WEIGHT = 128;

export type WeightContext =
    /** Auto palette: the final step reduces to `finalColors`. */
    | { kind: 'auto'; finalColors: number }
    /** A built-in, supplier or custom palette is mapped afterwards. */
    | { kind: 'fixed-palette' }
    /**
     * The current swatches minus a deleted one are mapped afterwards. Keep every existing color
     * through the first stage, so only the deleted color's pixels move.
     */
    | { kind: 'swatch-palette' };

const clamp = (value: number, min: number, max: number) =>
    Math.max(min, Math.min(max, Math.floor(value)));

export function autoAlgorithmWeight(algorithm: string, context: WeightContext): number {
    if (context.kind === 'swatch-palette') return WEIGHT_MAX;
    if (context.kind === 'fixed-palette') {
        return algorithm === 'posterize' ? POSTERIZE_WEIGHT : FIXED_PALETTE_WEIGHT;
    }
    const finalColors = clamp(
        Number.isFinite(context.finalColors) ? context.finalColors : 16,
        WEIGHT_MIN,
        WEIGHT_MAX
    );
    switch (algorithm) {
        case 'median-cut':
            // Never below the old default of 128: at 64 a photo lost up to 0.24 mean ΔE.
            return clamp(finalColors * 4, 128, WEIGHT_MAX);
        case 'octree':
            return clamp(finalColors * 4, 64, WEIGHT_MAX);
        case 'posterize':
            return Math.max(POSTERIZE_WEIGHT, finalColors);
        default:
            // K-means, Wu, and anything new: reduce straight to the target.
            return finalColors;
    }
}
