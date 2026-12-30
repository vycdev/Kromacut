import test from 'node:test';
import assert from 'node:assert/strict';
import { hexLuminance } from '../src/lib/colorUtils.ts';
import {
    isResetSliceState,
    luminanceSliceOrder,
    maxSliceLayers,
    reconcileColorSlices,
    reorderSliceHeights,
    resetSliceHeights,
    sliceLayerCounts,
    snapDisplayedSliceHeights,
    sortedSliceOrder,
    uniformSliceHeights,
} from '../src/lib/colorSliceReconciliation.ts';

const black = { hex: '#000000', a: 255 };
const gray = { hex: '#808080', a: 255 };
const white = { hex: '#ffffff', a: 255 };
const red = { hex: '#ff0000', a: 255 };

const base = {
    previousFiltered: [],
    previousHeights: [],
    previousOrder: [],
    layerHeight: 0.2,
    firstLayerHeight: 0.2,
    pendingLayerReset: false,
    pendingFirstLayerReset: false,
};

test('a first palette starts dark to light at one layer each', () => {
    const result = reconcileColorSlices({ ...base, filtered: [white, black, gray] });
    assert.deepEqual(result.order, [1, 2, 0]);
    assert.deepEqual(result.heights, [0.2, 0.2, 0.2]);
    assert.equal(result.layerResetApplied, false);
    assert.equal(result.firstLayerResetApplied, false);
});

test('surviving colors keep their height and place; new colors append dark to light', () => {
    const result = reconcileColorSlices({
        ...base,
        filtered: [white, red, gray],
        previousFiltered: [gray, white],
        previousHeights: [1.2, 0.6],
        // White was printed first, then gray.
        previousOrder: [1, 0],
    });
    assert.deepEqual(result.order, [0, 2, 1]);
    assert.deepEqual(result.heights, [0.6, 0.2, 1.2]);
});

test('carried heights snap to the current grid, the first color to the first-layer grid', () => {
    const result = reconcileColorSlices({
        ...base,
        filtered: [black, white],
        previousFiltered: [black, white],
        previousHeights: [0.5, 0.75],
        previousOrder: [0, 1],
        layerHeight: 0.2,
        firstLayerHeight: 0.3,
    });
    // First: 0.3 + n × 0.2 → 0.5; later: n × 0.2 → 0.8.
    assert.deepEqual(result.heights, [0.5, 0.8]);
});

test('the same color with a different alpha is a different slice', () => {
    const result = reconcileColorSlices({
        ...base,
        filtered: [{ hex: '#000000', a: 128 }],
        previousFiltered: [black],
        previousHeights: [1],
        previousOrder: [0],
    });
    assert.deepEqual(result.heights, [0.2]);
});

test('invalid stored heights fall back to one layer', () => {
    const result = reconcileColorSlices({
        ...base,
        filtered: [black, gray, white],
        previousFiltered: [black, gray, white],
        previousHeights: [Number.NaN, -1, 20],
        previousOrder: [0, 1, 2],
    });
    // 20 mm is capped to the tallest printable step at or below 10 mm.
    assert.deepEqual(result.heights, [0.2, 0.2, 10]);
});

test('pending resets apply once colors are back, and only then', () => {
    const empty = reconcileColorSlices({
        ...base,
        filtered: [],
        pendingLayerReset: true,
        pendingFirstLayerReset: true,
    });
    assert.equal(empty.layerResetApplied, false);
    assert.equal(empty.firstLayerResetApplied, false);

    const layerReset = reconcileColorSlices({
        ...base,
        filtered: [black, white],
        previousFiltered: [black, white],
        previousHeights: [1, 2],
        previousOrder: [0, 1],
        layerHeight: 0.12,
        firstLayerHeight: 0.24,
        pendingLayerReset: true,
    });
    assert.equal(layerReset.layerResetApplied, true);
    assert.deepEqual(layerReset.heights, [0.24, 0.12]);

    const firstReset = reconcileColorSlices({
        ...base,
        filtered: [black, white],
        previousFiltered: [black, white],
        previousHeights: [1, 2],
        previousOrder: [0, 1],
        firstLayerHeight: 0.6,
        pendingFirstLayerReset: true,
    });
    assert.equal(firstReset.firstLayerResetApplied, true);
    assert.deepEqual(firstReset.heights, [0.6, 2]);
});

test('reset heights use one printable first layer, then one layer per color', () => {
    assert.deepEqual(resetSliceHeights([1, 1, 1], [2, 0, 1], 0.08, 0.2), [0.08, 0.08, 0.2]);
    // A first layer thinner than a regular layer prints as one regular layer.
    assert.deepEqual(resetSliceHeights([1, 1], [1, 0], 0.2, 0.1), [0.2, 0.2]);
});

test('snapping keeps the same array when every color is already on the grid', () => {
    const heights = [0.2, 0.6];
    assert.equal(snapDisplayedSliceHeights(heights, [0, 1], 0.2, 0.2), heights);

    const off = [0.25, 0.61, Number.NaN];
    const snapped = snapDisplayedSliceHeights(off, [1, 0, 2], 0.2, 0.3);
    assert.notEqual(snapped, off);
    // Index 1 is displayed first: 0.3 + n × 0.2.
    assert.deepEqual(snapped.slice(0, 2), [0.2, 0.7]);
    assert.ok(Number.isNaN(snapped[2]));
});

test('reset state means dark-to-light order at minimum heights', () => {
    const filtered = [white, black, gray];
    const order = luminanceSliceOrder(filtered);
    assert.deepEqual(order, [1, 2, 0]);
    assert.equal(isResetSliceState(order, order, [0.2, 0.3, 0.2], 0.2, 0.3), true);
    assert.equal(isResetSliceState(order, [2, 1, 0], [0.2, 0.3, 0.2], 0.2, 0.3), false);
    assert.equal(isResetSliceState(order, order, [0.4, 0.3, 0.2], 0.2, 0.3), false);
    // Missing heights count as one layer.
    assert.equal(isResetSliceState([0, 1], [0, 1], [0.2], 0.2, 0.2), true);
    assert.equal(isResetSliceState([], [], [], 0.2, 0.2), true);
});

test('the luminance order reads each color once and keeps equal colors in place', () => {
    let state = 7;
    const byte = () => (state = (Math.imul(state, 1103515245) + 12345) >>> 0) >>> 24;
    // Few distinct colors, so many tie, and then many.
    for (const mask of [0xc0, 0xff]) {
        let reads = 0;
        const filtered = Array.from({ length: 2000 }, () => {
            const hex = `#${[0, 0, 0].map(() => (byte() & mask).toString(16).padStart(2, '0')).join('')}`;
            return {
                a: 255,
                get hex() {
                    reads++;
                    return hex;
                },
            };
        });
        const order = luminanceSliceOrder(filtered);
        assert.equal(reads, filtered.length);
        assert.deepEqual(
            order,
            filtered
                .map((_, i) => i)
                .sort((a, b) => hexLuminance(filtered[a].hex) - hexLuminance(filtered[b].hex))
        );
    }
});

test('sort orders are dark first, light first and most used first', () => {
    const colors = [
        { ...white, count: 5 },
        { ...black, count: 5 },
        { ...gray, count: 9 },
    ];
    assert.deepEqual(sortedSliceOrder(colors, 'darkFirst'), [1, 2, 0]);
    assert.deepEqual(sortedSliceOrder(colors, 'lightFirst'), [0, 2, 1]);
    // Equal counts keep the dark-first order.
    assert.deepEqual(sortedSliceOrder(colors, 'mostUsed'), [2, 1, 0]);
});

test('sorting keeps every layer count, so sorting back restores the heights', () => {
    // 0.12 mm layers on a 0.2 mm first layer: 1, 2 and 3 layers.
    const heights = [0.2, 0.24, 0.36];
    const there = reorderSliceHeights(heights, [0, 1, 2], [2, 1, 0], 0.12, 0.2);
    assert.deepEqual(there, [0.12, 0.24, 0.44]);
    assert.equal(snapDisplayedSliceHeights(there, [2, 1, 0], 0.12, 0.2), there);
    assert.deepEqual(reorderSliceHeights(there, [2, 1, 0], [0, 1, 2], 0.12, 0.2), heights);
});

test('one layer count for every color stays on both grids and under the height limit', () => {
    const order = [2, 0, 1];
    const three = uniformSliceHeights([0.12, 0.48, 0.2], order, 3, 0.12, 0.2);
    assert.deepEqual(three, [0.36, 0.36, 0.44]);
    assert.equal(snapDisplayedSliceHeights(three, order, 0.12, 0.2), three);
    assert.deepEqual(sliceLayerCounts(three, order, 0.12, 0.2), [3, 3, 3]);
    assert.deepEqual(sliceLayerCounts([0.12, 0.48, 0.2], order, 0.12, 0.2), [1, 1, 4]);
    for (const [layer, first] of [
        [0.12, 0.2],
        [0.08, 0.08],
        [0.3, 0.1],
    ]) {
        const limit = maxSliceLayers(layer, first);
        const top = uniformSliceHeights([0, 0], [0, 1], limit, layer, first);
        assert.deepEqual(sliceLayerCounts(top, [0, 1], layer, first), [limit, limit]);
        assert.ok(Math.max(...top) <= 10);
    }
});
