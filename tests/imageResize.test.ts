import assert from 'node:assert/strict';
import test from 'node:test';
import {
    calculateImageResizeDimensions,
    clampImageResizePercent,
    resizeDimensionsForLineWidth,
    resizeDimensionsForSide,
} from '../src/lib/imageResize.ts';

test('image resize percent clamps to downscale bounds', () => {
    assert.equal(clampImageResizePercent(0), 1);
    assert.equal(clampImageResizePercent(150), 100);
    assert.equal(clampImageResizePercent(Number.NaN), 100);
    assert.equal(clampImageResizePercent(33.4), 33);
});

test('image resize dimensions preserve aspect ratio with at least one pixel per axis', () => {
    assert.deepEqual(calculateImageResizeDimensions(1000, 800, 50), {
        width: 500,
        height: 400,
        percent: 50,
    });

    assert.deepEqual(calculateImageResizeDimensions(3, 2, 1), {
        width: 1,
        height: 1,
        percent: 1,
    });
});

test('a typed side is kept exactly and the other side follows', () => {
    assert.deepEqual(resizeDimensionsForSide(1000, 835, 'width', 333), {
        width: 333,
        height: 278,
        percent: 33.300000000000004,
    });
    assert.deepEqual(resizeDimensionsForSide(1000, 835, 'height', 417), {
        width: 499,
        height: 417,
        percent: (417 / 835) * 100,
    });
    // Resize only shrinks, and keeps at least one pixel per side.
    assert.deepEqual(resizeDimensionsForSide(1000, 835, 'width', 4000), {
        width: 1000,
        height: 835,
        percent: 100,
    });
    assert.deepEqual(resizeDimensionsForSide(4000, 3, 'width', 0), {
        width: 1,
        height: 1,
        percent: 0.025,
    });
});

test('matching the line width keeps the print size with one pixel per line', () => {
    for (const [width, height] of [
        [1000, 835],
        [835, 1000],
    ]) {
        const size = resizeDimensionsForLineWidth(width, height, 0.1, 0.42);
        assert.ok(Math.abs(size.width * 0.42 - width * 0.1) <= 0.21);
        assert.ok(Math.abs(size.height * 0.42 - height * 0.1) <= 0.42);
    }
});
