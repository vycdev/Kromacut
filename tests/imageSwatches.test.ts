import assert from 'node:assert/strict';
import test from 'node:test';
import { commonImageColors, printedSwatches, scanImageSwatches } from '../src/lib/imageSwatches.ts';

test('common image colors rank by pixels and keep every color of a small palette', () => {
    const colors = [
        { hex: '#202020', count: 5 },
        { hex: '#d11f26', count: 40 },
        { hex: '#212121', count: 9 },
    ];
    assert.deepEqual(commonImageColors(colors, 8), ['#d11f26', '#212121', '#202020']);
    assert.deepEqual(commonImageColors([], 8), []);
});

test('common image colors of a photo skip near-identical shades', () => {
    // Noisy areas of nine colors, so thousands of exact colors; the darkest area is the largest.
    const areas: [number, number, number, number][] = [
        [32, 32, 36, 90],
        [60, 110, 190, 60],
        [230, 230, 235, 50],
        [200, 50, 45, 40],
        [60, 150, 80, 30],
        [245, 205, 60, 25],
        [130, 85, 50, 20],
        [150, 90, 180, 15],
        [240, 150, 180, 4],
    ];
    const width = 100;
    const height = areas.reduce((sum, area) => sum + area[3], 0);
    const data = new Uint8ClampedArray(width * height * 4);
    let seed = 7;
    const noise = () => {
        seed = (seed * 1103515245 + 12345) % 2 ** 31;
        return Math.floor((seed / 2 ** 31) * 9) - 4;
    };
    let i = 0;
    for (const [r, g, b, rows] of areas) {
        for (let n = 0; n < rows * width; n++, i += 4) {
            data.set([r + noise(), g + noise(), b + noise(), 255], i);
        }
    }
    const { swatches } = scanImageSwatches(data, width, height);
    assert.ok(swatches.length > 4000);

    const common = commonImageColors(swatches, 8);
    assert.equal(common.length, 8);
    const known = new Set(swatches.map((swatch) => swatch.hex));
    common.forEach((color, index) => {
        // Each is a real color of the image, from the area with that rank.
        assert.ok(known.has(color));
        const channels = [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16));
        for (let c = 0; c < 3; c++) {
            assert.ok(Math.abs(channels[c] - areas[index][c]) <= 4, `${index}: ${color}`);
        }
    });
});

test('printed colors ignore how transparent a pixel is', () => {
    const swatch = (hex: string, a: number, count: number) => ({
        hex,
        a,
        count,
        centerWeight: count / 2,
        edgeWeight: count / 4,
        isTransparent: a === 0,
    });
    assert.deepEqual(
        printedSwatches([
            swatch('#000000', 96, 4),
            swatch('#c83c32', 255, 20),
            swatch('#000000', 255, 40),
            swatch('#000000', 0, 90),
            swatch('#ffffff', 128, 2),
        ]),
        [
            { ...swatch('#000000', 255, 44), centerWeight: 22, edgeWeight: 11 },
            swatch('#c83c32', 255, 20),
            swatch('#ffffff', 255, 2),
        ]
    );
});
