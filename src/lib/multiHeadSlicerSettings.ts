import { normalizeHexColor } from './colorUtils.ts';
import { LAYER_CHANGE_RESET_GCODE } from './slicerDefaults.ts';

/**
 * Slicer project settings and pause markers for true multi-head (toolchanger)
 * printers such as the Snapmaker U1. Shared by the image 3MF exporter and the
 * calibration prints so every multi-head file declares the heads the same way.
 */

const expand = (val: string, count: number) => Array(count).fill(val);

/**
 * Declare exactly N heads in an OrcaSlicer/Bambu project settings object.
 * `headColors[k]` is head k + 1's starting filament as RRGGBB (no '#'); a
 * missing entry shows as white.
 */
export function applyMultiHeadProjectSettings(
    projectSettings: Record<string, unknown>,
    N: number,
    headColors: readonly (string | undefined)[]
): void {
    // Multi-head (true multi-nozzle, e.g. Snapmaker U1): exactly N slots.
    // Orca requires nozzle_diameter.length == extruder count in the loaded printer
    // profile — the user must select a matching N-nozzle profile before importing.
    projectSettings.filament_colour = Array.from({ length: N }, (_, k) =>
        headColors[k] ? '#' + headColors[k] : '#FFFFFF'
    );
    projectSettings.filament_type = expand('PLA', N);
    projectSettings.filament_settings_id = expand('Generic PLA @Kromacut 0.4 nozzle', N);
    projectSettings.filament_vendor = expand('Generic', N);
    projectSettings.nozzle_diameter = expand('0.4', N);
    // Declare N filaments' diameter. OrcaSlicer derives the *filament count* from
    // filament_diameter.length (PresetBundle::validate_presets / project load), NOT
    // from filament_colour. Our filament presets ("Generic PLA @Kromacut…") don't
    // resolve to a system preset, so any per-filament array we omit defaults to a
    // single element. If filament_diameter is length 1 while filament_colour/
    // filament_map are length N, Orca builds one filament slot but multi-extruder
    // slicing indexes per-filament vector<double>s by filament id 1..N-1 → an
    // out-of-bounds std::vector::operator[] assertion that aborts the slice. Emitting
    // it at length N makes Orca build N slots and expand the other arrays to match.
    projectSettings.filament_diameter = expand('1.75', N);
    // Declare every per-*extruder* setting at length N for the same reason.
    //
    // Our printer preset ("Kromacut 0.4 nozzle") also doesn't resolve to a system
    // preset, so Orca builds a self-defined N-extruder printer from these project
    // settings. nozzle_diameter (length N) makes Orca treat it as an N-extruder
    // printer, but every other per-extruder array we omit stays at its length-1
    // default — and both project load (Tab::switch_excluder → extruder_type[k]) and
    // slicing index those by extruder id 1..N-1, hitting a std::vector::operator[]
    // out-of-bounds abort. We emit the per-extruder key set
    // (PrintConfigDef::m_extruder_option_keys) at length N. Values are generic 0.4 mm
    // direct-drive defaults — the print itself is governed by the user's selected
    // printer profile; these only need to be present and the right length.
    // Serialization matches Orca's profile JSON: enums as labels, bools as "1"/"0",
    // points as "0x0".
    //
    // nozzle_type and nozzle_volume_type are left out: their form differs between
    // slicers, and a value one of them can't read stops the import with a "values
    // have been replaced" dialog. Snapmaker Orca 2.4 (the U1's slicer) spells
    // nozzle_volume_type "standard"/"high_flow" where OrcaSlicer spells it
    // "Standard"/"High Flow", and OrcaSlicer 2.3 reads nozzle_type as one value, not a
    // list. Without them each slicer uses its own default (Snapmaker Orca writes a
    // single "standard" for the U1; OrcaSlicer 2.5 pads nozzle_volume_type from
    // default_nozzle_volume_type below), and all three load and slice the file.
    const perExtruderDefaults: Record<string, string> = {
        // floats / percents
        min_layer_height: '0.08',
        max_layer_height: '0.3',
        extruder_printable_height:
            (projectSettings.printable_height as string | undefined) ?? '300',
        nozzle_volume: '0',
        retraction_length: '0.8',
        z_hop: '0.4',
        travel_slope: '3',
        retract_lift_above: '0',
        retract_lift_below: '0',
        retraction_speed: '30',
        deretraction_speed: '30',
        retract_before_wipe: '0%',
        retract_restart_extra: '0',
        retraction_minimum_travel: '1',
        wipe_distance: '1',
        retract_length_toolchange: '2',
        retract_restart_extra_toolchange: '0',
        retraction_distances_when_cut: '18',
        // enums (label form). extruder_type[k] is what OrcaSlicer's switch_excluder()
        // indexes at load time.
        extruder_type: 'Direct Drive',
        default_nozzle_volume_type: 'Standard',
        z_hop_types: 'Auto Lift',
        retract_lift_enforce: 'All Surfaces',
        // ints
        nozzle_flush_dataset: '0',
        // bools
        wipe: '1',
        retract_when_changing_layer: '1',
        long_retractions_when_cut: '0',
        // points / strings
        extruder_offset: '0x0',
        extruder_colour: '#FCE94F',
        default_filament_profile: '',
    };
    for (const [key, value] of Object.entries(perExtruderDefaults)) {
        projectSettings[key] = expand(value, N);
    }
    // Flush matrix between filaments, indexed per nozzle as
    // flush_matrix[old_filament * filamentCount + new_filament] in GCode::set_extruder
    // at every tool change. Orca expects (nozzleCount × filamentCount²) entries; if
    // unset it defaults too small and the first tool change reads out of bounds. A
    // toolchanger never cross-purges between heads, so zeros are correct here.
    projectSettings.flush_volumes_matrix = expand('0', N * N * N);
    projectSettings.flush_multiplier = expand('1', N);
    // The self-defined printer has no pause G-code, so PausePrint markers (below)
    // would expand to nothing. Provide one so the head-swap pauses actually emit.
    projectSettings.machine_pause_gcode = 'M600';
    // Pin each logical filament to its matching physical nozzle/tool.
    //
    // On a toolchanger like the Snapmaker U1, a part's "extruder" value is a
    // *logical* filament index. The physical tool that actually prints it is
    // filament_map[extruder] (see OrcaSlicer get_extruder_index). With the
    // default filament_map_mode ("Auto For Flush") Orca *recomputes* that map on
    // slice to minimise flushing, which scrambles Kromacut's nozzle assignments —
    // the imported part extruders no longer match the heads we chose.
    //
    // We assign extruder k to physical nozzle k, so the map must be the identity
    // [1..N], and the mode must be "Manual" so Orca keeps it instead of
    // re-deriving it (Print.cpp only honours a supplied map when mode >= fmmManual).
    projectSettings.filament_map = Array.from({ length: N }, (_, k) => (k + 1).toString());
    projectSettings.filament_map_mode = 'Manual';
    // Toolchanger/multi-head printers use relative extrusion (M83). Orca requires a
    // "G92 E0" extruder-position reset at each layer to avoid floating-point drift,
    // and rejects the slice otherwise ("Relative extruder addressing requires
    // resetting the extruder position at each layer ... Add 'G92 E0' to layer_gcode").
    //
    // The validator (Print.cpp validate()) only inspects before_layer_change_gcode
    // and layer_change_gcode — "layer_gcode" is a PrusaSlicer key name that doesn't
    // exist in Orca at all, so the value we used to write here was silently dropped
    // and never satisfied the check. Write the real Orca key instead.
    projectSettings.before_layer_change_gcode = LAYER_CHANGE_RESET_GCODE;
}

export interface HeadSwapLayer {
    /** 1-based printer layer the pause precedes. */
    layer: number;
    /** Display color of the marker (any hex form). */
    color?: string;
}

/**
 * Print height a slicer gives layer `layer` (1-based), the top of that layer: `firstLayerHeight`
 * for layer 1, then `layerHeight` more per layer.
 */
export function layerPrintZ(layer: number, layerHeight: number, firstLayerHeight: number): number {
    return Number((firstLayerHeight + (layer - 1) * layerHeight).toFixed(5));
}

/** How the markers of a custom_gcode_per_layer.xml read; the default is for head swaps. */
export interface PauseMarkerText {
    mode: 'MultiExtruder' | 'SingleExtruder';
    /** The marker's note in the slicer. */
    note: (swap: HeadSwapLayer) => string;
}

const HEAD_SWAP_MARKERS: PauseMarkerText = {
    mode: 'MultiExtruder',
    note: ({ layer }) => `Swap heads (layer ${layer})`,
};

/**
 * Metadata/custom_gcode_per_layer.xml with one PausePrint (type=1) entry per
 * swap. Each entry sits at the layer's print_z (see layerPrintZ), so OrcaSlicer
 * inserts the pause (machine_pause_gcode, e.g. M600) at the start of that layer.
 * The gcode attribute is informational; Orca re-derives the real pause gcode
 * from the type at slice time. Layers below 2 can't pause and are dropped;
 * returns null when nothing is left.
 */
export function customGcodePerLayerXml(
    swapLayers: readonly HeadSwapLayer[],
    layerHeight: number,
    firstLayerHeight: number,
    { mode, note }: PauseMarkerText = HEAD_SWAP_MARKERS
): string | null {
    const pauses = swapLayers.filter((s) => s.layer >= 2);
    if (pauses.length === 0) return null;
    const layerLines = pauses
        .map((s) => {
            const topZ = layerPrintZ(s.layer, layerHeight, firstLayerHeight);
            const hex = normalizeHexColor(s.color, '');
            const color = hex ? hex.toUpperCase() : '#888888';
            return `<layer top_z="${topZ}" type="1" extruder="1" color="${color}" extra="${note(s)}" gcode="M600"/>`;
        })
        .join('\n');
    return `<?xml version="1.0" encoding="utf-8"?>
<custom_gcodes_per_layer>
<plate>
<plate_info id="1"/>
${layerLines}
<mode value="${mode}"/>
</plate>
</custom_gcodes_per_layer>
`;
}
