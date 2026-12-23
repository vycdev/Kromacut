import type { PrinterBed } from '../lib/printerBed';

/** Print profiles (#330): slicer settings a user saves once and gets in every 3MF. */

/**
 * A preset installed in the user's slicer, as a 3MF that slicer saved names it. Only the values
 * that differ from the slicer's own system preset are kept; the slicer fills in the rest.
 */
export interface SlicerPreset {
    name: string;
    /** The system preset a user's own preset is based on. Missing for a system preset. */
    parent?: string;
    /** Settings that differ from the system preset, by slicer key. */
    values: Record<string, SlicerValue>;
}

export type SlicerValue = string | string[];

/** The printer and process presets a profile prints with; they only work together. */
export interface SlicerPresets {
    printer: SlicerPreset;
    process: SlicerPreset;
    /** For filaments without a preset of their own; its values are one per setting. */
    filament?: SlicerPreset;
    /** The printer preset's nozzle sizes in mm, one per nozzle. */
    nozzles: number[];
}

export type PrintProfileBrim =
    | 'auto_brim'
    | 'outer_only'
    | 'inner_only'
    | 'outer_and_inner'
    | 'no_brim';

/** Every setting is optional: an unset one is left to the slicer. */
export interface PrintProfileSettings {
    slicer?: SlicerPresets;
    /** The printer's bed. The 3D preview draws it; it never goes into the 3MF. */
    bed?: PrinterBed;
    /** Nozzle size in mm. */
    nozzle?: number;
    layerHeight?: number;
    firstLayerHeight?: number;
    /** Width of every line except the first layer's, in mm. */
    lineWidth?: number;
    walls?: number;
    /** Infill density in percent. */
    infill?: number;
    brim?: PrintProfileBrim;
    brimWidth?: number;
    primeTower?: boolean;
}

export interface PrintProfile {
    id: string;
    name: string;
    settings: PrintProfileSettings;
}
