/**
 * The pure parts of a Reduce colors Apply (`useQuantize`): which quantize step to run, and the
 * swatches reported from its result.
 */
import { ALL_BUILTIN_PALETTES } from '../data/palettes.ts';
import type { CustomPalette } from '../types/index.ts';
import { autoAlgorithmWeight } from './algorithmWeight.ts';
import { enabledColors } from './paletteManager.ts';
import { selectedPaletteColors } from './paletteSelection.ts';
import { quantizeAlgorithmFor, type QuantizeOp } from './quantizeImage.ts';

/** Where the quantized colors end up: a palette, or Auto's count. */
export type QuantizeTarget =
    | { kind: 'fixed-palette'; colors: string[] }
    | { kind: 'auto'; finalColors: number };

export interface QuantizeApplySettings {
    algorithm: string;
    finalColors: number;
    /** The checked palettes; [] is Auto. */
    selectedPaletteIds: string[];
    customPalettes: CustomPalette[];
    /** "Keep detail" for fixed palettes; Auto ignores it. */
    keepDetail: boolean;
}

/**
 * Resolve the target first: it decides the intermediate palette size (Algorithm Weight), which
 * is chosen automatically rather than set by the user. The checked palettes map to their
 * enabled colors combined; when none can be found or none has enabled colors, the Apply falls
 * back to Auto's count.
 */
export function resolveQuantizeApply(settings: QuantizeApplySettings): {
    target: QuantizeTarget;
    op: QuantizeOp;
} {
    const namedPaletteColors = selectedPaletteColors(settings.selectedPaletteIds, [
        ...ALL_BUILTIN_PALETTES,
        ...settings.customPalettes.map((p) => ({ id: p.id, colors: enabledColors(p) })),
    ]);
    const target: QuantizeTarget =
        namedPaletteColors.length > 0
            ? { kind: 'fixed-palette', colors: namedPaletteColors }
            : { kind: 'auto', finalColors: settings.finalColors };
    const weight = autoAlgorithmWeight(
        settings.algorithm,
        target.kind === 'fixed-palette'
            ? { kind: 'fixed-palette' }
            : { kind: 'auto', finalColors: target.finalColors }
    );
    const op: QuantizeOp = {
        type: 'quantize',
        algorithm: quantizeAlgorithmFor(settings.algorithm),
        weight,
        target:
            target.kind === 'auto'
                ? { kind: 'auto', finalColors: target.finalColors }
                : { kind: 'palette', colors: target.colors, keepDetail: settings.keepDetail },
    };
    return { target, op };
}

/** Defined next to the quantize passes, which the worker and the main thread share. */
export { quantizedSwatches, type QuantizedSwatch } from './quantizeImage.ts';
