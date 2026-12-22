import { ADJUSTMENT_DEFAULTS, type Adjustments } from './applyAdjustments.ts';

/** Slider values set in one click; every slider not listed goes back to its default. */
export const ADJUSTMENT_LOOKS = [
    { id: 'vivid', values: { contrast: 15, saturation: 15, vibrance: 40 } },
    { id: 'soft', values: { exposure: 0.15, contrast: -25, saturation: -20 } },
    { id: 'highContrast', values: { contrast: 50 } },
    { id: 'blackAndWhite', values: { contrast: 15, saturation: -100 } },
] as const satisfies readonly { id: string; values: Adjustments }[];

/** Whether the sliders stand exactly where the look puts them. */
export function isLookActive(look: Adjustments, current: Adjustments): boolean {
    return Object.entries(ADJUSTMENT_DEFAULTS).every(
        ([key, value]) => (current[key] ?? value) === (look[key] ?? value)
    );
}
