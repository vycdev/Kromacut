import { useCallback, useState } from 'react';
import type { NextBestColorResult } from '../lib/nextBestColor';
import type { Filament } from '../types';
import type { AppearanceEffectiveOpticsModelV1 } from '../types/appearance';
import type {
    NextBestColorWorkerRequest,
    NextBestColorWorkerResponse,
} from '../workers/nextBestColor.worker';
import { useOneShotWorker } from './useOneShotWorker';

export interface UseNextBestColorWorkerResult {
    result: NextBestColorResult | null;
    isComputing: boolean;
    error?: string;
    requestSuggestion: (
        filaments: Filament[],
        imageSwatches: Array<{ hex: string; count?: number }>,
        effectiveOptics?: AppearanceEffectiveOpticsModelV1
    ) => void;
    reset: () => void;
}

const createNextBestColorWorker = () =>
    new Worker(new URL('../workers/nextBestColor.worker.ts', import.meta.url), { type: 'module' });

export function useNextBestColorWorker(): UseNextBestColorWorkerResult {
    const [result, setResult] = useState<NextBestColorResult | null>(null);
    const { isComputing, error, run, cancel, clearError } = useOneShotWorker<
        NextBestColorWorkerRequest,
        NextBestColorWorkerResponse,
        NextBestColorResult
    >(createNextBestColorWorker, 'Next-best-color worker');

    const reset = useCallback(() => {
        cancel();
        clearError();
        setResult(null);
    }, [cancel, clearError]);

    const requestSuggestion = useCallback(
        (
            filaments: Filament[],
            imageSwatches: Array<{ hex: string; count?: number }>,
            effectiveOptics?: AppearanceEffectiveOpticsModelV1
        ) => {
            if (filaments.length === 0 || imageSwatches.length === 0) {
                reset();
                return;
            }
            setResult(null);
            void run((id) => ({ id, filaments, imageSwatches, effectiveOptics })).then((next) => {
                if (next) setResult(next);
            });
        },
        [reset, run]
    );

    return { result, isComputing, error, requestSuggestion, reset };
}
