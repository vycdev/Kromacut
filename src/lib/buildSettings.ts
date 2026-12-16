/**
 * The build and Auto-paint settings a user picks in the 3D panel: their defaults and one validated
 * reader shared by local storage (`autoPaintStorage.ts`) and `.kproj` project files. React-free, so
 * the CLI can use it too.
 */
import {
    AUTO_PAINT_REPEAT_LIMITS,
    AUTO_PAINT_TRANSITION_OPACITIES,
    type ThreeDControlsStateShape,
} from '../types/index.ts';
import { toHex6 } from './colorUtils.ts';
import { normalizeOptimizerTier } from './optimizer.ts';
import { SEPARATION_MAX_DELTA_E } from './autoPaint.ts';
import { DEFAULT_MAX_FILAMENTS_PER_LAYER } from './regionStacks.ts';
import { normalizeFillerFilamentId } from './fillerFilament.ts';
import { normalizeBaseFilamentId } from './baseLayer.ts';
import {
    migrateLegacyFilamentsTd,
    repairDuplicateFilamentIds,
    sanitizeProfileFilament,
} from './profileManager.ts';

/** Number settings with the range a saved value must fall in; others are ignored. */
export const BUILD_SETTING_NUMBER_BOUNDS = {
    autoPaintMaxHeight: [0.01, 1000],
    calibrationLayerHeight: [0.01, 10],
    separationMaxDeltaE: [1, 100],
    ditherLineWidth: [0.001, 10],
    optimizerSeed: [0, 0xffffffff],
    // MAX_MULTI_HEAD_HEADS in multiHeadAnalysisColorFirst.ts.
    multiHeadCount: [2, 8],
    // MIN/MAX_MAX_FILAMENTS_PER_LAYER in regionStacks.ts; a unit test keeps them in step.
    regionStacksMaxFilaments: [2, 16],
} as const;
const INTEGER_SETTINGS = new Set(['optimizerSeed', 'multiHeadCount', 'regionStacksMaxFilaments']);

export const BUILD_SETTING_TOGGLES = [
    'enhancedColorMatch',
    'preserveSeparation',
    'failOnSeparationError',
    'heightDithering',
    'omitAtRiskPixels',
    'flatPaint',
    'flatPaintFaceUp',
    'multiHeadMode',
    'regionStacks',
] as const;

export const BUILD_SETTING_CHOICES = {
    paintMode: ['manual', 'autopaint'],
    optimizerAlgorithm: ['fast', 'balanced', 'thorough', 'deep', 'exact'],
    regionWeightingMode: ['uniform', 'center', 'edge'],
    multiHeadSearchDepth: ['fast', 'balanced', 'thorough'],
    multiHeadColorMode: ['luminance', 'color'],
    maxRepeatedSwaps: AUTO_PAINT_REPEAT_LIMITS,
    transitionOpacity: AUTO_PAINT_TRANSITION_OPACITIES,
} as const;

/** The Auto-paint settings saved in local storage and in `.kproj` files. */
export const STORED_BUILD_SETTING_KEYS = [
    'filaments',
    'paintMode',
    'autoPaintMaxHeight',
    'calibrationLayerHeight',
    'optimizerAlgorithm',
    'optimizerSeed',
    'regionWeightingMode',
    'enhancedColorMatch',
    'preserveSeparation',
    'separationMaxDeltaE',
    'failOnSeparationError',
    'maxRepeatedSwaps',
    'transitionOpacity',
    'heightDithering',
    'ditherLineWidth',
    'omitAtRiskPixels',
    'flatPaint',
    'flatPaintFaceUp',
    'regionStacks',
    'regionStacksMaxFilaments',
    'multiHeadMode',
    'multiHeadCount',
    'multiHeadSearchDepth',
    'multiHeadColorMode',
    'fillerFilamentId',
    'baseFilamentId',
] as const;
export type StoredBuildSettingKey = (typeof STORED_BUILD_SETTING_KEYS)[number];
/** Saved settings as read: each field present only when its saved value was usable. */
export type StoredBuildSettings = Partial<Pick<ThreeDControlsStateShape, StoredBuildSettingKey>>;

export interface ReadBuildSettingsOptions {
    /**
     * Schema version of the record the filaments were saved in. Filaments saved before the
     * hiding-distance change are migrated once (see `needsLegacyTdMigration`). Default: current.
     */
    schemaVersion?: number;
    /** Most filaments kept, for untrusted files. */
    maxFilaments?: number;
    /** Store filament colors as `#rrggbb`, dropping filaments whose color cannot be read. */
    normalizeFilamentColors?: boolean;
}

function asRecord(value: unknown): Record<string, unknown> {
    return value && typeof value === 'object' && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : {};
}

/**
 * Reads each saved build setting on its own, keeping only usable values: numbers in range, known
 * choices, booleans for toggles. Missing or unusable fields are left out, so a caller can apply
 * its own defaults or keep its current value. Legacy fields are migrated here, once:
 * `autoPaintEnabled` to `paintMode`, `allowRepeatedSwaps` to `maxRepeatedSwaps`, retired
 * optimizer names to their tier, and pre-v2 filament tds to hiding distances.
 */
export function readStoredBuildSettings(
    value: unknown,
    options: ReadBuildSettingsOptions = {}
): StoredBuildSettings {
    const input = asRecord(value);
    const settings: StoredBuildSettings = {};
    const assign = (key: StoredBuildSettingKey, setting: unknown) =>
        Object.assign(settings, { [key]: setting });

    for (const [key, [min, max]] of Object.entries(BUILD_SETTING_NUMBER_BOUNDS)) {
        const number = input[key];
        if (typeof number !== 'number' || !Number.isFinite(number)) continue;
        if (number < min || number > max) continue;
        assign(
            key as StoredBuildSettingKey,
            INTEGER_SETTINGS.has(key) ? Math.round(number) : number
        );
    }
    for (const key of BUILD_SETTING_TOGGLES) {
        if (typeof input[key] === 'boolean') settings[key] = input[key];
    }
    for (const [key, choices] of Object.entries(BUILD_SETTING_CHOICES)) {
        if ((choices as readonly unknown[]).includes(input[key])) {
            assign(key as StoredBuildSettingKey, input[key]);
        }
    }
    // Earlier releases stored other optimizer names; each maps to the tier it became.
    if (settings.optimizerAlgorithm === undefined && typeof input.optimizerAlgorithm === 'string') {
        settings.optimizerAlgorithm = normalizeOptimizerTier(input.optimizerAlgorithm);
    }
    // Earlier releases stored Auto-paint as an on/off switch.
    if (settings.paintMode === undefined && typeof input.autoPaintEnabled === 'boolean') {
        settings.paintMode = input.autoPaintEnabled ? 'autopaint' : 'manual';
    }
    // Earlier releases stored repeated swaps as an on/off switch.
    if (settings.maxRepeatedSwaps === undefined && typeof input.allowRepeatedSwaps === 'boolean') {
        settings.maxRepeatedSwaps = input.allowRepeatedSwaps ? 4 : 0;
    }
    // The filler is a profile filament ID; an unknown one loads as Auto where it is used.
    if ('fillerFilamentId' in input) {
        settings.fillerFilamentId = normalizeFillerFilamentId(input.fillerFilamentId);
    }
    // The base is a profile filament ID; an unknown one loads as None where it is used.
    if ('baseFilamentId' in input) {
        settings.baseFilamentId = normalizeBaseFilamentId(input.baseFilamentId);
    }
    if (Array.isArray(input.filaments)) {
        const source =
            options.maxFilaments === undefined
                ? input.filaments
                : input.filaments.slice(0, options.maxFilaments);
        const filaments = source.flatMap((entry) => {
            const filament = sanitizeProfileFilament(entry);
            if (!filament) return [];
            if (!options.normalizeFilamentColors) return [filament];
            const hex = toHex6(filament.color);
            return hex ? [{ ...filament, color: hex }] : [];
        });
        settings.filaments = repairDuplicateFilamentIds(
            options.schemaVersion === undefined
                ? filaments
                : migrateLegacyFilamentsTd(filaments, options.schemaVersion)
        );
    }
    return settings;
}

/**
 * Defaults for the Auto-paint settings that always have a value. The Max height cap, the
 * calibration layer height, the seed, the region weighting and the line width have none: unset
 * means Auto or the print setting.
 */
export const DEFAULT_AUTO_PAINT_SETTINGS = {
    paintMode: 'autopaint',
    enhancedColorMatch: false,
    preserveSeparation: false,
    separationMaxDeltaE: SEPARATION_MAX_DELTA_E,
    failOnSeparationError: true,
    maxRepeatedSwaps: 0,
    transitionOpacity: 0.9,
    heightDithering: false,
    omitAtRiskPixels: false,
    flatPaint: false,
    flatPaintFaceUp: false,
    regionStacks: false,
    regionStacksMaxFilaments: DEFAULT_MAX_FILAMENTS_PER_LAYER,
    optimizerAlgorithm: 'balanced',
    multiHeadMode: false,
    multiHeadCount: 4,
    multiHeadSearchDepth: 'balanced',
    multiHeadColorMode: 'luminance',
    fillerFilamentId: null,
    baseFilamentId: null,
} as const satisfies StoredBuildSettings;
