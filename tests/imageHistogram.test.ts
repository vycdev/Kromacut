import assert from 'node:assert/strict';
import test from 'node:test';
import { imageHistogram, sampleCount } from '../src/lib/imageHistogram.ts';

class FakeImageData {
    data: Uint8ClampedArray;
    width: number;
    height: number;
    constructor(data: Uint8ClampedArray, width: number, height: number) {
        this.data = data;
        this.width = width;
        this.height = height;
    }
}
globalThis.ImageData ??= FakeImageData as unknown as typeof ImageData;

const pixels = (...colors: Array<[number, number, number, number]>) =>
    new Uint8ClampedArray(colors.flat());
const peaks = (heights: Float64Array) =>
    [...heights.keys()].filter(
        (i) =>
            heights[i] > 0 &&
            heights[i] > (heights[i - 1] ?? 0) &&
            heights[i] > (heights[i + 1] ?? 0)
    );

test('each channel peaks at its own level, and transparent pixels do not count', () => {
    const { red, green, blue, luma } = imageHistogram(
        pixels([200, 100, 40, 255], [200, 100, 40, 128], [10, 10, 10, 0]),
        {}
    );
    assert.deepEqual([peaks(red), peaks(green), peaks(blue)], [[200], [100], [40]]);
    // Rec. 709 brightness of the color.
    assert.deepEqual(peaks(luma), [117]);
    assert.equal(red[10], 0);
});

test('a small color stays visible beside a large flat background', () => {
    const image = Array.from({ length: 1000 }, (_, i): [number, number, number, number] =>
        i < 20 ? [120, 120, 120, 255] : [255, 255, 255, 255]
    );
    const { red } = imageHistogram(pixels(...image), {});
    assert.equal(Math.max(...red), 1);
    assert.ok(red[120] > 0.08, `${red[120]}`);
});

test('it follows the adjustments and is flat for an empty image', () => {
    const image = pixels([100, 100, 100, 255], [160, 160, 160, 255]);
    const before = image.slice();
    const [dark, bright] = peaks(imageHistogram(image, { contrast: 50 }).luma);
    assert.ok(dark < 100 && bright > 160, `${dark} ${bright}`);
    assert.deepEqual(image, before);
    const empty = imageHistogram(pixels([5, 5, 5, 0]), {});
    assert.ok([...empty.red, ...empty.luma].every((height) => height === 0));
});

test('samples drift across repeating patterns instead of falling in step with them', () => {
    assert.equal(sampleCount(300, 320), 300);
    for (const length of [640, 1000, 1280, 1920, 3888, 4096, 5120, 8192]) {
        const count = sampleCount(length, 320);
        assert.ok(count > 160 && count <= 320);
        const odd = Array.from({ length: count }, (_, i) =>
            Math.floor(((i + 0.5) * length) / count)
        ).filter((x) => x % 2).length;
        assert.ok(Math.abs(odd / count - 0.5) < 0.1, `${length}: ${odd}/${count}`);
    }
});
