export const KROMACUT_CONFIG = `<?xml version="1.0" encoding="UTF-8"?>
<config>
    <metadata key="Application" value="Kromacut"/>
    <metadata key="Author" value="vycdev"/>
    <metadata key="Website" value="https://kromacut.com/"/>
    <metadata key="GitHub" value="https://github.com/vycdev/Kromacut"/>
    <metadata key="Patreon" value="https://www.patreon.com/vycdev"/>
    <metadata key="CreationDate" value="${new Date().toISOString().split('T')[0]}"/>
</config>`;

/**
 * Resets the extruder position before every layer. Orca-family slicers refuse to slice with
 * relative extrusion, their default, when the printer has no such reset.
 */
export const LAYER_CHANGE_RESET_GCODE = ';BEFORE_LAYER_CHANGE\n;[layer_z]\nG92 E0\n';

export const MINIMAL_PROJECT_SETTINGS = {
    layer_height: '0.2',
    initial_layer_print_height: '0.2',
    wall_loops: '1',
    sparse_infill_density: '100%',
    // A pattern every Bambu/Orca-family slicer accepts at 100%. With the default of a
    // process like the U1's (Cross Hatch), the slicer asks on import whether to switch
    // the pattern or drop the density. At 100% it prints solid infill either way.
    sparse_infill_pattern: 'alignedrectilinear',
    printer_model: 'Kromacut',
    printer_settings_id: 'Kromacut 0.4 nozzle',
    nozzle_diameter: ['0.4'],
    printable_height: '300',
    filament_colour: ['#FFFFFF'],
    filament_type: ['PLA'],
    filament_settings_id: ['Generic PLA @Kromacut 0.4 nozzle'],
    filament_vendor: ['Generic'],
};
