/**
 * Auto-paint settings and the working filament list, kept in local storage between sessions.
 * The key and the stored shape are a user-data boundary: earlier releases' records must keep
 * loading, and the filament tds of records saved before schema v2 are migrated exactly once.
 */
import type { Filament, ThreeDControlsStateShape } from '../types/index.ts';
import { normalizeSeparationMaxDeltaE } from './autoPaint.ts';
import {
    DEFAULT_AUTO_PAINT_SETTINGS,
    readStoredBuildSettings,
    SAVED_BUILD_SETTING_FALLBACKS,
    STORED_BUILD_SETTING_KEYS,
    type StoredBuildSettingKey,
} from './buildSettings.ts';
import { normalizeMaxFilamentsPerLayer } from './regionStacks.ts';
import { STORAGE_KEYS } from './storageKeys.ts';
import { writeStorage } from './storedPreference.ts';

export const AUTOPAINT_STORAGE_KEY = STORAGE_KEYS.autoPaint;

/**
 * Schema version written with each record. v2: filament `td` values store frontlit hiding
 * distances. A record without it predates that change; its filaments are migrated on load through
 * `needsLegacyTdMigration`, the gate profiles use too.
 */
export const AUTOPAINT_SCHEMA_VERSION = 2;

export const AUTOPAINT_PERSISTED_KEYS = STORED_BUILD_SETTING_KEYS;
export type AutoPaintPersisted = Pick<ThreeDControlsStateShape, StoredBuildSettingKey>;

/**
 * Reads a stored record, or null when there is none or it cannot be used. Each field is read on
 * its own: a missing or invalid one takes its default, or its older one
 * (`SAVED_BUILD_SETTING_FALLBACKS`), and the rest still load.
 */
export function parseAutoPaintPersisted(raw: string | null): AutoPaintPersisted | null {
    if (!raw) return null;
    let parsed: unknown;
    try {
        parsed = JSON.parse(raw);
    } catch {
        return null;
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const record = parsed as Record<string, unknown>;
    // Without a filament list the record is not one this app wrote.
    if (!Array.isArray(record.filaments)) return null;
    const schemaVersion = typeof record.schemaVersion === 'number' ? record.schemaVersion : 1;
    const stored = readStoredBuildSettings(record, { schemaVersion });
    const defaults = { ...DEFAULT_AUTO_PAINT_SETTINGS, ...SAVED_BUILD_SETTING_FALLBACKS };
    return {
        filaments: stored.filaments ?? [],
        // A saved choice wins, including the legacy `autoPaintEnabled` boolean; Auto-paint is
        // the default only when nothing was saved.
        paintMode: stored.paintMode ?? defaults.paintMode,
        autoPaintMaxHeight: stored.autoPaintMaxHeight,
        calibrationLayerHeight: stored.calibrationLayerHeight,
        optimizerAlgorithm: stored.optimizerAlgorithm ?? defaults.optimizerAlgorithm,
        optimizerSeed: stored.optimizerSeed,
        regionWeightingMode: stored.regionWeightingMode,
        importantAreaStrength: stored.importantAreaStrength ?? defaults.importantAreaStrength,
        enhancedColorMatch: stored.enhancedColorMatch ?? defaults.enhancedColorMatch,
        keepShading: stored.keepShading ?? defaults.keepShading,
        preserveSeparation: stored.preserveSeparation ?? defaults.preserveSeparation,
        separationMaxDeltaE: normalizeSeparationMaxDeltaE(stored.separationMaxDeltaE),
        failOnSeparationError: stored.failOnSeparationError ?? defaults.failOnSeparationError,
        maxRepeatedSwaps: stored.maxRepeatedSwaps ?? defaults.maxRepeatedSwaps,
        transitionOpacity: stored.transitionOpacity ?? defaults.transitionOpacity,
        heightDithering: stored.heightDithering ?? defaults.heightDithering,
        ditherLineWidth: stored.ditherLineWidth,
        omitAtRiskPixels: stored.omitAtRiskPixels ?? defaults.omitAtRiskPixels,
        flatPaint: stored.flatPaint ?? defaults.flatPaint,
        flatPaintFaceUp: stored.flatPaintFaceUp ?? defaults.flatPaintFaceUp,
        regionStacks: stored.regionStacks ?? defaults.regionStacks,
        regionStacksMaxFilaments: normalizeMaxFilamentsPerLayer(stored.regionStacksMaxFilaments),
        multiHeadMode: stored.multiHeadMode ?? defaults.multiHeadMode,
        multiHeadCount: stored.multiHeadCount ?? defaults.multiHeadCount,
        multiHeadSearchDepth: stored.multiHeadSearchDepth ?? defaults.multiHeadSearchDepth,
        multiHeadColorMode: stored.multiHeadColorMode ?? defaults.multiHeadColorMode,
        // An unknown or deleted filament loads as Auto where it is used.
        fillerFilamentId: stored.fillerFilamentId ?? defaults.fillerFilamentId,
        // An unknown or deleted base filament loads as None where it is used.
        baseFilamentId: stored.baseFilamentId ?? defaults.baseFilamentId,
    };
}

/** The record written for `value`, stamped with the current schema version. */
export function serializeAutoPaintPersisted(value: AutoPaintPersisted): string {
    return JSON.stringify({ schemaVersion: AUTOPAINT_SCHEMA_VERSION, ...value });
}

/** The persisted fields of a larger state object. */
export function pickAutoPaintPersisted(
    state: Pick<ThreeDControlsStateShape, StoredBuildSettingKey>
): AutoPaintPersisted {
    return Object.fromEntries(
        AUTOPAINT_PERSISTED_KEYS.map((key) => [key, state[key]])
    ) as AutoPaintPersisted;
}

/** True when every persisted field is the same value, so nothing needs saving. */
export function sameAutoPaintPersisted(
    a: Pick<ThreeDControlsStateShape, StoredBuildSettingKey>,
    b: Pick<ThreeDControlsStateShape, StoredBuildSettingKey>
): boolean {
    return AUTOPAINT_PERSISTED_KEYS.every((key) => Object.is(a[key], b[key]));
}

export function loadAutoPaintPersisted(): AutoPaintPersisted | null {
    try {
        return parseAutoPaintPersisted(localStorage.getItem(AUTOPAINT_STORAGE_KEY));
    } catch {
        return null;
    }
}

/** Saves the settings; false when storage is full or unavailable, and they stay in memory only. */
export function saveAutoPaintPersisted(value: AutoPaintPersisted): boolean {
    return writeStorage(AUTOPAINT_STORAGE_KEY, serializeAutoPaintPersisted(value));
}

/** Changes the saved working filaments, also while an open project keeps its settings unsaved. */
export function updateStoredFilaments(update: (filaments: Filament[]) => Filament[]): void {
    const saved = loadAutoPaintPersisted();
    if (!saved) return;
    const filaments = update(saved.filaments);
    if (filaments !== saved.filaments) saveAutoPaintPersisted({ ...saved, filaments });
}
