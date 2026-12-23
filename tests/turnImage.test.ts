import assert from 'node:assert/strict';
import test from 'node:test';
import { turnPixels, type ImageTurn } from '../src/lib/turnImage.ts';

/** A 3×2 image whose pixels are numbered 1 to 6. */
const source = {
    data: new Uint8ClampedArray([1, 2, 3, 4, 5, 6].flatMap((n) => [n, n * 10, 0, 255])),
    width: 3,
    height: 2,
};

const numbers = (turn: ImageTurn, image = source) => {
    const { data, width, height } = turnPixels(image, turn);
    return Array.from({ length: height }, (_, y) =>
        Array.from({ length: width }, (_, x) => data[(y * width + x) * 4])
    );
};

test('turning an image moves every pixel to its place', () => {
    assert.deepEqual(numbers('rotateRight'), [
        [4, 1],
        [5, 2],
        [6, 3],
    ]);
    assert.deepEqual(numbers('rotateLeft'), [
        [3, 6],
        [2, 5],
        [1, 4],
    ]);
    assert.deepEqual(numbers('flipHorizontal'), [
        [3, 2, 1],
        [6, 5, 4],
    ]);
    assert.deepEqual(numbers('flipVertical'), [
        [4, 5, 6],
        [1, 2, 3],
    ]);
    const back = turnPixels(turnPixels(source, 'rotateRight'), 'rotateLeft');
    assert.deepEqual(back, source);
});
