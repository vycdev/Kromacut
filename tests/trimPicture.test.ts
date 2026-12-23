import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contentBox, framedBox } from '../src/lib/trimPicture.ts';

/** Finds the content of a picture that is empty except for the given pixels. */
const find = (width: number, height: number, drawn: Array<[number, number]>) => {
    const pixels = new Uint8ClampedArray(width * height * 4);
    for (const [x, y] of drawn) pixels[(y * width + x) * 4 + 3] = 1;
    return contentBox(width, height, (y, rows) =>
        pixels.subarray(y * width * 4, (y + rows) * width * 4)
    );
};

test('the content of a transparent picture is found across the strips it is read in', () => {
    assert.deepEqual(
        find(50, 700, [
            [30, 200],
            [12, 400],
            [20, 650],
        ]),
        { x: 12, y: 200, width: 19, height: 451 }
    );
    assert.deepEqual(find(4, 300, [[3, 299]]), { x: 3, y: 299, width: 1, height: 1 });
    assert.equal(find(20, 20, []), null);
});

test('a trimmed picture has an even margin, and none where the view cuts the model off', () => {
    assert.deepEqual(framedBox({ x: 100, y: 5, width: 200, height: 100 }, 600, 400), {
        x: 92,
        y: -3,
        width: 216,
        height: 116,
    });
    assert.deepEqual(framedBox({ x: 0, y: 50, width: 600, height: 100 }, 600, 400), {
        x: 0,
        y: 26,
        width: 600,
        height: 148,
    });
});
