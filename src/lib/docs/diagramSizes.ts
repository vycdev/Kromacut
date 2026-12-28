// Diagrams drawn at another size than 960 × 540. A translated guide reserves this space while its
// diagrams download, so the text around them never moves. tests/docsContent.test.ts checks every file.
const OTHER_SIZES: Record<string, readonly [width: number, height: number]> = {
    '01_window_run_diagram': [820, 540],
    '02_nozzle_swap_schedule': [860, 540],
    '03_beer_lambert_blending': [960, 460],
    '05_combo_search_space': [960, 500],
    '10_physical_size': [960, 480],
    '11_manual_layers': [960, 480],
    '12_smooth_boundaries': [960, 480],
    '13_printable_detail': [960, 744],
    '14_repeats_separation': [960, 480],
    '15_transition_height': [960, 480],
    '16_height_dithering': [960, 480],
    '17_flat_paint_orientation': [960, 480],
    '18_optimizer_choices': [960, 550],
    '19_preview_only': [960, 480],
    '40_build_export_snapshot': [960, 520],
    '41_swap_layers': [960, 520],
};

export function diagramSize(file: string): readonly [width: number, height: number] {
    return OTHER_SIZES[file.replace(/\.svg$/, '')] ?? [960, 540];
}
