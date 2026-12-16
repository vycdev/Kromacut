import { useEffect, useMemo, useRef, useState } from 'react';

import {
    concealPrintableFeatureBuffers,
    type PrintableFeatureSimulation,
} from '../lib/printableFeatures.ts';
import {
    shouldRetainCompletedThreeDWork,
    shouldRunThreeDBackgroundWork,
} from '../lib/threeDWorkLifecycle.ts';
import type { Swatch } from '../types';
import { printableSwatchesFromSimulation } from '../lib/autoPaintInputs.ts';
import type {
    PrintableFeatureWorkerRequest,
    PrintableFeatureWorkerResponse,
} from '../workers/printableFeature.worker.ts';
import { runWorkerRequest, WorkerCrashError } from '../lib/workerClient.ts';
import { yieldToEventLoop } from '../lib/yield.ts';

interface UsePrintableFeatureSimulationOptions {
    active?: boolean;
    enabled: boolean;
    imageSrc: string | null;
    imageCanvas: HTMLCanvasElement | null;
    sourceSwatches: Swatch[];
    pixelSizeMm: number;
    lineWidthMm: number;
    omitAtRiskPixels: boolean;
}

interface UsePrintableFeatureSimulationResult {
    simulation?: PrintableFeatureSimulation;
    printableSwatches: Swatch[];
    isComputing: boolean;
    error?: string;
}

const createPrintableFeatureWorker = () =>
    new Worker(new URL('../workers/printableFeature.worker.ts', import.meta.url), {
        type: 'module',
    });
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
    } = options;
    const [simulation, setSimulation] = useState<PrintableFeatureSimulation | undefined>();
    const [isComputing, setIsComputing] = useState(false);
    const [error, setError] = useState<string | undefined>();
    const completedKeyRef = useRef<string | null>(null);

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
        if (lastCompletedSimulation?.key === cacheKey) {
            completedKeyRef.current = cacheKey;
            setSimulation(lastCompletedSimulation.simulation);
            setIsComputing(false);
            setError(undefined);
            return;
        }

        const controller = new AbortController();
        const { signal } = controller;

        setSimulation(undefined);
        setIsComputing(true);
        setError(undefined);

        const analyze = async (): Promise<PrintableFeatureSimulation> => {
            signal.throwIfAborted();
            // Read the same immutable pixels as the 2D swatches and 3D build.
            // Transferring getImageData's copy never changes the shared canvas.
            const canvas = imageCanvas;
            const context = canvas.getContext('2d', { willReadFrequently: true });
            if (!context) throw new Error('Canvas is unavailable for printable-detail analysis');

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
                        'Printable-detail analysis',
                        (id) => ({
                            id,
                            width: canvas.width,
                            height: canvas.height,
                            data: imageData.data,
                            pixelSizeMm,
                            lineWidthMm,
                            omitAtRiskPixels,
                        }),
                        {
                            signal,
                            transfer: [imageData.data.buffer as ArrayBuffer],
                            handle: (response) => {
                                if (response.error || !response.result) {
                                    throw new Error(
                                        response.error ?? 'Printable-detail analysis failed'
                                    );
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
                    setIsComputing(false);
                    setError(undefined);
                },
                (analysisError: unknown) => {
                    if (signal.aborted) return;
                    setSimulation(undefined);
                    setIsComputing(false);
                    setError(
                        analysisError instanceof Error
                            ? analysisError.message
                            : String(analysisError)
                    );
                }
            );

        return () => controller.abort();
    }, [active, enabled, imageSrc, imageCanvas, lineWidthMm, omitAtRiskPixels, pixelSizeMm]);

    const printableSwatches = useMemo(
        () => (simulation ? printableSwatchesFromSimulation(simulation, sourceSwatches) : []),
        [simulation, sourceSwatches]
    );

    return { simulation, printableSwatches, isComputing, error };
}
