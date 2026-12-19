import { useCallback, useState } from 'react';
import type { NextBestColorResult } from '../lib/nextBestColor';
import type { Filament, RuntimeMessage } from '../types';
import type { AppearanceEffectiveOpticsModelV1 } from '../types/appearance';
import type {
    NextBestColorWorkerRequest,
    NextBestColorWorkerResponse,
} from '../workers/nextBestColor.worker';
import { messageCode } from '../lib/messageCode.ts';
import { useWorkerTask } from './useWorkerJob';

export interface UseNextBestColorWorkerResult {
    result: NextBestColorResult | null;
    isComputing: boolean;
    error?: RuntimeMessage;
    requestSuggestion: (
        filaments: Filament[],
        imageSwatches: Array<{ hex: string; count?: number }>,
        effectiveOptics?: AppearanceEffectiveOpticsModelV1
    ) => void;
    reset: () => void;
}

const createNextBestColorWorker = () =>
    new Worker(new URL('../workers/nextBestColor.worker.ts', import.meta.url), { type: 'module' });
const NEXT_BEST_COLOR_WORKER = {
    label: 'Next-best-color worker',
    failedCode: messageCode('messages:workers.nextColorFailed'),
    unreadableCode: messageCode('messages:workers.nextColorUnreadable'),
};

export function useNextBestColorWorker(): UseNextBestColorWorkerResult {
    const [result, setResult] = useState<NextBestColorResult | null>(null);
    const { isComputing, error, run, cancel, clearError } = useWorkerTask<
        NextBestColorWorkerRequest,
        NextBestColorWorkerResponse,
        NextBestColorResult
    >(createNextBestColorWorker, NEXT_BEST_COLOR_WORKER);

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
