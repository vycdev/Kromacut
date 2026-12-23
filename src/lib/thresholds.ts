import { formatHexRgb, parseHexRgb, srgbLuma } from './colorSpace.ts';

export const MIN_THRESHOLD_COLORS = 2;
export const MAX_THRESHOLD_COLORS = 64;
/**
 * Above this many image colors the image is still unreduced (a photo or gradient), and one band
 * per swatch would be noise. The editor then starts from DEFAULT_THRESHOLD_COLORS instead.
 */
export const MAX_SEEDED_THRESHOLD_COLORS = 8;
export const DEFAULT_THRESHOLD_COLORS: readonly string[] = ['#000000', '#808080', '#FFFFFF'];

const HEX = /^#[0-9a-f]{6}$/i;

function parseHex(hex: string): number[] {
    return parseHexRgb(hex) ?? [0, 0, 0];
}

function toHex(rgb: number[]) {
    return formatHexRgb(rgb[0], rgb[1], rgb[2]).toUpperCase();
}

function luminance(rgb: number[]) {
    return srgbLuma(rgb[0], rgb[1], rgb[2]);
}

export function createThresholdLookup(thresholds: number[], colors: string[]) {
    if (
        colors.length !== thresholds.length + 1 ||
        colors.length < MIN_THRESHOLD_COLORS ||
        colors.length > MAX_THRESHOLD_COLORS ||
        colors.some((c) => !HEX.test(c)) ||
        thresholds.some(
            (v, i) => !Number.isInteger(v) || v < 1 || v > 255 || (i > 0 && v <= thresholds[i - 1])
        )
    ) {
        throw new Error('Invalid threshold bands');
    }
    const palette = colors.map(parseHex);
    // Brightness is an integer in [0, 255]: band selection is constant time per pixel.
    const lookup = new Uint8ClampedArray(256 * 3);
    let band = 0;
    for (let value = 0; value < 256; value++) {
        while (band < thresholds.length && value >= thresholds[band]) band++;
        lookup.set(palette[band], value * 3);
    }
    return lookup;
}

/** Reuse the lookup across tiles; mutate RGB in place and preserve every alpha byte. */
export function applyThresholdLookup(data: Uint8ClampedArray, lookup: Uint8ClampedArray) {
    for (let i = 0; i < data.length; i += 4) {
        const brightness = Math.round(srgbLuma(data[i], data[i + 1], data[i + 2]));
        const offset = brightness * 3;
        data[i] = lookup[offset];
        data[i + 1] = lookup[offset + 1];
        data[i + 2] = lookup[offset + 2];
    }
}

/** How many visible pixels have each brightness, 0-255, measured as the bands measure it. */
export function brightnessHistogram(data: Uint8ClampedArray) {
    const counts = new Uint32Array(256);
    for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3]) counts[Math.round(srgbLuma(data[i], data[i + 1], data[i + 2]))]++;
    }
    return counts;
}

export function thresholdPixels(source: Uint8ClampedArray, thresholds: number[], colors: string[]) {
    const lookup = createThresholdLookup(thresholds, colors);
    const out = new Uint8ClampedArray(source);
    applyThresholdLookup(out, lookup);
    return out;
}

export function evenThresholds(count: number) {
    return Array.from({ length: count - 1 }, (_, i) => Math.round((256 * (i + 1)) / count));
}

/** Darkest first. Stable for equal brightness, so the input order breaks ties. */
export function sortByBrightness(colors: readonly string[]) {
    return colors
        .map((color, index) => ({ color, index, brightness: luminance(parseHex(color)) }))
        .sort((a, b) => a.brightness - b.brightness || a.index - b.index)
        .map(({ color }) => color);
}

/**
 * Starting colors for a new threshold session: the image's own colors, darkest first, when the
 * image is already reduced to a few. Unreduced images, single colors and swatches that are
 * still loading start from a clean black–gray–white ramp instead.
 */
export function seedThresholdColors(imageColors: readonly string[], loading = false) {
    const unique = [...new Set(imageColors.filter((c) => HEX.test(c)).map((c) => c.toUpperCase()))];
    if (
        loading ||
        unique.length < MIN_THRESHOLD_COLORS ||
        unique.length > MAX_SEEDED_THRESHOLD_COLORS
    ) {
        return [...DEFAULT_THRESHOLD_COLORS];
    }
    return sortByBrightness(unique);
}

/**
 * Change the band count without disturbing the colors already chosen. More bands insert a
 * midpoint color into the widest color step; fewer bands drop interior colors from the end, so
 * the first and last colors stay put.
 */
export function resizeBandColors(colors: readonly string[], count: number) {
    if (count === colors.length) return [...colors];
    if (count < colors.length) return [...colors.slice(0, count - 1), colors[colors.length - 1]];
    const rgb = colors.map(parseHex);
    while (rgb.length < count) {
        let widest = 0;
        let widestGap = -1;
        for (let i = 0; i + 1 < rgb.length; i++) {
            const gap = Math.hypot(...rgb[i].map((v, c) => v - rgb[i + 1][c]));
            if (gap > widestGap) {
                widest = i;
                widestGap = gap;
            }
        }
        const [a, b] = [rgb[widest], rgb[widest + 1]];
        rgb.splice(
            widest + 1,
            0,
            a.map((v, c) => Math.round((v + b[c]) / 2))
        );
    }
    return rgb.map(toHex);
}
