/**
 * Persistence helpers for 3D print settings (layer height, pixel size, etc.).
 */
import type { SmoothMeshingStrength } from '../types/index.ts';
import { STORAGE_KEYS } from './storageKeys.ts';

export const PRINT_SETTINGS_STORAGE_KEY = STORAGE_KEYS.printSettings;

/**
 * Version written with saved print settings. Records saved before it existed have no `version`
 * and read the same way: version 1 changed nothing but adding the field. A record written by a
 * newer build keeps its version and the fields this build does not know when it is saved again.
 */
export const PRINT_SETTINGS_VERSION = 1;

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
        const parsed = JSON.parse(raw) as Partial<PrintSettings> & {
            smoothMeshing?: boolean;
            version?: unknown;
        };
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

/** The record saved for `settings`, given the record stored now. */
export function printSettingsRecord(
    settings: PrintSettings,
    storedRaw: string | null = null
): Record<string, unknown> {
    const record = {
        version: PRINT_SETTINGS_VERSION,
        layerHeight: settings.layerHeight,
        slicerFirstLayerHeight: settings.slicerFirstLayerHeight,
        pixelSize: settings.pixelSize,
        smoothMeshingStrength: settings.smoothMeshingStrength,
    };
    let stored: unknown = null;
    try {
        stored = storedRaw === null ? null : JSON.parse(storedRaw);
    } catch {
        stored = null;
    }
    if (
        stored &&
        typeof stored === 'object' &&
        !Array.isArray(stored) &&
        typeof (stored as { version?: unknown }).version === 'number' &&
        (stored as { version: number }).version > PRINT_SETTINGS_VERSION
    ) {
        // A newer build's record: keep what this build cannot read, and its version.
        return {
            ...(stored as Record<string, unknown>),
            ...record,
            version: (stored as { version: number }).version,
        };
    }
    return record;
}

export const savePrintSettingsToStorage = (settings: PrintSettings) => {
    if (typeof window === 'undefined') return;
    try {
        const storage = window.localStorage;
        storage.setItem(
            PRINT_SETTINGS_STORAGE_KEY,
            JSON.stringify(
                printSettingsRecord(settings, storage.getItem(PRINT_SETTINGS_STORAGE_KEY))
            )
        );
    } catch {
        // Ignore storage failures (e.g., private mode, quota exceeded).
    }
};
