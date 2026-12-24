import assert from 'node:assert/strict';
import test from 'node:test';
import {
    CROP_SHAPES,
    cropRatio,
    fitCropShape,
    moveCrop,
    resizeCrop,
    sizeCrop,
    type CropHandle,
    type CropRect,
} from '../src/lib/cropBox.ts';

const image = { width: 1000, height: 835 };

function assertInside(rect: CropRect, message: string) {
    for (const value of Object.values(rect)) assert.ok(Number.isInteger(value), message);
    assert.ok(rect.x >= 0 && rect.y >= 0 && rect.width >= 1 && rect.height >= 1, message);
    assert.ok(rect.x + rect.width <= image.width, message);
    assert.ok(rect.y + rect.height <= image.height, message);
}

test('crop shapes fit centered in the box, in whole pixels', () => {
    const full = { x: 0, y: 0, ...image };
    assert.deepEqual(fitCropShape(full, 'free'), full);
    assert.deepEqual(fitCropShape(full, '1:1'), { x: 82, y: 0, width: 835, height: 835 });
    assert.deepEqual(fitCropShape(full, '16:9'), { x: 0, y: 136, width: 1000, height: 563 });
    assert.deepEqual(fitCropShape(full, '4:3'), { x: 0, y: 42, width: 1000, height: 750 });
    assert.deepEqual(fitCropShape({ x: 5, y: 7, width: 1, height: 1 }, '16:9'), {
        x: 5,
        y: 7,
        width: 1,
        height: 1,
    });
});

test('dragging any handle by any amount stays inside the image and keeps the shape', () => {
    const handles: CropHandle[] = ['nw', 'ne', 'sw', 'se', 'n', 's', 'w', 'e'];
    const starts = [
        { x: 0, y: 0, ...image },
        { x: 300, y: 200, width: 400, height: 300 },
        { x: 990, y: 825, width: 10, height: 10 },
    ];
    for (const shape of CROP_SHAPES) {
        const ratio = cropRatio(shape);
        for (const start of starts) {
            const from = fitCropShape(start, shape);
            for (const handle of handles) {
                for (const [dx, dy] of [
                    [13.4, -7.6],
                    [-120.5, 80.2],
                    [5000, 5000],
                    [-5000, -5000],
                    [5000, -5000],
                ]) {
                    const message = `${shape} ${handle} ${dx},${dy} from ${JSON.stringify(from)}`;
                    const rect = resizeCrop(from, handle, dx, dy, image, shape, 24);
                    assertInside(rect, message);
                    // Whole pixels leave at most one pixel of rounding on either side.
                    if (ratio !== null)
                        assert.ok(
                            Math.abs(rect.width - rect.height * ratio) <= Math.max(1, ratio),
                            message
                        );
                    if (handle.includes('w') || handle.includes('e')) {
                        const fixed = handle.includes('w') ? from.x + from.width : from.x;
                        const kept = handle.includes('w') ? rect.x + rect.width : rect.x;
                        assert.equal(kept, fixed, message);
                    }
                }
            }
        }
    }
});

test('moving the crop box keeps its size and stops at the image edges', () => {
    const rect = { x: 10, y: 10, width: 100, height: 50 };
    assert.deepEqual(moveCrop(rect, 5.4, -3.6, image), { ...rect, x: 15, y: 6 });
    assert.deepEqual(moveCrop(rect, 9999, 9999, image), { ...rect, x: 900, y: 785 });
    assert.deepEqual(moveCrop(rect, -9999, -9999, image), { ...rect, x: 0, y: 0 });
});

test('a typed size is exact, stays inside the image and keeps the shape', () => {
    const rect = { x: 400, y: 300, width: 200, height: 200 };
    assert.deepEqual(sizeCrop(rect, 'width', 100, image), { ...rect, x: 450, width: 100 });
    // Near an edge the box moves over instead of coming out smaller.
    assert.deepEqual(sizeCrop({ ...rect, x: 0 }, 'width', 900, image), {
        ...rect,
        x: 0,
        width: 900,
    });
    assert.equal(sizeCrop(rect, 'height', 9999, image).height, image.height);
    for (const shape of CROP_SHAPES)
        for (const side of ['width', 'height'] as const)
            for (const value of [1, 90, 480, 9999]) {
                const sized = sizeCrop(rect, side, value, image, shape);
                assertInside(sized, `${shape} ${side} ${value}`);
                if (value < 400) assert.equal(sized[side], value, `${shape} ${side} ${value}`);
                const ratio = cropRatio(shape);
                if (ratio && value > 1)
                    assert.ok(
                        Math.abs(sized.width - sized.height * ratio) <= 1,
                        `${shape} ${value}`
                    );
            }
});
