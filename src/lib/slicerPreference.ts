import type { SlicerApp } from './desktopSlicer';
import { STORAGE_KEYS } from './storageKeys.ts';
import { readJsonStorage, removeStorage, writeJsonStorage } from './storedPreference.ts';

export const SLICER_PREFERENCE_STORAGE_KEY = STORAGE_KEYS.desktopSlicer;

/**
 * The slicer **Open in Slicer** uses without asking: the system's default 3MF app, or a specific
 * slicer app. No saved preference means the slicer chooser opens every time.
 */
export type SlicerPreference = { kind: 'system' } | { kind: 'app'; app: SlicerApp };

function parseSlicerPreference(value: unknown): SlicerPreference | null {
    if (typeof value !== 'object' || value === null) return null;
    const preference = value as { kind?: unknown; app?: unknown };
    if (preference.kind === 'system') return { kind: 'system' };
    if (preference.kind !== 'app' || typeof preference.app !== 'object' || !preference.app) {
        return null;
    }
    const { name, path } = preference.app as { name?: unknown; path?: unknown };
    if (typeof name !== 'string' || typeof path !== 'string' || !name || !path) return null;
    return { kind: 'app', app: { name, path } };
}

/** The saved slicer, or `null` when none is saved or the stored value is unreadable. */
export function loadSlicerPreference(): SlicerPreference | null {
    return parseSlicerPreference(readJsonStorage(SLICER_PREFERENCE_STORAGE_KEY));
}

/** Saves the slicer to use without asking; `null` forgets it so the chooser opens again. */
export function saveSlicerPreference(preference: SlicerPreference | null): void {
    // The in-session choice still applies when storage is unavailable.
    if (preference === null) {
        removeStorage(SLICER_PREFERENCE_STORAGE_KEY);
        return;
    }
    writeJsonStorage(
        SLICER_PREFERENCE_STORAGE_KEY,
        preference.kind === 'system'
            ? { kind: 'system' }
            : { kind: 'app', app: { name: preference.app.name, path: preference.app.path } }
    );
}
