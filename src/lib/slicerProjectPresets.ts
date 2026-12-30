/**
 * Reads the user's own printer and process presets from a 3MF their slicer saved (#330). Bambu
 * Studio, OrcaSlicer and Snapmaker Orca name both presets in it, with the system presets they are
 * based on and the settings that differ, which is what a Kromacut 3MF needs to link them.
 */
import { unzipSync } from 'fflate';
import type { PrintProfileSettings, SlicerPreset } from '../types/index.ts';
import { readBlobBytes } from './blobBytes.ts';
import { bedFromPrintableArea } from './printerBed.ts';
import {
    PRINT_PROFILE_BOUNDS,
    readPrintProfileSettings,
    readSlicerValues,
} from './printProfile.ts';

const PROJECT_SETTINGS = 'Metadata/project_settings.config';
const MAX_PROJECT_BYTES = 1024 * 1024 * 1024;
const MAX_SETTINGS_BYTES = 16 * 1024 * 1024;

export interface SlicerProjectPresets {
    /** The presets, print bed, nozzle size and layer heights. */
    settings: PrintProfileSettings;
    /** A name for a profile made from them. */
    name: string;
}

function strings(value: unknown): string[] {
    const list = Array.isArray(value) ? value : [value];
    return list.map((entry) => (typeof entry === 'string' ? entry : ''));
}

/** A preset saved inside a project is listed as "name(file.3mf)"; it exists in no other slicer. */
const isProjectPreset = (name: string) => /\(.*\.3mf\)$/i.test(name);

/** The made-up presets a 3MF from Kromacut names without a print profile; no slicer has them. */
const isKromacutPreset = (name: string) => /^(Generic PLA @)?Kromacut [\d.]+ nozzle$/.test(name);

function presetFrom(
    config: Record<string, unknown>,
    nameKey: string,
    slot: number
): SlicerPreset | null {
    const name = strings(config[nameKey])[0].trim();
    const parent = (strings(config.inherits_group)[slot] ?? '').trim();
    // A project's own preset links through the system preset it is based on.
    const linked = isProjectPreset(name) ? parent : name;
    if (!linked || isProjectPreset(linked) || isKromacutPreset(linked)) return null;
    const changed = (strings(config.different_settings_to_system)[slot] ?? '').split(';');
    return {
        name: linked,
        ...(parent && parent !== linked ? { parent } : {}),
        values: readSlicerValues(
            Object.fromEntries(changed.map((key) => [key.trim(), config[key.trim()]]))
        ),
    };
}

/**
 * The first filament's preset, for filaments without one of their own. Its values are kept only
 * when the project lists one per filament; some printers list several, one per nozzle type, and
 * then the system preset it is based on stands in.
 */
function filamentPreset(config: Record<string, unknown>, count: number): SlicerPreset | null {
    const preset = presetFrom(config, 'filament_settings_id', 1);
    if (!preset) return null;
    const values = Object.entries(preset.values);
    if (values.every(([, value]) => Array.isArray(value) && value.length === count)) {
        return {
            ...preset,
            values: Object.fromEntries(values.map(([key, value]) => [key, value[0]])),
        };
    }
    return { name: preset.parent ?? preset.name, values: {} };
}

/** Throws `invalid` for a file without slicer settings and `noPreset` when it links no presets. */
export function slicerProjectPresets(config: Record<string, unknown>): SlicerProjectPresets {
    // The slots are [process, filament 1…N, printer]; only the slicer's own arrays tell N.
    const slots = strings(config.different_settings_to_system);
    const printer = presetFrom(config, 'printer_settings_id', Math.max(1, slots.length - 1));
    const process = presetFrom(config, 'print_settings_id', 0);
    if (!printer || !process || !Array.isArray(config.different_settings_to_system)) {
        throw new Error('noPreset');
    }
    const filament = filamentPreset(config, slots.length - 2);
    const [min, max] = PRINT_PROFILE_BOUNDS.nozzle;
    const nozzles = strings(config.nozzle_diameter)
        .map(Number)
        .filter((size) => size >= min && size <= max);
    const settings = readPrintProfileSettings({
        slicer: { printer, process, filament, nozzles },
        bed: bedFromPrintableArea(config.printable_area),
        // Heads with different nozzles stay as the slicer has them; one size would replace them all.
        nozzle: new Set(nozzles).size === 1 ? nozzles[0] : undefined,
        layerHeight: Number(strings(config.layer_height)[0] || NaN),
        firstLayerHeight: Number(strings(config.initial_layer_print_height)[0] || NaN),
    });
    if (!settings.slicer) throw new Error('noPreset');
    return { settings, name: process.name };
}

export async function readSlicerProject(file: Blob): Promise<SlicerProjectPresets> {
    if (file.size > MAX_PROJECT_BYTES) throw new Error('invalid');
    let config: unknown;
    try {
        const entries = unzipSync(await readBlobBytes(file), {
            filter: ({ name, originalSize }) =>
                name === PROJECT_SETTINGS && originalSize <= MAX_SETTINGS_BYTES,
        });
        config = JSON.parse(new TextDecoder().decode(entries[PROJECT_SETTINGS]));
    } catch {
        throw new Error('invalid');
    }
    if (!config || typeof config !== 'object' || Array.isArray(config)) throw new Error('invalid');
    return slicerProjectPresets(config as Record<string, unknown>);
}
