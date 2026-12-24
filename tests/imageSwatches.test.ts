import assert from 'node:assert/strict';
import test from 'node:test';
import {
    commonImageColors,
    printedSwatches,
    restoreSoftEdgeColors,
    scanImageSwatches,
} from '../src/lib/imageSwatches.ts';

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

/** One pixel as a browser canvas hands it back: stored multiplied by alpha, in whole steps. */
function canvasPixel(r: number, g: number, b: number, a: number): number[] {
    const stored = (channel: number) =>
        a === 0 ? 0 : Math.round((Math.round((channel * a) / 255) * 255) / a);
    return [stored(r), stored(g), stored(b), a];
}

test('soft edges print in the color they were drawn in', () => {
    const drawn = [
        [0xe0, 0x35, 0x43],
        [0x23, 0x5f, 0xa8],
        [0xf2, 0xc1, 0x3d],
    ];
    const pixels = drawn.flatMap(([r, g, b]) =>
        [255, 255, 255, 250, 200, 128, 90, 40, 20, 12, 0].flatMap((a) => canvasPixel(r, g, b, a))
    );
    const data = new Uint8ClampedArray(pixels);
    const before = data.slice();
    const scan = scanImageSwatches(data, data.length / 4, 1);
    assert.ok(new Set(scan.swatches.map(({ hex }) => hex)).size > 10);

    const printed = printedSwatches(scan.swatches);
    assert.deepEqual(printed.map(({ hex }) => hex).sort(), ['#235fa8', '#e03543', '#f2c13d']);
    assert.deepEqual(
        printed.map(({ count }) => count),
        [10, 10, 10]
    );

    const restored = restoreSoftEdgeColors(data);
    assert.deepEqual(data, before);
    for (let i = 0; i < data.length; i += 4) {
        assert.equal(restored[i + 3], data[i + 3]);
        if (data[i + 3] === 0) continue;
        assert.deepEqual([...restored.slice(i, i + 3)], drawn[Math.floor(i / 44)]);
    }
});

test('a shape without solid pixels prints in one color', () => {
    for (const opacity of [230, 204, 179, 153, 128, 77]) {
        for (const [r, g, b] of [
            [0xf6, 0xd6, 0xde],
            [0xe0, 0x35, 0x43],
            [0x23, 0x5f, 0xa8],
        ]) {
            const data = new Uint8ClampedArray(
                Array.from({ length: 16 }, (_, level) =>
                    canvasPixel(r, g, b, Math.round((opacity * (level + 1)) / 16))
                ).flat()
            );
            assert.equal(printedSwatches(scanImageSwatches(data, 16, 1).swatches).length, 1);
            assert.equal(
                new Set(
                    scanImageSwatches(restoreSoftEdgeColors(data), 16, 1).swatches.map((s) => s.hex)
                ).size,
                1
            );
        }
    }
});

test('soft edges keep colors that differ from every other one', () => {
    const swatch = (hex: string, a: number) => ({ hex, a, count: 1, isTransparent: false });
    const colors = [swatch('#808080', 255), swatch('#838080', 100), swatch('#828080', 100)];
    // At this opacity a stored step is 2.55 levels: three levels apart is another color.
    assert.deepEqual(
        printedSwatches(colors).map(({ hex }) => hex),
        ['#808080', '#838080']
    );
    // Without a more solid color to go by, equally transparent ones stay as they are.
    assert.equal(printedSwatches(colors.slice(1)).length, 2);
});

test('restoring soft edges leaves other pictures untouched', () => {
    const solid = new Uint8ClampedArray([10, 20, 30, 255, 11, 20, 30, 255, 0, 0, 0, 0]);
    assert.equal(restoreSoftEdgeColors(solid), solid);
    const exact = new Uint8ClampedArray([255, 0, 0, 255, 255, 0, 0, 90]);
    assert.equal(restoreSoftEdgeColors(exact), exact);
});
