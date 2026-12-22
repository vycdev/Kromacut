import assert from 'node:assert/strict';
import test from 'node:test';
import { autoLight } from '../src/lib/autoLight.ts';
import { applyAdjustments } from '../src/lib/applyAdjustments.ts';

/** applyAdjustments needs only the shape of ImageData. */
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

const gray = (levels: number[]) => new Uint8ClampedArray(levels.flatMap((v) => [v, v, v, 255]));
const ramp = (from: number, to: number) =>
    gray(Array.from({ length: to - from + 1 }, (_, i) => from + i));

function range(pixels: Uint8ClampedArray, { exposure, contrast }: ReturnType<typeof autoLight>) {
    const out = applyAdjustments(
        new ImageData(new Uint8ClampedArray(pixels), pixels.length / 4, 1),
        { exposure, contrast }
    ).data;
    return [out[0], out[out.length - 4]];
}

test('a full-range, flat or empty image is left alone', () => {
    const none = { exposure: 0, contrast: 0 };
    assert.deepEqual(autoLight(ramp(0, 255)), none);
    assert.deepEqual(autoLight(gray([90, 90, 90])), none);
    assert.deepEqual(autoLight(new Uint8ClampedArray([128, 64, 32, 255, 128, 64, 32, 255])), none);
    assert.deepEqual(autoLight(new Uint8ClampedArray([10, 20, 30, 0])), none);
});

test('dark and low-contrast images spread to about the full range', () => {
    for (const pixels of [ramp(5, 90), ramp(30, 200)]) {
        const light = autoLight(pixels);
        assert.ok(light.exposure > 0 && light.contrast > 0);
        const [low, high] = range(pixels, light);
        assert.ok(low <= 3 && high >= 252, `${low}–${high}`);
    }
});

test('a foggy image stays within the limits and keeps its middle in the middle', () => {
    const pixels = ramp(150, 210);
    const light = autoLight(pixels);
    assert.equal(light.contrast, 50);
    assert.ok(light.exposure < 0);
    const [low, high] = range(pixels, light);
    assert.ok(Math.abs((low + high) / 2 - 127.5) < 3, `${low}–${high}`);
    assert.ok(high - low > 60);
});

test('transparent pixels do not count and a bright saturated color is not clipped', () => {
    const opaque = ramp(20, 120);
    const withHidden = new Uint8ClampedArray([...opaque, 255, 255, 255, 0, 0, 0, 0, 0]);
    assert.deepEqual(autoLight(withHidden), autoLight(opaque));
    // Pure blue has a low luma, but its channel is already at the top.
    const blue = new Uint8ClampedArray([0, 0, 255, 255, 0, 0, 0, 255]);
    assert.equal(autoLight(blue).exposure, 0);
});
