import { STORAGE_KEYS } from './storageKeys.ts';
import { createBooleanPreference } from './booleanPreference.ts';

/** Phones have little room beside the model, so the picture starts hidden there. */
const startsShown = () =>
    typeof window === 'undefined' ||
    typeof window.matchMedia !== 'function' ||
    window.matchMedia('(min-width: 640px)').matches;

const preference = createBooleanPreference(
    STORAGE_KEYS.modelImage,
    'kromacut:model-image-changed',
    startsShown()
);

export const modelImageShown = preference.get;
export const saveModelImageShown = preference.save;
export const subscribeToModelImageShown = preference.subscribe;
