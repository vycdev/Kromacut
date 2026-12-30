import assert from 'node:assert/strict';
import test from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import {
    commonImageColors,
    createImageSwatchScanner,
    printedSwatches,
    restoreSoftEdgeColors,
    scanImageSwatches,
    scanSwatchesInTurns,
} from '../src/lib/imageSwatches.ts';
import { formatHexRgb } from '../src/lib/colorSpace.ts';
import { createCenterEdgeWeight } from '../src/lib/regionWeighting.ts';

/** The count as a Map of colors and the plain weight formulas, one sum at a time. */
function referenceSwatches(data: Uint8ClampedArray, width: number, height: number, tile: number) {
    const weightOf = createCenterEdgeWeight(width, height);
    const sums = new Map<string, { count: number; center: number; edge: number }>();
    for (let top = 0; top < height; top += tile) {
        for (let left = 0; left < width; left += tile) {
            for (let y = top; y < Math.min(height, top + tile); y++) {
                for (let x = left; x < Math.min(width, left + tile); x++) {
                    const pixel = data.subarray((y * width + x) * 4, (y * width + x) * 4 + 4);
                    if (pixel[3] === 0) continue;
                    const key = formatHexRgb(pixel[0], pixel[1], pixel[2]) + '/' + pixel[3];
                    const sum = sums.get(key) ?? { count: 0, center: 0, edge: 0 };
                    const weight = { center: 0, edge: 0 };
                    weightOf(x, y, weight);
                    sum.count++;
                    sum.center += weight.center;
                    sum.edge += weight.edge;
                    sums.set(key, sum);
                }
            }
        }
    }
    return sums;
}

for (const [name, levels, cap] of [
    ['few colors', 3, undefined],
    ['thousands of colors, with as many pixels each', 40, 900],
] as const) {
    test(`the scan adds up ${name} exactly as a plain one does`, () => {
        const [width, height, tile] = [150, 90, 64];
        const data = new Uint8ClampedArray(width * height * 4);
        let seed = 11;
        const next = () => (seed = (Math.imul(seed, 48271) >>> 0) % 0x7fffffff);
        for (let i = 0; i < data.length; i++) data[i] = (next() % levels) * (255 / (levels - 1));
        const scanner = createImageSwatchScanner(width, height, cap);
        for (let y = 0; y < height; y += tile) {
            for (let x = 0; x < width; x += tile) {
                const [w, h] = [Math.min(tile, width - x), Math.min(tile, height - y)];
                const pixels = new Uint8ClampedArray(w * h * 4);
                for (let row = 0; row < h; row++) {
                    const start = ((y + row) * width + x) * 4;
                    pixels.set(data.subarray(start, start + w * 4), row * w * 4);
                }
                scanner.addTile(pixels, x, y, w);
            }
        }
        const { swatches } = scanner.finish();
        const sums = referenceSwatches(data, width, height, tile);
        const clear = swatches.filter((swatch) => swatch.isTransparent);
        const visible = swatches.filter((swatch) => !swatch.isTransparent);
        assert.equal(visible.length, Math.min(sums.size, cap ?? Infinity));
        for (const swatch of visible) {
            const sum = sums.get(`${swatch.hex}/${swatch.a}`);
            // Strict: the weights are sums of fractions, so every bit depends on the order.
            assert.deepEqual(
                [swatch.count, swatch.centerWeight, swatch.edgeWeight],
                [sum?.count, sum?.center, sum?.edge]
            );
        }
        // The most counted ones are kept, and of equal ones those that appear first.
        const kept = [...sums].sort((a, b) => b[1].count - a[1].count).slice(0, cap);
        assert.deepEqual(
            new Set(visible.map((swatch) => `${swatch.hex}/${swatch.a}`)),
            new Set(kept.map(([key]) => key))
        );
        const counted = [...sums.values()].reduce((total, sum) => total + sum.count, 0);
        assert.equal(clear[0]?.count, width * height - counted);
    });
}

/** Noise in thousands of colors, some see-through, and the parts of it that were read. */
function noiseImage(width: number, height: number, seed = 1) {
    const pixels = new Uint32Array(width * height);
    for (let i = 0; i < pixels.length; i++) {
        seed = Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + i;
        pixels[i] = seed & (i % 7 ? 0xff1f1f1f : 0x7f0f0f0f);
    }
    const reads: string[] = [];
    const read = (x: number, y: number, w: number, h: number) => {
        reads.push(`${x},${y} ${w}x${h}`);
        const tile = new Uint32Array(w * h);
        for (let row = 0; row < h; row++) {
            const start = (y + row) * width + x;
            tile.set(pixels.subarray(start, start + w), row * w);
        }
        return new Uint8ClampedArray(tile.buffer);
    };
    return { width, height, read, reads };
}

test('a scan in turns counts exactly what whole tiles in one go count', async () => {
    const { width, height, read, reads } = noiseImage(2100, 1100);
    const scanner = createImageSwatchScanner(width, height);
    for (let y = 0; y < height; y += 1024) {
        for (let x = 0; x < width; x += 1024) {
            const [w, h] = [Math.min(1024, width - x), Math.min(1024, height - y)];
            scanner.addTile(read(x, y, w, h), x, y, w);
        }
    }
    const expected = scanner.finish();
    assert.ok(expected.swatches.length > 1000);
    const whole = reads.splice(0);
    const scan = await scanSwatchesInTurns(width, height, read, () => true);
    // Not deepEqual: its message for thousands of colors takes minutes.
    assert.ok(isDeepStrictEqual(scan, expected));
    assert.deepEqual(reads, whole);
});

test('the page gets turns all through a large scan, and only before the end of a small one', async () => {
    // A clock that says every look at it took 9 ms makes the turns countable.
    const { now } = performance;
    let clock = 0;
    performance.now = () => (clock += 9);
    try {
        const turnsOf = async (width: number, height: number) => {
            const { read } = noiseImage(width, height);
            let turns = 0;
            let done = false;
            const count = () => {
                if (done) return;
                turns++;
                setImmediate(count);
            };
            setImmediate(count);
            await scanSwatchesInTurns(width, height, read, () => true);
            done = true;
            return turns;
        };
        const fewest = await turnsOf(1024, 1024);
        assert.ok(fewest <= 2, `${fewest} turns`);
        const turns = await turnsOf(1024, 2048);
        assert.ok(turns >= 32, `${turns} turns`);
    } finally {
        performance.now = now;
    }
});

test('a scan that is no longer wanted stops at its next turn', async () => {
    const image = noiseImage(1024, 9000);
    let wanted = true;
    const read: typeof image.read = (...part) => {
        // A new image arrives while the third tile is counted.
        if (image.reads.length === 2) wanted = false;
        return image.read(...part);
    };
    assert.equal(await scanSwatchesInTurns(1024, 9000, read, () => wanted), null);
    assert.equal(image.reads.length, 3);
});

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
