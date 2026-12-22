import { parseHexRgb } from './colorSpace.ts';

export interface PixelImage {
    width: number;
    height: number;
    /** RGBA, four bytes per pixel. */
    data: Uint8ClampedArray;
}

/** How much of the other colors' brightness is left, so the picture stays recognizable. */
const FADED_CONTRAST = 0.22;

/**
 * The image with only one color at full strength. Everything else fades to gray, light around a
 * dark color and dark around a light one, so the color stands out either way. The picture is at
 * most `maxSide` pixels long, and even a single pixel of the color survives shrinking.
 */
export function spotlightColor(image: PixelImage, hex: string, maxSide: number): PixelImage | null {
    const target = parseHexRgb(hex);
    if (!target) return null;
    const { data } = image;
    const scale = Math.min(1, maxSide / Math.max(image.width, image.height));
    const width = Math.max(1, Math.round(image.width * scale));
    const height = Math.max(1, Math.round(image.height * scale));
    const out = new Uint8ClampedArray(width * height * 4);
    const [r, g, b] = target;
    const brightness = (red: number, green: number, blue: number) =>
        0.299 * red + 0.587 * green + 0.114 * blue;
    const fadeTo = brightness(r, g, b) > 128 ? 24 : 240;
    const lit = new Uint8Array(width * height);
    const columns = Uint32Array.from({ length: image.width }, (_, x) =>
        Math.floor((x * width) / image.width)
    );
    for (let y = 0; y < image.height; y++) {
        const row = Math.floor((y * height) / image.height) * width;
        for (let x = 0; x < image.width; x++) {
            const from = (y * image.width + x) * 4;
            const alpha = data[from + 3];
            if (alpha === 0) continue;
            const pixel = row + columns[x];
            if (lit[pixel]) continue;
            const to = pixel * 4;
            if (data[from] === r && data[from + 1] === g && data[from + 2] === b) {
                lit[pixel] = 1;
                out[to] = r;
                out[to + 1] = g;
                out[to + 2] = b;
                out[to + 3] = 255;
            } else if (out[to + 3] === 0) {
                const gray = brightness(data[from], data[from + 1], data[from + 2]);
                out.fill(fadeTo + (gray - fadeTo) * FADED_CONTRAST, to, to + 3);
                out[to + 3] = alpha;
            }
        }
    }
    return { width, height, data: out };
}
