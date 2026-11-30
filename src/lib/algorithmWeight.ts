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
 * palettes gain nothing above 64 intermediate colors while K-means keeps getting slower. Swatch
 * Delete remaps directly when it can (see below).
 */

export const WEIGHT_MIN = 2;
export const WEIGHT_MAX = 256;

/** Intermediate size when a fixed palette is mapped afterwards. */
export const FIXED_PALETTE_WEIGHT = 64;
/** Posterize's channel grid needs many levels to keep tones; 128 was the old default. */
export const POSTERIZE_WEIGHT = 128;
/**
 * Swatch Delete on an image with more than WEIGHT_MAX colors (an unquantized photo) keeps the old
 * default, so its first stage costs no more than before.
 */
export const SWATCH_DELETE_LARGE_WEIGHT = 128;

export type WeightContext =
    /** Auto palette: the final step reduces to `finalColors`. */
    | { kind: 'auto'; finalColors: number }
    /** A built-in, supplier or custom palette is mapped afterwards. */
    | { kind: 'fixed-palette' }
    /**
     * The current swatches minus a deleted one are mapped afterwards. `sourceColors` is the number
     * of opaque colors in the image, counted up to WEIGHT_MAX + 1.
     */
    | { kind: 'swatch-palette'; sourceColors: number };

const clamp = (value: number, min: number, max: number) =>
    Math.max(min, Math.min(max, Math.floor(value)));

/**
 * The intermediate palette size for `algorithm`, or `null` to skip the first stage. Swatch Delete
 * skips it when the image has at most WEIGHT_MAX colors: every color then maps straight to the
 * remaining swatches, so only the deleted color's pixels move, for every algorithm (Posterize
 * would otherwise snap all pixels to its channel grid).
 */
export function autoAlgorithmWeight(algorithm: string, context: WeightContext): number | null {
    if (context.kind === 'swatch-palette') {
        return context.sourceColors <= WEIGHT_MAX ? null : SWATCH_DELETE_LARGE_WEIGHT;
    }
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

/** Distinct opaque RGB colors in RGBA `data`, counting no further than `limit`. */
export function countOpaqueColors(data: Uint8ClampedArray, limit = WEIGHT_MAX + 1): number {
    const seen = new Set<number>();
    for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] === 0) continue;
        seen.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
        if (seen.size >= limit) break;
    }
    return seen.size;
}
