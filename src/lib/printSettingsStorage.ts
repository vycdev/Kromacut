/**
 * Persistence helpers for 3D print settings (layer height, pixel size, etc.).
 */
import type { SmoothMeshingStrength } from '../types/index.ts';
import { STORAGE_KEYS } from './storageKeys.ts';

export const PRINT_SETTINGS_STORAGE_KEY = STORAGE_KEYS.printSettings;

// The control lives in Print Settings; its value retains the existing Auto-paint storage key.
export const DEFAULT_EFFECTIVE_LINE_WIDTH = 0.42;

export const DEFAULT_PRINT_SETTINGS = {
    layerHeight: 0.12,
    slicerFirstLayerHeight: 0.2,
    pixelSize: 0.1,
    smoothMeshingStrength: 'none',
} as const;

export type PrintSettings = {
    layerHeight: number;
    slicerFirstLayerHeight: number;
    pixelSize: number;
    smoothMeshingStrength: SmoothMeshingStrength;
};

export const arePrintSettingsDefault = (settings: PrintSettings): boolean =>
    settings.layerHeight === DEFAULT_PRINT_SETTINGS.layerHeight &&
    settings.slicerFirstLayerHeight === DEFAULT_PRINT_SETTINGS.slicerFirstLayerHeight &&
    settings.pixelSize === DEFAULT_PRINT_SETTINGS.pixelSize &&
    settings.smoothMeshingStrength === DEFAULT_PRINT_SETTINGS.smoothMeshingStrength;

/** Keep the existing storage key and map the old enabled toggle to the familiar preset. */
export function normalizeSmoothMeshingStrength(
    strength: unknown,
    legacyEnabled?: unknown
): SmoothMeshingStrength {
    if (
        strength === 'none' ||
        strength === 'minimal' ||
        strength === 'medium' ||
        strength === 'aggressive'
    ) {
        return strength;
    }
    return legacyEnabled === true ? 'medium' : 'none';
}

export const clampNumber = (value: number, min: number, max: number) =>
    Math.max(min, Math.min(max, value));

export const loadPrintSettingsFromStorage = (): PrintSettings | null => {
    if (typeof window === 'undefined') return null;
    try {
        const raw = window.localStorage.getItem(PRINT_SETTINGS_STORAGE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as Partial<PrintSettings> & { smoothMeshing?: boolean };
        const layerHeight =
            typeof parsed.layerHeight === 'number' && isFinite(parsed.layerHeight)
                ? clampNumber(parsed.layerHeight, 0.01, 10)
                : DEFAULT_PRINT_SETTINGS.layerHeight;
        const slicerFirstLayerHeight =
            typeof parsed.slicerFirstLayerHeight === 'number' &&
            isFinite(parsed.slicerFirstLayerHeight)
                ? clampNumber(parsed.slicerFirstLayerHeight, 0, 10)
                : DEFAULT_PRINT_SETTINGS.slicerFirstLayerHeight;
        const pixelSize =
            typeof parsed.pixelSize === 'number' && isFinite(parsed.pixelSize)
                ? clampNumber(parsed.pixelSize, 0.01, 10)
                : DEFAULT_PRINT_SETTINGS.pixelSize;
        const smoothMeshingStrength = normalizeSmoothMeshingStrength(
            parsed.smoothMeshingStrength,
            parsed.smoothMeshing
        );
        return { layerHeight, slicerFirstLayerHeight, pixelSize, smoothMeshingStrength };
    } catch {
        return null;
    }
};

export const savePrintSettingsToStorage = (settings: PrintSettings) => {
    if (typeof window === 'undefined') return;
    try {
        window.localStorage.setItem(PRINT_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
        // Ignore storage failures (e.g., private mode, quota exceeded).
    }
};
