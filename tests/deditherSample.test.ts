import assert from 'node:assert/strict';
import test from 'node:test';
import { busiestSpot } from '../src/lib/deditherSample.ts';

/** A flat image with single stray pixels inside `noisy`. */
function reader(width: number, noisy: { x: number; y: number; width: number; height: number }) {
    return (rect: { x: number; y: number; width: number; height: number }) => {
        const pixels = new Uint8ClampedArray(rect.width * rect.height * 4).fill(255);
        for (let y = 0; y < rect.height; y++) {
            for (let x = 0; x < rect.width; x++) {
                const px = rect.x + x - noisy.x;
                const py = rect.y + y - noisy.y;
                const inside = px >= 0 && py >= 0 && px < noisy.width && py < noisy.height;
                if (inside && px % 3 === 0 && py % 3 === 0) pixels[(y * rect.width + x) * 4] = 0;
            }
        }
        assert.ok(rect.x >= 0 && rect.x + rect.width <= width);
        return pixels;
    };
}

test('the dedither sample shows the speckled part of the image', () => {
    const noisy = { x: 700, y: 500, width: 200, height: 200 };
    const spot = busiestSpot(1000, 835, reader(1000, noisy));
    const middle = { x: spot.x + spot.width / 2, y: spot.y + spot.height / 2 };
    assert.ok(middle.x > noisy.x && middle.x < noisy.x + noisy.width);
    assert.ok(middle.y > noisy.y && middle.y < noisy.y + noisy.height);
});

test('an image smaller than the sample is shown whole', () => {
    const spot = busiestSpot(5, 200, reader(5, { x: 0, y: 0, width: 0, height: 0 }));
    assert.equal(spot.x, 0);
    assert.equal(spot.width, 5);
});
