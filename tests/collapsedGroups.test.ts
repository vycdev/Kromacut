import assert from 'node:assert/strict';
import { testWithStorage } from './helpers/memoryStorage.ts';
import {
    loadCollapsedGroups,
    isGroupCollapsed,
    setGroupCollapsed,
} from '../src/lib/collapsedGroups.ts';

const KEY = 'kromacut.ui.collapsedGroups.v1';

testWithStorage('groups default to expanded when nothing is stored', () => {
    assert.equal(isGroupCollapsed('quantization'), false);
    assert.deepEqual(loadCollapsedGroups(), {});
});

testWithStorage('collapsing a group persists it', () => {
    setGroupCollapsed('quantization', true);
    assert.equal(isGroupCollapsed('quantization'), true);
    assert.equal(isGroupCollapsed('adjustments'), false);
});

testWithStorage('expanding a group removes it from storage', () => {
    setGroupCollapsed('quantization', true);
    setGroupCollapsed('quantization', false);
    assert.equal(isGroupCollapsed('quantization'), false);
    assert.equal(localStorage.getItem(KEY), '{}');
});

testWithStorage('multiple groups persist independently', () => {
    setGroupCollapsed('adjustments', true);
    setGroupCollapsed('dedither', true);
    setGroupCollapsed('adjustments', false);
    assert.deepEqual(loadCollapsedGroups(), { dedither: true });
});

testWithStorage('corrupt stored JSON falls back to expanded', () => {
    localStorage.setItem(KEY, 'not json{');
    assert.deepEqual(loadCollapsedGroups(), {});
    assert.equal(isGroupCollapsed('quantization'), false);
});

testWithStorage('non-object stored JSON falls back to expanded', () => {
    localStorage.setItem(KEY, '["quantization"]');
    assert.deepEqual(loadCollapsedGroups(), {});
});

testWithStorage('non-boolean entries are dropped on load', () => {
    localStorage.setItem(KEY, '{"quantization":true,"weird":"yes","n":1}');
    assert.deepEqual(loadCollapsedGroups(), { quantization: true });
});

testWithStorage('setGroupCollapsed repairs corrupt storage instead of throwing', () => {
    localStorage.setItem(KEY, 'not json{');
    setGroupCollapsed('swatches', true);
    assert.deepEqual(loadCollapsedGroups(), { swatches: true });
});
