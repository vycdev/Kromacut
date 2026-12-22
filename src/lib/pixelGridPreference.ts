import { STORAGE_KEYS } from './storageKeys.ts';
import { createBooleanPreference } from './booleanPreference.ts';

/** Lines between image pixels in the 2D view, drawn from 800% zoom. Off until turned on. */
export const pixelGridPreference = createBooleanPreference(
    STORAGE_KEYS.pixelGrid,
    'kromacut:pixel-grid-changed'
);
