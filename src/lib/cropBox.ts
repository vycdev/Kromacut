/**
 * The crop selection in whole image pixels, so what is shown while cropping is exactly what the
 * crop keeps and a project can replay it.
 */
export interface CropRect {
    x: number;
    y: number;
    width: number;
    height: number;
}

export const CROP_SHAPES = ['free', '1:1', '4:3', '16:9', '3:4'] as const;
export type CropShape = (typeof CROP_SHAPES)[number];

/** A corner (`nw`, `ne`, `sw`, `se`) or side (`n`, `s`, `w`, `e`) of the selection. */
export type CropHandle = 'nw' | 'ne' | 'sw' | 'se' | 'n' | 's' | 'w' | 'e';

interface Size {
    width: number;
    height: number;
}

/** Width divided by height, or null for a free shape. */
export function cropRatio(shape: CropShape): number | null {
    if (shape === 'free') return null;
    const [width, height] = shape.split(':').map(Number);
    return width / height;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Whole-pixel sides of a `ratio` box `width` wide, no larger than `max`. */
function sides(width: number, ratio: number, max: Size): Size {
    return {
        width: clamp(Math.round(width), 1, max.width),
        height: clamp(Math.round(width / ratio), 1, max.height),
    };
}

/** The largest box of the given shape inside `base`, centered in it. */
export function fitCropShape(base: CropRect, shape: CropShape): CropRect {
    const ratio = cropRatio(shape);
    if (ratio === null) return base;
    const { width, height } = sides(Math.min(base.width, base.height * ratio), ratio, base);
    return {
        x: base.x + Math.floor((base.width - width) / 2),
        y: base.y + Math.floor((base.height - height) / 2),
        width,
        height,
    };
}

/**
 * `rect` with one side set to `value` pixels, around the same center where the image has room. A
 * shape sets the other side too, and limits both to the largest box that fits.
 */
export function sizeCrop(
    rect: CropRect,
    side: 'width' | 'height',
    value: number,
    image: Size,
    shape: CropShape = 'free'
): CropRect {
    const ratio = cropRatio(shape);
    const wanted = Math.max(1, Math.round(value));
    let size: Size;
    if (ratio === null) {
        size = { width: rect.width, height: rect.height };
        size[side] = Math.min(wanted, image[side]);
    } else {
        const width = side === 'width' ? wanted : wanted * ratio;
        size = sides(Math.min(width, image.width, image.height * ratio), ratio, image);
    }
    return {
        x: clamp(Math.round(rect.x + (rect.width - size.width) / 2), 0, image.width - size.width),
        y: clamp(
            Math.round(rect.y + (rect.height - size.height) / 2),
            0,
            image.height - size.height
        ),
        ...size,
    };
}

export function moveCrop(rect: CropRect, dx: number, dy: number, image: Size): CropRect {
    return {
        ...rect,
        x: clamp(Math.round(rect.x + dx), 0, image.width - rect.width),
        y: clamp(Math.round(rect.y + dy), 0, image.height - rect.height),
    };
}

/**
 * `rect` with one handle dragged by (dx, dy) image pixels. The opposite side or corner stays put,
 * the box stays inside the image, and sides stay at least `minSize` where the image allows it. A
 * shape keeps its proportions; dragging one of its sides grows the other direction evenly.
 */
export function resizeCrop(
    rect: CropRect,
    handle: CropHandle,
    dx: number,
    dy: number,
    image: Size,
    shape: CropShape = 'free',
    minSize = 1
): CropRect {
    const right = rect.x + rect.width;
    const bottom = rect.y + rect.height;
    const west = handle.includes('w');
    const east = handle.includes('e');
    const north = handle.includes('n');
    const south = handle.includes('s');
    // Room on the dragged side of the fixed edge; a side that is not dragged keeps its size.
    const roomX = west ? right : image.width - rect.x;
    const roomY = north ? bottom : image.height - rect.y;
    const wantedWidth = rect.width + (west ? -dx : east ? dx : 0);
    const wantedHeight = rect.height + (north ? -dy : south ? dy : 0);
    const ratio = cropRatio(shape);

    if (ratio === null) {
        const width =
            west || east
                ? clamp(Math.round(wantedWidth), Math.min(minSize, roomX), roomX)
                : rect.width;
        const height =
            north || south
                ? clamp(Math.round(wantedHeight), Math.min(minSize, roomY), roomY)
                : rect.height;
        return {
            x: west ? right - width : rect.x,
            y: north ? bottom - height : rect.y,
            width,
            height,
        };
    }

    const centerX = rect.x + rect.width / 2;
    const centerY = rect.y + rect.height / 2;
    const room = {
        width: west || east ? roomX : 2 * Math.min(centerX, image.width - centerX),
        height: north || south ? roomY : 2 * Math.min(centerY, image.height - centerY),
    };
    const wanted =
        west || east
            ? north || south
                ? Math.max(wantedWidth, wantedHeight * ratio)
                : wantedWidth
            : wantedHeight * ratio;
    const largest = Math.min(room.width, room.height * ratio);
    const smallest = Math.min(largest, minSize * Math.max(1, ratio));
    const { width, height } = sides(clamp(wanted, smallest, largest), ratio, {
        width: Math.floor(room.width),
        height: Math.floor(room.height),
    });
    return {
        x: west
            ? right - width
            : east
              ? rect.x
              : clamp(Math.round(centerX - width / 2), 0, image.width - width),
        y: north
            ? bottom - height
            : south
              ? rect.y
              : clamp(Math.round(centerY - height / 2), 0, image.height - height),
        width,
        height,
    };
}
