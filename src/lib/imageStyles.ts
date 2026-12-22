/**
 * Style presets for the 2D image: each repaints the picture by its brightness, so it stays
 * readable when only a few filaments print it. A style runs after the adjustment sliders, which
 * fine-tune the tones it reads, and never changes alpha.
 *
 * It travels inside the adjustments record under `style.` keys, so every edit that reads live
 * adjustments carries it. Versions without styles refuse a history step with an unknown
 * adjustment instead of replaying it wrong, so the keys are only present while a style is on.
 */
import { formatHexRgb, parseHexRgb, srgbLuma, type Rgb } from './colorSpace.ts';
import { readJsonStorage, writeJsonStorage } from './storedPreference.ts';
import { STORAGE_KEYS } from './storageKeys.ts';

export const IMAGE_STYLE_IDS = [
    'blackAndWhite',
    'highContrast',
    'sepia',
    'warm',
    'cool',
    'twoColors',
] as const;
export type ImageStyleId = (typeof IMAGE_STYLE_IDS)[number];

/** The two colors of the Two colors style, as `#rrggbb`. */
export interface StyleColors {
    dark: string;
    light: string;
}

export interface ImageStyle {
    id: ImageStyleId;
    /** Whole percent; 100 replaces the picture's own colors. */
    strength: number;
    /** Two colors only. */
    colors?: StyleColors;
}

export const STYLE_STRENGTH_MIN = 1;
export const STYLE_STRENGTH_MAX = 100;
export const DEFAULT_STYLE_COLORS: StyleColors = { dark: '#0a2989', light: '#f5c860' };

const PREFIX = 'style.';
const DARK_KEY = `${PREFIX}dark`;
const LIGHT_KEY = `${PREFIX}light`;

/** The key that holds a style's strength in the adjustments record. */
export const styleStrengthKey = (id: ImageStyleId) => `${PREFIX}${id}`;
export const isStyleKey = (key: string) => key.startsWith(PREFIX);

function whole(value: unknown, min: number, max: number): number | null {
    return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
        ? value
        : null;
}

const packColor = (hex: string) => {
    const [r, g, b] = parseHexRgb(hex) ?? [0, 0, 0];
    return (r << 16) | (g << 8) | b;
};
const unpackColor = (value: number) =>
    formatHexRgb((value >> 16) & 255, (value >> 8) & 255, value & 255);

/** The style in an adjustments record; undefined without one, null when it is damaged or unknown. */
export function readImageStyle(
    adjustments: Readonly<Record<string, unknown>>
): ImageStyle | null | undefined {
    const keys = Object.keys(adjustments).filter(isStyleKey);
    if (!keys.length) return undefined;
    const ids = IMAGE_STYLE_IDS.filter((id) => keys.includes(styleStrengthKey(id)));
    if (ids.length !== 1) return null;
    const [id] = ids;
    const strength = whole(
        adjustments[styleStrengthKey(id)],
        STYLE_STRENGTH_MIN,
        STYLE_STRENGTH_MAX
    );
    if (strength === null) return null;
    if (id !== 'twoColors') return keys.length === 1 ? { id, strength } : null;
    const dark = whole(adjustments[DARK_KEY], 0, 0xffffff);
    const light = whole(adjustments[LIGHT_KEY], 0, 0xffffff);
    if (keys.length !== 3 || dark === null || light === null) return null;
    return { id, strength, colors: { dark: unpackColor(dark), light: unpackColor(light) } };
}

/** A style as adjustment entries; none without a style. */
export function styleEntries(style: ImageStyle | null | undefined): Record<string, number> {
    if (!style) return {};
    const { id, strength, colors = DEFAULT_STYLE_COLORS } = style;
    return {
        [styleStrengthKey(id)]: strength,
        ...(id === 'twoColors'
            ? { [DARK_KEY]: packColor(colors.dark), [LIGHT_KEY]: packColor(colors.light) }
            : {}),
    };
}

/** The adjustments with `style` in place of the style they had. */
export function withImageStyle(
    adjustments: Readonly<Record<string, number>>,
    style: ImageStyle | null
): Record<string, number> {
    return {
        ...Object.fromEntries(Object.entries(adjustments).filter(([key]) => !isStyleKey(key))),
        ...styleEntries(style),
    };
}

// ---------------------------------------------------------------------------------------------
// Pixels

/** Colors along the brightness range, darkest first; between two, channels blend evenly. */
type Ramp = readonly (readonly [position: number, color: string])[];

const GRAY: Ramp = [
    [0, '#000000'],
    [1, '#ffffff'],
];
const RAMPS: Record<Exclude<ImageStyleId, 'twoColors'>, Ramp> = {
    blackAndWhite: GRAY,
    highContrast: GRAY,
    sepia: [
        [0, '#1a0f08'],
        [0.5, '#8a6545'],
        [1, '#fbebdd'],
    ],
    warm: [
        [0, '#260a05'],
        [0.45, '#b8481f'],
        [0.75, '#f59a4a'],
        [1, '#fff0dc'],
    ],
    cool: [
        [0, '#061a5c'],
        [0.5, '#1c82c8'],
        [1, '#f4faff'],
    ],
};

/** High contrast: darker than this is black, brighter is white, with a steep curve between. */
const CONTRAST_BLACK = 0.2;
const CONTRAST_WHITE = 0.75;

function steepen(brightness: number): number {
    const t = (brightness - CONTRAST_BLACK) / (CONTRAST_WHITE - CONTRAST_BLACK);
    const clamped = Math.max(0, Math.min(1, t));
    return clamped * clamped * (3 - 2 * clamped);
}

/** The style's color at each of the 256 brightness levels, as packed RGB bytes. */
export function styleLookup(style: ImageStyle): Uint8Array {
    const colors = style.colors ?? DEFAULT_STYLE_COLORS;
    const ramp: Ramp =
        style.id === 'twoColors'
            ? [
                  [0, colors.dark],
                  [1, colors.light],
              ]
            : RAMPS[style.id];
    const stops = ramp.map(([position, hex]) => ({
        position,
        rgb: parseHexRgb(hex) ?? ([0, 0, 0] as Rgb),
    }));
    const lookup = new Uint8Array(256 * 3);
    for (let level = 0; level < 256; level++) {
        const brightness = style.id === 'highContrast' ? steepen(level / 255) : level / 255;
        let next = 1;
        while (next < stops.length - 1 && brightness > stops[next].position) next++;
        const from = stops[next - 1];
        const to = stops[next];
        const share = (brightness - from.position) / (to.position - from.position);
        for (let c = 0; c < 3; c++) {
            lookup[level * 3 + c] = Math.round(from.rgb[c] + (to.rgb[c] - from.rgb[c]) * share);
        }
    }
    return lookup;
}

/** Repaints RGBA pixels in place. Alpha and fully transparent pixels stay as they are. */
export function applyImageStyle(data: Uint8ClampedArray, style: ImageStyle): void {
    const lookup = styleLookup(style);
    const { strength } = style;
    const keep = 100 - strength;
    for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] === 0) continue;
        const entry = Math.round(srgbLuma(data[i], data[i + 1], data[i + 2])) * 3;
        if (keep === 0) {
            data[i] = lookup[entry];
            data[i + 1] = lookup[entry + 1];
            data[i + 2] = lookup[entry + 2];
        } else {
            data[i] = Math.round((data[i] * keep + lookup[entry] * strength) / 100);
            data[i + 1] = Math.round((data[i + 1] * keep + lookup[entry + 1] * strength) / 100);
            data[i + 2] = Math.round((data[i + 2] * keep + lookup[entry + 2] * strength) / 100);
        }
    }
}

// ---------------------------------------------------------------------------------------------
// The last picked colors, remembered on this device

export function loadStyleColors(): StyleColors {
    const { dark, light } = (readJsonStorage(STORAGE_KEYS.twoColorStyle) ?? {}) as Partial<
        Record<keyof StyleColors, unknown>
    >;
    const read = (value: unknown, fallback: string) => {
        const rgb = typeof value === 'string' ? parseHexRgb(value) : null;
        return rgb ? formatHexRgb(...rgb) : fallback;
    };
    return {
        dark: read(dark, DEFAULT_STYLE_COLORS.dark),
        light: read(light, DEFAULT_STYLE_COLORS.light),
    };
}

export function saveStyleColors({ dark, light }: StyleColors): void {
    writeJsonStorage(STORAGE_KEYS.twoColorStyle, { dark, light });
}
