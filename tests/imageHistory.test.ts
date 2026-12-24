import assert from 'node:assert/strict';
import test from 'node:test';

import {
    createImageHistory,
    imageHistoryReducer,
    type ImageHistoryAction,
    type ImageHistoryState,
} from '../src/lib/imageHistory.ts';

const run = (state: ImageHistoryState, ...actions: ImageHistoryAction[]) =>
    actions.reduce(imageHistoryReducer, state);
const set = (next: string): ImageHistoryAction => ({ type: 'set', next, pushHistory: true });
const undo = (steps = 1): ImageHistoryAction => ({ type: 'undo', steps });
const clear = (...forget: string[]): ImageHistoryAction => ({
    type: 'clear',
    forget: new Set(forget),
});
const redo = (steps = 1): ImageHistoryAction => ({ type: 'redo', steps });
/** An image `a` edited to `b`, `c` and `d`. */
const edited = run(createImageHistory('a'), set('b'), set('c'), set('d'));

test('undo and redo lose no step, also when several run before React renders', () => {
    const back = run(edited, undo(), undo());
    assert.deepEqual(back, { imageSrc: 'b', past: ['a'], future: ['d', 'c'], removed: null });
    assert.deepEqual(run(back, redo(), redo()), edited);
    assert.deepEqual(run(back, redo()).imageSrc, 'c');
});

test('several steps at once equal the same steps one by one', () => {
    for (const steps of [1, 2, 3]) {
        const single = Array.from({ length: steps }, () => undo());
        assert.deepEqual(run(edited, undo(steps)), run(edited, ...single));
        assert.deepEqual(run(edited, undo(steps), redo(steps)), edited);
    }
    // More than there are stops at the first image.
    assert.equal(run(edited, undo(9)).imageSrc, 'a');
    assert.equal(run(edited, undo(9), redo(9)).imageSrc, 'd');
});

test('undo and redo with nothing to do change nothing', () => {
    const fresh = createImageHistory('a');
    assert.equal(run(fresh, undo()), fresh);
    assert.equal(run(fresh, redo()), fresh);
    assert.equal(run(edited, undo(0)), edited);
});

test('an edit starts a new redo branch, and a silent swap adds no step', () => {
    const branch = run(edited, undo(2), set('e'));
    assert.deepEqual(branch, { imageSrc: 'e', past: ['a', 'b'], future: [], removed: null });
    const swapped = run(edited, { type: 'set', next: 'x', pushHistory: false });
    assert.deepEqual(swapped, { imageSrc: 'x', past: ['a', 'b', 'c'], future: [], removed: null });
});

test('a removed image comes back with its steps, or Undo skips it', () => {
    const removed = run(edited, undo(), clear());
    assert.equal(removed.imageSrc, null);
    assert.deepEqual(run(removed, { type: 'restoreRemoved' }), run(edited, undo()));
    assert.deepEqual(run(removed, undo()), {
        imageSrc: 'b',
        past: ['a'],
        future: ['d'],
        removed: null,
    });
    const forgotten = run(removed, { type: 'forgetRemoved' });
    assert.equal(run(forgotten, { type: 'restoreRemoved' }), forgotten);
    assert.equal(run(removed, set('n')).removed, null);
});

test('redo steps that need the removed image go with it and come back with it', () => {
    const before = run(edited, undo(2));
    const removed = run(before, clear('c'));
    assert.deepEqual(removed.future, ['d']);
    assert.deepEqual(run(removed, { type: 'restoreRemoved' }), before);
});

test('rebuilt and dropped steps also change in the removed image', () => {
    const removed = run(edited, undo(), clear());
    const rebuilt = run(removed, {
        type: 'replaceEntries',
        replacements: new Map([
            ['a', 'A'],
            ['d', 'D'],
        ]),
    });
    assert.deepEqual(rebuilt.past, ['A', 'b']);
    assert.deepEqual(rebuilt.future, ['D']);
    assert.deepEqual(rebuilt.removed, { imageSrc: 'c', past: ['A', 'b'], future: ['D'] });
    const dropped = run(rebuilt, { type: 'removeEntries', entries: new Set(['A', 'D']) });
    assert.deepEqual(dropped.past, ['b']);
    assert.deepEqual(dropped.removed, { imageSrc: 'c', past: ['b'], future: [] });
    // Lists without a match stay the same objects, so nothing re-renders for them.
    const same = run(edited, { type: 'removeEntries', entries: new Set(['z']) });
    assert.equal(same.past, edited.past);
});
