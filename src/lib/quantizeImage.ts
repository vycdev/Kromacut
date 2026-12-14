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
