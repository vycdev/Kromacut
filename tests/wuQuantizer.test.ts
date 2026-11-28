import assert from 'node:assert/strict';
import test from 'node:test';
import { resolve } from 'node:path';
import { wuImageData } from '../src/lib/algorithms.ts';
import { readPngFixture, testAssetsRoot } from './imageFixtures.ts';

function countColors(data: Uint8ClampedArray): number {
    const colors = new Set<number>();
    for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] === 0) continue;
        colors.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
    }
    return colors.size;
}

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

function createGradientImageData(width = 128, height = 128): ImageData {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const offset = (y * width + x) * 4;
            data[offset] = Math.round((x / (width - 1)) * 255);
            data[offset + 1] = Math.round((y / (height - 1)) * 255);
            data[offset + 2] = Math.round(((x + y) / (width + height - 2)) * 255);
            data[offset + 3] = 255;
        }
    }
    return { data, width, height } as ImageData;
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
    const png = readPngFixture(resolve(testAssetsRoot, 'rocco__source.png'));
    const image = {
        data: new Uint8ClampedArray(png.rgba),
        width: png.width,
        height: png.height,
    } as ImageData;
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
