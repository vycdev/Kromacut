import { DEFAULT_RESIZE_MODE, isResizeMode, type ResizeMode } from './resample.ts';
import { STORAGE_KEYS } from './storageKeys.ts';

export const MIN_IMAGE_RESIZE_PERCENT = 1;
export const MAX_IMAGE_RESIZE_PERCENT = 100;
export const DEFAULT_IMAGE_RESIZE_PERCENT = 50;

export interface ImageResizeDimensions {
    width: number;
    height: number;
    percent: number;
}

export function clampImageResizePercent(value: number): number {
    if (!Number.isFinite(value)) return DEFAULT_IMAGE_RESIZE_PERCENT;
    return Math.max(
        MIN_IMAGE_RESIZE_PERCENT,
        Math.min(MAX_IMAGE_RESIZE_PERCENT, Math.round(value))
    );
}

export function calculateImageResizeDimensions(
    sourceWidth: number,
    sourceHeight: number,
    percent: number
): ImageResizeDimensions {
    const clampedPercent = clampImageResizePercent(percent);
    const scale = clampedPercent / 100;

    return {
        width: Math.max(1, Math.round(sourceWidth * scale)),
        height: Math.max(1, Math.round(sourceHeight * scale)),
        percent: clampedPercent,
    };
}

export const RESIZE_MODE_STORAGE_KEY = STORAGE_KEYS.resizeMode;

/** The Resize method last chosen on this device; Smooth when none was or storage fails. */
export function loadResizeMode(): ResizeMode {
    try {
        const saved = localStorage.getItem(RESIZE_MODE_STORAGE_KEY);
        return isResizeMode(saved) ? saved : DEFAULT_RESIZE_MODE;
    } catch {
        return DEFAULT_RESIZE_MODE;
    }
}

export function saveResizeMode(mode: ResizeMode): void {
    try {
        localStorage.setItem(RESIZE_MODE_STORAGE_KEY, mode);
    } catch {
        /* the choice is only a convenience */
    }
}
