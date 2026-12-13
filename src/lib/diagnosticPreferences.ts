import { createBooleanPreference } from './booleanPreference.ts';

export const AUTO_PAINT_DIAGNOSTICS_STORAGE_KEY = 'kromacut:desktop-auto-paint-diagnostics';
export const AUTO_PAINT_DIAGNOSTICS_CHANGED_EVENT =
    'kromacut:desktop-auto-paint-diagnostics-changed';

const diagnostics = createBooleanPreference(
    AUTO_PAINT_DIAGNOSTICS_STORAGE_KEY,
    AUTO_PAINT_DIAGNOSTICS_CHANGED_EVENT
);

export const getAutoPaintDiagnosticsEnabled = diagnostics.get;
export const saveAutoPaintDiagnosticsEnabled = diagnostics.save;
export const subscribeToAutoPaintDiagnosticsEnabled = diagnostics.subscribe;
