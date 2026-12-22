/** Writes a print profile (#330) into a 3MF's project settings. */
import type { PrintProfileSettings } from '../types/index.ts';
import type { SlicerPresetLink } from './slicerPresetLinks.ts';

/** Settings Kromacut writes on its own, which a profile leaves out when it leaves them unset. */
const WALL_KEYS = ['wall_loops'];
const INFILL_KEYS = ['sparse_infill_density', 'sparse_infill_pattern'];

/**
 * Every line width except the first layer's. Slicers use `line_width` only where a feature's own
 * width is 0, and most system presets set each one.
 */
const LINE_WIDTH_KEYS = [
    'line_width',
    'outer_wall_line_width',
    'inner_wall_line_width',
    'top_surface_line_width',
    'sparse_infill_line_width',
    'internal_solid_infill_line_width',
];

export interface PrintProfileLinks {
    process?: SlicerPresetLink;
    printer?: SlicerPresetLink;
    /** For filament slots without a preset of their own. */
    filament?: SlicerPresetLink;
}

/** Whether the profile's printer has a nozzle for every head the 3MF assigns parts to. */
export function profileFitsHeads(profile: PrintProfileSettings, heads: number): boolean {
    return !profile.slicer || heads < 2 || profile.slicer.nozzles.length >= heads;
}

/**
 * Applies the profile over the settings the export wrote and returns the preset links to write.
 * Layer heights stay the model's own, because the geometry is built on them. With more heads than
 * the profile's printer has nozzles, its presets are left out.
 */
export function applyPrintProfile(
    projectSettings: Record<string, unknown>,
    profile: PrintProfileSettings | undefined,
    heads = 0
): PrintProfileLinks {
    if (!profile) return {};
    const slicer = profileFitsHeads(profile, heads) ? profile.slicer : undefined;

    const process: Record<string, unknown> = {
        layer_height: projectSettings.layer_height,
        initial_layer_print_height: projectSettings.initial_layer_print_height,
    };
    for (const key of [...WALL_KEYS, ...INFILL_KEYS]) delete projectSettings[key];
    if (profile.walls !== undefined) process.wall_loops = profile.walls.toString();
    if (profile.infill !== undefined) {
        process.sparse_infill_density = `${profile.infill}%`;
        // See MINIMAL_PROJECT_SETTINGS: not every default pattern allows 100%.
        if (profile.infill === 100) process.sparse_infill_pattern = 'alignedrectilinear';
    }
    if (profile.lineWidth !== undefined) {
        for (const key of LINE_WIDTH_KEYS) process[key] = profile.lineWidth.toString();
    }
    if (profile.brim !== undefined) process.brim_type = profile.brim;
    if (profile.brimWidth !== undefined) process.brim_width = profile.brimWidth.toString();
    if (profile.primeTower !== undefined) {
        process.enable_prime_tower = profile.primeTower ? '1' : '0';
    }

    // The linked printer's own nozzles, as the slicer writes them; not a change to its preset.
    if (slicer) projectSettings.nozzle_diameter = slicer.nozzles.map(String);
    const printer: Record<string, unknown> = {};
    const { nozzle } = profile;
    if (nozzle !== undefined && !slicer?.nozzles.every((size) => size === nozzle)) {
        const declared = projectSettings.nozzle_diameter as readonly string[];
        printer.nozzle_diameter = Array(declared.length).fill(nozzle.toString());
        if (!slicer) projectSettings.printer_settings_id = `Kromacut ${nozzle} nozzle`;
    }

    Object.assign(
        projectSettings,
        slicer?.process.values,
        slicer?.printer.values,
        process,
        printer
    );
    if (!slicer) return {};
    const link = (
        preset: typeof slicer.process,
        own: Record<string, unknown>
    ): SlicerPresetLink => ({
        preset: preset.name,
        ...(preset.parent ? { parent: preset.parent } : {}),
        changedKeys: [...Object.keys(preset.values), ...Object.keys(own)],
    });
    const { filament } = slicer;
    if (filament) {
        const slots = (projectSettings.filament_colour as readonly string[]).length;
        for (const [key, value] of Object.entries(filament.values)) {
            projectSettings[key] = Array(slots).fill(value);
        }
    }
    return {
        process: link(slicer.process, process),
        printer: link(slicer.printer, printer),
        ...(filament ? { filament: link(filament, {}) } : {}),
    };
}
