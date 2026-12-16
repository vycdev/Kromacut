/**
 * The pure parts of a Reduce colors Apply (`useQuantize`): which quantize step to run, and the
 * swatches reported from its result.
 */
import { ALL_BUILTIN_PALETTES } from '../data/palettes.ts';
import type { CustomPalette } from '../types/index.ts';
import { autoAlgorithmWeight } from './algorithmWeight.ts';
import { rgbToHsl } from './color.ts';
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

export interface QuantizedSwatch {
    hex: string;
    a: number;
    count: number;
    isTransparent: boolean;
}

const SWATCH_CAP = 2 ** 14;

/**
 * Swatches for a quantized image from its opaque color counts (`key` = 0xRRGGBB): the most used
 * colors (at most 16,384), ordered by hue, then saturation and lightness descending, and one
 * transparent swatch for the remaining pixels.
 */
export function quantizedSwatches(
    colors: readonly { key: number; count: number }[],
    totalPixels: number
): QuantizedSwatch[] {
    let transparentCount = totalPixels;
    for (const { count } of colors) transparentCount -= count;
    // Most used first; the sort is stable, so equal counts keep first-appearance order.
    const topLocal = [...colors]
        .sort((a, b) => b.count - a.count)
        .slice(0, Math.min(colors.length, SWATCH_CAP))
        .map(({ key, count }) => {
            const r = (key >> 16) & 0xff;
            const g = (key >> 8) & 0xff;
            const b = key & 0xff;
            const hex = '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
            return { hex, hsl: rgbToHsl(r, g, b), count };
        });
    topLocal.sort((a, b) => {
        if (a.hsl.h !== b.hsl.h) return a.hsl.h - b.hsl.h;
        if (a.hsl.s !== b.hsl.s) return b.hsl.s - a.hsl.s;
        return b.hsl.l - a.hsl.l;
    });
    const structured: QuantizedSwatch[] = topLocal.map((t) => ({
        hex: t.hex,
        a: 255,
        count: t.count,
        isTransparent: false,
    }));
    if (transparentCount > 0) {
        structured.push({
            hex: '#000000',
            a: 0,
            count: transparentCount,
            isTransparent: true,
        });
    }
    return structured;
}
