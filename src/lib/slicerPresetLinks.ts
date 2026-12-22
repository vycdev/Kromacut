/**
 * Links a 3MF's settings to presets installed in the slicer. Bambu Studio and the Orca family
 * fill every setting a project does not list as changed from the linked preset. Without a link
 * they fill it from factory defaults, so the user's own profile is lost (#330).
 *
 * Both arrays they read are laid out as [process, filament 1…N, printer].
 */

export interface SlicerPresetLink {
    /** The preset's exact name in the slicer. */
    preset: string;
    /**
     * The system preset a user's own preset is based on. Leave it out for a system preset, and
     * never name the preset itself: once saved in the slicer, a preset based on itself no longer
     * loads.
     */
    parent?: string;
    /** Settings whose values the 3MF brings; the slicer takes every other one from the preset. */
    changedKeys: readonly string[];
}

export interface SlicerPresetLinks {
    process?: SlicerPresetLink;
    /** One entry per filament slot, in slot order. */
    filaments: readonly (SlicerPresetLink | undefined)[];
    printer?: SlicerPresetLink;
}

/**
 * Writes the preset names, their parents and the changed keys. Writes nothing without a link, so
 * other exports stay as they are.
 */
export function applySlicerPresetLinks(
    projectSettings: Record<string, unknown>,
    { process, filaments, printer }: SlicerPresetLinks
): void {
    const slots = [process, ...filaments, printer];
    if (!slots.some(Boolean)) return;
    projectSettings.inherits_group = slots.map((link) =>
        link?.parent && link.parent !== link.preset ? link.parent : ''
    );
    projectSettings.different_settings_to_system = slots.map((link) =>
        [...new Set(link?.changedKeys)].sort().join(';')
    );
    if (process) projectSettings.print_settings_id = process.preset;
    if (printer) projectSettings.printer_settings_id = printer.preset;
    if (filaments.some(Boolean)) {
        const names = projectSettings.filament_settings_id as readonly string[] | undefined;
        projectSettings.filament_settings_id = filaments.map(
            (link, index) => link?.preset ?? names?.[index] ?? ''
        );
    }
}
