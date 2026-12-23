export interface ComparisonLayout {
    /** The numbers stand beside the picture instead of under it. */
    beside: boolean;
    pictureWidth: number;
    pictureHeight: number;
    /** How many of the four numbers share a row. */
    columns: 1 | 2 | 4;
    /** Room beside the picture for more than the numbers. */
    roomy: boolean;
}

export const COMPARISON_GAP = 12;
/** From this width on, the numbers go beside the picture whenever it stays large enough. */
const WIDE = 640;
const VERY_WIDE = 900;
/** Four numbers under each other need this height. */
const MIN_BESIDE_HEIGHT = 256;
const TWO_COLUMNS = 340;
const FOUR_COLUMNS = 672;

/**
 * Divides `width` pixels between a picture of the given width-to-height ratio and four numbers.
 * The picture always keeps its ratio, so neither place leaves empty bands around it.
 */
export function comparisonLayout(width: number, ratio: number): ComparisonLayout {
    const wide = width >= WIDE;
    const maxHeight = !wide ? 480 : width < VERY_WIDE ? 432 : 560;
    const besideWidth = Math.min(maxHeight * ratio, width - COMPARISON_GAP - (wide ? 220 : 160));
    const besideHeight = besideWidth / ratio;
    const fullHeight = width / ratio;
    if (besideHeight < MIN_BESIDE_HEIGHT || (!wide && fullHeight <= maxHeight)) {
        return {
            beside: false,
            pictureWidth: width,
            pictureHeight: fullHeight,
            columns: width >= FOUR_COLUMNS ? 4 : 2,
            roomy: false,
        };
    }
    const roomy = width - COMPARISON_GAP - besideWidth >= TWO_COLUMNS;
    return {
        beside: true,
        pictureWidth: besideWidth,
        pictureHeight: besideHeight,
        columns: roomy ? 2 : 1,
        roomy,
    };
}
