import test from 'node:test';
import assert from 'node:assert/strict';
import {
    thresholdPixels,
    evenThresholds,
    createThresholdLookup,
    applyThresholdLookup,
    brightnessHistogram,
    DEFAULT_THRESHOLD_COLORS,
    MAX_SEEDED_THRESHOLD_COLORS,
    resizeBandColors,
    seedThresholdColors,
    sortByBrightness,
} from '../src/lib/thresholds.ts';

test('exact thresholds enter the next band without changing source', () => {
    const values = [0, 79, 80, 169, 170, 255];
    const src = new Uint8ClampedArray(values.flatMap((v) => [v, v, v, 255]));
    const before = src.slice();
    const out = thresholdPixels(src, [80, 170], ['#000000', '#ff0000', '#ffffff']);
    assert.deepEqual(
        Array.from(out),
        [
            0, 0, 0, 255, 0, 0, 0, 255, 255, 0, 0, 255, 255, 0, 0, 255, 255, 255, 255, 255, 255,
            255, 255, 255,
        ]
    );
    assert.deepEqual(src, before);
});
test('transparency and arbitrary band counts', () => {
    for (let count = 2; count <= 64; count++) {
        const t = evenThresholds(count);
        assert.equal(t.length, count - 1);
        const out = thresholdPixels(
            new Uint8ClampedArray([0, 0, 0, 0, 255, 255, 255, 32]),
            t,
            Array(count).fill('#123456')
        );
        assert.equal(out[3], 0);
        assert.equal(out[7], 32);
    }
    assert.throws(() =>
        thresholdPixels(new Uint8ClampedArray(4), [80, 80], ['#000000', '#888888', '#ffffff'])
    );
});
test('sorting by brightness returns a new darkest-first list and keeps ties in order', () => {
    const palette = ['#ffffff', '#ff0000', '#000000', '#888888', '#FF0000'];
    assert.deepEqual(sortByBrightness(palette), [
        '#000000',
        '#ff0000',
        '#FF0000',
        '#888888',
        '#ffffff',
    ]);
    assert.deepEqual(palette, ['#ffffff', '#ff0000', '#000000', '#888888', '#FF0000']);
});

test('seeding uses a reduced image palette and falls back to a 3-tone ramp otherwise', () => {
    assert.deepEqual(seedThresholdColors(['#ffffff', '#303030', '#ff0000', '#303030']), [
        '#303030',
        '#FF0000',
        '#FFFFFF',
    ]);
    // Unreduced images, single colors, invalid values and loading swatches.
    const gradient = Array.from(
        { length: MAX_SEEDED_THRESHOLD_COLORS + 1 },
        (_, i) => '#' + (i * 20).toString(16).padStart(2, '0').repeat(3)
    );
    for (const colors of [gradient, ['#123456'], ['red', 'blue'], []])
        assert.deepEqual(seedThresholdColors(colors), DEFAULT_THRESHOLD_COLORS);
    assert.deepEqual(seedThresholdColors(['#000000', '#ffffff'], true), DEFAULT_THRESHOLD_COLORS);
    assert.equal(
        seedThresholdColors(gradient.slice(0, MAX_SEEDED_THRESHOLD_COLORS)).length,
        MAX_SEEDED_THRESHOLD_COLORS
    );
});

test('changing the band count keeps chosen colors and interpolates new ones', () => {
    assert.deepEqual(resizeBandColors(['#000000', '#FFFFFF'], 3), [
        '#000000',
        '#808080',
        '#FFFFFF',
    ]);
    // The widest step is split first; existing colors stay where they were.
    assert.deepEqual(resizeBandColors(['#000000', '#101010', '#FFFFFF'], 4), [
        '#000000',
        '#101010',
        '#888888',
        '#FFFFFF',
    ]);
    const many = resizeBandColors(['#FF0000', '#0000FF'], 64);
    assert.equal(many.length, 64);
    assert.equal(many[0], '#FF0000');
    assert.equal(many[63], '#0000FF');
    // Fewer bands keep the first and last colors; user order is never re-sorted.
    assert.deepEqual(resizeBandColors(['#FFFFFF', '#00FF00', '#FF0000', '#000000'], 2), [
        '#FFFFFF',
        '#000000',
    ]);
    assert.deepEqual(resizeBandColors(['#FFFFFF', '#000000'], 2), ['#FFFFFF', '#000000']);
});

test('lookup matches brightness bands at every boundary for 2–64 colors', () => {
    const source = new Uint8ClampedArray(
        Array.from({ length: 256 }, (_, v) => [v, v, v, v]).flat()
    );
    const before = source.slice();
    for (let count = 2; count <= 64; count++) {
        const thresholds = evenThresholds(count);
        const rgb = Array.from({ length: count }, (_, i) => [i * 3, 255 - i * 2, i * 4]);
        const colors = rgb.map((c) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join(''));
        const actual = thresholdPixels(source, thresholds, colors);
        for (let value = 0; value < 256; value++) {
            const band = thresholds.filter((boundary) => boundary <= value).length;
            assert.deepEqual(Array.from(actual.slice(value * 4, value * 4 + 4)), [
                ...rgb[band],
                value,
            ]);
        }
    }
    assert.deepEqual(source, before);
    // Weighted brightness, rather than just the red channel or an RGB mean.
    assert.deepEqual(
        Array.from(
            thresholdPixels(
                new Uint8ClampedArray([255, 0, 0, 73, 0, 255, 0, 91]),
                [100],
                ['#123456', '#abcdef']
            )
        ),
        [18, 52, 86, 73, 171, 205, 239, 91]
    );
});

test('in-place threshold tiles reuse one lookup, preserve alpha and match the immutable API', () => {
    const source = new Uint8ClampedArray(130 * 129 * 4);
    for (let i = 0; i < source.length; i++) source[i] = (i * 79 + (i >> 5)) % 256;
    const thresholds = [41, 127, 210];
    const colors = ['#102030', '#f02010', '#208040', '#fafbfc'];
    const expected = thresholdPixels(source, thresholds, colors);
    const lookup = createThresholdLookup(thresholds, colors);
    const beforeLookup = lookup.slice();
    const actual = source.slice();
    // Deliberately uneven tiles exercise reuse and the final short tile.
    for (let offset = 0; offset < actual.length; offset += 127 * 4)
        applyThresholdLookup(actual.subarray(offset, offset + 127 * 4), lookup);
    assert.deepEqual(actual, expected);
    assert.deepEqual(lookup, beforeLookup);
    for (let i = 3; i < source.length; i += 4) assert.equal(actual[i], source[i]);
});

test('the brightness curve counts visible pixels in the band each one joins', () => {
    const pixels = new Uint8ClampedArray([
        ...[0, 0, 0, 255],
        ...[255, 255, 255, 40],
        ...[100, 100, 100, 255],
        ...[100, 100, 100, 255],
        ...[200, 10, 10, 0],
    ]);
    const counts = brightnessHistogram(pixels);
    assert.deepEqual([counts[0], counts[100], counts[255]], [1, 2, 1]);
    assert.equal(
        counts.reduce((sum, count) => sum + count, 0),
        4
    );
});
