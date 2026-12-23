import assert from 'node:assert/strict';
import test from 'node:test';
import { completeHexColor, withRecentColor } from '../src/lib/recentColors.ts';

test('recent colors keep the last eight, newest first and without repeats', () => {
    let colors: string[] = [];
    for (let i = 0; i < 10; i += 1) colors = withRecentColor(colors, `#00000${i}`);
    assert.deepEqual(
        colors,
        [9, 8, 7, 6, 5, 4, 3, 2].map((i) => `#00000${i}`)
    );
    colors = withRecentColor(colors, '#000005');
    assert.equal(colors[0], '#000005');
    assert.equal(colors.length, 8);
});

test('a half-typed color is not remembered', () => {
    assert.deepEqual(withRecentColor(['#ffffff'], '#12'), ['#ffffff']);
    assert.equal(completeHexColor('#ABC'), '#aabbcc');
    assert.equal(completeHexColor('12ab34'), '#12ab34');
    assert.equal(completeHexColor('#12ab34ff'), null);
});
