/** Quarter turns and mirrored copies of an image: every pixel moves, none is blended. */
export const IMAGE_TURNS = ['rotateLeft', 'rotateRight', 'flipHorizontal', 'flipVertical'] as const;
export type ImageTurn = (typeof IMAGE_TURNS)[number];

interface Pixels {
    data: Uint8ClampedArray;
    width: number;
    height: number;
}

/** Moves one value per pixel from `from` into `to`, and returns the size of the turned image. */
export function turnValues<T extends Uint8Array | Uint32Array>(
    from: T,
    to: T,
    width: number,
    height: number,
    turn: ImageTurn
): { width: number; height: number } {
    const quarter = turn === 'rotateLeft' || turn === 'rotateRight';
    const outWidth = quarter ? height : width;
    const last = to.length - 1;
    // Where pixel (0, 0) lands, and how far one step right and one step down in the source moves it.
    const [start, right, down] = {
        rotateLeft: [last + 1 - outWidth, -outWidth, 1],
        rotateRight: [outWidth - 1, outWidth, -1],
        flipHorizontal: [width - 1, -1, width],
        flipVertical: [last + 1 - width, 1, -width],
    }[turn];
    for (let y = 0, i = 0; y < height; y++) {
        for (let x = 0, at = start + y * down; x < width; x++, at += right) to[at] = from[i++];
    }
    return { width: outWidth, height: quarter ? width : height };
}

export function turnPixels({ data, width, height }: Pixels, turn: ImageTurn): Pixels {
    const from = new Uint32Array(data.buffer, data.byteOffset, width * height);
    const to = new Uint32Array(width * height);
    const size = turnValues(from, to, width, height, turn);
    return { data: new Uint8ClampedArray(to.buffer), ...size };
}
