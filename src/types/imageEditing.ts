/** Brightness bands: a pixel exactly at a boundary enters the next, brighter band. */
export interface ThresholdBands {
    boundaries: number[];
    colors: string[];
}

/**
 * The image a threshold session maps. A canvas when no adjustments are pending, so opening the
 * editor skips a full-resolution PNG encode and decode; otherwise the adjusted PNG.
 */
export type ThresholdCapture =
    | { image: HTMLCanvasElement | Blob }
    /** Another edit holds the image, or the workspace is locked. */
    | { error: 'busy' }
    /** No current image pixels to read. */
    | { error: 'empty' };

export interface ImageEditSnapshot {
    bitmap: ImageBitmap;
    adjustments: Record<string, number>;
    replacements?: Record<string, string>;
    thresholds?: ThresholdBands;
}

export type ImageEditRequest =
    | { kind: 'render'; id: number; snapshot: ImageEditSnapshot; output: 'preview' | 'png' }
    | { kind: 'cancel'; id: number };

export type ImageEditResponse =
    | { id: number; kind: 'result'; image: ImageBitmap | Blob }
    | { id: number; kind: 'unsupported' }
    | { id: number; kind: 'error'; message: string };
