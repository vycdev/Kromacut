/**
 * The pixel work of a quantize Apply: the algorithm, then mapping to the checked palettes or
 * reducing to Auto's count, then making partly transparent pixels opaque. The Apply and a
 * project's history replay both run it, so a replayed step gets the same pixels.
 */
import {
    enforcePaletteSizeAsync,
    kmeansImageData,
    mapImageToPalette,
    medianCutImageData,
    octreeImageData,
    posterizeImageData,
    wuImageData,
} from './algorithms.ts';
import { rgbToHsl } from './color.ts';
import { formatHexRgb } from './colorSpace.ts';
import type { WasmColorPasses } from './colorPassesWasm.ts';
import type { HistoryOp, QuantizeTarget } from './historySteps.ts';
import type { PaletteGap } from './paletteMapping.ts';

export type QuantizeOp = Extract<HistoryOp, { type: 'quantize' }>;
export type QuantizeAlgorithm = QuantizeOp['algorithm'];

const ALGORITHMS: Record<QuantizeAlgorithm, typeof medianCutImageData | null> = {
    'median-cut': medianCutImageData,
    kmeans: kmeansImageData,
    octree: octreeImageData,
    wu: wuImageData,
    none: null,
    posterize: posterizeImageData,
};

/** The algorithm an Apply runs: unknown names posterize, as they always have. */
export function quantizeAlgorithmFor(name: string): QuantizeAlgorithm {
    return Object.hasOwn(ALGORITHMS, name) ? (name as QuantizeAlgorithm) : 'posterize';
}

export interface QuantizeRunOptions {
    wasm?: WasmColorPasses;
    onAlgorithmProgress?: (fraction: number) => void;
    onAlgorithmDone?: () => Promise<void> | void;
    onPostProgress?: (fraction: number) => void;
    onPostDone?: () => Promise<void> | void;
    onPaletteGap?: (gap: PaletteGap) => void;
    /** Checked between passes; false stops the run. */
    isCurrent?: () => boolean;
}

/** Quantizes `data` in place. Resolves false when `isCurrent` stopped it. */
export async function quantizeImageData(
    data: ImageData,
    settings: { algorithm: QuantizeAlgorithm; weight: number; target: QuantizeTarget },
    options: QuantizeRunOptions = {}
): Promise<boolean> {
    const current = options.isCurrent ?? (() => true);
    const run = ALGORITHMS[settings.algorithm];
    if (run) {
        await run(data, settings.weight, {
            onProgress: options.onAlgorithmProgress,
            wasm: options.wasm,
        });
    }
    await options.onAlgorithmDone?.();
    if (!current()) return false;
    const { target } = settings;
    if (target.kind === 'auto') {
        await enforcePaletteSizeAsync(data, target.finalColors, options.onPostProgress, {
            wasm: options.wasm,
        });
    } else {
        await mapImageToPalette(data, target.colors, {
            onProgress: options.onPostProgress,
            wasm: options.wasm,
            keepDetail: target.keepDetail,
            onPaletteGap: options.onPaletteGap,
        });
    }
    await options.onPostDone?.();
    if (!current()) return false;
    // Partly transparent pixels become opaque after the colors are chosen, so they still
    // count as their own colors while choosing.
    const d = data.data;
    for (let i = 0; i < d.length; i += 4) {
        const a = d[i + 3];
        if (a > 0 && a < 255) d[i + 3] = 255;
    }
    return true;
}

/** One swatch of a quantized image, as the swatch list takes it. */
export interface QuantizedSwatch {
    hex: string;
    a: number;
    count: number;
    isTransparent: boolean;
}

/** The swatch list holds at most this many colors. */
const SWATCH_CAP = 2 ** 14;

/**
 * The swatches of a quantized image from its color counts (`countImageColors`): the most used
 * colors (at most `SWATCH_CAP`) sorted by hue, then saturation and lightness, and one transparent
 * swatch for the pixels no color counted.
 */
export function quantizedSwatches(
    colors: { key: number; count: number }[],
    pixelCount: number
): QuantizedSwatch[] {
    let transparentCount = pixelCount;
    for (const { count } of colors) transparentCount -= count;
    // Most used first; the sort is stable, so equal counts keep first-appearance order.
    const topLocal = [...colors]
        .sort((a, b) => b.count - a.count)
        .slice(0, Math.min(colors.length, SWATCH_CAP))
        .map(({ key, count }) => {
            const r = (key >> 16) & 0xff;
            const g = (key >> 8) & 0xff;
            const b = key & 0xff;
            const hex = formatHexRgb(r, g, b);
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
