import assert from 'node:assert/strict';
import { testWithStorage } from './helpers/memoryStorage.ts';
import {
    PREVIEW_COLOR_MODE_STORAGE_KEY,
    PREVIEW_RENDER_MODE_STORAGE_KEY,
    isPreviewColorMode,
    isPreviewRenderMode,
    loadPreviewColorMode,
    loadPreviewRenderMode,
    savePreviewColorMode,
    savePreviewRenderMode,
} from '../src/lib/previewPrefs.ts';

testWithStorage('preview render mode defaults to shaded', () => {
    assert.equal(loadPreviewRenderMode(), 'shaded');
});

for (const mode of ['color-accurate', 'shaded', 'transparent', 'wireframe'] as const) {
    testWithStorage(`preview render mode persists ${mode}`, () => {
        localStorage.clear();
        savePreviewRenderMode(mode);
        assert.equal(localStorage.getItem(PREVIEW_RENDER_MODE_STORAGE_KEY), mode);
        assert.equal(loadPreviewRenderMode(), mode);
    });
}

testWithStorage('invalid preview render modes fall back to shaded', () => {
    localStorage.setItem(PREVIEW_RENDER_MODE_STORAGE_KEY, 'overlay');
    assert.equal(loadPreviewRenderMode(), 'shaded');
    assert.equal(isPreviewRenderMode('color-accurate'), true);
    assert.equal(isPreviewRenderMode('wireframe'), true);
    assert.equal(isPreviewRenderMode('overlay'), false);
});

testWithStorage('preview color mode defaults to simulated', () => {
    assert.equal(loadPreviewColorMode(), 'simulated');
});

for (const mode of ['simulated', 'physical'] as const) {
    testWithStorage(`preview color mode persists ${mode}`, () => {
        localStorage.clear();
        savePreviewColorMode(mode);
        assert.equal(localStorage.getItem(PREVIEW_COLOR_MODE_STORAGE_KEY), mode);
        assert.equal(loadPreviewColorMode(), mode);
    });
}

testWithStorage('invalid preview color modes fall back to simulated', () => {
    localStorage.setItem(PREVIEW_COLOR_MODE_STORAGE_KEY, 'blended');
    assert.equal(loadPreviewColorMode(), 'simulated');
    assert.equal(isPreviewColorMode('physical'), true);
    assert.equal(isPreviewColorMode('blended'), false);
});
