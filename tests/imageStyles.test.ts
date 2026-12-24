import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import {
    applyAdjustments,
    isAllDefault,
    sameAdjustments,
    type Adjustments,
} from '../src/lib/applyAdjustments.ts';
import {
    applyImageStyle,
    IMAGE_STYLE_IDS,
    readImageStyle,
    styleEntries,
    withImageStyle,
    type ImageStyle,
} from '../src/lib/imageStyles.ts';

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

const WIDTH = 97;
const HEIGHT = 61;

/** Every channel value and several alphas, fully transparent pixels among them. */
function testImage(): Uint8ClampedArray {
    const data = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
        data[i] = (p * 7) % 256;
        data[i + 1] = (p * 13 + (p >> 5)) % 256;
        data[i + 2] = (p * 29 + (p >> 3)) % 256;
        data[i + 3] = [255, 255, 200, 1, 0][p % 5];
    }
    return data;
}

const render = (adjustments: Adjustments) =>
    applyAdjustments(new ImageData(testImage() as never, WIDTH, HEIGHT), adjustments).data;
const digest = (data: Uint8ClampedArray) =>
    createHash('sha256').update(data).digest('hex').slice(0, 16);

// Digests taken from v4.5.0, before styles existed.
const WITHOUT_STYLE: [Adjustments, string][] = [
    [{}, '57b28b41a005fb7e'],
    [{ exposure: 0.4, contrast: 12 }, '14965d08ec5719c7'],
    [{ highlights: 30, shadows: -25, whites: 10, blacks: -40 }, 'fa7cb7c12343b70e'],
    [{ saturation: -100 }, '77636248b6c94e81'],
    [{ saturation: 40, vibrance: -30, hue: 75, temperature: 20, tint: -15 }, 'de0aced22ef006c9'],
    [{ clarity: 60, exposure: -0.2, hue: -30 }, 'a3b58468032512c9'],
];
test('without a style, adjustments give the same pixels as before styles existed', () => {
    for (const [adjustments, expected] of WITHOUT_STYLE)
        assert.equal(digest(render(adjustments)), expected, JSON.stringify(adjustments));
});

const at = (data: Uint8ClampedArray, x: number) => [...data.subarray(x * 4, x * 4 + 4)];

function restyle(pixels: number[], style: ImageStyle): Uint8ClampedArray {
    const data = new Uint8ClampedArray(pixels);
    applyImageStyle(data, style);
    return data;
}

test('each style gives the same pixels as when it was added, so saved steps replay', () => {
    const digests = {
        blackAndWhite: ['e17fd18bcb86e4b1', '42199c55e7f8ec8c'],
        highContrast: ['8f71a07f3583960a', '54f026a3510b72e8'],
        sepia: ['f40c7f5c83225ebe', '2ef8ce830ea19dbd'],
        warm: ['4f85a5294a8032ab', 'ba5fd4a09566e0f6'],
        cool: ['81adaf3bb9d74945', '3620ac12eabda5ae'],
        twoColors: ['058d708195d214bf', '5e6fed3890dfe64d'],
    };
    for (const id of IMAGE_STYLE_IDS) {
        const full = render(styleEntries({ id, strength: 100 }));
        const partly = render({ contrast: 10, clarity: 25, ...styleEntries({ id, strength: 45 }) });
        assert.deepEqual([digest(full), digest(partly)], digests[id], id);
    }
});

test('styles repaint by brightness and leave transparency alone', () => {
    const colors = { dark: '#102030', light: '#f0e0d0' };
    const pixels = [0, 0, 0, 255, 255, 255, 255, 90, 10, 20, 30, 0];
    const two = restyle(pixels, { id: 'twoColors', strength: 100, colors });
    assert.deepEqual(at(two, 0), [0x10, 0x20, 0x30, 255]);
    assert.deepEqual(at(two, 1), [0xf0, 0xe0, 0xd0, 90]);
    assert.deepEqual(at(two, 2), [10, 20, 30, 0], 'a hidden pixel is untouched');

    const half = restyle(pixels, { id: 'twoColors', strength: 50, colors });
    assert.deepEqual(at(half, 0), [8, 16, 24, 255]);

    // Dark and bright grays end at black and white; the middle keeps a few tones.
    const contrast = restyle([40, 40, 40, 255, 200, 200, 200, 255, 120, 120, 120, 255], {
        id: 'highContrast',
        strength: 100,
    });
    assert.deepEqual(at(contrast, 0), [0, 0, 0, 255]);
    assert.deepEqual(at(contrast, 1), [255, 255, 255, 255]);
    assert.ok(contrast[8] > 80 && contrast[8] < 180);

    const alphas = (data: Uint8ClampedArray) => data.filter((_, i) => i % 4 === 3);
    for (const id of IMAGE_STYLE_IDS)
        assert.deepEqual(
            alphas(render(styleEntries({ id, strength: 80 }))),
            alphas(testImage()),
            id
        );
});

test('a style runs after the sliders, and counts as an adjustment', () => {
    const sliders = { exposure: 0.5, contrast: 20 };
    const style: ImageStyle = { id: 'sepia', strength: 70 };
    const expected = render(sliders);
    applyImageStyle(expected, style);
    assert.deepEqual(render(withImageStyle(sliders, style)), expected);

    assert.equal(isAllDefault({}), true);
    assert.equal(isAllDefault(styleEntries(style)), false);
    assert.deepEqual(withImageStyle(withImageStyle(sliders, style), null), sliders);
});

test('styles read back from the adjustments record, and damaged ones are refused', () => {
    assert.equal(readImageStyle({ exposure: 1 }), undefined);
    for (const style of [
        { id: 'warm', strength: 1 },
        { id: 'twoColors', strength: 100, colors: { dark: '#000001', light: '#ff00aa' } },
    ] satisfies ImageStyle[])
        assert.deepEqual(readImageStyle(styleEntries(style)), style);
    for (const damaged of [
        { 'style.sepia': 0 },
        { 'style.sepia': 101 },
        { 'style.sepia': 50.5 },
        { 'style.sepia': 50, 'style.warm': 50 },
        { 'style.sepia': 50, 'style.dark': 1 },
        { 'style.twoColors': 50, 'style.dark': 1 },
        { 'style.twoColors': 50, 'style.dark': 1, 'style.light': 0x1000000 },
        { 'style.later': 50 },
    ])
        assert.equal(readImageStyle(damaged), null, JSON.stringify(damaged));
});

test('adjustments are the same when they change an image the same way', () => {
    const sepia = withImageStyle({}, { id: 'sepia', strength: 50 } as ImageStyle);
    assert.ok(sameAdjustments({}, { exposure: 0, contrast: 0 }));
    assert.ok(!sameAdjustments({ exposure: 0.5 }, {}));
    assert.ok(!sameAdjustments({}, sepia));
    assert.ok(sameAdjustments({ ...sepia }, sepia));
});
