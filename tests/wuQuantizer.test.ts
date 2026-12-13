import assert from 'node:assert/strict';
import test from 'node:test';
import { wuImageData } from '../src/lib/algorithms.ts';
import {
    countVisibleColors as countColors,
    createGradientImageData,
    roccoImageData,
} from './helpers/imageDataFixtures.ts';

function meanSquaredError(a: Uint8ClampedArray, b: Uint8ClampedArray): number {
    let sum = 0;
    for (let i = 0; i < a.length; i += 4) {
        for (let c = 0; c < 3; c++) {
            const d = a[i + c] - b[i + c];
            sum += d * d;
        }
    }
    return sum / (a.length / 4);
}

test('wu quantizer returns the requested palette size for a many-color gradient', async () => {
    const image = createGradientImageData();
    const source = new Uint8ClampedArray(image.data);
    assert.ok(countColors(source) > 1000);

    await wuImageData(image, 30);

    assert.equal(countColors(image.data), 30);
    // ~580 when working (median cut is ~630); a single collapsed color is over 10000.
    assert.ok(meanSquaredError(source, image.data) < 1000);
});

test('wu quantizer keeps 30 colors on the rocco fixture', async () => {
    const image = roccoImageData();
    assert.ok(countColors(image.data) > 30);

    await wuImageData(image, 30);

    assert.equal(countColors(image.data), 30);
});

test('wu quantizer is deterministic', async () => {
    const a = createGradientImageData();
    const b = createGradientImageData();

    await wuImageData(a, 16);
    await wuImageData(b, 16);

    assert.deepEqual(a.data, b.data);
});
