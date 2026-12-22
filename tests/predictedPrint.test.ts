import assert from 'node:assert/strict';
import test from 'node:test';

import { predictedPrint } from '../src/lib/predictedPrint.ts';

const RED = [255, 0, 0, 255];
const BLUE = [0, 0, 255, 255];
const image = (width: number, pixels: number[][]) => ({
    width,
    height: pixels.length / width,
    data: new Uint8ClampedArray(pixels.flat()),
});

test('image colors become their predicted print colors, and unpredicted ones stay clear', () => {
    const print = predictedPrint(
        image(2, [RED, BLUE, [255, 0, 0, 0], RED]),
        [{ targetHex: '#ff0000', predictedHex: '#c81e14' }],
        100
    );
    assert.deepEqual(
        [...print.data],
        [200, 30, 20, 255, 0, 0, 0, 0, 200, 30, 20, 0, 200, 30, 20, 255]
    );
});

test('a large image shrinks to the longest side it may have and keeps its layout', () => {
    const pixels = Array.from({ length: 80 * 40 }, (_, i) => (i % 80 < 40 ? RED : BLUE));
    const print = predictedPrint(
        image(80, pixels),
        [
            { targetHex: '#ff0000', predictedHex: '#ff0000' },
            { targetHex: '#0000ff', predictedHex: '#0000ff' },
        ],
        4
    );
    assert.deepEqual([print.width, print.height], [4, 2]);
    assert.deepEqual([...print.data], [RED, RED, BLUE, BLUE, RED, RED, BLUE, BLUE].flat());
});
