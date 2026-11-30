import assert from 'node:assert/strict';
import test from 'node:test';
import {
    FIXED_PALETTE_WEIGHT,
    POSTERIZE_WEIGHT,
    WEIGHT_MAX,
    autoAlgorithmWeight,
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

test('deleting a swatch keeps every existing color through the first stage', () => {
    for (const algorithm of ['kmeans', 'wu', 'median-cut', 'octree', 'posterize']) {
        assert.equal(autoAlgorithmWeight(algorithm, { kind: 'swatch-palette' }), WEIGHT_MAX);
    }
});

test('out-of-range or missing targets are clamped', () => {
    assert.equal(autoAlgorithmWeight('kmeans', auto(1)), 2);
    assert.equal(autoAlgorithmWeight('kmeans', auto(999)), 256);
    assert.equal(autoAlgorithmWeight('kmeans', auto(Number.NaN)), 16);
    assert.equal(autoAlgorithmWeight('kmeans', auto(16.7)), 16);
});
