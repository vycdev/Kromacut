import { STORAGE_KEYS } from './storageKeys.ts';
import { createBooleanPreference } from './booleanPreference.ts';

/** The image's histogram over the 2D view. Off until turned on. */
export const histogramPreference = createBooleanPreference(
    STORAGE_KEYS.histogram,
    'kromacut:histogram-changed'
);
