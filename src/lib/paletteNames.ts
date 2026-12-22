import type { TFunction } from 'i18next';
import { findBuiltInPalette } from '../data/palettes.ts';

/**
 * The name a palette is shown with. Built-in palettes have translated names, keyed by their id;
 * other palettes keep the name they were saved with. Names are for display only: projects,
 * settings and the command line use the id.
 */
export function paletteDisplayName(
    palette: { id: string; label: string },
    t: TFunction<'workspace'>
): string {
    return findBuiltInPalette(palette.id)
        ? t(`controlsPanel.paletteNames.${palette.id}`)
        : palette.label;
}
