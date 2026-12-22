import { STORAGE_KEYS } from './storageKeys.ts';
import { readJsonStorage, writeJsonStorage } from './storedPreference.ts';

/** What a saved picture of the 3D view shows besides the model. */
export interface PictureOptions {
    transparent: boolean;
    bed: boolean;
    sizes: boolean;
    /** Twice the pixels of the view on screen. */
    double: boolean;
}

const DEFAULTS: PictureOptions = { transparent: false, bed: true, sizes: false, double: false };

export function loadPictureOptions(): PictureOptions {
    const stored = readJsonStorage(STORAGE_KEYS.pictureOptions);
    const saved = (stored && typeof stored === 'object' ? stored : {}) as Record<string, unknown>;
    const read = (key: keyof PictureOptions) =>
        typeof saved[key] === 'boolean' ? saved[key] : DEFAULTS[key];
    return {
        transparent: read('transparent'),
        bed: read('bed'),
        sizes: read('sizes'),
        double: read('double'),
    };
}

export const savePictureOptions = (options: PictureOptions) =>
    writeJsonStorage(STORAGE_KEYS.pictureOptions, options);
