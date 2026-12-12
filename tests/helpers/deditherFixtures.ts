import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { logoFixturePath, readPngFixture, testAssetsRoot } from '../imageFixtures.ts';

export interface DeditherFixture {
    name: string;
    width: number;
    height: number;
    rgba: Uint8ClampedArray;
}

export interface DeditherCase {
    key: string;
    fixture: DeditherFixture;
    weight: number;
    passes: number;
}

export const deditherGoldensPath = resolve(testAssetsRoot, 'dedither-goldens.json');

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

function synthetic(
    name: string,
    width: number,
    height: number,
    pixel: (x: number, y: number) => [number, number, number, number]
): DeditherFixture {
    const rgba = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) rgba.set(pixel(x, y), (y * width + x) * 4);
    }
    return { name, width, height, rgba };
}

function palettePicker(seed: number, colors: Array<[number, number, number, number]>) {
    const random = mulberry32(seed);
    return () => colors[Math.floor(random() * colors.length)];
}

const BAYER_4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/** Image fixtures plus synthetic patterns chosen to produce many ties and edge cases. */
export function deditherFixtures(): DeditherFixture[] {
    const png = (name: string, path: string): DeditherFixture => {
        const image = readPngFixture(path);
        return {
            name,
            width: image.width,
            height: image.height,
            rgba: new Uint8ClampedArray(image.rgba),
        };
    };
    const noise = palettePicker(68, [
        [20, 40, 90, 255],
        [230, 120, 30, 255],
        [250, 250, 250, 255],
    ]);
    // Same RGB with different alpha, and transparent pixels with different RGB, are distinct.
    const alpha = palettePicker(681, [
        [200, 30, 30, 255],
        [200, 30, 30, 128],
        [0, 0, 0, 0],
        [255, 255, 255, 0],
    ]);
    const tiny = palettePicker(6868, [
        [0, 0, 0, 255],
        [255, 255, 255, 255],
    ]);
    return [
        png('logo', logoFixturePath),
        png('rocco', resolve(testAssetsRoot, 'rocco__source.png')),
        synthetic('ordered-dither', 96, 64, (x, y) =>
            (x / 96) * 16 > BAYER_4[(y & 3) * 4 + (x & 3)] ? [230, 120, 30, 255] : [20, 40, 90, 255]
        ),
        synthetic('noise-3', 80, 60, noise),
        synthetic('alpha', 32, 24, alpha),
        synthetic('1x1', 1, 1, tiny),
        synthetic('1x7', 1, 7, tiny),
        synthetic('7x1', 7, 1, tiny),
        synthetic('2x2', 2, 2, tiny),
    ];
}

export function deditherCases(fixtures = deditherFixtures()): DeditherCase[] {
    const cases: DeditherCase[] = [];
    for (const fixture of fixtures) {
        const small = fixture.width * fixture.height <= 10_000;
        for (const weight of [1, 4, 8, 9]) {
            for (const passes of small ? [1, 3, 10] : [1, 3]) {
                cases.push({
                    key: `${fixture.name} w${weight} p${passes}`,
                    fixture,
                    weight,
                    passes,
                });
            }
        }
    }
    return cases;
}

export function rgbaDigest(rgba: Uint8ClampedArray): string {
    return createHash('sha256').update(rgba).digest('hex');
}
