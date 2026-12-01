/**
 * One shape-edge job, as the worker runs it: Border adds a colored border along the edge between
 * the image's shape and transparency.
 */

import { addShapeBorder, type BorderPadding, type ShapeBorderOptions } from './shapeBorder.ts';

export type ShapeEdgesJobRequest = {
    id: number;
    kind: 'border';
    width: number;
    height: number;
    /** RGBA bytes, transferred. */
    pixels: ArrayBuffer;
    options: ShapeBorderOptions;
};

export type ShapeEdgesJobResponse =
    | { id: number; type: 'progress'; fraction: number }
    | {
          id: number;
          type: 'border';
          pixels: ArrayBuffer;
          width: number;
          height: number;
          padding: BorderPadding;
          changedPixels: number;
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
        const result = addShapeBorder(data, width, height, request.options, onProgress);
        const out = result.pixels.buffer as ArrayBuffer;
        post(
            {
                id,
                type: 'border',
                pixels: out,
                width: result.width,
                height: result.height,
                padding: result.padding,
                changedPixels: result.changedPixels,
            },
            [out]
        );
    } catch (error) {
        post({ id, type: 'error', error: error instanceof Error ? error.message : String(error) });
    }
}
