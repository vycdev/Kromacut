/**
 * Shared color math: hex parsing and formatting, the sRGB transfer functions, CIE Lab (D65),
 * luma, CIE76 distance and light-space compositing. CIEDE2000 lives in `colorDifference.ts`.
 *
 * RGB values shown in the UI are sRGB-encoded display values on the 0–255 scale. Convert them to
 * linear light before applying physical transmission or opacity calculations.
 *
 * Several features once carried their own copies of these helpers. Where a copy computed
 * something different it stays here as a named variant (`paletteColorLab`, `bt601Luma`), so a
 * change to one feature's numbers is always a deliberate choice.
 */

export type Lab = { L: number; a: number; b: number };
export type Rgb = [number, number, number];

const HEX_RGB = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;

/**
 * Parse `#rgb` or `#rrggbb` (the `#` is optional, surrounding whitespace is ignored) into 0–255
 * channels. Anything else, including `#rrggbbaa`, returns null rather than NaN channels.
 */
export function parseHexRgb(hex: string): Rgb | null {
    const match = HEX_RGB.exec(hex.trim());
    if (!match) return null;
    const digits = match[1];
    if (digits.length === 3) {
        return [
            Number.parseInt(digits[0] + digits[0], 16),
            Number.parseInt(digits[1] + digits[1], 16),
            Number.parseInt(digits[2] + digits[2], 16),
        ];
    }
    const value = Number.parseInt(digits, 16);
    return [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];
}

/** Two lowercase hex digits for one channel, rounded and clamped to 0–255. */
export function formatHexByte(value: number): string {
    return Math.round(Math.max(0, Math.min(255, value)))
        .toString(16)
        .padStart(2, '0');
}

/** Lowercase `#rrggbb`; each channel is rounded and clamped to 0–255. */
export function formatHexRgb(r: number, g: number, b: number): string {
    return `#${formatHexByte(r)}${formatHexByte(g)}${formatHexByte(b)}`;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function linearize(channel: number): number {
    const normalized = channel / 255;
    return normalized <= 0.04045 ? normalized / 12.92 : Math.pow((normalized + 0.055) / 1.055, 2.4);
}

export function srgbChannelToLinear(channel: number): number {
    return linearize(clamp(channel, 0, 255));
}

const linearBytes = Float64Array.from({ length: 256 }, (_, i) => linearize(i));
const labF = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);

/** CIE Lab (D65) of an sRGB triplet; see `srgbChannelsToLab`. */
export function rgbToLab([r, g, b]: Rgb): Lab {
    return srgbChannelsToLab(r, g, b);
}

/**
 * Convert sRGB channels to CIE Lab (D65) without allocating a temporary tuple. This is the
 * canonical conversion: Auto-paint, appearance fitting, color heights and Next Best Color use it.
 * The dark segment uses κ = 903.3, i.e. `(κt + 16) / 116`.
 */
export function srgbChannelsToLab(r: number, g: number, b: number): Lab {
    let rl = r / 255;
    let gl = g / 255;
    let bl = b / 255;

    rl = rl > 0.04045 ? Math.pow((rl + 0.055) / 1.055, 2.4) : rl / 12.92;
    gl = gl > 0.04045 ? Math.pow((gl + 0.055) / 1.055, 2.4) : gl / 12.92;
    bl = bl > 0.04045 ? Math.pow((bl + 0.055) / 1.055, 2.4) : bl / 12.92;

    rl *= 100;
    gl *= 100;
    bl *= 100;

    const x = rl * 0.4124564 + gl * 0.3575761 + bl * 0.1804375;
    const y = rl * 0.2126729 + gl * 0.7151522 + bl * 0.072175;
    const z = rl * 0.0193339 + gl * 0.119192 + bl * 0.9503041;

    const refX = 95.047;
    const refY = 100.0;
    const refZ = 108.883;

    let xr = x / refX;
    let yr = y / refY;
    let zr = z / refZ;

    const epsilon = 0.008856;
    const kappa = 903.3;

    xr = xr > epsilon ? Math.cbrt(xr) : (kappa * xr + 16) / 116;
    yr = yr > epsilon ? Math.cbrt(yr) : (kappa * yr + 16) / 116;
    zr = zr > epsilon ? Math.cbrt(zr) : (kappa * zr + 16) / 116;

    return {
        L: 116 * yr - 16,
        a: 500 * (xr - yr),
        b: 200 * (yr - zr),
    };
}

/** Convert CIE Lab (D65) to clamped sRGB. Preserve fractions for continuous model blending. */
export function labToRgb({ L, a, b }: Lab, quantize = true): Rgb {
    const fy = (L + 16) / 116;
    const fx = a / 500 + fy;
    const fz = fy - b / 200;
    const epsilon = 0.008856;
    const kappa = 903.3;
    const inverse = (value: number) => {
        const cube = value ** 3;
        return cube > epsilon ? cube : (116 * value - 16) / kappa;
    };

    const x = (95.047 * inverse(fx)) / 100;
    const y = (100 * inverse(fy)) / 100;
    const z = (108.883 * inverse(fz)) / 100;
    const linear = [
        x * 3.2404542 + y * -1.5371385 + z * -0.4985314,
        x * -0.969266 + y * 1.8760108 + z * 0.041556,
        x * 0.0556434 + y * -0.2040259 + z * 1.0572252,
    ];
    const encode = (value: number) => {
        const srgb = value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055;
        const channel = Math.max(0, Math.min(1, srgb)) * 255;
        return quantize ? Math.round(channel) : channel;
    };
    return [encode(linear[0]), encode(linear[1]), encode(linear[2])];
}

/**
 * Palette mapping and edge cleanup's Lab variant: the dark segment uses the rounded slope 7.787
 * instead of κ / 116 = 7.78706… and the XYZ scaling differs in the last bits. The values differ
 * from `srgbChannelsToLab` by at most 3e-4, but that is enough to flip near ties between dark
 * palette colors (pinned in tests/colorMathGoldens.test.ts), so the mapping keeps this variant to
 * avoid changing quantized images.
 */
export function paletteColorLab(
    red: number,
    green: number,
    blue: number
): [number, number, number] {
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
        clamped <= 0.0031308 ? clamped * 12.92 : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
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
        foregroundLinear * (1 - clampedTransmission) + backgroundLinear * clampedTransmission
    );
}

/**
 * Rec. 709 luma of gamma-encoded sRGB channels: `0.2126 r + 0.7152 g + 0.0722 b`. It is not
 * linear-light luminance. The result is on the channels' own scale: 0–255 channels give 0–255,
 * channels already divided by 255 give 0–1. Divide before or after to match a caller's existing
 * arithmetic: the two orders can differ in the last bit, which can reorder equal-luma colors.
 */
export function srgbLuma(r: number, g: number, b: number): number {
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * Rec. 601 luma, `0.299 r + 0.587 g + 0.114 b`, on the channels' own scale. Only the grayscale
 * quantizer for very small palettes uses it; changing it would change those images.
 */
export function bt601Luma(r: number, g: number, b: number): number {
    return 0.299 * r + 0.587 * g + 0.114 * b;
}

/** Squared CIE76 distance between two Lab colors. */
export function deltaE76Squared(left: Lab, right: Lab): number {
    const dL = left.L - right.L;
    const da = left.a - right.a;
    const db = left.b - right.b;
    return dL * dL + da * da + db * db;
}

/** CIE76 color difference: the Euclidean distance between two Lab colors. */
export function deltaE76(left: Lab, right: Lab): number {
    return Math.sqrt(deltaE76Squared(left, right));
}
