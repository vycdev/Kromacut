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
    /** `adjustments`: the live adjustments the image was captured with. */
    | { image: HTMLCanvasElement | Blob; adjustments: Record<string, number> }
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

/**
 * The visible part of the working image, cropped to every pixel with any alpha and sampled
 * to a bounded size for the nozzle preview. `cropWidth`/`cropHeight` keep the exact source
 * size of that crop; `width`/`height` are the sampled preview size.
 */
export interface NozzleSourceImage {
    width: number;
    height: number;
    data: Uint8ClampedArray;
    cropWidth: number;
    cropHeight: number;
}

export interface NozzlePreviewResult {
    width: number;
    height: number;
    /** Estimated printed appearance: source RGB regions rebuilt from line-wide cores. */
    appearance: Uint8ClampedArray;
    /** Per-pixel narrow-region category: 0 wide enough, 1 next to a wider color, 2 isolated. */
    narrow: Uint8Array;
    lineWidthMm: number;
    printWidthMm: number;
    /** Physical size of one preview pixel. */
    pixelSizeMm: number;
    visiblePixelCount: number;
    changedPixelCount: number;
    narrowNearWiderCount: number;
    narrowIsolatedCount: number;
    /** Zero when no area is wide enough for the line, so no estimate can be shown. */
    coreCount: number;
}

export type ImageEditRequest =
    | { kind: 'render'; id: number; snapshot: ImageEditSnapshot; output: 'preview' | 'png' }
    | { kind: 'nozzle-source'; id: number; snapshot: ImageEditSnapshot; maxSide: number }
    | {
          kind: 'nozzle-preview';
          id: number;
          source: NozzleSourceImage;
          printWidthMm: number;
          lineWidthMm: number;
      }
    | { kind: 'cancel'; id: number };

export type ImageEditResponse =
    | { id: number; kind: 'result'; image: ImageBitmap | Blob }
    | { id: number; kind: 'nozzle-source'; source: NozzleSourceImage }
    | { id: number; kind: 'nozzle-preview'; preview: NozzlePreviewResult }
    | { id: number; kind: 'unsupported' }
    | { id: number; kind: 'error'; message: string };
