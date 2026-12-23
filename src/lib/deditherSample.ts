import { dedither, type DeditherSettings } from './dedither.ts';

/** Visible size of the sample, in image pixels. */
export const SAMPLE_WIDTH = 48;
export const SAMPLE_HEIGHT = 32;
/** Extra pixels around it, one per pass, so the sample's edge changes as it does in the image. */
const SAMPLE_MARGIN = 10;

const FULL_WIDTH = SAMPLE_WIDTH + 2 * SAMPLE_MARGIN;
const FULL_HEIGHT = SAMPLE_HEIGHT + 2 * SAMPLE_MARGIN;
const SPOTS_PER_SIDE = 8;

interface SampleRect {
    x: number;
    y: number;
    width: number;
    height: number;
}

/**
 * Dedithers a small piece of an image. Pixels with several equally common neighbors may pick
 * another of them than in the whole image, because the choice depends on the position.
 */
export function deditherPiece(
    pixels: Uint8ClampedArray,
    size: { width: number; height: number },
    settings: DeditherSettings
): Uint8ClampedArray<ArrayBuffer> {
    const copy = new Uint8ClampedArray(pixels);
    dedither(copy, size.width, size.height, settings);
    return copy;
}

/**
 * The spot where a gentle dedither changes the most pixels, of a grid spread over the image, so
 * the sample shows speckles where there are some. `read` gives a rectangle's RGBA pixels.
 */
export function busiestSpot(
    width: number,
    height: number,
    read: (rect: SampleRect) => Uint8ClampedArray
): SampleRect {
    const spot = { width: Math.min(width, FULL_WIDTH), height: Math.min(height, FULL_HEIGHT) };
    const steps = (free: number) => Math.min(SPOTS_PER_SIDE, Math.ceil(free / SAMPLE_HEIGHT) + 1);
    const columns = steps(width - spot.width);
    const rows = steps(height - spot.height);
    const at = (index: number, count: number, free: number) =>
        count === 1 ? 0 : Math.round((index * free) / (count - 1));
    let best: SampleRect | null = null;
    let most = -1;
    for (let row = 0; row < rows; row++) {
        for (let column = 0; column < columns; column++) {
            const rect = {
                ...spot,
                x: at(column, columns, width - spot.width),
                y: at(row, rows, height - spot.height),
            };
            const before = read(rect);
            const after = deditherPiece(before, rect, { weight: 4, passes: 1 });
            let changed = 0;
            for (let i = 0; i < before.length; i += 4) {
                if (
                    before[i] !== after[i] ||
                    before[i + 1] !== after[i + 1] ||
                    before[i + 2] !== after[i + 2] ||
                    before[i + 3] !== after[i + 3]
                )
                    changed++;
            }
            if (changed > most) {
                most = changed;
                best = rect;
            }
        }
    }
    return best!;
}
