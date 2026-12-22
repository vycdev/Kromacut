import { STORAGE_KEYS } from './storageKeys.ts';
import { createBooleanPreference } from './booleanPreference.ts';

/** Whether the 3D view is split, with the 2D image beside the model. */
export const sideBySidePreference = createBooleanPreference(
    STORAGE_KEYS.sideBySide,
    'kromacut:side-by-side-changed'
);
