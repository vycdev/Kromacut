import type { PreviewColorMode, PreviewRenderMode } from '../types';
import { STORAGE_KEYS } from './storageKeys.ts';
import { createEnumPreference } from './storedPreference.ts';

export const PREVIEW_RENDER_MODE_STORAGE_KEY = STORAGE_KEYS.previewRenderMode;

export function isPreviewRenderMode(value: unknown): value is PreviewRenderMode {
    return (
        value === 'color-accurate' ||
        value === 'shaded' ||
        value === 'transparent' ||
        value === 'wireframe'
    );
}

// The in-memory preview state remains usable when storage is unavailable.
const renderMode = createEnumPreference(
    PREVIEW_RENDER_MODE_STORAGE_KEY,
    isPreviewRenderMode,
    'shaded'
);
export const loadPreviewRenderMode = (): PreviewRenderMode => renderMode.load();
export const savePreviewRenderMode = (mode: PreviewRenderMode): void => renderMode.save(mode);

export const PREVIEW_COLOR_MODE_STORAGE_KEY = STORAGE_KEYS.previewColorMode;

export function isPreviewColorMode(value: unknown): value is PreviewColorMode {
    return value === 'simulated' || value === 'physical';
}

const colorMode = createEnumPreference(
    PREVIEW_COLOR_MODE_STORAGE_KEY,
    isPreviewColorMode,
    'simulated'
);
export const loadPreviewColorMode = (): PreviewColorMode => colorMode.load();
export const savePreviewColorMode = (mode: PreviewColorMode): void => colorMode.save(mode);

/** Order of the Colors list in Results: largest image area first, or largest error first. */
export type ResultsColorSort = 'area' | 'worst';

const resultsColorSort = createEnumPreference<ResultsColorSort>(
    STORAGE_KEYS.resultsColorSort,
    ['area', 'worst'],
    'area'
);
export const loadResultsColorSort = (): ResultsColorSort => resultsColorSort.load();
export const saveResultsColorSort = (sort: ResultsColorSort): void => resultsColorSort.save(sort);
