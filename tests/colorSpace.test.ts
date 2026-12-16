import assert from 'node:assert/strict';
import test from 'node:test';
import {
    bt601Luma,
    deltaE76,
    deltaE76Squared,
    formatHexByte,
    formatHexRgb,
    parseHexRgb,
    srgbChannelsToLab,
    srgbLuma,
} from '../src/lib/colorSpace.ts';
import { srgbChannelsToLab as reExportedLab } from '../src/lib/colorDifference.ts';

test('parseHexRgb reads #rgb and #rrggbb with or without # and rejects everything else', () => {
    assert.deepEqual(parseHexRgb('#3050c0'), [0x30, 0x50, 0xc0]);
    assert.deepEqual(parseHexRgb('3050C0'), [0x30, 0x50, 0xc0]);
    assert.deepEqual(parseHexRgb('  #3050c0 '), [0x30, 0x50, 0xc0]);
    assert.deepEqual(parseHexRgb('#f80'), [0xff, 0x88, 0x00]);
    assert.deepEqual(parseHexRgb('F80'), [0xff, 0x88, 0x00]);
    assert.deepEqual(parseHexRgb('#000000'), [0, 0, 0]);
    assert.deepEqual(parseHexRgb('#ffffff'), [255, 255, 255]);
    for (const garbage of [
        '',
        '#',
        '#12',
        '#1234',
        '#12345',
        '#1234567',
        '#3050c0ff',
        '#zzzzzz',
        '#12zz56',
        '##3050c0',
        'rgb(1, 2, 3)',
    ]) {
        assert.equal(parseHexRgb(garbage), null, garbage);
    }
});

test('formatHexRgb writes lowercase #rrggbb, rounding and clamping each channel', () => {
    assert.equal(formatHexRgb(0x30, 0x50, 0xc0), '#3050c0');
    assert.equal(formatHexRgb(0, 0, 0), '#000000');
    assert.equal(formatHexRgb(255, 255, 255), '#ffffff');
    assert.equal(formatHexRgb(15.4, 15.5, -3), '#0f1000');
    assert.equal(formatHexRgb(300, 254.6, 1e9), '#ffffff');
    assert.equal(formatHexByte(10), '0a');
    for (let value = 0; value < 256; value++) {
        const hex = formatHexRgb(value, 255 - value, (value * 7) % 256);
        assert.deepEqual(parseHexRgb(hex), [value, 255 - value, (value * 7) % 256]);
    }
});

test('srgbLuma is Rec. 709 luma on the channels own scale; bt601Luma is the Rec. 601 variant', () => {
    assert.ok(Math.abs(srgbLuma(255, 255, 255) - 255) < 1e-9);
    assert.ok(Math.abs(srgbLuma(1, 1, 1) - 1) < 1e-12);
    assert.equal(srgbLuma(0, 0, 0), 0);
    assert.equal(srgbLuma(10, 20, 30), 0.2126 * 10 + 0.7152 * 20 + 0.0722 * 30);
    assert.equal(bt601Luma(10, 20, 30), 0.299 * 10 + 0.587 * 20 + 0.114 * 30);
    assert.ok(Math.abs(bt601Luma(255, 255, 255) - 255) < 1e-9);
    // Green weighs more in Rec. 709 than in Rec. 601.
    assert.ok(srgbLuma(0, 255, 0) > bt601Luma(0, 255, 0));
});

test('deltaE76 is the Euclidean Lab distance', () => {
    const left = { L: 50, a: 10, b: -20 };
    const right = { L: 53, a: 14, b: -20 };
    assert.equal(deltaE76Squared(left, right), 25);
    assert.equal(deltaE76(left, right), 5);
    assert.equal(deltaE76(left, left), 0);
    // Same arithmetic as the squared-power copies it replaces.
    const a = srgbChannelsToLab(12, 200, 99);
    const b = srgbChannelsToLab(130, 7, 250);
    assert.equal(deltaE76Squared(a, b), (a.L - b.L) ** 2 + (a.a - b.a) ** 2 + (a.b - b.b) ** 2);
});

test('colorDifference re-exports the canonical Lab conversion', () => {
    assert.equal(reExportedLab, srgbChannelsToLab);
});
