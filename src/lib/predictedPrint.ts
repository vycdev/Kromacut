import { parseHexRgb } from './colorSpace.ts';

export interface PixelImage {
    width: number;
    height: number;
    /** RGBA, four bytes per pixel. */
    data: Uint8ClampedArray;
}

/** Size of `image` once its longest side is at most `maxSide`. */
export function boundedSize(
    { width, height }: { width: number; height: number },
    maxSide: number
): { width: number; height: number } {
    const scale = Math.min(1, maxSide / Math.max(width, height));
    return {
        width: Math.max(1, Math.round(width * scale)),
        height: Math.max(1, Math.round(height * scale)),
    };
}

/**
 * The image in its predicted print colors, at most `maxSide` pixels long. A color without a
 * prediction stays transparent, so it doesn't pass for a perfect match.
 */
export function predictedPrint(
    image: PixelImage,
    colors: ReadonlyArray<{ targetHex: string; predictedHex: string }>,
    maxSide: number
): PixelImage {
    const predicted = new Map<number, readonly [number, number, number]>();
    for (const { targetHex, predictedHex } of colors) {
        const target = parseHexRgb(targetHex);
        const print = parseHexRgb(predictedHex);
        if (target && print) predicted.set((target[0] << 16) | (target[1] << 8) | target[2], print);
    }
    const { width, height } = boundedSize(image, maxSide);
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
        const row = Math.floor(((y + 0.5) * image.height) / height) * image.width;
        for (let x = 0; x < width; x++) {
            const from = (row + Math.floor(((x + 0.5) * image.width) / width)) * 4;
            const print = predicted.get(
                (image.data[from] << 16) | (image.data[from + 1] << 8) | image.data[from + 2]
            );
            if (!print) continue;
            const to = (y * width + x) * 4;
            data[to] = print[0];
            data[to + 1] = print[1];
            data[to + 2] = print[2];
            data[to + 3] = image.data[from + 3];
        }
    }
    return { width, height, data };
}
