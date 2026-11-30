import { resolve } from 'node:path';
import {
    enforcePaletteSizeAsync,
    kmeansImageData,
    mapImageToPalette,
    medianCutImageData,
    octreeImageData,
    posterizeImageData,
    wuImageData,
    type AlgoOptions,
} from '../../src/lib/algorithms.ts';
import type { PaletteGap } from '../../src/lib/paletteMapping.ts';
import { logoFixturePath, readPngFixture, testAssetsRoot } from '../imageFixtures.ts';
import { rgbaDigest } from './deditherFixtures.ts';

export const quantizeGoldensPath = resolve(testAssetsRoot, 'quantize-goldens.json');

export interface QuantizeFixture {
    name: string;
    width: number;
    height: number;
    rgba: Uint8ClampedArray;
}

function mulberry32(seed: number) {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/**
 * A noisy image with partial and full transparency. Some transparent pixels share an RGB with
 * opaque ones: the Auto step recolors those too, so a port must as well.
 */
export function noisyFixture(
    name: string,
    width: number,
    height: number,
    seed: number,
    colorCount: number
): QuantizeFixture {
    const random = mulberry32(seed);
    const colors = Array.from({ length: colorCount }, () => [
        Math.floor(random() * 256),
        Math.floor(random() * 256),
        Math.floor(random() * 256),
    ]);
    const rgba = new Uint8ClampedArray(width * height * 4);
    for (let p = 0; p < width * height; p++) {
        const roll = random();
        const [r, g, b] =
            roll < 0.6
                ? colors[Math.floor(random() * colors.length)]
                : [random() * 256, random() * 256, random() * 256].map(Math.floor);
        const alphaRoll = random();
        const a = alphaRoll < 0.08 ? 0 : alphaRoll < 0.14 ? 1 + Math.floor(random() * 254) : 255;
        rgba.set([r, g, b, a], p * 4);
    }
    return { name, width, height, rgba };
}

/** The sample images plus noisy synthetic ones with transparency. */
export function quantizeFixtures(): QuantizeFixture[] {
    const png = (name: string, path: string): QuantizeFixture => {
        const image = readPngFixture(path);
        return {
            name,
            width: image.width,
            height: image.height,
            rgba: new Uint8ClampedArray(image.rgba),
        };
    };
    return [
        png('logo', logoFixturePath),
        png('rocco', resolve(testAssetsRoot, 'rocco__source.png')),
        noisyFixture('noise', 97, 61, 0x5155, 24),
        noisyFixture('few', 23, 17, 0x5156, 5),
        { name: 'empty', width: 0, height: 0, rgba: new Uint8ClampedArray(0) },
        { name: 'clear', width: 3, height: 2, rgba: new Uint8ClampedArray(24) },
    ];
}

/** A 30-color filament palette and a 4-color one, as fixed-palette targets. */
export const QUANTIZE_PALETTES: Record<string, string[]> = {
    p4: ['#F44336', '#2196F3', '#4CAF50', '#FFEB3B'],
    p30: Array.from({ length: 30 }, (_, i) => {
        const r = (i * 97 + 13) % 256;
        const g = (i * 53 + 101) % 256;
        const b = (i * 29 + 200) % 256;
        return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
    }),
};

type Algorithm = (data: ImageData, weight: number, opts?: AlgoOptions) => Promise<ImageData>;

export const QUANTIZERS: Record<string, Algorithm> = {
    kmeans: kmeansImageData,
    wu: wuImageData,
    'median-cut': medianCutImageData,
    octree: octreeImageData,
    posterize: posterizeImageData,
};

export interface QuantizeCase {
    key: string;
    fixture: QuantizeFixture;
    /** Runs the case on `data` in place; returns the palette gap when the case measures one. */
    run: (data: ImageData, opts: AlgoOptions) => Promise<PaletteGap | null>;
}

/** The quantize steps the app runs, on every fixture. */
export function quantizeCases(fixtures = quantizeFixtures()): QuantizeCase[] {
    const cases: QuantizeCase[] = [];
    for (const fixture of fixtures) {
        const large = fixture.width * fixture.height > 100_000;
        for (const [name, quantize] of Object.entries(QUANTIZERS)) {
            for (const weight of large ? [4, 64] : [2, 4, 16, 64, 256]) {
                cases.push({
                    key: `${fixture.name} ${name} w${weight}`,
                    fixture,
                    run: async (data, opts) => {
                        await quantize(data, weight, opts);
                        return null;
                    },
                });
            }
            // Auto: the algorithm at its automatic weight, then the Ward merge to the count.
            cases.push({
                key: `${fixture.name} ${name} auto 8`,
                fixture,
                run: async (data, opts) => {
                    await quantize(data, name === 'median-cut' ? 128 : 64, opts);
                    await enforcePaletteSizeAsync(data, 8, undefined, opts);
                    return null;
                },
            });
        }
        for (const target of large ? [16] : [2, 5, 16, 256]) {
            cases.push({
                key: `${fixture.name} ward ${target}`,
                fixture,
                run: async (data, opts) => {
                    await enforcePaletteSizeAsync(data, target, undefined, opts);
                    return null;
                },
            });
        }
        for (const [paletteName, palette] of Object.entries(QUANTIZE_PALETTES)) {
            cases.push({
                key: `${fixture.name} map ${paletteName}`,
                fixture,
                run: async (data, opts) => {
                    let gap: PaletteGap | null = null;
                    await mapImageToPalette(data, palette, {
                        ...opts,
                        onPaletteGap: (measured) => (gap = measured),
                    });
                    return gap;
                },
            });
            cases.push({
                key: `${fixture.name} kmeans map ${paletteName}`,
                fixture,
                run: async (data, opts) => {
                    await kmeansImageData(data, 64, opts);
                    await mapImageToPalette(data, palette, opts);
                    return null;
                },
            });
        }
    }
    return cases;
}

/** Runs a case on a copy of its fixture; the digest covers the pixels and the palette gap. */
export async function runQuantizeCase(c: QuantizeCase, opts: AlgoOptions = {}) {
    const data = {
        data: new Uint8ClampedArray(c.fixture.rgba),
        width: c.fixture.width,
        height: c.fixture.height,
    } as ImageData;
    const gap = await c.run(data, opts);
    return { pixels: data.data, digest: rgbaDigest(data.data), gap };
}
