/**
 * Print profiles (#330): the slicer settings a user saves once and gets in every exported 3MF.
 * Reading and comparing them, and the `.kprint` file they are shared in. React-free, so projects,
 * storage and the CLI all read profiles the same way.
 */
import type {
    BuildSettings,
    PrintProfile,
    PrintProfileBrim,
    PrintProfileSettings,
    SlicerPreset,
    SlicerPresets,
    SlicerValue,
} from '../types/index.ts';
import { readPrinterBed } from './printerBed.ts';

/** Ranges the profile editor accepts; a saved value outside them is ignored. */
export const PRINT_PROFILE_BOUNDS = {
    nozzle: [0.1, 2],
    layerHeight: [0.01, 10],
    firstLayerHeight: [0.01, 10],
    lineWidth: [0.1, 2],
    walls: [0, 100],
    infill: [0, 100],
    brimWidth: [0, 100],
} as const;
type NumberSetting = keyof typeof PRINT_PROFILE_BOUNDS;
const NUMBER_SETTINGS = Object.keys(PRINT_PROFILE_BOUNDS) as NumberSetting[];
const WHOLE_NUMBERS: ReadonlySet<NumberSetting> = new Set(['walls', 'infill']);

/** Brim types Bambu Studio, OrcaSlicer and Snapmaker Orca all know. */
export const PRINT_PROFILE_BRIMS = [
    'auto_brim',
    'outer_only',
    'inner_only',
    'outer_and_inner',
    'no_brim',
] as const satisfies readonly PrintProfileBrim[];

export const PRINT_PROFILE_NOZZLES = [0.2, 0.4, 0.6, 0.8] as const;

/**
 * What a new profile starts with: the settings Kromacut recommends and always wrote before
 * profiles. The user can clear them.
 */
export const NEW_PRINT_PROFILE_SETTINGS: Readonly<PrintProfileSettings> = Object.freeze({
    walls: 1,
    infill: 100,
});

const MAX_NAME_LENGTH = 256;
const MAX_NOZZLES = 32;
const MAX_VALUES = 600;
/** A preset's changed values with every G-code block edited stay well below this. */
const MAX_VALUES_LENGTH = 256 * 1024;
const SETTING_KEY = /^[a-z][a-z0-9_]{0,79}$/;
/**
 * Settings a profile never keeps: preset names and compatibility the links write themselves, and
 * printer addresses, accounts and passwords, which must not travel in a shared file, nor scripts
 * the slicer runs, which could be anything in a file from someone else. The model brings its own
 * filament colors.
 */
const SKIPPED_KEY =
    /^(name|from|version|inherits.*|.*_settings_id|setting_id|.*compatible_.*|print_?host.*|post_process|filament_colou?r.*|.*(password|passwd|api_?key|access_code|token|serial|webui|bbl_use_print_?host).*)$/;

function asRecord(value: unknown): Record<string, unknown> {
    return value && typeof value === 'object' && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : {};
}

function readName(value: unknown): string {
    return typeof value === 'string' ? value.trim().slice(0, MAX_NAME_LENGTH) : '';
}

function readSlicerValue(value: unknown): SlicerValue | undefined {
    if (typeof value === 'string') return value;
    if (Array.isArray(value) && value.every((entry) => typeof entry === 'string')) return value;
    return undefined;
}

/** The changed slicer values that may be kept, in key order. */
export function readSlicerValues(value: unknown): Record<string, SlicerValue> {
    const values: Record<string, SlicerValue> = {};
    let left = MAX_VALUES_LENGTH;
    const entries = Object.entries(asRecord(value)).sort(([a], [b]) => (a < b ? -1 : 1));
    for (const [key, raw] of entries.slice(0, MAX_VALUES)) {
        if (!SETTING_KEY.test(key) || SKIPPED_KEY.test(key)) continue;
        const setting = readSlicerValue(raw);
        if (setting === undefined) continue;
        left -= JSON.stringify(setting).length;
        if (left < 0) break;
        values[key] = setting;
    }
    return values;
}

function readSlicerPreset(value: unknown): SlicerPreset | undefined {
    const input = asRecord(value);
    const name = readName(input.name);
    if (!name) return undefined;
    const parent = readName(input.parent);
    return {
        name,
        ...(parent && parent !== name ? { parent } : {}),
        values: readSlicerValues(input.values),
    };
}

function inRange(value: unknown, [min, max]: readonly [number, number]): value is number {
    return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

function readSlicerPresets(value: unknown): SlicerPresets | undefined {
    const input = asRecord(value);
    const printer = readSlicerPreset(input.printer);
    const process = readSlicerPreset(input.process);
    const filament = readSlicerPreset(input.filament);
    if (filament) {
        // One value, which the export repeats for each filament. Nozzles are the printer's.
        filament.values = Object.fromEntries(
            Object.entries(filament.values).filter(
                ([key, setting]) => typeof setting === 'string' && key !== 'nozzle_diameter'
            )
        );
    }
    if (!printer || !process || !Array.isArray(input.nozzles)) return undefined;
    const nozzles = input.nozzles.slice(0, MAX_NOZZLES);
    if (!nozzles.length || !nozzles.every((n) => inRange(n, PRINT_PROFILE_BOUNDS.nozzle))) {
        return undefined;
    }
    return { printer, process, ...(filament ? { filament } : {}), nozzles };
}

/** Reads each setting on its own, leaving out missing and unusable ones, in a fixed key order. */
export function readPrintProfileSettings(value: unknown): PrintProfileSettings {
    const input = asRecord(value);
    const settings: PrintProfileSettings = {};
    const slicer = readSlicerPresets(input.slicer);
    if (slicer) settings.slicer = slicer;
    const bed = readPrinterBed(input.bed);
    if (bed) settings.bed = bed;
    for (const key of NUMBER_SETTINGS) {
        const number = input[key];
        if (!inRange(number, PRINT_PROFILE_BOUNDS[key])) continue;
        settings[key] = WHOLE_NUMBERS.has(key) ? Math.round(number) : number;
    }
    const brim = PRINT_PROFILE_BRIMS.find((type) => type === input.brim);
    if (brim) settings.brim = brim;
    if (typeof input.primeTower === 'boolean') settings.primeTower = input.primeTower;
    return settings;
}

/** A saved profile, or null when it has no usable name or ID. */
export function readPrintProfile(value: unknown): PrintProfile | null {
    const input = asRecord(value);
    const id = readName(input.id);
    const name = readName(input.name);
    if (!id || !name) return null;
    return { id, name, settings: readPrintProfileSettings(input.settings) };
}

function samePrintProfileSettings(a: PrintProfileSettings, b: PrintProfileSettings) {
    return (
        a === b ||
        JSON.stringify(readPrintProfileSettings(a)) === JSON.stringify(readPrintProfileSettings(b))
    );
}

export function samePrintProfile(a: PrintProfile | null, b: PrintProfile | null): boolean {
    if (a === b) return true;
    return (
        !!a &&
        !!b &&
        a.id === b.id &&
        a.name === b.name &&
        samePrintProfileSettings(a.settings, b.settings)
    );
}

type SharedSettings = Pick<
    BuildSettings,
    'layerHeight' | 'slicerFirstLayerHeight' | 'ditherLineWidth'
>;

/** The print settings a profile sets in the 3D panel when it is chosen. */
export function buildSettingsFromProfile({
    layerHeight,
    firstLayerHeight,
    lineWidth,
}: PrintProfileSettings): Partial<SharedSettings> {
    return {
        ...(layerHeight === undefined ? {} : { layerHeight }),
        ...(firstLayerHeight === undefined ? {} : { slicerFirstLayerHeight: firstLayerHeight }),
        ...(lineWidth === undefined ? {} : { ditherLineWidth: lineWidth }),
    };
}

/**
 * The profile's settings as the 3D panel has them now: where the profile sets a value the panel
 * also has, an edit in the panel wins.
 */
export function currentProfileSettings(
    profile: PrintProfileSettings,
    panel: SharedSettings
): PrintProfileSettings {
    const { layerHeight, firstLayerHeight, lineWidth } = profile;
    return {
        ...profile,
        ...(layerHeight === undefined ? {} : { layerHeight: panel.layerHeight }),
        ...(firstLayerHeight === undefined
            ? {}
            : { firstLayerHeight: panel.slicerFirstLayerHeight }),
        ...(lineWidth === undefined ? {} : { lineWidth: panel.ditherLineWidth }),
    };
}

/** The walls and infill Print Instructions name: the profile's, or what Kromacut recommends. */
export function recommendedStrength(profile?: PrintProfileSettings | null) {
    return {
        walls: profile?.walls ?? NEW_PRINT_PROFILE_SETTINGS.walls!,
        infill: profile?.infill ?? NEW_PRINT_PROFILE_SETTINGS.infill!,
    };
}

/** What a profile sets, without the linked presets' own values, for the command line's output. */
export function describePrintProfile({ name, settings }: PrintProfile) {
    const { slicer, ...own } = settings;
    return {
        name,
        ...(slicer
            ? { printerPreset: slicer.printer.name, processPreset: slicer.process.name }
            : {}),
        ...own,
    };
}

const FILE_FORMAT = 'kromacut-print-profile';
const FILE_VERSION = 1;
const MAX_FILE_PROFILES = 256;
export const PRINT_PROFILE_EXTENSION = 'kprint';

export function printProfileFile(profiles: readonly PrintProfile[]): string {
    return JSON.stringify(
        {
            format: FILE_FORMAT,
            version: FILE_VERSION,
            profiles: profiles.map(({ name, settings }) => ({ name, settings })),
        },
        null,
        2
    );
}

/** The profiles in a `.kprint` file. Throws `invalid`, or `version` for a newer Kromacut's file. */
export function parsePrintProfileFile(text: string): Omit<PrintProfile, 'id'>[] {
    let file: Record<string, unknown>;
    try {
        file = asRecord(JSON.parse(text));
    } catch {
        throw new Error('invalid');
    }
    if (file.format !== FILE_FORMAT || typeof file.version !== 'number') throw new Error('invalid');
    if (file.version > FILE_VERSION) throw new Error('version');
    const profiles = (Array.isArray(file.profiles) ? file.profiles : [])
        .slice(0, MAX_FILE_PROFILES)
        .flatMap((entry) => {
            const { name, settings } = asRecord(entry);
            const profileName = readName(name);
            return profileName
                ? [{ name: profileName, settings: readPrintProfileSettings(settings) }]
                : [];
        });
    if (!profiles.length) throw new Error('invalid');
    return profiles;
}
