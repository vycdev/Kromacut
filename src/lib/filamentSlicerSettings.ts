/**
 * Optional slicer settings a filament carries into the 3MF (#331), like a filament profile in a
 * slicer. A filament either names a profile the user's slicer already has, or brings single
 * values. Unset values are left out, so a 3MF without any stays exactly as it was.
 */
import type { FilamentSlicerSettings } from '../types/index.ts';
import { toHex6 } from './colorUtils.ts';
import type { SlicerPresetLink } from './slicerPresetLinks.ts';

/** Filament types that Bambu Studio, OrcaSlicer and Snapmaker Orca all know by these names. */
export const FILAMENT_MATERIALS = [
    'PLA',
    'PLA-CF',
    'PETG',
    'PETG-CF',
    'PCTG',
    'ABS',
    'ASA',
    'TPU',
    'PC',
    'PA',
    'PA-CF',
    'PVA',
    'HIPS',
] as const;

export type FilamentSlicerValue = Exclude<keyof FilamentSlicerSettings, 'profile' | 'material'>;

interface ValueDefinition {
    /** Smallest and largest value a field accepts. */
    range: readonly [min: number, max: number];
    /** Step of the field; values are rounded to it. */
    step: number;
    unit: string;
}

export const FILAMENT_SLICER_VALUES: Record<FilamentSlicerValue, ValueDefinition> = {
    nozzleTemp: { range: [150, 400], step: 1, unit: '°C' },
    nozzleTempFirst: { range: [150, 400], step: 1, unit: '°C' },
    bedTemp: { range: [0, 150], step: 1, unit: '°C' },
    bedTempFirst: { range: [0, 150], step: 1, unit: '°C' },
    flowRatio: { range: [0.5, 1.5], step: 0.001, unit: '' },
    maxFlow: { range: [0.5, 100], step: 0.1, unit: 'mm³/s' },
    pressureAdvance: { range: [0, 2], step: 0.001, unit: '' },
    retraction: { range: [0, 15], step: 0.01, unit: 'mm' },
    retractionSpeed: { range: [1, 200], step: 1, unit: 'mm/s' },
    fanMin: { range: [0, 100], step: 1, unit: '%' },
    fanMax: { range: [0, 100], step: 1, unit: '%' },
};

export const FILAMENT_SLICER_VALUE_KEYS = Object.keys(
    FILAMENT_SLICER_VALUES
) as FilamentSlicerValue[];

const MAX_PROFILE_NAME = 200;

/** The value rounded to its field's step, or undefined when the slicers could not use it. */
export function readSlicerValue(key: FilamentSlicerValue, value: unknown): number | undefined {
    const { range, step } = FILAMENT_SLICER_VALUES[key];
    if (typeof value !== 'number' || !(value >= range[0] && value <= range[1])) return undefined;
    const decimals = (String(step).split('.')[1] ?? '').length;
    return Number(value.toFixed(decimals));
}

/** Stored or imported settings with only what the slicers accept; undefined when none is left. */
export function sanitizeFilamentSlicerSettings(value: unknown): FilamentSlicerSettings | undefined {
    if (!value || typeof value !== 'object') return undefined;
    const input = value as Record<string, unknown>;
    // The name goes into another program's settings file, so it is one line of plain text.
    const profile =
        typeof input.profile === 'string'
            ? input.profile
                  .replace(/\p{Cc}+/gu, ' ')
                  .trim()
                  .slice(0, MAX_PROFILE_NAME)
            : '';
    // The named profile brings every value itself.
    if (profile) return { profile };
    const settings: FilamentSlicerSettings = {};
    const material = FILAMENT_MATERIALS.find((name) => name === input.material);
    if (material) settings.material = material;
    for (const key of FILAMENT_SLICER_VALUE_KEYS) {
        const number = readSlicerValue(key, input[key]);
        if (number !== undefined) settings[key] = number;
    }
    return Object.keys(settings).length > 0 ? settings : undefined;
}

export function sameFilamentSlicerSettings(
    a: FilamentSlicerSettings | undefined,
    b: FilamentSlicerSettings | undefined
): boolean {
    // Both come from sanitizeFilamentSlicerSettings, which writes the fields in one order.
    return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

/** Every plate's bed temperature. A slicer uses the one for the plate that is selected in it. */
const PLATES = [
    ['cool_plate_temp', '35'],
    ['textured_cool_plate_temp', '40'],
    ['eng_plate_temp', '45'],
    ['hot_plate_temp', '45'],
    ['textured_plate_temp', '45'],
    ['supertack_plate_temp', '35'],
] as const;

/** Recommended nozzle range the slicers assume when neither the 3MF nor a preset has one. */
const NOZZLE_RANGE = [190, 240] as const;

/**
 * What a slot without its own value gets when another slot has one, because the slicers read one
 * value per slot. These are the slicers' own defaults, the same in all three, so the slot prints
 * as if the setting were missing.
 */
const DEFAULTS: Record<string, string> = {
    nozzle_temperature: '200',
    nozzle_temperature_initial_layer: '200',
    nozzle_temperature_range_low: NOZZLE_RANGE[0].toString(),
    nozzle_temperature_range_high: NOZZLE_RANGE[1].toString(),
    filament_flow_ratio: '1',
    filament_max_volumetric_speed: '2',
    enable_pressure_advance: '0',
    pressure_advance: '0.02',
    // "nil" is how the slicers write "not overridden" for a filament's retraction.
    filament_retraction_length: 'nil',
    filament_retraction_speed: 'nil',
    fan_min_speed: '20',
    fan_max_speed: '100',
    ...Object.fromEntries(
        PLATES.flatMap(([key, value]) => [
            [key, value],
            [`${key}_initial_layer`, value],
        ])
    ),
};

/** One filament's values under the slicers' keys. A missing first-layer value follows the other. */
function slicerValues(settings: FilamentSlicerSettings): Record<string, string> {
    if (settings.profile) return {};
    const values: Record<string, string> = {};
    const set = (key: string, value: number | undefined) => {
        if (value !== undefined) values[key] = value.toString();
    };
    if (settings.material) values.filament_type = settings.material;

    const { nozzleTemp, bedTemp } = settings;
    const nozzleTempFirst = settings.nozzleTempFirst ?? nozzleTemp;
    set('nozzle_temperature', nozzleTemp);
    set('nozzle_temperature_initial_layer', nozzleTempFirst);
    const temperatures = [nozzleTemp, nozzleTempFirst].filter((temp) => temp !== undefined);
    const low = Math.min(...temperatures);
    const high = Math.max(...temperatures);
    if (low < NOZZLE_RANGE[0]) set('nozzle_temperature_range_low', low);
    if (high > NOZZLE_RANGE[1]) set('nozzle_temperature_range_high', high);

    for (const [key] of PLATES) {
        set(key, bedTemp);
        set(`${key}_initial_layer`, settings.bedTempFirst ?? bedTemp);
    }
    set('filament_flow_ratio', settings.flowRatio);
    set('filament_max_volumetric_speed', settings.maxFlow);
    if (settings.pressureAdvance !== undefined) values.enable_pressure_advance = '1';
    set('pressure_advance', settings.pressureAdvance);
    set('filament_retraction_length', settings.retraction);
    set('filament_retraction_speed', settings.retractionSpeed);
    set('fan_min_speed', settings.fanMin);
    set('fan_max_speed', settings.fanMax);
    return values;
}

/**
 * Writes the slots' values into a 3MF's project settings, whose filament arrays already have one
 * entry per slot. Returns the profile each slot names in the slicer. Changes nothing without
 * settings.
 */
export function applyFilamentSlicerSettings(
    projectSettings: Record<string, unknown>,
    slots: readonly (FilamentSlicerSettings | undefined)[]
): (SlicerPresetLink | undefined)[] {
    const values = slots.map((settings) => (settings ? slicerValues(settings) : {}));
    for (const key of new Set(values.flatMap(Object.keys))) {
        const current = projectSettings[key];
        projectSettings[key] = values.map(
            (slot, index) =>
                slot[key] ?? (Array.isArray(current) ? (current as string[])[index] : DEFAULTS[key])
        );
    }
    return slots.map((settings) =>
        settings?.profile
            ? { preset: settings.profile, parent: settings.profile, changedKeys: [] }
            : undefined
    );
}

/** A 3MF filament slot: its color, and what tells which filament of that color it is. */
export interface FilamentSlot {
    color: string | undefined;
    /** The material key its parts share. */
    materialKey?: string;
    /** On a multi-head printer, the filament the head starts with; empty for an unused head. */
    filamentId?: string;
}

/**
 * The settings of the filament each slot prints. Heads know its id, and a material key names it
 * where filaments of one color get slots of their own (`buildRegionStackLayout`). Otherwise the
 * color tells, and filaments that share it but disagree get none, because the slot can only have
 * one filament's settings.
 */
export function slicerSettingsForSlots(
    slots: readonly FilamentSlot[],
    filaments: readonly { id: string; color: string; slicer?: FilamentSlicerSettings }[]
): (FilamentSlicerSettings | undefined)[] {
    return slots.map(({ color, materialKey, filamentId }) => {
        if (filamentId === '') return undefined;
        const ownId =
            filamentId ?? materialKey?.match(/^(?:region-stacks|flat-paint):filament:(.*)$/s)?.[1];
        const own = filaments.find(({ id }) => id === ownId);
        if (own) return own.slicer;
        const hex = color && toHex6(color);
        const [first, ...others] = filaments.filter((filament) => toHex6(filament.color) === hex);
        return others.every(({ slicer }) => sameFilamentSlicerSettings(slicer, first.slicer))
            ? first?.slicer
            : undefined;
    });
}
