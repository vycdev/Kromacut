/**
 * The build and Auto-paint settings a user picks in the 3D panel: their defaults, the reducer the
 * app's settings store runs (`useBuildSettings`), and one validated reader shared by local
 * storage (`autoPaintStorage.ts`) and `.kproj` project files. React-free, so the CLI can use it.
 */
import {
    AUTO_PAINT_REPEAT_LIMITS,
    AUTO_PAINT_TRANSITION_OPACITIES,
    type BuildSettings,
    type Filament,
    type ThreeDControlsStateShape,
} from '../types/index.ts';
import { toHex6 } from './colorUtils.ts';
import { normalizeOptimizerTier } from './optimizer.ts';
import { normalizeSeparationMaxDeltaE, SEPARATION_MAX_DELTA_E } from './autoPaint.ts';
import { DEFAULT_MAX_FILAMENTS_PER_LAYER, normalizeMaxFilamentsPerLayer } from './regionStacks.ts';
import {
    DEFAULT_EFFECTIVE_LINE_WIDTH,
    DEFAULT_PRINT_SETTINGS,
    type PrintSettings,
} from './printSettingsStorage.ts';
import { normalizeFillerFilamentId } from './fillerFilament.ts';
import { normalizeBaseFilamentId } from './baseLayer.ts';
import { IMPORTANT_AREA_STRENGTH } from './importantArea.ts';
import { samePrintProfile } from './printProfile.ts';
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
    importantAreaStrength: [IMPORTANT_AREA_STRENGTH.min, IMPORTANT_AREA_STRENGTH.max],
} as const;
const INTEGER_SETTINGS = new Set([
    'optimizerSeed',
    'multiHeadCount',
    'regionStacksMaxFilaments',
    'importantAreaStrength',
]);

export const BUILD_SETTING_TOGGLES = [
    'enhancedColorMatch',
    'keepShading',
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
    'importantAreaStrength',
    'enhancedColorMatch',
    'keepShading',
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
    /**
     * Drop filaments whose color cannot be read. `#rgb` and `#rrggbb` stay as written, because an
     * unset seed is derived from them and capitals could give another plan; others become `#RRGGBB`.
     */
    checkFilamentColors?: boolean;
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
        const saved = input[key];
        if (typeof saved !== 'number' || !Number.isFinite(saved)) continue;
        // The optimizer seeds its generator with the unsigned 32-bit form of the number typed
        // (`seed >>> 0`), so a saved seed outside that range reads as the seed it ran with.
        const number = key === 'optimizerSeed' ? saved >>> 0 : saved;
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
            if (!options.checkFilamentColors) return [filament];
            const hex = toHex6(filament.color);
            if (!hex) return [];
            const usable = /^#([0-9a-f]{3}){1,2}$/i.test(filament.color);
            return [usable ? filament : { ...filament, color: hex }];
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
 * Defaults for every build setting: what a first start uses, and what a field missing from saved
 * settings or a project file falls back to, except those in `SAVED_BUILD_SETTING_FALLBACKS`. The
 * CLI's headless defaults come from here too.
 */
export const DEFAULT_BUILD_SETTINGS: Readonly<BuildSettings> = Object.freeze({
    layerHeight: DEFAULT_PRINT_SETTINGS.layerHeight,
    slicerFirstLayerHeight: DEFAULT_PRINT_SETTINGS.slicerFirstLayerHeight,
    pixelSize: DEFAULT_PRINT_SETTINGS.pixelSize,
    smoothMeshingStrength: DEFAULT_PRINT_SETTINGS.smoothMeshingStrength,
    filamentSwaps: DEFAULT_PRINT_SETTINGS.filamentSwaps,
    paintMode: 'autopaint',
    filaments: [],
    // Unset is Auto: the stack is as tall as it needs to be.
    autoPaintMaxHeight: undefined,
    // Without a saved value, the print layer height (see createBuildSettings).
    calibrationLayerHeight: DEFAULT_PRINT_SETTINGS.layerHeight,
    enhancedColorMatch: true,
    keepShading: true,
    preserveSeparation: false,
    separationMaxDeltaE: SEPARATION_MAX_DELTA_E,
    failOnSeparationError: true,
    maxRepeatedSwaps: 0,
    transitionOpacity: 0.9,
    heightDithering: false,
    ditherLineWidth: DEFAULT_EFFECTIVE_LINE_WIDTH,
    omitAtRiskPixels: false,
    flatPaint: false,
    flatPaintFaceUp: false,
    regionStacks: false,
    regionStacksMaxFilaments: DEFAULT_MAX_FILAMENTS_PER_LAYER,
    optimizerAlgorithm: 'balanced',
    // Unset derives the seed from the inputs, so the same inputs give the same plan.
    optimizerSeed: undefined,
    regionWeightingMode: 'uniform',
    importantAreaStrength: IMPORTANT_AREA_STRENGTH.default,
    multiHeadMode: false,
    multiHeadCount: 4,
    multiHeadSearchDepth: 'balanced',
    multiHeadColorMode: 'luminance',
    fillerFilamentId: null,
    baseFilamentId: null,
    printProfile: null,
});

/**
 * What settings saved without these fields were built with. Both became on by default later
 * (#449), and an update must not change a saved setup or an opened project.
 */
export const SAVED_BUILD_SETTING_FALLBACKS = {
    enhancedColorMatch: false,
    keepShading: false,
} as const satisfies Partial<BuildSettings>;

/** The build settings, in the order a build snapshot lists them. */
export const BUILD_SETTING_KEYS = Object.keys(DEFAULT_BUILD_SETTINGS) as (keyof BuildSettings)[];

/**
 * Defaults for the Auto-paint settings saved in local storage that always have a value there. The
 * Max height cap, the calibration layer height, the seed, the region weighting and the line width
 * are stored only once set.
 */
export const DEFAULT_AUTO_PAINT_SETTINGS = {
    paintMode: DEFAULT_BUILD_SETTINGS.paintMode,
    enhancedColorMatch: DEFAULT_BUILD_SETTINGS.enhancedColorMatch,
    keepShading: DEFAULT_BUILD_SETTINGS.keepShading,
    preserveSeparation: DEFAULT_BUILD_SETTINGS.preserveSeparation,
    separationMaxDeltaE: DEFAULT_BUILD_SETTINGS.separationMaxDeltaE,
    failOnSeparationError: DEFAULT_BUILD_SETTINGS.failOnSeparationError,
    maxRepeatedSwaps: DEFAULT_BUILD_SETTINGS.maxRepeatedSwaps,
    transitionOpacity: DEFAULT_BUILD_SETTINGS.transitionOpacity,
    heightDithering: DEFAULT_BUILD_SETTINGS.heightDithering,
    omitAtRiskPixels: DEFAULT_BUILD_SETTINGS.omitAtRiskPixels,
    flatPaint: DEFAULT_BUILD_SETTINGS.flatPaint,
    flatPaintFaceUp: DEFAULT_BUILD_SETTINGS.flatPaintFaceUp,
    regionStacks: DEFAULT_BUILD_SETTINGS.regionStacks,
    regionStacksMaxFilaments: DEFAULT_BUILD_SETTINGS.regionStacksMaxFilaments,
    optimizerAlgorithm: DEFAULT_BUILD_SETTINGS.optimizerAlgorithm,
    importantAreaStrength: DEFAULT_BUILD_SETTINGS.importantAreaStrength,
    multiHeadMode: DEFAULT_BUILD_SETTINGS.multiHeadMode,
    multiHeadCount: DEFAULT_BUILD_SETTINGS.multiHeadCount,
    multiHeadSearchDepth: DEFAULT_BUILD_SETTINGS.multiHeadSearchDepth,
    multiHeadColorMode: DEFAULT_BUILD_SETTINGS.multiHeadColorMode,
    fillerFilamentId: DEFAULT_BUILD_SETTINGS.fillerFilamentId,
    baseFilamentId: DEFAULT_BUILD_SETTINGS.baseFilamentId,
} satisfies StoredBuildSettings;

/**
 * Complete build settings from saved ones (local storage or a project, already validated by
 * `readStoredBuildSettings`) and print settings. Print settings win over print fields in `saved`;
 * every missing field takes its default, or its older one (`SAVED_BUILD_SETTING_FALLBACKS`) when
 * anything was saved. Settings saved with options the panel does not allow together load as the
 * panel allows them: Preserve separation turns height dithering off, either of them turns Keep
 * shading off, and Multi-head turns Per-region stacks off.
 */
export function createBuildSettings(
    saved?: Partial<BuildSettings> | null,
    print?: Partial<PrintSettings> | null
): BuildSettings {
    const defaults: Readonly<BuildSettings> = saved
        ? { ...DEFAULT_BUILD_SETTINGS, ...SAVED_BUILD_SETTING_FALLBACKS }
        : DEFAULT_BUILD_SETTINGS;
    const layerHeight = print?.layerHeight ?? saved?.layerHeight ?? defaults.layerHeight;
    const enhancedColorMatch = saved?.enhancedColorMatch ?? defaults.enhancedColorMatch;
    const preserveSeparation = saved?.preserveSeparation ?? defaults.preserveSeparation;
    const heightDithering =
        !preserveSeparation && (saved?.heightDithering ?? defaults.heightDithering);
    const multiHeadMode = saved?.multiHeadMode ?? defaults.multiHeadMode;
    return {
        layerHeight,
        slicerFirstLayerHeight:
            print?.slicerFirstLayerHeight ??
            saved?.slicerFirstLayerHeight ??
            defaults.slicerFirstLayerHeight,
        pixelSize: print?.pixelSize ?? saved?.pixelSize ?? defaults.pixelSize,
        smoothMeshingStrength:
            print?.smoothMeshingStrength ??
            saved?.smoothMeshingStrength ??
            defaults.smoothMeshingStrength,
        filamentSwaps: print?.filamentSwaps ?? saved?.filamentSwaps ?? defaults.filamentSwaps,
        paintMode: saved?.paintMode ?? defaults.paintMode,
        filaments: saved?.filaments?.length ? saved.filaments : [],
        autoPaintMaxHeight: saved?.autoPaintMaxHeight,
        calibrationLayerHeight: saved?.calibrationLayerHeight ?? layerHeight,
        enhancedColorMatch,
        keepShading:
            enhancedColorMatch &&
            !preserveSeparation &&
            !heightDithering &&
            (saved?.keepShading ?? defaults.keepShading),
        preserveSeparation,
        separationMaxDeltaE: normalizeSeparationMaxDeltaE(saved?.separationMaxDeltaE),
        failOnSeparationError: saved?.failOnSeparationError !== false,
        maxRepeatedSwaps: saved?.maxRepeatedSwaps ?? defaults.maxRepeatedSwaps,
        transitionOpacity: saved?.transitionOpacity ?? defaults.transitionOpacity,
        heightDithering,
        ditherLineWidth: saved?.ditherLineWidth ?? defaults.ditherLineWidth,
        omitAtRiskPixels: saved?.omitAtRiskPixels ?? defaults.omitAtRiskPixels,
        flatPaint: saved?.flatPaint ?? defaults.flatPaint,
        flatPaintFaceUp: saved?.flatPaintFaceUp ?? defaults.flatPaintFaceUp,
        regionStacks: saved?.regionStacks === true && !multiHeadMode,
        regionStacksMaxFilaments: normalizeMaxFilamentsPerLayer(saved?.regionStacksMaxFilaments),
        optimizerAlgorithm: saved?.optimizerAlgorithm ?? defaults.optimizerAlgorithm,
        optimizerSeed: saved?.optimizerSeed,
        regionWeightingMode: saved?.regionWeightingMode ?? defaults.regionWeightingMode,
        importantAreaStrength: saved?.importantAreaStrength ?? defaults.importantAreaStrength,
        multiHeadMode,
        multiHeadCount: saved?.multiHeadCount ?? defaults.multiHeadCount,
        multiHeadSearchDepth: saved?.multiHeadSearchDepth ?? defaults.multiHeadSearchDepth,
        multiHeadColorMode: saved?.multiHeadColorMode ?? defaults.multiHeadColorMode,
        fillerFilamentId: saved?.fillerFilamentId ?? defaults.fillerFilamentId,
        baseFilamentId: saved?.baseFilamentId ?? defaults.baseFilamentId,
        printProfile: print?.printProfile ?? saved?.printProfile ?? defaults.printProfile,
    };
}

/** Whether two sets of build settings hold the same values. */
export function sameBuildSettings(a: BuildSettings, b: BuildSettings): boolean {
    return BUILD_SETTING_KEYS.every(
        (key) =>
            Object.is(a[key], b[key]) ||
            // The filament list is an object, and it can carry large measurement sets.
            (key === 'filaments' && JSON.stringify(a.filaments) === JSON.stringify(b.filaments)) ||
            (key === 'printProfile' && samePrintProfile(a.printProfile, b.printProfile))
    );
}

/**
 * Applies a change the way the panel's controls do. Some options exclude others: turning off
 * enhanced color matching turns off Keep shading, Preserve separation and height dithering, which
 * also exclude each other; Flat Paint and Multi-head exclude each other (the Flat
 * Paint geometry ignores nozzle assignments); Multi-head and Per-region stacks exclude each other
 * (stacks replace the shared sequence multi-head routes through).
 */
export function applyBuildSettingsChange(
    state: BuildSettings,
    changes: Partial<BuildSettings>
): BuildSettings {
    const next = { ...state, ...changes };
    if (changes.enhancedColorMatch === false) {
        next.keepShading = false;
        next.preserveSeparation = false;
        next.heightDithering = false;
    }
    if (changes.keepShading === true && changes.enhancedColorMatch !== false) {
        // It only works with enhanced matching, unlike the other two.
        next.enhancedColorMatch = true;
        next.preserveSeparation = false;
        next.heightDithering = false;
    }
    if (changes.preserveSeparation === true) {
        next.keepShading = false;
        next.heightDithering = false;
    }
    if (changes.heightDithering === true) {
        next.keepShading = false;
        next.preserveSeparation = false;
    }
    if (changes.flatPaint === true) next.multiHeadMode = false;
    if (changes.multiHeadMode === true) {
        next.flatPaint = false;
        next.regionStacks = false;
    }
    if (changes.regionStacks === true) next.multiHeadMode = false;
    return BUILD_SETTING_KEYS.every((key) => Object.is(next[key], state[key])) ? state : next;
}

/** The Detail choice under Enhanced color matching, stored as three settings that exclude one another. */
export const DETAIL_MODES = ['shading', 'closest', 'dithering', 'separation'] as const;
export type DetailMode = (typeof DETAIL_MODES)[number];

type DetailSettings = Pick<BuildSettings, 'keepShading' | 'preserveSeparation' | 'heightDithering'>;

/** The panel's one Detail list is stored as three settings; they count as one. */
export const DETAIL_KEYS = new Set<keyof BuildSettings>([
    'keepShading',
    'preserveSeparation',
    'heightDithering',
]);

export function detailModeOf(settings: DetailSettings): DetailMode {
    if (settings.preserveSeparation) return 'separation';
    if (settings.heightDithering) return 'dithering';
    return settings.keepShading ? 'shading' : 'closest';
}

export function detailModeSettings(mode: DetailMode): DetailSettings {
    return {
        keepShading: mode === 'shading',
        preserveSeparation: mode === 'separation',
        heightDithering: mode === 'dithering',
    };
}

export type BuildSettingsAction =
    /** Set fields, with the panel's exclusions (`applyBuildSettingsChange`). */
    | { type: 'change'; changes: Partial<BuildSettings> }
    | { type: 'setFilaments'; filaments: Filament[] }
    | { type: 'addFilament'; filament: Filament }
    | { type: 'updateFilament'; id: string; updates: Partial<Omit<Filament, 'id'>> }
    /** Removing the filler or base filament sets it back to Auto or None. */
    | { type: 'removeFilament'; id: string }
    /** Print settings and the line width back to their defaults. */
    | { type: 'resetPrintSettings' }
    /** Every setting at once, e.g. from an opened project. */
    | { type: 'replace'; settings: BuildSettings };

export function buildSettingsReducer(
    state: BuildSettings,
    action: BuildSettingsAction
): BuildSettings {
    switch (action.type) {
        case 'change':
            return applyBuildSettingsChange(state, action.changes);
        case 'setFilaments':
            return action.filaments === state.filaments
                ? state
                : { ...state, filaments: action.filaments };
        case 'addFilament':
            return { ...state, filaments: [...state.filaments, action.filament] };
        case 'updateFilament':
            return {
                ...state,
                filaments: state.filaments.map((filament) =>
                    filament.id === action.id ? { ...filament, ...action.updates } : filament
                ),
            };
        case 'removeFilament':
            return {
                ...state,
                filaments: state.filaments.filter((filament) => filament.id !== action.id),
                fillerFilamentId:
                    state.fillerFilamentId === action.id ? null : state.fillerFilamentId,
                baseFilamentId: state.baseFilamentId === action.id ? null : state.baseFilamentId,
            };
        case 'resetPrintSettings':
            return applyBuildSettingsChange(state, {
                layerHeight: DEFAULT_BUILD_SETTINGS.layerHeight,
                slicerFirstLayerHeight: DEFAULT_BUILD_SETTINGS.slicerFirstLayerHeight,
                pixelSize: DEFAULT_BUILD_SETTINGS.pixelSize,
                smoothMeshingStrength: DEFAULT_BUILD_SETTINGS.smoothMeshingStrength,
                filamentSwaps: DEFAULT_BUILD_SETTINGS.filamentSwaps,
                ditherLineWidth: DEFAULT_BUILD_SETTINGS.ditherLineWidth,
                printProfile: DEFAULT_BUILD_SETTINGS.printProfile,
            });
        case 'replace':
            return action.settings;
    }
}
