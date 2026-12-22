import test from 'node:test';
import assert from 'node:assert/strict';

import {
    NARROW_MERGE_MAX_PIXELS,
    NARROW_MERGE_TOO_LARGE,
    assertNarrowMergeSize,
    canMergeNarrowRegions,
    mergeNarrowRegions,
    mergeNarrowRegionsForPrint,
    visibleCropWidth,
    type NarrowMergeRule,
} from '../src/lib/narrowRegionMerge.ts';
import {
    PRINTABLE_FEATURE_NEIGHBOR_TAKEOVER,
    PRINTABLE_FEATURE_NO_SUPPORT,
    printableCorePixels,
    simulatePrintableFeatures,
} from '../src/lib/printableFeatures.ts';
import { computeNozzlePreview, renderNozzleView } from '../src/lib/nozzlePreview.ts';

type Rgba = readonly [number, number, number, number];
const YELLOW: Rgba = [250, 204, 21, 255];
const BLUE: Rgba = [59, 130, 246, 255];
const BLACK: Rgba = [0, 0, 0, 255];
const DARK: Rgba = [40, 40, 40, 255];
const WHITE: Rgba = [255, 255, 255, 255];
const RED: Rgba = [220, 20, 20, 255];
const CLEAR: Rgba = [0, 0, 0, 0];

function image(width: number, height: number, paint: (x: number, y: number) => Rgba) {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) data.set(paint(x, y), (y * width + x) * 4);
    }
    return data;
}

const at = (data: Uint8ClampedArray, width: number, x: number, y: number) =>
    [...data.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)] as number[];

/** 0.1 mm pixels and a 0.42 mm line: regions under about 4 px are narrow. */
function merge(
    width: number,
    height: number,
    data: Uint8ClampedArray,
    rule: NarrowMergeRule,
    lineWidthMm = 0.42
) {
    const copy = new Uint8ClampedArray(data);
    const result = mergeNarrowRegions({
        width,
        height,
        data: copy,
        pixelSizeMm: 0.1,
        lineWidthMm,
        rule,
    });
    return { data: copy, result };
}

test('nearest color splits a thin line between the two wider colors it separates', () => {
    // Yellow | 2 px black line | blue, each side 12 px wide.
    const width = 26;
    const height = 12;
    const source = image(width, height, (x) => (x < 12 ? YELLOW : x < 14 ? BLACK : BLUE));
    const { data, result } = merge(width, height, source, 'nearest');
    for (let y = 0; y < height; y++) {
        assert.deepEqual(at(data, width, 12, y), [...YELLOW]);
        assert.deepEqual(at(data, width, 13, y), [...BLUE]);
        assert.deepEqual(at(data, width, 0, y), [...YELLOW], 'wide regions are untouched');
        assert.deepEqual(at(data, width, 25, y), [...BLUE]);
    }
    assert.equal(result.mergedPixelCount, 2 * height);
    assert.equal(result.mergedRegionCount, 1);
    assert.equal(result.isolatedPixelCount, 0);
});

test('nearest color stays inside each narrow region at a junction', () => {
    // A long 2 px stripe touches its own wide neighbor (yellow) only at its left end. A crossing
    // narrow stripe (black) touches a wide blue block far from that end. Every stripe pixel must
    // take yellow, never the blue that only the crossing stripe touches.
    const width = 44;
    const height = 22;
    const STRIPE = RED;
    const source = image(width, height, (x, y) => {
        if (x < 10) return YELLOW;
        if (y >= 10 && y <= 11 && x <= 39) return STRIPE;
        if (x >= 30 && x <= 31 && y <= 9) return BLACK;
        if (x >= 32 && y <= 5) return BLUE;
        return CLEAR;
    });
    const { data, result } = merge(width, height, source, 'nearest');
    for (let x = 10; x <= 39; x++) {
        for (const y of [10, 11]) {
            assert.deepEqual(at(data, width, x, y), [...YELLOW], `stripe pixel ${x},${y}`);
        }
    }
    for (let y = 0; y <= 9; y++) assert.deepEqual(at(data, width, 31, y), [...BLUE]);
    assert.equal(result.mergedRegionCount, 2);
    assert.equal(result.mergedPixelCount, 30 * 2 + 10 * 2);
});

test('most similar color gives the whole region the closest-looking wider neighbor', () => {
    // A dark gray line between black and white turns black as a whole.
    const width = 26;
    const height = 12;
    const source = image(width, height, (x) => (x < 12 ? WHITE : x < 14 ? DARK : BLACK));
    const { data, result } = merge(width, height, source, 'similar');
    for (let y = 0; y < height; y++) {
        assert.deepEqual(at(data, width, 12, y), [...BLACK]);
        assert.deepEqual(at(data, width, 13, y), [...BLACK]);
        assert.deepEqual(at(data, width, 11, y), [...WHITE]);
    }
    assert.equal(result.mergedPixelCount, 2 * height);
    assert.equal(result.mergedRegionCount, 1);
});

test('isolated narrow islands and regions behind transparency are left alone', () => {
    const width = 30;
    const height = 14;
    const source = image(width, height, (x, y) => {
        // A wide blue block on the left.
        if (x < 12) return BLUE;
        // A transparent gap, then a thin red line touching only transparency.
        if (x === 13 || x === 14) return CLEAR;
        if (x === 15 && y > 1 && y < 12) return RED;
        // A one-pixel speck with nothing around it.
        if (x === 25 && y === 7) return BLACK;
        // A thin black line touching only the thin yellow line next to it.
        if (x === 20 && y > 1 && y < 12) return BLACK;
        if (x === 21 && y > 1 && y < 12) return YELLOW;
        return CLEAR;
    });
    for (const rule of ['nearest', 'similar'] as const) {
        const { data, result } = merge(width, height, source, rule);
        assert.deepEqual([...data], [...source], `${rule}: nothing changes`);
        assert.equal(result.mergedPixelCount, 0);
        assert.equal(result.isolatedPixelCount, 10 + 1 + 20);
    }
});

test('a merge never changes alpha, transparent pixels or wide regions', () => {
    const width = 24;
    const height = 16;
    const source = image(width, height, (x, y) => {
        if (y < 2) return CLEAR;
        if (x === 11 && y > 3) return [0, 0, 0, 128];
        return x < 11 ? YELLOW : BLUE;
    });
    for (const rule of ['nearest', 'similar'] as const) {
        const { data } = merge(width, height, source, rule);
        for (let i = 0; i < width * height; i++) {
            assert.equal(data[i * 4 + 3], source[i * 4 + 3], `${rule}: alpha at ${i}`);
        }
        assert.deepEqual(at(data, width, 11, 8).slice(3), [128]);
        assert.notDeepEqual(at(data, width, 11, 8).slice(0, 3), [0, 0, 0]);
        assert.deepEqual(at(data, width, 0, 0), [...CLEAR]);
    }
});

/** Deterministic noise-like image of blobs, transparency included. */
function blobs(seed: number, width: number, height: number) {
    let state = seed >>> 0;
    const random = () => (state = (Math.imul(state, 1103515245) + 12345) >>> 0) / 2 ** 32;
    const count = 3 + Math.floor(random() * 10);
    const sites = Array.from({ length: count }, () => ({
        x: random() * width,
        y: random() * height,
        stretch: 1 + Math.floor(random() * 3),
        color: Math.floor(random() * 5),
    }));
    return image(width, height, (x, y) => {
        let best = sites[0];
        let bestDistance = Infinity;
        for (const site of sites) {
            const distance = (x - site.x) ** 2 + (y - site.y) ** 2 * site.stretch;
            if (distance < bestDistance) {
                bestDistance = distance;
                best = site;
            }
        }
        if (best.color === 4) return CLEAR;
        return [best.color * 60, 255 - best.color * 45, 30 + best.color * 20, 255];
    });
}

test('merging changes exactly the amber "Too narrow" pixels and is deterministic', () => {
    for (let seed = 1; seed <= 40; seed++) {
        const width = 8 + (seed % 7) * 6;
        const height = 8 + (seed % 5) * 7;
        const source = blobs(seed, width, height);
        for (const lineWidthMm of [0.2, 0.42, 0.8]) {
            const { changeMask } = simulatePrintableFeatures({
                width,
                height,
                data: source,
                pixelSizeMm: 0.1,
                lineWidthMm,
            });
            let near = 0;
            let isolated = 0;
            for (const category of changeMask) {
                if (category === PRINTABLE_FEATURE_NEIGHBOR_TAKEOVER) near++;
                else if (category === PRINTABLE_FEATURE_NO_SUPPORT) isolated++;
            }
            for (const rule of ['nearest', 'similar'] as const) {
                const first = merge(width, height, source, rule, lineWidthMm);
                const second = merge(width, height, source, rule, lineWidthMm);
                assert.deepEqual([...first.data], [...second.data], 'same input, same output');
                assert.deepEqual(first.result, second.result);
                assert.equal(first.result.isolatedPixelCount, isolated);
                let changed = 0;
                for (let i = 0; i < width * height; i++) {
                    const moved =
                        first.data[i * 4] !== source[i * 4] ||
                        first.data[i * 4 + 1] !== source[i * 4 + 1] ||
                        first.data[i * 4 + 2] !== source[i * 4 + 2];
                    if (!moved) continue;
                    changed++;
                    assert.equal(
                        changeMask[i],
                        PRINTABLE_FEATURE_NEIGHBOR_TAKEOVER,
                        `seed ${seed}: only amber pixels change`
                    );
                }
                assert.equal(changed, first.result.mergedPixelCount);
                if (rule === 'similar') assert.equal(changed, near, 'every amber pixel merges');
            }
        }
    }
});

test('the merge size limit is 4096 × 4096 and is checked before any pixel work', () => {
    assert.equal(NARROW_MERGE_MAX_PIXELS, 4096 * 4096);
    assert.equal(canMergeNarrowRegions(4096, 4096), true);
    assert.equal(canMergeNarrowRegions(8192, 2048), true);
    assert.equal(canMergeNarrowRegions(4097, 4096), false);
    assert.equal(canMergeNarrowRegions(0, 10), false);
    assert.equal(canMergeNarrowRegions(1.5, 10), false);
    assert.doesNotThrow(() => assertNarrowMergeSize(4096, 4096));
    assert.throws(() => assertNarrowMergeSize(5000, 5000), {
        name: 'RangeError',
        message: NARROW_MERGE_TOO_LARGE,
    });
    // A tiny buffer for a huge image: the size error comes first, so nothing sized by the
    // image was allocated.
    const tiny = new Uint8ClampedArray(4);
    const huge = { width: 20000, height: 20000, data: tiny, pixelSizeMm: 0.1, lineWidthMm: 0.4 };
    assert.throws(() => mergeNarrowRegions({ ...huge, rule: 'nearest' }), {
        message: NARROW_MERGE_TOO_LARGE,
    });
    assert.throws(
        () =>
            mergeNarrowRegionsForPrint(20000, 20000, tiny, {
                printWidthMm: 100,
                lineWidthMm: 0.4,
                rule: 'similar',
            }),
        { message: NARROW_MERGE_TOO_LARGE }
    );
});

test('the full-resolution merge measures the print width across the visible crop', () => {
    // 10 px transparent margins around a 20 px wide picture: yellow | 2 px black | blue.
    const width = 40;
    const height = 14;
    const source = image(width, height, (x) =>
        x < 10 || x >= 30 ? CLEAR : x < 19 ? YELLOW : x < 21 ? BLACK : BLUE
    );
    assert.equal(visibleCropWidth(source, width, height), 20);
    assert.equal(visibleCropWidth(new Uint8ClampedArray(16), 2, 2), 0);
    // 2 mm across 20 px is 0.1 mm per pixel: the 0.2 mm line is narrower than 0.42 mm.
    const merged = new Uint8ClampedArray(source);
    const coarse = mergeNarrowRegionsForPrint(width, height, merged, {
        printWidthMm: 2,
        lineWidthMm: 0.42,
        rule: 'nearest',
    });
    assert.equal(coarse.mergedPixelCount, 2 * height);
    // At 20 mm (1 mm per pixel) the same line is wide enough.
    const kept = new Uint8ClampedArray(source);
    const fine = mergeNarrowRegionsForPrint(width, height, kept, {
        printWidthMm: 20,
        lineWidthMm: 0.42,
        rule: 'nearest',
    });
    assert.equal(fine.mergedPixelCount, 0);
    assert.deepEqual([...kept], [...source]);
});

test('the "Merged" preview view shows the same merge Apply makes', async () => {
    const width = 26;
    const height = 12;
    const data = image(width, height, (x) => (x < 12 ? WHITE : x < 14 ? DARK : BLACK));
    const source = { width, height, cropWidth: width, cropHeight: height, data };
    for (const mergeRule of ['nearest', 'similar'] as const) {
        const preview = await computeNozzlePreview({
            source,
            printWidthMm: 2.6,
            lineWidthMm: 0.42,
            mergeRule,
        });
        const applied = new Uint8ClampedArray(data);
        mergeNarrowRegionsForPrint(width, height, applied, {
            printWidthMm: 2.6,
            lineWidthMm: 0.42,
            rule: mergeRule,
        });
        assert.equal(preview.mergeRule, mergeRule);
        assert.deepEqual([...renderNozzleView('merged', source, preview)], [...applied]);
        assert.equal(preview.mergedPixelCount, 2 * height);
    }
    assert.deepEqual([...source.data], [...data], 'the preview source is never changed');
});

/**
 * Brute-force core mask: a pixel is a core when a half-pixel lattice point inside it is at
 * least the line diameter (in lattice units) from every region boundary point. With `closed`, a
 * point on an edge or corner counts for every pixel it touches.
 */
function bruteForceCores(
    data: Uint8ClampedArray,
    width: number,
    height: number,
    d: number,
    closed: boolean
) {
    const differs = (a: number, b: number) => {
        const opaqueA = data[a * 4 + 3] !== 0;
        const opaqueB = data[b * 4 + 3] !== 0;
        if (opaqueA !== opaqueB) return true;
        if (!opaqueA) return false;
        return (
            data[a * 4] !== data[b * 4] ||
            data[a * 4 + 1] !== data[b * 4 + 1] ||
            data[a * 4 + 2] !== data[b * 4 + 2]
        );
    };
    const boundary: [number, number][] = [];
    for (let gx = 0; gx <= 2 * width; gx++) boundary.push([gx, 0], [gx, 2 * height]);
    for (let gy = 0; gy <= 2 * height; gy++) boundary.push([0, gy], [2 * width, gy]);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const pixel = y * width + x;
            if (x > 0 && differs(pixel - 1, pixel)) {
                for (let k = 0; k <= 2; k++) boundary.push([2 * x, 2 * y + k]);
            }
            if (y > 0 && differs(pixel - width, pixel)) {
                for (let k = 0; k <= 2; k++) boundary.push([2 * x + k, 2 * y]);
            }
        }
    }
    const cores = new Uint8Array(width * height);
    for (let gy = 1; gy < 2 * height; gy++) {
        for (let gx = 1; gx < 2 * width; gx++) {
            let nearest = Infinity;
            for (const [bx, by] of boundary) {
                nearest = Math.min(nearest, (gx - bx) ** 2 + (gy - by) ** 2);
            }
            if (nearest + 1e-9 < d * d) continue;
            for (let y = closed ? Math.ceil(gy / 2) - 1 : gy >> 1; y <= gy >> 1; y++) {
                for (let x = closed ? Math.ceil(gx / 2) - 1 : gx >> 1; x <= gx >> 1; x++) {
                    if (data[(y * width + x) * 4 + 3] !== 0) cores[y * width + x] = 1;
                }
            }
        }
    }
    return cores;
}

test('the core lattice gives exact results for every line width', () => {
    for (const d of [Math.SQRT2, 1.5, 2, 3, 4.2, Math.sqrt(20), 6, 8.5, 40]) {
        for (let seed = 1; seed <= 6; seed++) {
            const width = 10 + seed;
            const height = 9 + ((seed * 3) % 5);
            const data = blobs(seed * 17, width, height);
            for (const closed of [false, true]) {
                assert.deepEqual(
                    [...printableCorePixels(data, width, height, d, closed)],
                    [...bruteForceCores(data, width, height, d, closed)],
                    `diameter ${d}, seed ${seed}, closed ${closed}`
                );
            }
        }
    }
});

test('the core lattice is exact for lines too wide for one byte per point', () => {
    // In one flat region only the image border limits the line, so the cores are the pixels with
    // a lattice point at least the diameter from all four sides.
    const width = 300;
    const height = 280;
    const data = new Uint8ClampedArray(width * height * 4).fill(255);
    for (const d of [254.5, 255, 255.5, 256, 270.25]) {
        const cores = printableCorePixels(data, width, height, d);
        const inside = (pixel: number, side: number) =>
            [2 * pixel, 2 * pixel + 1].some((g) => g >= d && 2 * side - g >= d);
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                const expected = inside(x, width) && inside(y, height) ? 1 : 0;
                if (cores[y * width + x] !== expected) assert.fail(`diameter ${d} at ${x},${y}`);
            }
        }
    }
    assert.ok(!printableCorePixels(data, width, height, 280.5).includes(1));
});
