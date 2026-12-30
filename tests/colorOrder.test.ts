import assert from 'node:assert/strict';
import test from 'node:test';

import { reconcileColorOrder } from '../src/lib/colorOrder.ts';

test('a previous order carries over by hex and alpha, skipping stale and repeated entries', () => {
    const filtered = [
        { hex: '#000000', a: 255 },
        { hex: '#ffffff', a: 255 },
        { hex: '#ffffff', a: 128 },
        { hex: '#888888', a: 255 },
        { hex: '#ff0000', a: 255 },
    ];
    const previousFiltered = [
        { hex: '#ffffff', a: 128 },
        { hex: '#ff0000', a: 255 },
        { hex: '#ffffff', a: 255 },
        { hex: '#00ff00', a: 255 },
    ];
    // 9 is out of range, 3 is gone from the new palette and the second 2 repeats.
    const order = reconcileColorOrder(filtered, previousFiltered, [2, 9, 3, 0, 2, 1]);
    // Kept colors follow the old order; new ones join by luminance, darkest first.
    assert.deepEqual(order, [1, 2, 4, 0, 3]);
});

test('color-order reconciliation handles the full palette cap without losing indices', () => {
    const size = 2 ** 14;
    const filtered = Array.from({ length: size }, (_, index) => ({
        hex: `#${index.toString(16).padStart(6, '0')}`,
        a: 255,
    }));
    const previousOrder = Array.from({ length: size }, (_, index) => size - index - 1);
    const order = reconcileColorOrder(filtered, filtered, previousOrder);

    assert.equal(order.length, size);
    assert.equal(new Set(order).size, size);
    assert.equal(order[0], size - 1);
    assert.equal(order.at(-1), 0);
});
