/**
 * One shape-edge job, as the worker runs it: Round edges rounds the corners of the edge between
 * the image's shape and transparency.
 */

import { roundEdges, type RoundEdgesOptions } from './roundEdges.ts';

export type ShapeEdgesJobRequest = {
    id: number;
    kind: 'roundEdges';
    width: number;
    height: number;
    /** RGBA bytes, transferred. */
    pixels: ArrayBuffer;
    options: RoundEdgesOptions;
};

export type ShapeEdgesJobResponse =
    | { id: number; type: 'progress'; fraction: number }
    | {
          id: number;
          type: 'roundEdges';
          pixels: ArrayBuffer;
          width: number;
          height: number;
          removed: number;
          added: number;
      }
    | { id: number; type: 'error'; error: string };

const PROGRESS_STEP = 0.02;

export function runShapeEdgesJob(
    request: ShapeEdgesJobRequest,
    post: (response: ShapeEdgesJobResponse, transfer?: Transferable[]) => void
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
        const stats = roundEdges(data, width, height, request.options, onProgress);
        post(
            {
                id,
                type: 'roundEdges',
                pixels,
                width,
                height,
                removed: stats.removed,
                added: stats.added,
            },
            [pixels]
        );
    } catch (error) {
        post({ id, type: 'error', error: error instanceof Error ? error.message : String(error) });
    }
}
