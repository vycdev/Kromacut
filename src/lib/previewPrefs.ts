import type { PreviewColorMode, PreviewRenderMode } from '../types';
import { STORAGE_KEYS } from './storageKeys.ts';

export const PREVIEW_RENDER_MODE_STORAGE_KEY = STORAGE_KEYS.previewRenderMode;

export function isPreviewRenderMode(value: unknown): value is PreviewRenderMode {
    return (
        value === 'color-accurate' ||
        value === 'shaded' ||
        value === 'transparent' ||
        value === 'wireframe'
    );
}

export function loadPreviewRenderMode(): PreviewRenderMode {
    try {
        const stored = localStorage.getItem(PREVIEW_RENDER_MODE_STORAGE_KEY);
        return isPreviewRenderMode(stored) ? stored : 'shaded';
    } catch {
        return 'shaded';
    }
}

export function savePreviewRenderMode(mode: PreviewRenderMode): void {
    try {
        localStorage.setItem(PREVIEW_RENDER_MODE_STORAGE_KEY, mode);
    } catch {
        // The in-memory preview state remains usable when storage is unavailable.
    }
}

export const PREVIEW_COLOR_MODE_STORAGE_KEY = STORAGE_KEYS.previewColorMode;

export function isPreviewColorMode(value: unknown): value is PreviewColorMode {
    return value === 'simulated' || value === 'physical';
}

export function loadPreviewColorMode(): PreviewColorMode {
    try {
        const stored = localStorage.getItem(PREVIEW_COLOR_MODE_STORAGE_KEY);
        return isPreviewColorMode(stored) ? stored : 'simulated';
    } catch {
        return 'simulated';
    }
}

export function savePreviewColorMode(mode: PreviewColorMode): void {
    try {
        localStorage.setItem(PREVIEW_COLOR_MODE_STORAGE_KEY, mode);
    } catch {
        // The in-memory preview state remains usable when storage is unavailable.
    }
}
