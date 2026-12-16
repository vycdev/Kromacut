import assert from 'node:assert/strict';
import test from 'node:test';
import {
    defaultPngLevel,
    encodePng,
    fitImageToSquare,
    fitImageToSquareAsync,
    imageRowSource,
    isRgbaImage,
    writePng,
    type RgbaImage,
    type RgbaRowSource,
} from '../src/lib/png.ts';
import { decodePng } from './imageFixtures.ts';

function seeded(seed: number) {
    return () => {
        seed = (seed + 0x6d2b79f5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** Flat blocks of a few colors, like a quantized image, with some noise and alpha. */
function paletteImage(width: number, height: number, seed = 1, alpha = true): RgbaImage {
    const random = seeded(seed);
    const palette = [
        [244, 244, 244],
        [192, 32, 32],
        [32, 64, 192],
        [224, 192, 32],
        [20, 20, 20],
    ];
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const p = (y * width + x) * 4;
            const color = palette[(Math.floor(x / 7) + Math.floor(y / 5)) % palette.length];
            const noisy = random() < 0.05;
            data[p] = noisy ? Math.floor(random() * 256) : color[0];
            data[p + 1] = color[1];
            data[p + 2] = color[2];
            data[p + 3] = alpha && x < width / 6 ? 0 : 255;
        }
    }
    return { width, height, data };
}

function pixel(
    image: { width: number; rgba?: Uint8Array; data?: ArrayLike<number> },
    x: number,
    y: number
) {
    const source = image.rgba ?? image.data!;
    const p = (y * image.width + x) * 4;
    return [source[p], source[p + 1], source[p + 2], source[p + 3]];
}

test('encodePng round-trips RGBA pixels losslessly, transparency included', () => {
    const image = paletteImage(37, 23, 7);
    const decoded = decodePng(encodePng(image));
    assert.equal(decoded.width, 37);
    assert.equal(decoded.height, 23);
    assert.equal(decoded.colorType, 6, 'images with transparency keep their alpha channel');
    assert.deepEqual(decoded.rgba, new Uint8Array(image.data));
});

test('encodePng writes fully opaque images as RGB without losing a pixel', () => {
    const image = paletteImage(19, 11, 3, false);
    const decoded = decodePng(encodePng(image));
    assert.equal(decoded.colorType, 2);
    assert.deepEqual(decoded.rgba, new Uint8Array(image.data));
});

test('encodePng handles a single pixel and is deterministic', () => {
    const image: RgbaImage = { width: 1, height: 1, data: new Uint8Array([1, 2, 3, 4]) };
    const first = encodePng(image);
    assert.deepEqual(encodePng(image), first);
    assert.deepEqual(decodePng(first).rgba, new Uint8Array([1, 2, 3, 4]));
});

test('writePng streams the same bytes as encodePng over many IDAT chunks, with progress', async () => {
    // Enough raw data for several zlib batches, IDAT chunks and yields.
    const image = paletteImage(1500, 1100, 11);
    const parts: Uint8Array[] = [];
    const progress: number[] = [];
    await writePng(image, (bytes) => parts.push(bytes), {
        onProgress: (fraction) => progress.push(fraction),
    });
    const streamed = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
    let offset = 0;
    for (const part of parts) {
        streamed.set(part, offset);
        offset += part.length;
    }

    assert.deepEqual(streamed, encodePng(image));
    assert.ok(parts.length > 3, 'the PNG should leave in several pieces');
    assert.ok(progress.length > 1, 'a large encode reports progress more than once');
    for (let i = 1; i < progress.length; i++) assert.ok(progress[i] >= progress[i - 1]);
    assert.equal(progress.at(-1), 1);

    let idatChunks = 0;
    for (let at = 8; at < streamed.length; ) {
        const view = new DataView(streamed.buffer, at);
        const length = view.getUint32(0);
        if (String.fromCharCode(...streamed.subarray(at + 4, at + 8)) === 'IDAT') idatChunks++;
        at += length + 12;
    }
    assert.ok(idatChunks > 1, 'compressed data should span several IDAT chunks');
    assert.deepEqual(decodePng(streamed).rgba, new Uint8Array(image.data));
});

/** Mostly transparent pixel art: long runs of zero bytes between a few opaque pixels. */
function sparseSprite(width: number, height: number, random: () => number): RgbaImage {
    const palette = [
        [20, 20, 20],
        [230, 230, 230],
        [200, 40, 40],
        [40, 60, 200],
    ];
    const data = new Uint8Array(width * height * 4);
    for (let p = 0; p < width * height; p++) {
        if (random() < 0.5) continue;
        data.set(palette[Math.floor(random() * palette.length)], p * 4);
        data[p * 4 + 3] = 255;
    }
    return { width, height, data };
}

test('sparse sprites stay decodable through the streaming compressor', async () => {
    // fflate 0.8.3's streaming deflater could refer back to bytes before the start of the
    // stream on runs of zeros, so zlib rejected the PNG ("invalid distance too far back").
    const random = seeded(5);
    for (let n = 0; n < 120; n++) {
        const image = sparseSprite(
            1 + Math.floor(random() * 60),
            1 + Math.floor(random() * 60),
            random
        );
        const expected = new Uint8Array(image.data);
        assert.deepEqual(decodePng(encodePng(image)).rgba, expected, `sprite ${n}`);
        for (const level of [5, 9] as const) {
            assert.deepEqual(decodePng(encodePng(image, { level })).rgba, expected);
        }
        const parts: Uint8Array[] = [];
        await writePng(image, (bytes) => parts.push(bytes.slice()));
        assert.deepEqual(decodePng(Buffer.concat(parts)).rgba, expected, `streamed sprite ${n}`);
    }
});

test('PNG encoding rejects images that are not whole RGBA pixels', () => {
    assert.equal(isRgbaImage({ width: 2, height: 2, data: new Uint8Array(15) }), false);
    assert.equal(isRgbaImage({ width: 0, height: 2, data: new Uint8Array(0) }), false);
    assert.equal(isRgbaImage({ width: 1.5, height: 2, data: new Uint8Array(12) }), false);
    assert.equal(isRgbaImage({ width: 1, height: 1, data: [1, 2, 3, 4] }), false);
    assert.throws(() => encodePng({ width: 2, height: 2, data: new Uint8Array(15) }));
    assert.throws(() => fitImageToSquare(paletteImage(4, 4), 0));
});

test('fitImageToSquare shrinks a wide image into a centred square on transparency', () => {
    const image = paletteImage(2000, 500, 5, false);
    const fitted = fitImageToSquare(image, 512);
    assert.equal(fitted.width, 512);
    assert.equal(fitted.height, 512);
    // 2000x500 fits as 512x128, centred vertically.
    const top = (512 - 128) / 2;
    assert.deepEqual(pixel(fitted, 256, top - 1), [0, 0, 0, 0]);
    assert.deepEqual(pixel(fitted, 256, top + 128), [0, 0, 0, 0]);
    for (const x of [0, 255, 511]) {
        assert.equal(pixel(fitted, x, top)[3], 255);
        assert.equal(pixel(fitted, x, top + 127)[3], 255);
    }
});

test('fitImageToSquare shrinks a tall image to fit the height', () => {
    const fitted = fitImageToSquare(paletteImage(300, 1200, 9, false), 128);
    // 300x1200 fits as 32x128, centred horizontally.
    assert.deepEqual(pixel(fitted, 47, 64), [0, 0, 0, 0]);
    assert.equal(pixel(fitted, 48, 64)[3], 255);
    assert.equal(pixel(fitted, 79, 64)[3], 255);
    assert.deepEqual(pixel(fitted, 80, 64), [0, 0, 0, 0]);
});

test('fitImageToSquare averages areas, weighting colors by alpha', () => {
    // A 2x2 checker of red and blue averages to purple.
    const checker: RgbaImage = {
        width: 2,
        height: 2,
        data: new Uint8Array([255, 0, 0, 255, 0, 0, 255, 255, 0, 0, 255, 255, 255, 0, 0, 255]),
    };
    assert.deepEqual(pixel(fitImageToSquare(checker, 1), 0, 0), [128, 0, 128, 255]);

    // A transparent black pixel lowers alpha but doesn't darken the white.
    const edge: RgbaImage = {
        width: 2,
        height: 1,
        data: new Uint8Array([255, 255, 255, 255, 0, 0, 0, 0]),
    };
    assert.deepEqual(pixel(fitImageToSquare(edge, 1), 0, 0), [255, 255, 255, 128]);
});

test('fitImageToSquare enlarges small images with crisp, repeated pixels', () => {
    const image: RgbaImage = {
        width: 2,
        height: 1,
        data: new Uint8Array([255, 0, 0, 255, 0, 0, 255, 255]),
    };
    const fitted = fitImageToSquare(image, 512);
    // 2x1 fits as 512x256 rows 128..383, each source pixel a 256-wide block.
    assert.deepEqual(pixel(fitted, 0, 128), [255, 0, 0, 255]);
    assert.deepEqual(pixel(fitted, 255, 383), [255, 0, 0, 255]);
    assert.deepEqual(pixel(fitted, 256, 128), [0, 0, 255, 255]);
    assert.deepEqual(pixel(fitted, 511, 383), [0, 0, 255, 255]);
    assert.deepEqual(pixel(fitted, 0, 127), [0, 0, 0, 0]);
    assert.deepEqual(pixel(fitted, 0, 384), [0, 0, 0, 0]);
});

test('fitImageToSquare keeps an image that already fits the square exactly', () => {
    const image = paletteImage(64, 64, 2, false);
    assert.deepEqual(new Uint8Array(fitImageToSquare(image, 64).data), new Uint8Array(image.data));
});

/** Reads an image through the row interface, logging the bands asked for. */
function bandSource(image: RgbaImage, bands: Array<[number, number]>): RgbaRowSource {
    const rows = imageRowSource(image);
    return {
        width: image.width,
        height: image.height,
        readRows(y, count) {
            bands.push([y, count]);
            return rows.readRows(y, count).slice();
        },
    };
}

test('PNG encoding and thumbnails read a row source in bounded bands, top to bottom', async () => {
    // 4096 px wide: 16 KB a row, so a band is at most 256 rows.
    const image = paletteImage(4096, 700, 13);
    const bands: Array<[number, number]> = [];
    const streamed: Uint8Array[] = [];
    await writePng(bandSource(image, bands), (bytes) => streamed.push(bytes));
    const encoded = encodePng(image);
    assert.deepEqual(Buffer.concat(streamed), Buffer.from(encoded));
    // One pass to find out whether it is opaque, one to encode.
    assert.equal(bands.filter(([y]) => y === 0).length, 2);
    for (let i = 0; i < bands.length; i++) {
        assert.ok(bands[i][1] <= 256, `band ${i} has ${bands[i][1]} rows`);
        if (i > 0 && bands[i][0] !== 0) {
            assert.equal(bands[i][0], bands[i - 1][0] + bands[i - 1][1], 'bands follow on');
        }
    }

    bands.length = 0;
    const { image: fitted, opaque } = await fitImageToSquareAsync(bandSource(image, bands), 512);
    assert.equal(opaque, false);
    assert.deepEqual(fitted, fitImageToSquare(image, 512));
    assert.equal(
        bands.reduce((sum, [, rows]) => sum + rows, 0),
        700,
        'every row is read exactly once'
    );
    assert.equal(
        (await fitImageToSquareAsync(paletteImage(40, 40, 1, false), 512)).opaque,
        true,
        'an enlarged opaque image reports opaque'
    );
});

test('an opaque hint skips the scan and fails loudly if it is wrong', async () => {
    const opaqueImage = paletteImage(30, 20, 4, false);
    const bands: Array<[number, number]> = [];
    const hinted = encodePng(bandSource(opaqueImage, bands), { opaque: true });
    assert.deepEqual(hinted, encodePng(opaqueImage));
    assert.equal(bands.length, 1, 'a hinted encode reads the image once');

    const transparent = paletteImage(30, 20, 4, true);
    assert.throws(() => encodePng(transparent, { opaque: true }), /transparency/);
    await assert.rejects(
        writePng(transparent, () => {}, { opaque: true }),
        /transparency/
    );
});

test('large images use a fast zlib level', () => {
    assert.equal(defaultPngLevel(1024, 1024), 6);
    assert.ok(defaultPngLevel(16384, 16384) <= 3);
    const image = paletteImage(64, 64, 6);
    // The level changes the bytes, never the pixels.
    for (const level of [1, 2, 9] as const) {
        assert.deepEqual(decodePng(encodePng(image, { level })).rgba, new Uint8Array(image.data));
    }
});

test('row sources that return the wrong number of bytes are rejected', async () => {
    const short: RgbaRowSource = { width: 4, height: 4, readRows: () => new Uint8Array(4) };
    assert.throws(() => encodePng(short), /not RGBA pixels/);
    await assert.rejects(fitImageToSquareAsync(short, 8), /not RGBA pixels/);
    await assert.rejects(
        fitImageToSquareAsync({ width: 0, height: 4, readRows: () => new Uint8Array(0) }, 8),
        /positive dimensions/
    );
});
