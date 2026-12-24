/**
 * Persistence helpers for 3D print settings (layer height, pixel size, etc.).
 */
import type { FilamentSwaps, PrintProfile, SmoothMeshingStrength } from '../types/index.ts';
import { readPrintProfile, samePrintProfile } from './printProfile.ts';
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
    filamentSwaps: 'automatic',
} as const;

export type PrintSettings = {
    layerHeight: number;
    slicerFirstLayerHeight: number;
    pixelSize: number;
    smoothMeshingStrength: SmoothMeshingStrength;
    filamentSwaps: FilamentSwaps;
    /** The chosen print profile (#330); unset or null is none. */
    printProfile?: PrintProfile | null;
};

export const arePrintSettingsDefault = (settings: PrintSettings): boolean =>
    settings.layerHeight === DEFAULT_PRINT_SETTINGS.layerHeight &&
    settings.slicerFirstLayerHeight === DEFAULT_PRINT_SETTINGS.slicerFirstLayerHeight &&
    settings.pixelSize === DEFAULT_PRINT_SETTINGS.pixelSize &&
    settings.smoothMeshingStrength === DEFAULT_PRINT_SETTINGS.smoothMeshingStrength &&
    settings.filamentSwaps === DEFAULT_PRINT_SETTINGS.filamentSwaps &&
    !settings.printProfile;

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

/** Saved settings from before the choice existed swap filament automatically. */
export const normalizeFilamentSwaps = (value: unknown): FilamentSwaps =>
    value === 'by-hand' ? 'by-hand' : DEFAULT_PRINT_SETTINGS.filamentSwaps;

export const clampNumber = (value: number, min: number, max: number) =>
    Math.max(min, Math.min(max, value));

/** Print settings as this build reads them from a stored record. */
function readPrintSettings(parsed: Record<string, unknown>): PrintSettings {
    const number = (value: unknown, min: number, max: number, fallback: number) =>
        typeof value === 'number' && isFinite(value) ? clampNumber(value, min, max) : fallback;
    const printProfile = readPrintProfile(parsed.printProfile);
    return {
        layerHeight: number(parsed.layerHeight, 0.01, 10, DEFAULT_PRINT_SETTINGS.layerHeight),
        slicerFirstLayerHeight: number(
            parsed.slicerFirstLayerHeight,
            0,
            10,
            DEFAULT_PRINT_SETTINGS.slicerFirstLayerHeight
        ),
        pixelSize: number(parsed.pixelSize, 0.01, 10, DEFAULT_PRINT_SETTINGS.pixelSize),
        smoothMeshingStrength: normalizeSmoothMeshingStrength(
            parsed.smoothMeshingStrength,
            parsed.smoothMeshing
        ),
        filamentSwaps: normalizeFilamentSwaps(parsed.filamentSwaps),
        ...(printProfile ? { printProfile } : {}),
    };
}

export const loadPrintSettingsFromStorage = (): PrintSettings | null => {
    if (typeof window === 'undefined') return null;
    try {
        const raw = window.localStorage.getItem(PRINT_SETTINGS_STORAGE_KEY);
        if (!raw) return null;
        const parsed: unknown = JSON.parse(raw);
        if (parsed === null) return null;
        return readPrintSettings(Object(parsed) as Record<string, unknown>);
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
        filamentSwaps: settings.filamentSwaps,
        ...(settings.printProfile ? { printProfile: settings.printProfile } : {}),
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
        // A newer build's record: keep what this build cannot read, and its version. A field
        // this build read without changing keeps its stored value, which may be one this
        // build does not know (a newer smoothing preset read here as none).
        const newer = stored as Record<string, unknown>;
        const asRead = readPrintSettings(newer);
        const merged: Record<string, unknown> = { ...newer, ...record, version: newer.version };
        const { printProfile: readProfile, ...readValues } = asRead;
        for (const key of Object.keys(readValues) as (keyof typeof readValues)[]) {
            if (key in newer && settings[key] === asRead[key]) merged[key] = newer[key];
        }
        if (samePrintProfile(settings.printProfile ?? null, readProfile ?? null)) {
            if ('printProfile' in newer) merged.printProfile = newer.printProfile;
        } else if (!settings.printProfile) delete merged.printProfile;
        return merged;
    }
    return record;
}

/** Saves the settings; false when storage is full or unavailable, and they stay in memory only. */
export const savePrintSettingsToStorage = (settings: PrintSettings): boolean => {
    if (typeof window === 'undefined') return false;
    try {
        const storage = window.localStorage;
        storage.setItem(
            PRINT_SETTINGS_STORAGE_KEY,
            JSON.stringify(
                printSettingsRecord(settings, storage.getItem(PRINT_SETTINGS_STORAGE_KEY))
            )
        );
        return true;
    } catch {
        return false;
    }
};
