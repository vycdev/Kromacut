import assert from 'node:assert/strict';
import test from 'node:test';
import { straightEnd } from '../src/lib/measure.ts';

test('a straight measurement is level, upright or diagonal, whichever is nearest', () => {
    const start = { x: 10, y: 10 };
    assert.deepEqual(straightEnd(start, { x: 50, y: 14 }), { x: 50, y: 10 });
    assert.deepEqual(straightEnd(start, { x: 8, y: 0 }), { x: 10, y: 0 });
    assert.deepEqual(straightEnd(start, { x: 30, y: 40 }), { x: 30, y: 30 });
    assert.deepEqual(straightEnd(start, { x: 0, y: 18 }), { x: 2, y: 18 });
    assert.deepEqual(straightEnd(start, start), start);
});
