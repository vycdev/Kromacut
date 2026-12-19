import { createBooleanPreference } from './booleanPreference.ts';
import { STORAGE_KEYS } from './storageKeys.ts';

export const AUTO_PAINT_DIAGNOSTICS_STORAGE_KEY = STORAGE_KEYS.autoPaintDiagnostics;
export const AUTO_PAINT_DIAGNOSTICS_CHANGED_EVENT =
    'kromacut:desktop-auto-paint-diagnostics-changed';

const diagnostics = createBooleanPreference(
    AUTO_PAINT_DIAGNOSTICS_STORAGE_KEY,
    AUTO_PAINT_DIAGNOSTICS_CHANGED_EVENT
);

export const getAutoPaintDiagnosticsEnabled = diagnostics.get;
export const saveAutoPaintDiagnosticsEnabled = diagnostics.save;
export const subscribeToAutoPaintDiagnosticsEnabled = diagnostics.subscribe;
