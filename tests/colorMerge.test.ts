import assert from 'node:assert/strict';
import test from 'node:test';
import {
    closestColors,
    densestWindow,
    dimOtherColors,
    findColorPixels,
    mergeColor,
    mergeColors,
    parseRgbaHex,
    rgbaToHex,
    swatchDistance,
    swatchRgba,
    touchingColors,
    type Rgba,
} from '../src/lib/colorMerge.ts';

/** Build RGBA bytes from a grid of palette letters. */
function image(rows: string[], palette: Record<string, Rgba>) {
    const height = rows.length;
    const width = rows[0].length;
    const data = new Uint8ClampedArray(width * height * 4);
    rows.forEach((row, y) =>
        [...row].forEach((ch, x) => data.set(palette[ch], (y * width + x) * 4))
    );
    return { data, width, height };
}

const RED: Rgba = [200, 30, 40, 255];
const DARK: Rgba = [24, 18, 25, 255];
const BLUR: Rgba = [70, 25, 36, 255];
const GLASS: Rgba = [70, 25, 36, 128]; // same RGB as BLUR, half transparent
const SKIN: Rgba = [240, 210, 190, 255];
const HOLE_A: Rgba = [0, 0, 0, 0];
const HOLE_B: Rgba = [9, 9, 9, 0]; // transparent with leftover RGB
const PALETTE = { r: RED, d: DARK, b: BLUR, g: GLASS, s: SKIN, h: HOLE_A, H: HOLE_B };

const ROWS = ['rrrbddss', 'rrbbddss', 'rggbddsh', 'rrrbddHh'];

test('a merge changes only the chosen color, as exact RGBA', () => {
    const { data } = image(ROWS, PALETTE);
    const before = data.slice();
    const changed = mergeColor(data, BLUR, DARK);
    assert.equal(changed.length, 5);
    for (let p = 0; p < before.length / 4; p++) {
        const i = p * 4;
        const wasBlur =
            before[i] === 70 &&
            before[i + 1] === 25 &&
            before[i + 2] === 36 &&
            before[i + 3] === 255;
        const now = [...data.slice(i, i + 4)];
        if (wasBlur) assert.deepEqual(now, [...DARK], `pixel ${p} merged`);
        else assert.deepEqual(now, [...before.slice(i, i + 4)], `pixel ${p} untouched`);
    }
});

test('alpha is preserved: same-RGB colors with other alpha and transparent pixels stay', () => {
    const { data } = image(ROWS, PALETTE);
    const before = data.slice();
    mergeColor(data, BLUR, SKIN);
    // GLASS shares BLUR's RGB but not its alpha, so it is a different swatch and must not move.
    assert.deepEqual(findColorPixels(data, GLASS), findColorPixels(before, GLASS));
    for (const p of findColorPixels(before, GLASS)) {
        assert.equal(data[p * 4 + 3], 128, 'semi-transparent pixel keeps its alpha');
    }
    // Transparent pixels keep their exact bytes, including leftover RGB.
    for (let i = 0; i < before.length; i += 4) {
        if (before[i + 3] === 0)
            assert.deepEqual([...data.slice(i, i + 4)], [...before.slice(i, i + 4)]);
    }
});

test('merging a semi-transparent color keeps the target alpha instead of forcing opaque', () => {
    const { data } = image(ROWS, PALETTE);
    const halfDark: Rgba = [24, 18, 25, 128];
    mergeColor(data, GLASS, halfDark);
    for (const p of findColorPixels(data, halfDark)) assert.equal(data[p * 4 + 3], 128);
    assert.equal(findColorPixels(data, halfDark).length, 2);
    assert.equal(findColorPixels(data, GLASS).length, 0);
});

test('the transparent swatch matches every alpha-0 pixel and merges to canonical black', () => {
    const { data } = image(ROWS, PALETTE);
    assert.equal(findColorPixels(data, HOLE_A).length, 3);
    assert.equal(findColorPixels(data, HOLE_B).length, 3, 'any transparent RGB is the same swatch');
    const skin = findColorPixels(data, SKIN);
    assert.equal(skin.length, 5);
    mergeColor(data, SKIN, [5, 6, 7, 0]);
    assert.equal(findColorPixels(data, HOLE_A).length, 3 + 5);
    // Merged-in pixels are written as canonical [0, 0, 0, 0], whatever RGB the target carried.
    for (const p of skin) assert.deepEqual([...data.slice(p * 4, p * 4 + 4)], [0, 0, 0, 0]);
});

test('a merge changes exactly the pixels it reports, so the previous image undoes it', () => {
    // Undo restores the previous history image; this checks that nothing outside the reported
    // pixels moved, so that image is the exact inverse.
    const { data } = image(ROWS, PALETTE);
    const before = data.slice();
    const changed = mergeColor(data, BLUR, RED);
    assert.notDeepEqual(data, before);
    const undone = data.slice();
    for (const p of changed) undone.set(before.subarray(p * 4, p * 4 + 4), p * 4);
    assert.deepEqual(undone, before);
    assert.deepEqual(changed, findColorPixels(before, BLUR));
    // Merging a color into itself changes nothing.
    const merged = data.slice();
    assert.equal(mergeColor(data, RED, RED).length, 0);
    assert.deepEqual(data, merged);
});

test('touching colors are counted per shared pixel edge, most first', () => {
    const { data, width, height } = image(ROWS, PALETTE);
    const pixels = findColorPixels(data, BLUR);
    const touching = touchingColors(data, width, height, pixels, BLUR);
    assert.deepEqual(
        touching.map((t) => [rgbaToHex(t.color), t.contacts]),
        [
            ['#181219', 4],
            ['#c81e28', 4],
            ['#46192480', 2],
        ]
    );
});

test('a touching limit keeps the same leaders as the full ranking', () => {
    // 64×64 noise of many colors around a single source pixel row.
    const width = 64;
    const height = 64;
    const data = new Uint8ClampedArray(width * height * 4);
    let seed = 7;
    for (let i = 0; i < data.length; i += 4) {
        seed = (seed * 1103515245 + 12345) >>> 0;
        data.set([seed & 7, (seed >> 3) & 7, (seed >> 6) & 7, 255], i);
    }
    for (let x = 0; x < width; x++) data.set(BLUR, (32 * width + x) * 4);
    const pixels = findColorPixels(data, BLUR);
    const all = touchingColors(data, width, height, pixels, BLUR);
    assert.ok(all.length > 4);
    assert.deepEqual(touchingColors(data, width, height, pixels, BLUR, 4), all.slice(0, 4));
    assert.deepEqual(touchingColors(data, width, height, pixels, BLUR, 0), []);
    // Colors asked for are added when they touch, and never twice.
    const last = all[all.length - 1];
    const also = [all[0].color, last.color, RED];
    assert.deepEqual(touchingColors(data, width, height, pixels, BLUR, 4, also), [
        ...all.slice(0, 4),
        last,
    ]);
});

test('touching ties sort like hex text: opaque first, then alpha variants', () => {
    // A source pixel row with one neighbour of each color above and below, so all tie.
    const A: Rgba = [17, 34, 51, 255];
    const A_HALF: Rgba = [17, 34, 51, 128];
    const SRC: Rgba = [200, 200, 200, 255];
    const { data, width, height } = image(['bcah', 'ssss', 'hacb'], {
        a: A,
        b: A_HALF,
        c: [17, 34, 50, 255],
        h: HOLE_A,
        s: SRC,
    });
    const pixels = findColorPixels(data, SRC);
    const order = touchingColors(data, width, height, pixels, SRC).map((t) => rgbaToHex(t.color));
    assert.deepEqual(order, ['#00000000', '#112232', '#112233', '#11223380']);
    assert.deepEqual(
        touchingColors(data, width, height, pixels, SRC, 2).map((t) => rgbaToHex(t.color)),
        order.slice(0, 2)
    );
});

test('transparent neighbours count as one touching swatch', () => {
    const { data, width, height } = image(ROWS, PALETTE);
    const pixels = findColorPixels(data, SKIN);
    const touching = touchingColors(data, width, height, pixels, SKIN);
    const hole = touching.find((t) => t.color[3] === 0);
    assert.ok(hole);
    assert.deepEqual([...hole.color], [0, 0, 0, 0]);
    assert.equal(hole.contacts, 3);
});

test('closest colors rank by ΔE00 plus alpha difference, skip itself and transparent', () => {
    const candidates = [RED, DARK, BLUR, GLASS, SKIN, HOLE_A];
    const closest = closestColors(BLUR, candidates, 3);
    assert.deepEqual(
        closest.map((c) => rgbaToHex(c.color)),
        ['#181219', '#c81e28', '#46192480']
    );
    assert.ok(closest[0].deltaE < closest[1].deltaE);
    assert.ok(Math.abs(swatchDistance(BLUR, GLASS) - (127 * 100) / 255) < 1e-9);
    assert.equal(swatchDistance(BLUR, HOLE_A), Infinity);
    assert.equal(closestColors(BLUR, candidates, 0).length, 0);
});

test('swatch color parsing is canonical', () => {
    assert.deepEqual(swatchRgba('#461924', 255), [70, 25, 36, 255]);
    assert.deepEqual(swatchRgba('#461924', 0), [0, 0, 0, 0]);
    assert.deepEqual(parseRgbaHex('#46192480'), [70, 25, 36, 128]);
    assert.deepEqual(parseRgbaHex('461924'), [70, 25, 36, 255]);
    assert.deepEqual(parseRgbaHex('#12345600'), [0, 0, 0, 0]);
    assert.equal(rgbaToHex([70, 25, 36, 255]), '#461924');
    assert.equal(rgbaToHex([70, 25, 36, 128]), '#46192480');
});

test('the inset window centers on the densest cluster and stays inside the image', () => {
    const width = 100;
    const height = 60;
    const pixels: number[] = [3 * width + 90]; // a stray pixel
    for (let y = 40; y < 44; y++) for (let x = 10; x < 14; x++) pixels.push(y * width + x);
    const win = densestWindow(Uint32Array.from(pixels.sort((a, b) => a - b)), width, height, 20);
    assert.deepEqual(win, { x: 2, y: 32, width: 20, height: 20 });
    assert.equal(densestWindow(new Uint32Array(0), width, height, 20), null);
    const clamped = densestWindow(Uint32Array.from([0]), 8, 6, 20);
    assert.deepEqual(clamped, { x: 0, y: 0, width: 6, height: 6 });
});

test('dimming matches raw pixels but draws the shown (adjusted) values', () => {
    const { data } = image(ROWS, PALETTE);
    const shown = data.map((v, i) => (i % 4 === 3 ? v : 255 - v));
    const out = new Uint8ClampedArray(data.length);
    dimOtherColors(data, BLUR, 0.5, out, shown);
    for (const p of findColorPixels(data, BLUR)) {
        assert.deepEqual([...out.slice(p * 4, p * 4 + 4)], [...shown.slice(p * 4, p * 4 + 4)]);
    }
    assert.equal(out[0], Math.round(shown[0] * 0.5));
});

test('pixel search handles more matches than its first buffer', () => {
    const data = new Uint8ClampedArray(10000 * 4);
    for (let i = 0; i < data.length; i += 4) data.set(i % 8 === 0 ? RED : DARK, i);
    const pixels = findColorPixels(data, RED);
    assert.equal(pixels.length, 5000);
    assert.equal(pixels[4999], 9998);
});

test('dimming keeps the chosen color exact and darkens the rest without touching alpha', () => {
    const { data } = image(ROWS, PALETTE);
    const out = new Uint8ClampedArray(data.length);
    dimOtherColors(data, BLUR, 0.75, out);
    for (let i = 0; i < data.length; i += 4) {
        const isBlur =
            data[i] === 70 && data[i + 1] === 25 && data[i + 2] === 36 && data[i + 3] === 255;
        if (isBlur) assert.deepEqual([...out.slice(i, i + 4)], [...data.slice(i, i + 4)]);
        else {
            assert.equal(out[i + 3], data[i + 3]);
            assert.equal(out[i], Math.round(data[i] * 0.25));
        }
    }
});

test('merging several colors at once equals merging them one by one', () => {
    const { data } = image(ROWS, PALETTE);
    const oneByOne = data.slice();
    for (const color of [RED, BLUR, HOLE_B]) mergeColor(oneByOne, color, DARK);
    // The kept color may be among the chosen ones; its own pixels don't count as changed.
    const changed = mergeColors(data, [RED, BLUR, HOLE_B, DARK], DARK);
    assert.deepEqual(data, oneByOne);
    assert.equal(changed.length, 9 + 5 + 3);
    assert.equal(findColorPixels(data, GLASS).length, 2);
});
