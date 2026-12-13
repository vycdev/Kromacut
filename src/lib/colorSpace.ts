/**
 * sRGB transfer functions and light-space compositing helpers.
 *
 * RGB values shown in the UI are sRGB-encoded display values. Convert them to
 * linear light before applying physical transmission or opacity calculations.
 */

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function linearize(channel: number): number {
    const normalized = channel / 255;
    return normalized <= 0.04045
        ? normalized / 12.92
        : Math.pow((normalized + 0.055) / 1.055, 2.4);
}

export function srgbChannelToLinear(channel: number): number {
    return linearize(clamp(channel, 0, 255));
}

const linearBytes = Float64Array.from({ length: 256 }, (_, i) => linearize(i));
const labF = (t: number) => t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;

// Palette mapping and edge cleanup use 7.787 in the dark segment. Auto-paint
// uses a slightly different D65 conversion, which can change near ties.
export function paletteColorLab(red: number, green: number, blue: number): [number, number, number] {
    const r = linearBytes[red] ?? linearize(red);
    const g = linearBytes[green] ?? linearize(green);
    const b = linearBytes[blue] ?? linearize(blue);
    const fx = labF((r * 0.4124564 + g * 0.3575761 + b * 0.1804375) / 0.95047);
    const fy = labF(r * 0.2126729 + g * 0.7151522 + b * 0.072175);
    const fz = labF((r * 0.0193339 + g * 0.119192 + b * 0.9503041) / 1.08883);
    return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

export function linearChannelToSrgb(channel: number): number {
    const clamped = clamp(channel, 0, 1);
    const normalized =
        clamped <= 0.0031308
            ? clamped * 12.92
            : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
    return normalized * 255;
}

/**
 * Composite a transmissive foreground over a background. `transmission` is
 * the fraction of background light that passes through the foreground.
 */
export function blendSrgbChannel(
    background: number,
    foreground: number,
    transmission: number
): number {
    const clampedTransmission = clamp(transmission, 0, 1);
    const backgroundLinear = srgbChannelToLinear(background);
    const foregroundLinear = srgbChannelToLinear(foreground);
    return linearChannelToSrgb(
        foregroundLinear * (1 - clampedTransmission) +
            backgroundLinear * clampedTransmission
    );
}
