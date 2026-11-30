/**
 * Automatic "Algorithm Weight": the size of the intermediate palette the first-stage quantizer
 * reduces to before the final step (Auto's Number of Colors, or fixed-palette mapping).
 *
 * The value is no longer a user setting. It was measured per algorithm on line art, a photo and
 * flat-color art. With Auto's Ward merge (see enforcePaletteSize), K-means, Wu and Octree do
 * clearly better on flat art and photos from 4× the target (at least 64) than from the target
 * itself, because the merge drops rare blend tones first and keeps the image's real colors; only
 * synthetic line art at 8 colors did worse. Median-cut stays at 128 or more, where it was better
 * than at 64. Posterize needs a fine channel grid. Fixed
 * palettes gain nothing above 64 intermediate colors while K-means keeps getting slower.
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
    | { kind: 'fixed-palette' };

const clamp = (value: number, min: number, max: number) =>
    Math.max(min, Math.min(max, Math.floor(value)));

/** The intermediate palette size for `algorithm`. */
export function autoAlgorithmWeight(algorithm: string, context: WeightContext): number {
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
            // Never below the old default of 128: at 64 it lost up to 0.9 mean ΔE on flat art.
            return clamp(finalColors * 4, 128, WEIGHT_MAX);
        case 'posterize':
            return Math.max(POSTERIZE_WEIGHT, finalColors);
        default:
            // K-means, Wu, Octree, and anything new.
            return clamp(finalColors * 4, 64, WEIGHT_MAX);
    }
}
