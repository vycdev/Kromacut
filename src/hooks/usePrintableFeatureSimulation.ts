import { useEffect, useMemo, useRef, useState } from 'react';

import {
    concealPrintableFeatureBuffers,
    printableFingerprint,
    type AnalyzedPicture,
    type PrintablePicture,
    type PrintableWarnings,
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
    simulation?: AnalyzedPicture;
    /** The warnings for the current print size. They can come later than the simulation. */
    warnings?: PrintableWarnings;
    printableSwatches: Swatch[];
    /** There is no simulation for the current inputs yet. */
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

interface PrintableAnalysis {
    key: string;
    imageSrc: string;
    omitAtRiskPixels: boolean;
    simulation: AnalyzedPicture;
    warnings?: PrintableWarnings;
}
let lastCompletedAnalysis: PrintableAnalysis | undefined;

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
    const [analysis, setAnalysis] = useState<PrintableAnalysis | undefined>();
    const shownRef = useRef<PrintableAnalysis | undefined>(undefined);
    const [isComputing, setIsComputing] = useState(false);
    const [error, setError] = useState<RuntimeMessage | undefined>();
    const [settledKey, setSettledKey] = useState<string | null>(null);

    useEffect(() => {
        const show = (next: PrintableAnalysis | undefined) => {
            shownRef.current = next;
            setAnalysis(next);
        };
        const ready = enabled && Boolean(imageSrc) && Boolean(imageCanvas);
        if (!shouldRunThreeDBackgroundWork(active, ready)) {
            // The cleanup from the previous effect terminates any in-flight worker.
            // Keep a completed result only while it still describes the hidden inputs.
            const hiddenKey = imageSrc
                ? simulationKey(imageSrc, pixelSizeMm, lineWidthMm, omitAtRiskPixels)
                : null;
            if (
                !shouldRetainCompletedThreeDWork(active, shownRef.current?.key ?? null, hiddenKey)
            ) {
                show(undefined);
                setError(undefined);
            }
            setIsComputing(false);
            return;
        }

        // `ready` guarantees this, while preserving the narrowed string type below.
        if (!imageSrc || !imageCanvas) return;

        const cacheKey = simulationKey(imageSrc, pixelSizeMm, lineWidthMm, omitAtRiskPixels);
        const publish = (simulation: AnalyzedPicture, warnings?: PrintableWarnings) => {
            const next = { key: cacheKey, imageSrc, omitAtRiskPixels, simulation, warnings };
            if (warnings) lastCompletedAnalysis = next;
            show(next);
            setSettledKey(cacheKey);
            setIsComputing(false);
            setError(undefined);
        };
        const isUsable = (known: PrintableAnalysis | undefined): known is PrintableAnalysis =>
            known?.imageSrc === imageSrc &&
            (!measureShading || known.simulation.shadingBorders !== undefined);
        if (isUsable(lastCompletedAnalysis) && lastCompletedAnalysis.key === cacheKey) {
            publish(lastCompletedAnalysis.simulation, lastCompletedAnalysis.warnings);
            return;
        }

        const controller = new AbortController();
        const { signal } = controller;

        const withFingerprint = (picture: PrintablePicture): AnalyzedPicture =>
            concealPrintableFeatureBuffers({
                ...picture,
                data: picture.data,
                fingerprint: printableFingerprint(
                    picture,
                    { pixelSizeMm, lineWidthMm },
                    omitAtRiskPixels
                ),
            });
        // Unless specks are omitted, the print size only decides which pixels get a warning.
        const known = [shownRef.current, lastCompletedAnalysis].find(
            (last) =>
                isUsable(last) &&
                (last.key === cacheKey || (!omitAtRiskPixels && !last.omitAtRiskPixels))
        );
        let simulation =
            known?.key === cacheKey ? known.simulation : known && withFingerprint(known.simulation);
        if (simulation) publish(simulation);
        else {
            show(undefined);
            setSettledKey(null);
            setIsComputing(true);
            setError(undefined);
        }

        const analyze = async (): Promise<PrintableWarnings> => {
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
                        PrintableWarnings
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
                            pictureKnown: simulation !== undefined,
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
                                if (response.picture) {
                                    simulation = withFingerprint(response.picture);
                                }
                                if (!simulation) {
                                    throw new MessageError('messages:workers.detailFailed');
                                }
                                if (!response.warnings) publish(simulation);
                                return response.warnings;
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
                (warnings) => {
                    if (signal.aborted || !simulation) return;
                    publish(simulation, concealPrintableFeatureBuffers(warnings));
                },
                (analysisError: unknown) => {
                    if (signal.aborted) return;
                    show(undefined);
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

    // Another print size keeps the colors, and with them everything Auto-paint reads.
    const colorStats = analysis?.simulation.colorStats;
    const printableSwatches = useMemo(
        () => (colorStats ? printableSwatchesFromSimulation({ colorStats }, sourceSwatches) : []),
        [colorStats, sourceSwatches]
    );

    const isSettled =
        enabled &&
        imageSrc !== null &&
        settledKey === simulationKey(imageSrc, pixelSizeMm, lineWidthMm, omitAtRiskPixels);
    return {
        simulation: analysis?.simulation,
        warnings: analysis?.warnings,
        printableSwatches,
        isComputing,
        isSettled,
        error,
    };
}
