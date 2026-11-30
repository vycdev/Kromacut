import assert from 'node:assert/strict';
import test from 'node:test';
import {
    FIXED_PALETTE_WEIGHT,
    POSTERIZE_WEIGHT,
    SWATCH_DELETE_LARGE_WEIGHT,
    WEIGHT_MAX,
    autoAlgorithmWeight,
    countOpaqueColors,
} from '../src/lib/algorithmWeight.ts';

const auto = (finalColors: number) => ({ kind: 'auto', finalColors }) as const;

test('K-means and Wu reduce straight to Number of Colors', () => {
    for (const algorithm of ['kmeans', 'wu']) {
        assert.equal(autoAlgorithmWeight(algorithm, auto(2)), 2);
        assert.equal(autoAlgorithmWeight(algorithm, auto(16)), 16);
        assert.equal(autoAlgorithmWeight(algorithm, auto(64)), 64);
        assert.equal(autoAlgorithmWeight(algorithm, auto(256)), 256);
    }
});

test('Median-cut starts from 4x the target, clamped to 128-256', () => {
    assert.equal(autoAlgorithmWeight('median-cut', auto(2)), 128);
    assert.equal(autoAlgorithmWeight('median-cut', auto(16)), 128);
    assert.equal(autoAlgorithmWeight('median-cut', auto(32)), 128);
    assert.equal(autoAlgorithmWeight('median-cut', auto(48)), 192);
    assert.equal(autoAlgorithmWeight('median-cut', auto(64)), 256);
    assert.equal(autoAlgorithmWeight('median-cut', auto(200)), 256);
});

test('Octree starts from 4x the target, clamped to 64-256', () => {
    assert.equal(autoAlgorithmWeight('octree', auto(2)), 64);
    assert.equal(autoAlgorithmWeight('octree', auto(16)), 64);
    assert.equal(autoAlgorithmWeight('octree', auto(32)), 128);
    assert.equal(autoAlgorithmWeight('octree', auto(48)), 192);
    assert.equal(autoAlgorithmWeight('octree', auto(64)), 256);
    assert.equal(autoAlgorithmWeight('octree', auto(200)), 256);
});

test('Posterize keeps a fine channel grid', () => {
    assert.equal(autoAlgorithmWeight('posterize', auto(8)), POSTERIZE_WEIGHT);
    assert.equal(autoAlgorithmWeight('posterize', auto(16)), POSTERIZE_WEIGHT);
    assert.equal(autoAlgorithmWeight('posterize', auto(200)), 200);
});

test('fixed palettes use a 64-color intermediate palette (Posterize 128)', () => {
    for (const algorithm of ['kmeans', 'wu', 'median-cut', 'octree', 'none']) {
        assert.equal(
            autoAlgorithmWeight(algorithm, { kind: 'fixed-palette' }),
            FIXED_PALETTE_WEIGHT
        );
    }
    assert.equal(autoAlgorithmWeight('posterize', { kind: 'fixed-palette' }), POSTERIZE_WEIGHT);
});

test('deleting a swatch skips the first stage when the image has 256 colors or fewer', () => {
    for (const algorithm of ['kmeans', 'wu', 'median-cut', 'octree', 'posterize']) {
        for (const sourceColors of [1, 64, 256]) {
            assert.equal(
                autoAlgorithmWeight(algorithm, { kind: 'swatch-palette', sourceColors }),
                null
            );
        }
        // An unquantized photo keeps the old default, so Delete costs no more than before.
        assert.equal(
            autoAlgorithmWeight(algorithm, { kind: 'swatch-palette', sourceColors: 257 }),
            SWATCH_DELETE_LARGE_WEIGHT
        );
    }
});

test('countOpaqueColors ignores transparent pixels and stops at the limit', () => {
    const rgba = (colors: number[][]) => new Uint8ClampedArray(colors.flat());
    const data = rgba([
        [255, 0, 0, 255],
        [255, 0, 0, 255],
        [0, 0, 255, 128],
        [0, 255, 0, 0],
        [1, 2, 3, 255],
    ]);
    assert.equal(countOpaqueColors(data), 3);
    assert.equal(countOpaqueColors(data, 2), 2);
    const many = new Uint8ClampedArray(1000 * 4);
    for (let i = 0; i < 1000; i++) many.set([i & 255, i >> 8, 0, 255], i * 4);
    assert.equal(countOpaqueColors(many), WEIGHT_MAX + 1);
});

test('out-of-range or missing targets are clamped', () => {
    assert.equal(autoAlgorithmWeight('kmeans', auto(1)), 2);
    assert.equal(autoAlgorithmWeight('kmeans', auto(999)), 256);
    assert.equal(autoAlgorithmWeight('kmeans', auto(Number.NaN)), 16);
    assert.equal(autoAlgorithmWeight('kmeans', auto(16.7)), 16);
});
