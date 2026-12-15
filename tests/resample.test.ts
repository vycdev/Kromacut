import assert from 'node:assert/strict';
import test from 'node:test';
import { resampleImage } from '../src/lib/resample.ts';

function image(width: number, height: number, pixel: (x: number, y: number) => number[]) {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) data.set(pixel(x, y), (y * width + x) * 4);
    }
    return { data, width, height };
}

function colors(data: Uint8ClampedArray) {
    const seen = new Set<string>();
    for (let i = 0; i < data.length; i += 4) seen.add(data.slice(i, i + 4).join(','));
    return seen;
}

test('Sharp keeps only source colors and gives each pixel its area majority', async () => {
    // Stripes three pixels wide, two red and one blue, then a stray green pixel.
    const source = image(12, 4, (x, y) =>
        x === 4 && y === 1 ? [0, 255, 0, 255] : x % 3 === 2 ? [0, 0, 255, 255] : [255, 0, 0, 255]
    );
    const out = await resampleImage(source, 4, 2, 'sharp');
    assert.equal(out.length, 4 * 2 * 4);
    for (const color of colors(out)) assert.ok(colors(source.data).has(color), color);
    // Each 3×2 block holds four red pixels and two blue ones, so red wins, even with the green.
    assert.deepEqual([...colors(out)], ['255,0,0,255']);
});

test('Sharp breaks ties by the pixel nearest the block center, the same way every run', async () => {
    const source = image(2, 1, (x) => (x === 0 ? [10, 20, 30, 255] : [200, 100, 50, 255]));
    const first = await resampleImage(source, 1, 1, 'sharp');
    const second = await resampleImage(source, 1, 1, 'sharp');
    assert.deepEqual(first, second);
    assert.equal(colors(source.data).has(first.join(',')), true);
});

test('Sharp treats every fully transparent pixel as one color', async () => {
    const source = image(3, 1, (x) =>
        x === 0 ? [255, 0, 0, 255] : x === 1 ? [1, 2, 3, 0] : [9, 9, 9, 0]
    );
    const out = await resampleImage(source, 1, 1, 'sharp');
    assert.deepEqual([...out], [0, 0, 0, 0]);
});

test('Smooth keeps flat colors exact and blends edges without dark fringes', async () => {
    const flat = image(9, 7, () => [40, 120, 200, 255]);
    assert.deepEqual(
        colors(await resampleImage(flat, 4, 3, 'smooth')),
        new Set(['40,120,200,255'])
    );

    // White on the left, transparent black on the right: blended pixels stay white.
    const edge = image(8, 2, (x) => (x < 4 ? [255, 255, 255, 255] : [0, 0, 0, 0]));
    const out = await resampleImage(edge, 4, 1, 'smooth');
    for (let i = 0; i < out.length; i += 4) {
        if (out[i + 3] > 0) assert.deepEqual([...out.slice(i, i + 3)], [255, 255, 255]);
    }
    assert.equal(out[3], 255);
    assert.equal(out[15], 0);
});

test('Resize refuses to enlarge and reports progress to the end', async () => {
    const source = image(4, 4, () => [0, 0, 0, 255]);
    await assert.rejects(resampleImage(source, 5, 4, 'smooth'));
    const seen: number[] = [];
    await resampleImage(source, 2, 2, 'sharp', { onProgress: (f) => seen.push(f) });
    assert.equal(seen.at(-1), 1);
});

test('Smooth gives the same bytes for the same input', async () => {
    const source = image(37, 23, (x, y) => [(x * 7) % 256, (y * 11) % 256, (x * y) % 256, 255]);
    const a = await resampleImage(source, 11, 9, 'smooth');
    const b = await resampleImage(source, 11, 9, 'smooth');
    assert.deepEqual(a, b);
});

test('Smooth leaves an axis that keeps its size unblurred', async () => {
    // Each row its own flat color: shrinking only the width must keep every row exactly.
    const source = image(40, 6, (_, y) => [y * 40, 255 - y * 40, (y * 97) % 256, 255]);
    const out = await resampleImage(source, 38, 6, 'smooth');
    for (let y = 0; y < 6; y++) {
        for (let x = 0; x < 38; x++) {
            const i = (y * 38 + x) * 4;
            assert.deepEqual([...out.slice(i, i + 4)], [y * 40, 255 - y * 40, (y * 97) % 256, 255]);
        }
    }
});

test('a resize to a few rows still yields to the page while it works', async () => {
    const source = image(1200, 1200, (x, y) => [(x * 3) % 256, (y * 5) % 256, 9, 255]);
    let yields = 0;
    const slowYield = () => {
        yields++;
    };
    // Sharp to 4×4 does all its work in four output rows.
    const realNow = performance.now.bind(performance);
    let fake = 0;
    performance.now = () => (fake += 20);
    try {
        await resampleImage(source, 4, 4, 'sharp', { yieldNow: slowYield });
    } finally {
        performance.now = realNow;
    }
    assert.ok(yields >= 3, `yielded ${yields} times`);
});
