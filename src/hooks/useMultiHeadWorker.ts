/**
 * Hook that runs the multi-head analysis in a Web Worker.
 *
 * The analysis runs when the user clicks "Build 3D Model" (call `run()`).
 * Cancels the in-flight worker if called again before the previous run finishes.
 */

import { useCallback } from 'react';
import type { Filament, MultiHeadDitherContext, RuntimeMessage } from '../types';
import type { AutoPaintResult } from '../lib/autoPaint';
import type { ColorFirstResult, MultiHeadColorMode } from '../lib/multiHeadAnalysisColorFirst';
import type { MultiHeadWorkerRequest, MultiHeadWorkerResponse } from '../workers/multiHead.worker';
import { useWorkerTask } from './useWorkerJob';

interface MultiHeadRunParams {
    filaments: Filament[];
    autoPaintResult: AutoPaintResult;
    imageSwatches: Array<{ hex: string; count?: number }>;
    layerHeight: number;
    firstLayerHeight: number;
    n: number;
    searchDepth: 'fast' | 'balanced' | 'thorough';
    colorMode: MultiHeadColorMode;
    heightDithering?: boolean;
    ditherContext?: MultiHeadDitherContext;
}

export interface UseMultiHeadWorkerResult {
    isComputing: boolean;
    error?: RuntimeMessage;
    cancel: () => void;
    run: (params: MultiHeadRunParams) => Promise<ColorFirstResult | null>;
}

const createMultiHeadWorker = () =>
    new Worker(new URL('../workers/multiHead.worker.ts', import.meta.url), { type: 'module' });

export function useMultiHeadWorker(): UseMultiHeadWorkerResult {
    const {
        isComputing,
        error,
        run: runWorker,
        cancel,
    } = useWorkerTask<MultiHeadWorkerRequest, MultiHeadWorkerResponse, ColorFirstResult>(
        createMultiHeadWorker,
        'Multi-head worker'
    );

    const run = useCallback(
        (params: MultiHeadRunParams): Promise<ColorFirstResult | null> =>
            runWorker((id) => ({
                id,
                ...params,
                // Pixel snapshots may conceal their large buffer from React;
                // explicitly expose it to structured cloning without transfer.
                ditherContext: params.ditherContext
                    ? {
                          ...params.ditherContext,
                          pixels: {
                              width: params.ditherContext.pixels.width,
                              height: params.ditherContext.pixels.height,
                              data: params.ditherContext.pixels.data,
                          },
                      }
                    : undefined,
            })),
        [runWorker]
    );

    return { isComputing, error, run, cancel };
}
