/**
 * One Image colors cleanup job, as the worker runs it: Clean edges, the Merge small colors
 * statistics for the helper's preview count, or Merge small colors itself. Large images can
 * use the WebAssembly kernel; if it fails to load or run, JavaScript redoes the job.
 */

import {
    cleanEdges,
    COLOR_CLEANUP_MAX_COLORS,
    countOpaqueColors,
    type EdgeCleanStats,
    type EdgeProgress,
} from './edgeClean.ts';
import {
    wasmCleanEdges,
    wasmMergeColorStats,
    wasmMergeSmallColors,
    type EdgeCleanWasm,
} from './edgeCleanWasm.ts';
import {
    mergeColorStats,
    mergeSmallColors,
    type MergeColorStats,
    type MergeSmallColorsOptions,
    type MergeSmallColorsPlan,
} from './mergeSmallColors.ts';

export type ColorCleanupBackend = 'js' | 'wasm';

interface JobBase {
    id: number;
    width: number;
    height: number;
    /** RGBA bytes, transferred. */
    pixels: ArrayBuffer;
    /** The kernel to try first; 'js' never loads WebAssembly. */
    backend?: ColorCleanupBackend;
}

export type ColorCleanupJobRequest =
    | (JobBase & { kind: 'cleanEdges' })
    | (JobBase & { kind: 'mergeStats'; detectLines: boolean })
    | (JobBase & { kind: 'mergeSmallColors'; options: MergeSmallColorsOptions });

/** Resolves the kernel module, or null when this build has none. */
export type EdgeCleanWasmLoader = () => Promise<EdgeCleanWasm | null>;

/** A plan without its per-color target table, which the UI does not need. */
export type MergeSmallColorsSummary = Omit<MergeSmallColorsPlan, 'target'>;

interface ResultBase {
    id: number;
    /** Why WebAssembly was requested but JavaScript ran. */
    fallbackReason?: string;
}

export type ColorCleanupJobResponse =
    | { id: number; type: 'progress'; fraction: number }
    | (ResultBase & { type: 'cleanEdges'; pixels: ArrayBuffer; stats: EdgeCleanStats })
    | (ResultBase & { type: 'mergeStats'; stats: MergeColorStats })
    | (ResultBase & {
          type: 'mergeSmallColors';
          pixels: ArrayBuffer;
          summary: MergeSmallColorsSummary;
      })
    | {
          id: number;
          type: 'error';
          error: string;
          /** The image has more fully opaque colors than COLOR_CLEANUP_MAX_COLORS. */
          tooManyColors?: boolean;
      };

const PROGRESS_STEP = 0.02;

/**
 * Smaller images stay in JavaScript: each job runs in a new worker, and loading the WebAssembly
 * module there takes longer than it saves.
 */
export const COLOR_CLEANUP_WASM_MIN_PIXELS = 1 << 18;

type JobResult =
    | { kind: 'cleanEdges'; stats: EdgeCleanStats }
    | { kind: 'mergeStats'; stats: MergeColorStats }
    | { kind: 'mergeSmallColors'; plan: MergeSmallColorsPlan };

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Runs the job in WebAssembly; null when the image has too many colors. */
function runInWasm(
    wasm: EdgeCleanWasm,
    request: ColorCleanupJobRequest,
    data: Uint8ClampedArray,
    onProgress: EdgeProgress
): JobResult | null {
    const { width, height, kind } = request;
    if (kind === 'cleanEdges') {
        const stats = wasmCleanEdges(wasm, data, width, height, onProgress);
        return stats && { kind, stats };
    }
    if (kind === 'mergeStats') {
        const stats = wasmMergeColorStats(
            wasm,
            data,
            width,
            height,
            request.detectLines,
            onProgress
        );
        return stats && { kind, stats };
    }
    const plan = wasmMergeSmallColors(wasm, data, width, height, request.options, onProgress);
    return plan && { kind, plan };
}

/** Runs the job in JavaScript; null when the image has too many colors. */
function runInJs(
    request: ColorCleanupJobRequest,
    data: Uint8ClampedArray,
    onProgress: EdgeProgress
): JobResult | null {
    const { width, height, kind } = request;
    // The UI checks the swatch count, but the swatch list is capped; check the pixels too.
    if (countOpaqueColors(data, COLOR_CLEANUP_MAX_COLORS) > COLOR_CLEANUP_MAX_COLORS) return null;
    if (kind === 'cleanEdges') {
        return { kind, stats: cleanEdges(data, width, height, {}, onProgress) };
    }
    if (kind === 'mergeStats') {
        return {
            kind,
            stats: mergeColorStats(data, width, height, request.detectLines, onProgress),
        };
    }
    return { kind, plan: mergeSmallColors(data, width, height, request.options, onProgress) };
}

export async function runColorCleanupJob(
    request: ColorCleanupJobRequest,
    post: (response: ColorCleanupJobResponse, transfer?: Transferable[]) => void,
    loadWasm: EdgeCleanWasmLoader
): Promise<void> {
    const { id, width, height, pixels } = request;
    let reported = 0;
    // A JavaScript retry starts over; only progress past what was reported counts.
    const onProgress = (fraction: number) => {
        if (fraction - reported < PROGRESS_STEP && (fraction < 1 || reported === 1)) return;
        reported = fraction;
        post({ id, type: 'progress', fraction });
    };
    try {
        const data = new Uint8ClampedArray(pixels);
        if (data.length !== width * height * 4) throw new Error('pixel buffer size mismatch');
        let result: JobResult | null | undefined;
        let fallbackReason: string | undefined;
        if (request.backend === 'wasm' && width * height >= COLOR_CLEANUP_WASM_MIN_PIXELS) {
            try {
                const wasm = await loadWasm();
                if (!wasm) throw new Error('this build has no WebAssembly kernels');
                result = runInWasm(wasm, request, data, onProgress);
            } catch (error) {
                // `data` is only written once the kernel is done, so it is still the input.
                fallbackReason = message(error);
            }
        }
        if (result === undefined) result = runInJs(request, data, onProgress);
        if (!result) {
            post({
                id,
                type: 'error',
                error: `more than ${COLOR_CLEANUP_MAX_COLORS} colors`,
                tooManyColors: true,
            });
            return;
        }
        if (result.kind === 'cleanEdges') {
            post({ id, type: 'cleanEdges', pixels, stats: result.stats, fallbackReason }, [pixels]);
        } else if (result.kind === 'mergeStats') {
            post({ id, type: 'mergeStats', stats: result.stats, fallbackReason });
        } else {
            const { plan } = result;
            const summary: MergeSmallColorsSummary = {
                under: plan.under,
                merged: plan.merged,
                colorsAfter: plan.colorsAfter,
                keptDistinct: plan.keptDistinct,
                keptLines: plan.keptLines,
                keptGrown: plan.keptGrown,
            };
            post({ id, type: 'mergeSmallColors', pixels, summary, fallbackReason }, [pixels]);
        }
    } catch (error) {
        post({ id, type: 'error', error: message(error) });
    }
}
