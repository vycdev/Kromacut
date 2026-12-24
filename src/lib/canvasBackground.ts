import { STORAGE_KEYS } from './storageKeys.ts';
import { readStorage, removeStorage, writeStorage } from './storedPreference.ts';

/** What shows behind the 2D image and its transparent pixels. Never part of the image. */
export const CANVAS_BACKGROUNDS = ['checkerboard', 'white', 'black', 'plain'] as const;
export type CanvasBackground = (typeof CANVAS_BACKGROUNDS)[number];

/** The checkerboard comes by itself for images with transparent parts. */
export const automaticBackground = (hasTransparency: boolean): CanvasBackground =>
    hasTransparency ? 'checkerboard' : 'plain';

/** The chosen background, or null while it follows the image. */
export function loadCanvasBackground(): CanvasBackground | null {
    const stored = readStorage(STORAGE_KEYS.canvasBackground);
    return CANVAS_BACKGROUNDS.find((background) => background === stored) ?? null;
}

export function saveCanvasBackground(choice: CanvasBackground | null): void {
    if (choice) writeStorage(STORAGE_KEYS.canvasBackground, choice);
    else removeStorage(STORAGE_KEYS.canvasBackground);
}
