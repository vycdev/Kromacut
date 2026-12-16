/**
 * The quantize worker's messages and the work it does for one request: the pixel passes of
 * `quantizeImageData`, then (when asked) the color count and swatches of the result. The worker
 * and the main-thread fallback run the same functions, so both give the same pixels.
 */
import { countImageColors } from './algorithms.ts';
import { colorPassesForApply, type ColorPassWasm } from './colorPassesWasm.ts';
import type { PaletteGap } from './paletteMapping.ts';
import {
    quantizedSwatches,
    quantizeImageData,
    type QuantizedSwatch,
    type QuantizeOp,
} from './quantizeImage.ts';

export type QuantizeSettings = Pick<QuantizeOp, 'algorithm' | 'weight' | 'target'>;
export type QuantizePhase = 'algorithm' | 'post' | 'swatches';

export interface QuantizeJobRequest {
    id: number;
    width: number;
    height: number;
    /** RGBA pixels, transferred. */
    pixels: ArrayBuffer;
    settings: QuantizeSettings;
    /** Try the WebAssembly kernels first ('wasm'), or run JavaScript only. */
    backend: 'wasm' | 'js';
    /** Also count the result's colors and build its swatches. */
    swatches: boolean;
}

export type QuantizeJobResponse =
    | { id: number; type: 'progress'; phase: QuantizePhase; fraction: number }
    /** The algorithm or the palette pass finished; the swatch phase started. */
    | { id: number; type: 'phase'; phase: 'algorithm-done' | 'post-done' | 'swatches' }
    /**
     * The passes run in JavaScript, for `reason`. `retired` when a kernel failed while running,
     * rather than not loading.
     */
    | { id: number; type: 'wasm-fallback'; reason: string; retired: boolean }
    | {
          id: number;
          type: 'result';
          pixels: ArrayBuffer;
          gap: PaletteGap | null;
          /** Null when not asked for, or when counting failed (`swatchError`). */
          swatches: QuantizedSwatch[] | null;
          swatchError?: string;
      }
    | { id: number; type: 'error'; error: string };

/** Progress is sent at most this often per phase; the end of a phase is always sent. */
const PROGRESS_INTERVAL_MS = 30;

export interface QuantizeJobHost {
    post: (response: QuantizeJobResponse, transfer?: Transferable[]) => void;
    loadWasm: () => Promise<ColorPassWasm | null>;
    retireWasm: (reason: string) => void;
}

/** Quantizes one request's pixels and posts its progress and result. */
export async function runQuantizeJob(
    request: QuantizeJobRequest,
    host: QuantizeJobHost
): Promise<void> {
    const { id, width, height, settings } = request;
    try {
        let retired = false;
        const wasm =
            request.backend === 'wasm'
                ? await colorPassesForApply(
                      host.loadWasm,
                      (reason) => {
                          retired = true;
                          host.retireWasm(reason);
                      },
                      (reason) => {
                          host.post({ id, type: 'wasm-fallback', reason, retired });
                          retired = false;
                      }
                  )
                : undefined;
        const data = new Uint8ClampedArray(request.pixels);
        const image = { data, width, height, colorSpace: 'srgb' } as ImageData;
        let lastProgress = -Infinity;
        const progress = (phase: QuantizePhase) => (fraction: number) => {
            const now = performance.now();
            if (fraction < 1 && now - lastProgress < PROGRESS_INTERVAL_MS) return;
            lastProgress = now;
            host.post({ id, type: 'progress', phase, fraction });
        };
        let gap: PaletteGap | null = null;
        await quantizeImageData(image, settings, {
            wasm,
            onAlgorithmProgress: progress('algorithm'),
            onAlgorithmDone: () => {
                host.post({ id, type: 'phase', phase: 'algorithm-done' });
                lastProgress = -Infinity;
            },
            onPostProgress: progress('post'),
            onPostDone: () => host.post({ id, type: 'phase', phase: 'post-done' }),
            onPaletteGap: (measured) => {
                gap = measured;
            },
        });
        let swatches: QuantizedSwatch[] | null = null;
        let swatchError: string | undefined;
        if (request.swatches) {
            host.post({ id, type: 'phase', phase: 'swatches' });
            lastProgress = -Infinity;
            try {
                const colors = await countImageColors(data, progress('swatches'), { wasm });
                swatches = quantizedSwatches(colors, data.length / 4);
            } catch (error) {
                swatchError = error instanceof Error ? error.message : String(error);
            }
        }
        host.post({ id, type: 'result', pixels: data.buffer, gap, swatches, swatchError }, [
            data.buffer,
        ]);
    } catch (error) {
        host.post({
            id,
            type: 'error',
            error: error instanceof Error ? error.message : String(error),
        });
    }
}
