import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import test from 'node:test';
import {
    KMEANS_SEED,
    createSeededRandom,
    enforcePaletteSizeAsync,
    kmeansImageData,
} from '../src/lib/algorithms.ts';
import { autoAlgorithmWeight } from '../src/lib/algorithmWeight.ts';
import { ROCCO_INPUT, ROCCO_KMEANS_16 } from './e2e/helpers/quantizeGoldens.ts';
import { readPngFixture, testAssetsRoot } from './imageFixtures.ts';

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

function roccoImageData(): ImageData {
    const png = readPngFixture(resolve(testAssetsRoot, 'rocco__source.png'));
    return {
        data: new Uint8ClampedArray(png.rgba),
        width: png.width,
        height: png.height,
    } as ImageData;
}

function countColors(data: Uint8ClampedArray): number {
    const colors = new Set<number>();
    for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] === 0) continue;
        colors.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
    }
    return colors.size;
}

const sha256 = (data: Uint8ClampedArray) => createHash('sha256').update(data).digest('hex');

/** Run with Math.random replaced by a thrower, proving K-means never reaches for it. */
async function withoutMathRandom<T>(run: () => Promise<T>): Promise<T> {
    const original = Math.random;
    Math.random = () => {
        throw new Error('K-means must not use Math.random');
    };
    try {
        return await run();
    } finally {
        Math.random = original;
    }
}

test('seeded random is a fixed, repeatable stream in [0, 1)', () => {
    const a = createSeededRandom(KMEANS_SEED);
    const b = createSeededRandom(KMEANS_SEED);
    const values = Array.from({ length: 1000 }, () => a());
    assert.deepEqual(
        values,
        Array.from({ length: 1000 }, () => b())
    );
    assert.ok(values.every((v) => v >= 0 && v < 1));
    const c = createSeededRandom(KMEANS_SEED + 1);
    assert.notDeepEqual(
        values.slice(0, 8),
        Array.from({ length: 8 }, () => c())
    );
});

test('k-means gives identical output for the same image, without Math.random', async () => {
    const a = createGradientImageData();
    const b = createGradientImageData();
    await withoutMathRandom(() => kmeansImageData(a, 16));
    await withoutMathRandom(() => kmeansImageData(b, 16));
    assert.deepEqual(a.data, b.data);
    assert.equal(countColors(a.data), 16);
});

test('k-means output is pinned for the default seed', async () => {
    // Golden hashes for the fixed seed. A change here changes every K-means result users get,
    // so update them only on purpose and say so in the changelog.
    const gradient = createGradientImageData();
    await kmeansImageData(gradient, 16);
    assert.equal(
        sha256(gradient.data),
        '25ef61cbc75890f86f8fe346124bced5c5fe7261a6103f590b53e4fc083ffc0f'
    );

    const rocco = roccoImageData();
    await kmeansImageData(rocco, 8);
    assert.equal(countColors(rocco.data), 8);
    assert.equal(
        sha256(rocco.data),
        'b817ff13b7b54dac1d48a486771a802b500701093b8f553b6145b2b5c8173d10'
    );
});

test('a different seed can change k-means output', async () => {
    const a = createGradientImageData();
    const b = createGradientImageData();
    await kmeansImageData(a, 16);
    await kmeansImageData(b, 16, { seed: KMEANS_SEED ^ 0x9e3779b9 });
    assert.notDeepEqual(a.data, b.data);
});

test('the Apply pipeline golden used by the browser smoke test', async () => {
    // Same steps as useQuantize for K-means, Auto, 16 colors: automatic Weight (64), then the
    // Ward merge down to 16.
    // tests/e2e/quantize-determinism.spec.ts checks the browser produces these pixels.
    const rocco = roccoImageData();
    assert.equal(sha256(rocco.data), ROCCO_INPUT);
    const weight = autoAlgorithmWeight('kmeans', { kind: 'auto', finalColors: 16 });
    assert.equal(weight, 64);
    await kmeansImageData(rocco, weight!);
    await enforcePaletteSizeAsync(rocco, 16);
    assert.equal(sha256(rocco.data), ROCCO_KMEANS_16);
});
