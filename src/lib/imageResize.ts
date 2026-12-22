import { DEFAULT_RESIZE_MODE, isResizeMode, type ResizeMode } from './resample.ts';
import { STORAGE_KEYS } from './storageKeys.ts';
import { createEnumPreference } from './storedPreference.ts';

export const MIN_IMAGE_RESIZE_PERCENT = 1;
export const MAX_IMAGE_RESIZE_PERCENT = 100;
export const DEFAULT_IMAGE_RESIZE_PERCENT = 100;

interface ImageResizeDimensions {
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

/**
 * The size for a typed width or height: that side exactly as typed, within the source size, and
 * the other side in proportion. `percent` is the matching scale for the slider, unrounded.
 */
export function resizeDimensionsForSide(
    sourceWidth: number,
    sourceHeight: number,
    side: 'width' | 'height',
    pixels: number
): ImageResizeDimensions {
    const source = side === 'width' ? sourceWidth : sourceHeight;
    const typed = Math.max(1, Math.min(source, Math.round(pixels)));
    const scale = typed / source;
    return {
        width: side === 'width' ? typed : Math.max(1, Math.round(sourceWidth * scale)),
        height: side === 'height' ? typed : Math.max(1, Math.round(sourceHeight * scale)),
        percent: scale * 100,
    };
}

/** The size where one pixel is as wide as one printed line, at the same print size. */
export function resizeDimensionsForLineWidth(
    sourceWidth: number,
    sourceHeight: number,
    pixelSizeMm: number,
    lineWidthMm: number
): ImageResizeDimensions {
    // Rounding the longer side is the smaller error.
    const side = sourceWidth >= sourceHeight ? 'width' : 'height';
    const pixels = (Math.max(sourceWidth, sourceHeight) * pixelSizeMm) / lineWidthMm;
    return resizeDimensionsForSide(sourceWidth, sourceHeight, side, pixels);
}

export const RESIZE_MODE_STORAGE_KEY = STORAGE_KEYS.resizeMode;

const resizeMode = createEnumPreference(RESIZE_MODE_STORAGE_KEY, isResizeMode, DEFAULT_RESIZE_MODE);

/** The Resize method last chosen on this device; Smooth when none was or storage fails. */
export function loadResizeMode(): ResizeMode {
    return resizeMode.load();
}

export function saveResizeMode(mode: ResizeMode): void {
    resizeMode.save(mode);
}
