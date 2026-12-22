/**
 * Swap pauses (#450): a 3MF for a printer with one nozzle and no filament changer. The file has
 * one filament and stops the print at every swap Print Instructions list, so nothing has to be
 * added in the slicer. React-free.
 */
import { normalizeHexColor } from './colorUtils.ts';
import {
    customGcodePerLayerXml,
    layerPrintZ,
    type HeadSwapLayer,
} from './multiHeadSlicerSettings.ts';
import type { BuildSettings, FilamentSwaps } from '../types/index.ts';
import type { SwapEntry } from './swapPlan.ts';
import { escapeXmlAttribute } from './xml.ts';

/** Auto-paint modes that print several filaments on a layer, or have a head for each. */
export const needsFilamentChanger = (
    settings: Pick<BuildSettings, 'paintMode' | 'flatPaint' | 'regionStacks' | 'multiHeadMode'>
): boolean =>
    settings.paintMode === 'autopaint' &&
    (settings.flatPaint || settings.regionStacks || settings.multiHeadMode);

/** The setting in use: those modes stay automatic, also when a build falls back to one stack. */
export const effectiveFilamentSwaps = (
    settings: Parameters<typeof needsFilamentChanger>[0] & Pick<BuildSettings, 'filamentSwaps'>
): FilamentSwaps => (needsFilamentChanger(settings) ? 'automatic' : settings.filamentSwaps);

export interface SwapPauses {
    /** The filament the print starts with. */
    startHex: string;
    /** One stop per layer, bottom to top. */
    swaps: HeadSwapLayer[];
}

/**
 * The stops for a swap plan, or undefined when the plan has no swaps. A printer stops once per
 * layer, so of several swaps before one layer only the last filament is loaded.
 */
export function swapPausesFromPlan(plan: readonly SwapEntry[]): SwapPauses | undefined {
    const start = plan.find((entry) => entry.type === 'start');
    const byLayer = new Map<number, HeadSwapLayer>();
    for (const entry of plan) {
        if (entry.type !== 'swap') continue;
        byLayer.set(entry.layer, { layer: entry.layer, color: entry.swatch.hex });
    }
    if (!start || byLayer.size === 0) return undefined;
    return {
        startHex: start.swatch.hex,
        swaps: [...byLayer.values()].sort((a, b) => a.layer - b.layer),
    };
}

const loadNote = ({ color }: HeadSwapLayer) =>
    `Load ${normalizeHexColor(color, '#888888').toUpperCase()}`;

/** Metadata/custom_gcode_per_layer.xml for Bambu Studio and the Orca family. */
export function orcaPausesXml(
    swaps: readonly HeadSwapLayer[],
    layerHeight: number,
    firstLayerHeight: number
): string | null {
    return customGcodePerLayerXml(swaps, layerHeight, firstLayerHeight, {
        mode: 'SingleExtruder',
        note: loadNote,
    });
}

/**
 * PrusaSlicer's files in Metadata/. It opens a 3MF as a project, which is what brings the swaps
 * in, only when there is a print config; an empty one leaves the user's own settings alone.
 */
export const PRUSA_CONFIG = 'Slic3r_PE.config';
export const PRUSA_MODEL_CONFIG = 'Slic3r_PE_model.config';
export const PRUSA_SWAPS = 'Prusa_Slicer_custom_gcode_per_print_z.xml';

/**
 * Color changes (type 0) for PrusaSlicer, which runs the printer's own Color Change G-code
 * (M600) there and colors its preview with them.
 */
export function prusaColorChangesXml(
    swaps: readonly HeadSwapLayer[],
    layerHeight: number,
    firstLayerHeight: number
): string {
    const codes = swaps
        .map(({ layer, color }) => {
            const z = layerPrintZ(layer, layerHeight, firstLayerHeight);
            const hex = normalizeHexColor(color, '#888888').toUpperCase();
            return `<code print_z="${z}" type="0" extruder="1" color="${hex}" extra="" gcode="M600"/>`;
        })
        .join('\n');
    return `<?xml version="1.0" encoding="utf-8"?>
<custom_gcodes_per_print_z>
${codes}
<mode value="SingleExtruder"/>
</custom_gcodes_per_print_z>
`;
}

/** PrusaSlicer's per-object settings: the layer height stays with the model. */
export function prusaModelConfigXml(
    objectId: number,
    name: string,
    triangles: number,
    layerHeight: number
): string {
    const label = escapeXmlAttribute(name);
    return `<?xml version="1.0" encoding="UTF-8"?>
<config>
 <object id="${objectId}" instances_count="1">
  <metadata type="object" key="name" value="${label}"/>
  <metadata type="object" key="layer_height" value="${layerHeight}"/>
  <volume firstid="0" lastid="${Math.max(0, triangles - 1)}">
   <metadata type="volume" key="name" value="${label}"/>
   <metadata type="volume" key="volume_type" value="ModelPart"/>
  </volume>
 </object>
</config>
`;
}
