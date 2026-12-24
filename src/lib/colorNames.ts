/**
 * Plain color names for filaments without a name of their own ("Olive" for #787453). They are
 * only shown: a suggested name never enters a profile, a project or an export. React-free, and
 * the names themselves live in the `printing` catalogs under `colorNames`.
 */
import { parseHexRgb } from './colorSpace.ts';
import { deltaE2000Lab, rgbToLab } from './colorDifference.ts';

/** One reference color per name; a color takes the name of the nearest one (ΔE00). */
export const COLOR_NAME_REFERENCES = {
    black: ['#000000', '#1a1a1a'],
    charcoal: ['#36383b'],
    gray: ['#6e6e6e', '#8c8c8c'],
    lightGray: ['#b0b2b4', '#cfd0d1'],
    white: ['#ffffff', '#f2f2f0'],
    cream: ['#f6efd6'],
    sand: ['#cbc2a6', '#a99e82'],
    tan: ['#c9a27a'],
    mocha: ['#8b7658'],
    brown: ['#6b4226', '#8a4f28'],
    darkBrown: ['#38251a', '#54483a'],
    olive: ['#757148', '#5c5a2c'],
    red: ['#d11f26', '#e8392f'],
    darkRed: ['#7a1620'],
    coral: ['#f0755f'],
    orange: ['#f07818', '#ff9a2e'],
    peach: ['#f8c3a0'],
    gold: ['#c8982c'],
    yellow: ['#f8d820', '#ffee58'],
    lightYellow: ['#fbf09a'],
    lime: ['#a8d832', '#7ed321'],
    green: ['#2e9e40', '#5fa85a', '#668c34'],
    darkGreen: ['#1d4a2b', '#41611c'],
    mint: ['#a6e3c4'],
    teal: ['#15807e'],
    turquoise: ['#36c5c3'],
    lightBlue: ['#90c6ee', '#b9d9f2'],
    blue: ['#1f5fd0', '#2f8ae0', '#0000ff'],
    navy: ['#16264f'],
    blueGray: ['#64798d'],
    lavender: ['#b9a8de'],
    purple: ['#6d38a2', '#8e4fc4'],
    magenta: ['#c8288c', '#e0409f'],
    pink: ['#f39ab8', '#f7c4d4'],
} as const satisfies Record<string, readonly string[]>;

export type ColorNameKey = keyof typeof COLOR_NAME_REFERENCES;

const toLab = (hex: string) => {
    const rgb = parseHexRgb(hex);
    return rgb ? rgbToLab(rgb) : null;
};

const REFERENCES = (Object.keys(COLOR_NAME_REFERENCES) as ColorNameKey[]).flatMap((key) =>
    COLOR_NAME_REFERENCES[key].map((hex) => ({ key, lab: toLab(hex)! }))
);

/** The nearest color name for a hex color, or null when it is not one. */
export function colorNameKey(hex: string): ColorNameKey | null {
    const lab = toLab(hex);
    if (!lab) return null;
    let best = REFERENCES[0];
    let bestDistance = Infinity;
    for (const reference of REFERENCES) {
        const distance = deltaE2000Lab(lab, reference.lab);
        if (distance < bestDistance) {
            best = reference;
            bestDistance = distance;
        }
    }
    return best.key;
}
