/**
 * One Image colors cleanup job, as the worker runs it: Clean edges, the Merge small colors
 * statistics for the helper's preview count, or Merge small colors itself.
 */

import {
    cleanEdges,
    COLOR_CLEANUP_MAX_COLORS,
    countOpaqueColors,
    type EdgeCleanStats,
} from './edgeClean.ts';
import {
    mergeColorStats,
    mergeSmallColors,
    type MergeColorStats,
    type MergeSmallColorsOptions,
    type MergeSmallColorsPlan,
} from './mergeSmallColors.ts';

interface JobBase {
    id: number;
    width: number;
    height: number;
    /** RGBA bytes, transferred. */
    pixels: ArrayBuffer;
}

export type ColorCleanupJobRequest =
    | (JobBase & { kind: 'cleanEdges' })
    | (JobBase & { kind: 'mergeStats'; detectLines: boolean })
    | (JobBase & { kind: 'mergeSmallColors'; options: MergeSmallColorsOptions });

/** A plan without its per-color target table, which the UI does not need. */
export type MergeSmallColorsSummary = Omit<MergeSmallColorsPlan, 'target'>;

export type ColorCleanupJobResponse =
    | { id: number; type: 'progress'; fraction: number }
    | { id: number; type: 'cleanEdges'; pixels: ArrayBuffer; stats: EdgeCleanStats }
    | { id: number; type: 'mergeStats'; stats: MergeColorStats }
    | {
          id: number;
          type: 'mergeSmallColors';
          pixels: ArrayBuffer;
          summary: MergeSmallColorsSummary;
      }
    | {
          id: number;
          type: 'error';
          error: string;
          /** The image has more fully opaque colors than COLOR_CLEANUP_MAX_COLORS. */
          tooManyColors?: boolean;
      };

const PROGRESS_STEP = 0.02;

export function runColorCleanupJob(
    request: ColorCleanupJobRequest,
    post: (response: ColorCleanupJobResponse, transfer?: Transferable[]) => void
): void {
    const { id, width, height, pixels } = request;
    let reported = 0;
    const onProgress = (fraction: number) => {
        if (fraction - reported < PROGRESS_STEP && fraction < 1) return;
        reported = fraction;
        post({ id, type: 'progress', fraction });
    };
    try {
        const data = new Uint8ClampedArray(pixels);
        if (data.length !== width * height * 4) throw new Error('pixel buffer size mismatch');
        // The UI checks the swatch count, but the swatch list is capped; check the pixels too.
        if (countOpaqueColors(data, COLOR_CLEANUP_MAX_COLORS) > COLOR_CLEANUP_MAX_COLORS) {
            post({
                id,
                type: 'error',
                error: `more than ${COLOR_CLEANUP_MAX_COLORS} colors`,
                tooManyColors: true,
            });
            return;
        }
        if (request.kind === 'cleanEdges') {
            const stats = cleanEdges(data, width, height, {}, onProgress);
            post({ id, type: 'cleanEdges', pixels, stats }, [pixels]);
        } else if (request.kind === 'mergeStats') {
            const stats = mergeColorStats(data, width, height, request.detectLines, onProgress);
            post({ id, type: 'mergeStats', stats });
        } else {
            const plan = mergeSmallColors(data, width, height, request.options, onProgress);
            const summary: MergeSmallColorsSummary = {
                under: plan.under,
                merged: plan.merged,
                colorsAfter: plan.colorsAfter,
                keptDistinct: plan.keptDistinct,
                keptLines: plan.keptLines,
                keptGrown: plan.keptGrown,
            };
            post({ id, type: 'mergeSmallColors', pixels, summary }, [pixels]);
        }
    } catch (error) {
        post({ id, type: 'error', error: error instanceof Error ? error.message : String(error) });
    }
}
