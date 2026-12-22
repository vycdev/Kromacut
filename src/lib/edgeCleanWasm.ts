/**
 * Clean edges and Merge small colors with the Rust kernel compiled to WebAssembly
 * (wasm/kromacut-wasm/src/edge_clean.rs). `edgeClean.ts` and `mergeSmallColors.ts` stay the
 * reference and the fallback; the output must match them byte for byte.
 *
 * The kernel only computes: JavaScript writes the pixels once it is done, so a run that fails
 * leaves its input for a retry in JavaScript.
 */

import {
    foldNearDuplicates,
    paletteLab,
    type EdgeCleanStats,
    type EdgeProgress,
} from './edgeClean.ts';
import {
    describeColors,
    planMergeSmallColors,
    type MergeColorStats,
    type MergeSmallColorsOptions,
    type MergeSmallColorsPlan,
} from './mergeSmallColors.ts';

/** The parts of the wasm-bindgen `EdgeClean` class this module uses. */
export interface WasmEdgeClean {
    readonly progress: number;
    readonly regionColors: number;
    readonly lineColors: number;
    readonly changedPixels: number;
    readonly colorsAfter: number;
    chunkPtr(): number;
    /** False once the image has more than `COLOR_CLEANUP_MAX_COLORS` fully opaque colors. */
    add(pixels: number): boolean;
    palette(): Uint32Array;
    counts(): Uint32Array;
    analyze(
        lab: Float64Array,
        deltaE: Float64Array,
        foldedInto: Uint16Array,
        resolve: boolean
    ): void;
    step(maxRows: number): boolean;
    indicesPtr(): number;
    lineCounts(): Uint32Array;
    free(): void;
}

/** An initialized kernel module: its memory and the `EdgeClean` class. */
export interface EdgeCleanWasm {
    memory: WebAssembly.Memory;
    /** Absent from a package built before this kernel. */
    EdgeClean?: new (width: number, height: number, maxPixels: number) => WasmEdgeClean;
}

/** Pixels copied into WebAssembly memory at once, and processed between progress reports. */
const CHUNK_PIXELS = 1 << 18;
/** No color in the kernel's indices; must equal `NONE` there. */
const NO_COLOR = 0xffff;

interface Analysis {
    run: WasmEdgeClean;
    palette: Uint32Array;
    counts: Uint32Array;
    foldedInto: Int32Array;
}

/**
 * Indexes the pixels, runs the edge analysis unless `analyze` is 'none', and hands the finished
 * run to `finish`. Null when the image has more than `COLOR_CLEANUP_MAX_COLORS` opaque colors.
 */
function withAnalysis<T>(
    wasm: EdgeCleanWasm,
    data: Uint8ClampedArray,
    width: number,
    height: number,
    analyze: 'none' | 'lines' | 'resolve',
    onProgress: EdgeProgress | undefined,
    finish: (analysis: Analysis) => T
): T | null {
    if (!wasm.EdgeClean) throw new Error('this build has no edge cleaning kernel');
    const total = width * height;
    if (data.length !== total * 4) throw new RangeError(`Expected ${width}x${height} RGBA pixels`);
    const run = new wasm.EdgeClean(width, height, Math.min(total, CHUNK_PIXELS));
    try {
        for (let at = 0; at < total; at += CHUNK_PIXELS) {
            const pixels = Math.min(CHUNK_PIXELS, total - at);
            new Uint8ClampedArray(wasm.memory.buffer, run.chunkPtr(), pixels * 4).set(
                data.subarray(at * 4, (at + pixels) * 4)
            );
            if (!run.add(pixels)) return null;
        }
        const palette = run.palette();
        const counts = run.counts();
        const P = palette.length;
        let foldedInto = Int32Array.from({ length: P }, (_, c) => c);
        if (P > 0 && analyze !== 'none') {
            const lab = paletteLab(palette);
            const deltaE = new Float64Array(P * P);
            for (let a = 0; a < P; a++) {
                for (let b = a + 1; b < P; b++) {
                    deltaE[a * P + b] = deltaE[b * P + a] = Math.hypot(
                        lab[a * 3] - lab[b * 3],
                        lab[a * 3 + 1] - lab[b * 3 + 1],
                        lab[a * 3 + 2] - lab[b * 3 + 2]
                    );
                }
            }
            foldedInto = foldNearDuplicates(counts, (a, b) => deltaE[a * P + b]);
            run.analyze(lab, deltaE, Uint16Array.from(foldedInto), analyze === 'resolve');
            const rows = Math.max(1, Math.floor(CHUNK_PIXELS / width));
            while (!run.step(rows)) onProgress?.(run.progress);
        }
        const result = finish({ run, palette, counts, foldedInto });
        onProgress?.(1);
        return result;
    } finally {
        try {
            run.free();
        } catch {
            // The instance is unusable either way.
        }
    }
}

const indicesOf = (wasm: EdgeCleanWasm, run: WasmEdgeClean, data: Uint8ClampedArray) =>
    new Uint16Array(wasm.memory.buffer, run.indicesPtr(), data.length >> 2);

/** Gives each pixel with a color in `indices` the palette color `target` maps it to. */
function writeColors(
    data: Uint8ClampedArray,
    indices: Uint16Array,
    palette: ArrayLike<number>,
    target: (c: number) => number
) {
    const colors = Uint32Array.from(palette, (_, c) => palette[target(c)]);
    for (let p = 0, i = 0; p < indices.length; p++, i += 4) {
        const c = indices[p];
        if (c === NO_COLOR) continue;
        const rgb = colors[c];
        data[i] = rgb >> 16;
        data[i + 1] = (rgb >> 8) & 255;
        data[i + 2] = rgb & 255;
    }
}

/** `cleanEdges` with its default options. Null when the image has too many colors. */
export function wasmCleanEdges(
    wasm: EdgeCleanWasm,
    data: Uint8ClampedArray,
    width: number,
    height: number,
    onProgress?: EdgeProgress
): EdgeCleanStats | null {
    return withAnalysis(wasm, data, width, height, 'resolve', onProgress, ({ run, palette }) => {
        const stats = {
            colorsBefore: palette.length,
            colorsAfter: run.colorsAfter,
            regionColors: run.regionColors,
            lineColors: run.lineColors,
            changedPixels: run.changedPixels,
        };
        if (stats.changedPixels > 0)
            writeColors(data, indicesOf(wasm, run, data), palette, (c) => c);
        return stats;
    });
}

/** `mergeColorStats`. Null when the image has too many colors. */
export function wasmMergeColorStats(
    wasm: EdgeCleanWasm,
    data: Uint8ClampedArray,
    width: number,
    height: number,
    detectLines: boolean,
    onProgress?: EdgeProgress
): MergeColorStats | null {
    return withAnalysis(
        wasm,
        data,
        width,
        height,
        detectLines ? 'lines' : 'none',
        onProgress,
        ({ run, palette, counts, foldedInto }) =>
            describeColors(
                palette,
                counts,
                detectLines ? { lineN: run.lineCounts(), foldedInto } : null
            )
    );
}

/** `mergeSmallColors`. Null when the image has too many colors. */
export function wasmMergeSmallColors(
    wasm: EdgeCleanWasm,
    data: Uint8ClampedArray,
    width: number,
    height: number,
    options: MergeSmallColorsOptions,
    onProgress?: EdgeProgress
): MergeSmallColorsPlan | null {
    return withAnalysis(
        wasm,
        data,
        width,
        height,
        options.keepThinLines ? 'lines' : 'none',
        onProgress,
        ({ run, palette, counts, foldedInto }) => {
            const analysis = options.keepThinLines ? { lineN: run.lineCounts(), foldedInto } : null;
            const plan = planMergeSmallColors(describeColors(palette, counts, analysis), options);
            if (plan.merged > 0)
                writeColors(data, indicesOf(wasm, run, data), palette, (c) => plan.target[c]);
            return plan;
        }
    );
}
