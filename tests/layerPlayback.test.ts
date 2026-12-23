import assert from 'node:assert/strict';
import test from 'node:test';

import {
    layerPlayTick,
    loadPlaySpeed,
    nextPlaySpeed,
    PLAY_SPEEDS,
    savePlaySpeed,
} from '../src/lib/layerPlayback.ts';
import { testWithStorage } from './helpers/memoryStorage.ts';

test('playback runs 2 and 4 times as fast without drawing more often', () => {
    for (const layerCount of [2, 10, 40, 100, 126, 1000]) {
        const duration = (speed: (typeof PLAY_SPEEDS)[number]) => {
            const { ms, layers } = layerPlayTick(layerCount, speed);
            assert.ok(ms >= 40 && Number.isInteger(layers) && layers >= 1);
            return (ms * layerCount) / layers;
        };
        assert.ok(Math.abs(duration('1') / duration('2') - 2) < 1e-9);
        assert.ok(Math.abs(duration('1') / duration('4') - 4) < 1e-9);
    }
    assert.deepEqual(layerPlayTick(10, '1'), { ms: 350, layers: 1 });
    assert.deepEqual(layerPlayTick(1000, '4'), { ms: 40, layers: 4 });
});

testWithStorage('the play speed cycles and is remembered', (storage) => {
    assert.equal(loadPlaySpeed(), '1');
    assert.deepEqual(PLAY_SPEEDS.map(nextPlaySpeed), ['2', '4', '1']);
    savePlaySpeed('4');
    assert.equal(loadPlaySpeed(), '4');
    storage.setItem('kromacut.ui.playSpeed.v1', '3');
    assert.equal(loadPlaySpeed(), '1');
});
