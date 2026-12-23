import assert from 'node:assert/strict';
import test from 'node:test';

import { spotlightColor } from '../src/lib/colorSpotlight.ts';

const image = (width: number, height: number, colorAt: (pixel: number) => number[]) => {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let pixel = 0; pixel < width * height; pixel++) data.set(colorAt(pixel), pixel * 4);
    return { width, height, data };
};
const pixels = (data: Uint8ClampedArray) =>
    Array.from({ length: data.length / 4 }, (_, i) => [...data.subarray(i * 4, i * 4 + 4)]);

test('only the chosen color keeps its color, and transparent pixels stay clear', () => {
    const colors = [
        [10, 20, 30, 255],
        [200, 100, 50, 255],
        [0, 0, 0, 0],
    ];
    const lit = spotlightColor(
        image(3, 1, (pixel) => colors[pixel]),
        '#0a141e',
        100
    )!;
    const [chosen, other, clear] = pixels(lit.data);
    assert.deepEqual(chosen, [10, 20, 30, 255]);
    assert.ok(other[0] === other[1] && other[1] === other[2] && other[0] > 200);
    assert.deepEqual(clear, [0, 0, 0, 0]);
});

test('a single pixel of the color survives shrinking a large image', () => {
    const source = image(64, 32, (pixel) => (pixel === 777 ? [255, 0, 0, 255] : [9, 9, 9, 255]));
    const small = spotlightColor(source, '#ff0000', 8)!;
    assert.deepEqual([small.width, small.height], [8, 4]);
    const lit = pixels(small.data).filter(([r, g]) => r === 255 && g === 0);
    assert.equal(lit.length, 1);
});
