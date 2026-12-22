import { STORAGE_KEYS } from './storageKeys.ts';
import { readStorage, removeStorage, writeStorage } from './storedPreference.ts';

/** Room the picture keeps, and what the header, handle and controls keep, in CSS pixels. */
const MIN_PREVIEW = 192;
const REST = 225;

/** The heights the picture can take, in percent of the window. */
export function phonePreviewLimits(windowHeight: number): { min: number; max: number } {
    const min = (MIN_PREVIEW / windowHeight) * 100;
    return { min, max: Math.max(min, 100 - (REST / windowHeight) * 100) };
}

/** Keeps the limits when the window turns or the browser's own bars come and go. */
export const phonePreviewCss = (percent: number | null): string =>
    percent === null
        ? '45dvh'
        : `clamp(${MIN_PREVIEW}px, ${percent}dvh, max(${MIN_PREVIEW}px, 100dvh - ${REST}px))`;

/** The height set by hand, or null for the default. */
export function loadPhonePreviewHeight(): number | null {
    const stored = Number(readStorage(STORAGE_KEYS.phonePreviewHeight) ?? NaN);
    return stored > 0 && stored < 100 ? stored : null;
}

export function savePhonePreviewHeight(percent: number | null): void {
    if (percent === null) removeStorage(STORAGE_KEYS.phonePreviewHeight);
    else writeStorage(STORAGE_KEYS.phonePreviewHeight, String(Math.round(percent * 10) / 10));
}
