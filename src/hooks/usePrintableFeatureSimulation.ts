import { useEffect, useMemo, useRef, useState } from 'react';

import {
    concealPrintableFeatureBuffers,
    type PrintableFeatureSimulation,
} from '../lib/printableFeatures.ts';
import {
    shouldRetainCompletedThreeDWork,
    shouldRunThreeDBackgroundWork,
} from '../lib/threeDWorkLifecycle.ts';
import type { RuntimeMessage, Swatch } from '../types';
import type { ImportantArea } from '../lib/importantArea.ts';
import { printableSwatchesFromSimulation } from '../lib/autoPaintInputs.ts';
import type {
    PrintableFeatureWorkerRequest,
    PrintableFeatureWorkerResponse,
} from '../workers/printableFeature.worker.ts';
import { runWorkerRequest, WorkerCrashError } from '../lib/workerClient.ts';
import { yieldToEventLoop } from '../lib/yield.ts';
import { messageCode } from '../lib/messageCode.ts';
import { errorFromWorker, errorMessage, MessageError } from '../lib/messageError.ts';

interface UsePrintableFeatureSimulationOptions {
    active?: boolean;
    enabled: boolean;
    imageSrc: string | null;
    imageCanvas: HTMLCanvasElement | null;
    sourceSwatches: Swatch[];
    pixelSizeMm: number;
    lineWidthMm: number;
    omitAtRiskPixels: boolean;
    /** The marked part of this image; each mark is its own history image, so `imageSrc` keys it. */
    importantArea?: ImportantArea | null;
    /** Also measure where colors touch, for Keep shading. */
    measureShading?: boolean;
}

interface UsePrintableFeatureSimulationResult {
    simulation?: PrintableFeatureSimulation;
    printableSwatches: Swatch[];
    isComputing: boolean;
    /** The simulation or the error is for the current inputs, not the ones before them. */
    isSettled: boolean;
    error?: RuntimeMessage;
}

const createPrintableFeatureWorker = () =>
    new Worker(new URL('../workers/printableFeature.worker.ts', import.meta.url), {
        type: 'module',
    });
const PRINTABLE_DETAIL_WORKER = {
    label: 'Printable-detail analysis',
    failedCode: messageCode('messages:workers.detailFailed'),
    unreadableCode: messageCode('messages:workers.detailUnreadable'),
};
let lastCompletedSimulation: { key: string; simulation: PrintableFeatureSimulation } | undefined;

function simulationKey(
    imageSrc: string,
    pixelSizeMm: number,
    lineWidthMm: number,
    omitAtRiskPixels: boolean
): string {
    return JSON.stringify([imageSrc, pixelSizeMm, lineWidthMm, omitAtRiskPixels]);
}

export function usePrintableFeatureSimulation(
    options: UsePrintableFeatureSimulationOptions
): UsePrintableFeatureSimulationResult {
    const {
        active = true,
        enabled,
        imageSrc,
        imageCanvas,
        sourceSwatches,
        pixelSizeMm,
        lineWidthMm,
        omitAtRiskPixels,
        importantArea = null,
        measureShading = false,
    } = options;
    const [simulation, setSimulation] = useState<PrintableFeatureSimulation | undefined>();
    const [isComputing, setIsComputing] = useState(false);
    const [error, setError] = useState<RuntimeMessage | undefined>();
    const completedKeyRef = useRef<string | null>(null);
    const [settledKey, setSettledKey] = useState<string | null>(null);

    useEffect(() => {
        const ready = enabled && Boolean(imageSrc) && Boolean(imageCanvas);
        if (!shouldRunThreeDBackgroundWork(active, ready)) {
            // The cleanup from the previous effect terminates any in-flight worker.
            // Keep a completed result only while it still describes the hidden inputs.
            const hiddenKey = imageSrc
                ? simulationKey(imageSrc, pixelSizeMm, lineWidthMm, omitAtRiskPixels)
                : null;
            if (!shouldRetainCompletedThreeDWork(active, completedKeyRef.current, hiddenKey)) {
                setSimulation(undefined);
                setError(undefined);
                completedKeyRef.current = null;
            }
            setIsComputing(false);
            return;
        }

        // `ready` guarantees this, while preserving the narrowed string type below.
        if (!imageSrc || !imageCanvas) return;

        const cacheKey = simulationKey(imageSrc, pixelSizeMm, lineWidthMm, omitAtRiskPixels);
        if (
            lastCompletedSimulation?.key === cacheKey &&
            (!measureShading || lastCompletedSimulation.simulation.shadingBorders)
        ) {
            completedKeyRef.current = cacheKey;
            setSimulation(lastCompletedSimulation.simulation);
            setSettledKey(cacheKey);
            setIsComputing(false);
            setError(undefined);
            return;
        }

        const controller = new AbortController();
        const { signal } = controller;

        setSimulation(undefined);
        setSettledKey(null);
        setIsComputing(true);
        setError(undefined);

        const analyze = async (): Promise<PrintableFeatureSimulation> => {
            signal.throwIfAborted();
            // Read the same immutable pixels as the 2D swatches and 3D build.
            // Transferring getImageData's copy never changes the shared canvas.
            const canvas = imageCanvas;
            const context = canvas.getContext('2d', { willReadFrequently: true });
            if (!context) throw new MessageError('messages:workers.detailCanvasFailed');

            // A worker that crashes (or answers unreadably) gets one retry in a fresh worker.
            for (let attempt = 1; ; attempt += 1) {
                const imageData = context.getImageData(0, 0, canvas.width, canvas.height);
                try {
                    return await runWorkerRequest<
                        PrintableFeatureWorkerRequest,
                        PrintableFeatureWorkerResponse,
                        PrintableFeatureSimulation
                    >(
                        createPrintableFeatureWorker,
                        PRINTABLE_DETAIL_WORKER,
                        (id) => ({
                            id,
                            width: canvas.width,
                            height: canvas.height,
                            data: imageData.data,
                            pixelSizeMm,
                            lineWidthMm,
                            omitAtRiskPixels,
                            importantArea,
                            measureShading,
                        }),
                        {
                            signal,
                            transfer: [imageData.data.buffer as ArrayBuffer],
                            handle: (response) => {
                                if (response.error) {
                                    throw errorFromWorker({
                                        error: response.error,
                                        errorCode: response.errorCode,
                                    });
                                }
                                if (!response.result) {
                                    throw new MessageError('messages:workers.detailFailed');
                                }
                                return response.result;
                            },
                        }
                    );
                } catch (attemptError) {
                    if (!(attemptError instanceof WorkerCrashError) || attempt >= 2) {
                        throw attemptError;
                    }
                    await yieldToEventLoop();
                    signal.throwIfAborted();
                }
            }
        };

        void Promise.resolve()
            .then(analyze)
            .then(
                (result) => {
                    if (signal.aborted) return;
                    const simulation = concealPrintableFeatureBuffers(result);
                    lastCompletedSimulation = {
                        key: cacheKey,
                        simulation,
                    };
                    completedKeyRef.current = cacheKey;
                    setSimulation(simulation);
                    setSettledKey(cacheKey);
                    setIsComputing(false);
                    setError(undefined);
                },
                (analysisError: unknown) => {
                    if (signal.aborted) return;
                    setSimulation(undefined);
                    setSettledKey(cacheKey);
                    setIsComputing(false);
                    setError(errorMessage(analysisError));
                }
            );

        return () => controller.abort();
    }, [
        active,
        enabled,
        imageSrc,
        imageCanvas,
        importantArea,
        lineWidthMm,
        measureShading,
        omitAtRiskPixels,
        pixelSizeMm,
    ]);

    const printableSwatches = useMemo(
        () => (simulation ? printableSwatchesFromSimulation(simulation, sourceSwatches) : []),
        [simulation, sourceSwatches]
    );

    const isSettled =
        enabled &&
        imageSrc !== null &&
        settledKey === simulationKey(imageSrc, pixelSizeMm, lineWidthMm, omitAtRiskPixels);
    return { simulation, printableSwatches, isComputing, isSettled, error };
}
