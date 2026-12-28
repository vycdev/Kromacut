/**
 * Hook that runs the auto-paint algorithm in a Web Worker.
 *
 * Replaces the previous synchronous `useMemo` approach, ensuring the
 * optimizer (exhaustive / SA / GA) never blocks the main thread.
 *
 * Features:
 * - Automatic cancellation: new inputs terminate stale in-flight worker work.
 * - Loading and error state for UI feedback.
 * - Inputs that are put back show their finished plan again without another search.
 * - Lazy worker instantiation.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AutoPaintResult } from '../lib/autoPaint';
import type {
    AutoPaintRepeatLimit,
    AutoPaintTransitionOpacity,
    BuildSettings,
    Filament,
    RuntimeMessage,
    Swatch,
} from '../types';
import type { AppearanceRankModelV1 } from '../types/appearance';
import type {
    AutoPaintWorkerDiagnostic,
    AutoPaintWorkerProgress,
    AutoPaintWorkerRequest,
    AutoPaintWorkerResponse,
} from '../workers/autoPaint.worker';
import {
    fingerprintCompletedAppearanceEvidence,
    serializeAppearanceProfile,
    type AppearanceProfileV1,
} from '../lib/appearanceProfile.ts';
import {
    shouldRetainCompletedThreeDWork,
    shouldRunThreeDBackgroundWork,
} from '../lib/threeDWorkLifecycle.ts';
import { messageCode } from '../lib/messageCode.ts';
import { errorFromWorker, errorMessage } from '../lib/messageError.ts';
import { getAutoPaintDiagnosticsEnabled } from '../lib/diagnosticPreferences.ts';
import {
    appendAutoPaintDiagnostic,
    beginAutoPaintDiagnosticSession,
    finishAutoPaintDiagnosticSession,
    type DesktopDiagnosticSession,
} from '../lib/desktopDiagnostics.ts';
import type { AutoPaintDiagnosticRunInputV1 } from '../lib/autoPaintDiagnostics.ts';
import { frontlitCalibrationDiagnostics } from '../lib/calibration.ts';
import { needsAutoPaintSearchGuidance } from '../lib/autoPaintSearchPolicy.ts';
import { effectiveBaseFilamentId } from '../lib/baseLayer.ts';
import {
    importantAreaImageSwatches,
    type AutoPaintPlanRun,
    type ImportantAreaTargets,
} from '../lib/autoPaintInputs.ts';
import { createAutoPaintPlanStore } from '../lib/autoPaintPlans.ts';
import type { ShadingBorders } from '../lib/shadingBorders.ts';
import { runWorkerRequest } from '../lib/workerClient.ts';

declare const __APP_VERSION__: string;

export interface UseAutoPaintWorkerOptions {
    active?: boolean;
    paintMode: 'manual' | 'autopaint';
    filaments: Filament[];
    filtered: Swatch[];
    layerHeight: number;
    slicerFirstLayerHeight: number;
    autoPaintMaxHeight?: number;
    enhancedColorMatch: boolean;
    /** Where the image's colors touch, when Keep shading is on. */
    shadingBorders?: ShadingBorders;
    preserveSeparation: boolean;
    separationMaxDeltaE: number;
    failOnSeparationError: boolean;
    maxRepeatedSwaps: AutoPaintRepeatLimit;
    transitionOpacity: AutoPaintTransitionOpacity;
    optimizerAlgorithm: 'fast' | 'balanced' | 'thorough' | 'deep' | 'exact';
    optimizerSeed?: number;
    regionWeightingMode: 'uniform' | 'center' | 'edge';
    /** Share of the weight the marked important area gets, in percent. */
    importantAreaStrength: number;
    /** Fixed base layer filament (#95), already checked against the profile; null is None. */
    baseFilamentId?: string | null;
    appearance?: AppearanceProfileV1;
}

export interface UseAutoPaintWorkerResult {
    autoPaintResult: AutoPaintResult | undefined;
    /** With an important area, the plan made as if nothing were marked. */
    plainResult: AutoPaintResult | undefined;
    /** The weighted printable targets used by this analysis and downstream multi-head search. */
    imageSwatches: AutoPaintWorkerRequest['imageSwatches'];
    /** Set when part of the image is marked as important. */
    importantAreaTargets?: ImportantAreaTargets;
    isComputing: boolean;
    /** The result or the error is for the current inputs, not the ones before them. */
    isSettled: boolean;
    progress: number;
    error?: RuntimeMessage;
    needsSearchGuidance: boolean;
    targetColorCount: number;
    isAwaitingStart: boolean;
    isCancelled: boolean;
    start: () => void;
    cancel: () => void;
    /**
     * Identifies the inputs of a run: these settings, or with other filaments and base and the
     * appearance evidence that goes with them.
     */
    keyFor: (
        inputs?: Pick<BuildSettings, 'filaments' | 'baseFilamentId'> & {
            appearance: AppearanceProfileV1 | undefined;
        }
    ) => string;
    /**
     * Shows a result computed elsewhere for the inputs `key` names. Change the settings in the same
     * event. It is kept only while the inputs match, and computed again otherwise.
     */
    adopt: (plan: AutoPaintPlanRun, key: string) => void;
}

let nextRequestId = 1;

/** Outlives the 3D controls, which opening a project takes away and puts back. */
const finishedPlans = createAutoPaintPlanStore();

const createAutoPaintWorker = () =>
    new Worker(new URL('../workers/autoPaint.worker.ts', import.meta.url), { type: 'module' });
const AUTO_PAINT_WORKER = {
    label: 'Auto-paint worker',
    failedCode: messageCode('messages:workers.autoPaintFailed'),
    unreadableCode: messageCode('messages:workers.autoPaintUnreadable'),
};

export function isCurrentAutoPaintWorkerResponse(
    responseId: number,
    activeRequestId: number
): boolean {
    return activeRequestId !== 0 && responseId === activeRequestId;
}

export function shouldRecordAutoPaintDiagnosticProgress(
    last: { at: number; progress: number },
    nextProgress: number,
    now: number
): boolean {
    return (
        nextProgress >= 1 || now - last.at >= 5_000 || nextProgress - last.progress >= 0.05 - 1e-9
    );
}

function isAutoPaintWorkerProgress(
    response: AutoPaintWorkerResponse
): response is AutoPaintWorkerProgress {
    return 'type' in response && response.type === 'progress';
}

function isAutoPaintWorkerDiagnostic(
    response: AutoPaintWorkerResponse
): response is AutoPaintWorkerDiagnostic {
    return 'type' in response && response.type === 'diagnostic';
}

/** The filament fields a run reads. */
function filamentListKey(filaments: readonly Filament[]): string {
    return filaments
        .map((f) => JSON.stringify([f.id, f.color, String(f.td), f.calibration ?? null]))
        .join(';');
}

function useStableValueByKey<T>(value: T, key: string): T {
    const stableRef = useRef<{ key: string; value: T } | null>(null);
    if (!stableRef.current || stableRef.current.key !== key) {
        stableRef.current = { key, value };
    }
    return stableRef.current.value;
}

function freezeWorkerValue<T>(value: T): T {
    if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;

    for (const child of Object.values(value)) {
        freezeWorkerValue(child);
    }

    return Object.freeze(value);
}

function swatchesKey(swatches: AutoPaintWorkerRequest['imageSwatches']): string {
    return swatches
        .map((s) => `${s.hex}:${s.count}:${JSON.stringify(s.sampleContext ?? null)}`)
        .join(';');
}
const withFrozenStack = (result: AutoPaintResult): AutoPaintResult => ({
    ...result,
    finalStack: freezeWorkerValue(result.finalStack),
});

export function useAutoPaintWorker(opts: UseAutoPaintWorkerOptions): UseAutoPaintWorkerResult {
    const {
        active = true,
        paintMode,
        filaments,
        filtered,
        layerHeight,
        slicerFirstLayerHeight,
        autoPaintMaxHeight,
        enhancedColorMatch,
        shadingBorders,
        preserveSeparation,
        separationMaxDeltaE,
        failOnSeparationError,
        maxRepeatedSwaps,
        transitionOpacity,
        optimizerAlgorithm,
        optimizerSeed,
        regionWeightingMode,
        importantAreaStrength,
        baseFilamentId = null,
        appearance,
    } = opts;
    const shadingFingerprint = shadingBorders?.fingerprint ?? null;
    const markedBorders = shadingBorders?.marked?.fingerprint ?? '';

    const [autoPaintResult, setAutoPaintResult] = useState<AutoPaintResult | undefined>(undefined);
    const [plainResult, setPlainResult] = useState<AutoPaintResult | undefined>(undefined);
    const [isComputing, setIsComputing] = useState(false);
    const [progress, setProgress] = useState(0);
    const [error, setError] = useState<RuntimeMessage | undefined>(undefined);
    const [decision, setDecision] = useState<{ key: string; action: 'run' | 'cancel' }>();

    /** Aborts the request in flight, which terminates its worker. */
    const workerRequestRef = useRef<AbortController | null>(null);
    const activeRequestIdRef = useRef<number>(0);
    const activeRequestKeyRef = useRef<string | null>(null);
    const completedRequestKeyRef = useRef<string | null>(null);
    const [settledRequestKey, setSettledRequestKey] = useState<string | null>(null);
    const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const diagnosticSessionRef = useRef<{
        requestId: number;
        session: DesktopDiagnosticSession;
    } | null>(null);
    /** The last plan made without an important area, so marking more searches only once. */
    const plainResultRef = useRef<{ key: string; result: AutoPaintResult } | null>(null);
    /** The last calibration fit, which most settings leave as it is. */
    const appearanceFitRef = useRef<{
        key: string;
        evidence: string;
        model: AppearanceRankModelV1;
    } | null>(null);
    const lastDiagnosticProgressRef = useRef({ at: 0, progress: 0 });

    const clearTimers = useCallback(() => {
        if (debounceTimerRef.current) {
            clearTimeout(debounceTimerRef.current);
            debounceTimerRef.current = null;
        }
    }, []);

    const closeDiagnosticSession = useCallback(
        (requestId: number | undefined, kind: string, payload?: unknown) => {
            const active = diagnosticSessionRef.current;
            if (!active || (requestId !== undefined && active.requestId !== requestId)) return;
            diagnosticSessionRef.current = null;
            finishAutoPaintDiagnosticSession(active.session, kind, payload);
        },
        []
    );

    const cancelWorker = useCallback(
        (reason: string = 'worker-cancelled') => {
            workerRequestRef.current?.abort();
            workerRequestRef.current = null;
            closeDiagnosticSession(undefined, 'run-cancelled', { reason });
        },
        [closeDiagnosticSession]
    );

    const finishRequest = useCallback(
        (id: number, failure?: unknown, result?: AutoPaintResult, plain?: AutoPaintResult) => {
            if (!isCurrentAutoPaintWorkerResponse(id, activeRequestIdRef.current)) return;
            // Logs and diagnostic files keep the English text; the panel shows the code.
            const errorText =
                failure === undefined
                    ? undefined
                    : failure instanceof Error
                      ? failure.message
                      : String(failure);
            const nextError = errorText ? errorMessage(failure) : undefined;

            const completedKey = activeRequestKeyRef.current;
            activeRequestIdRef.current = 0;
            activeRequestKeyRef.current = null;
            setSettledRequestKey(completedKey);
            setIsComputing(false);
            setProgress(nextError ? 0 : 1);
            setError(nextError);

            if (nextError) {
                completedRequestKeyRef.current = null;
                console.error('[autoPaintWorker] error:', errorText);
                setAutoPaintResult(undefined);
                closeDiagnosticSession(id, 'run-error', { error: errorText });
            } else {
                completedRequestKeyRef.current = result ? completedKey : null;
                setPlainResult(plain && withFrozenStack(plain));
                setAutoPaintResult(result && withFrozenStack(result));
                closeDiagnosticSession(id, 'run-complete', {
                    finalStackFingerprint: result?.finalStack.fingerprint ?? null,
                    totalHeight: result?.totalHeight ?? null,
                });
            }
        },
        [closeDiagnosticSession]
    );

    // Stabilize filaments and filtered with content-based keys.
    const filamentsKey = useMemo(() => filamentListKey(filaments), [filaments]);

    const { imageSwatches: selectedImageSwatches, importantArea } = useMemo(
        () => importantAreaImageSwatches(filtered, regionWeightingMode, importantAreaStrength),
        [filtered, regionWeightingMode, importantAreaStrength]
    );

    const filteredKey = useMemo(
        () =>
            [
                swatchesKey(selectedImageSwatches),
                // The strength also weighs the marked borders, so it counts even when it leaves
                // every color's weight as it was.
                ...(importantArea
                    ? [
                          importantArea.colors.map((c) => `${c.count}:${c.marked}`).join(';'),
                          importantArea.strength,
                          markedBorders,
                      ]
                    : []),
            ].join('|'),
        [selectedImageSwatches, importantArea, markedBorders]
    );
    const plainFilteredKey = useMemo(
        () => (importantArea ? swatchesKey(importantArea.plainSwatches) : filteredKey),
        [importantArea, filteredKey]
    );

    // Keep stable references when only array identity changes but content does not.
    const stableFilaments = useStableValueByKey(filaments, filamentsKey);
    const stableImageSwatches = useStableValueByKey(selectedImageSwatches, filteredKey);
    const stableImportantArea = useStableValueByKey(importantArea, filteredKey);
    const stableShadingBorders = useStableValueByKey(
        shadingBorders,
        `${shadingFingerprint}|${markedBorders}`
    );
    const appearanceKey = useMemo(
        () => fingerprintCompletedAppearanceEvidence(appearance),
        [appearance]
    );
    const stableAppearance = useStableValueByKey(appearance, appearanceKey);
    const serializedAppearance = useMemo(
        () => serializeAppearanceProfile(stableAppearance),
        [stableAppearance]
    );
    const keyWith = useCallback(
        (
            filamentsKey: string,
            baseFilamentId: string | null,
            appearanceKey: string,
            swatchKey = filteredKey
        ) =>
            JSON.stringify([
                paintMode,
                filamentsKey,
                swatchKey,
                layerHeight,
                slicerFirstLayerHeight,
                autoPaintMaxHeight,
                enhancedColorMatch,
                shadingFingerprint,
                preserveSeparation,
                separationMaxDeltaE,
                failOnSeparationError,
                maxRepeatedSwaps,
                transitionOpacity,
                optimizerAlgorithm,
                optimizerSeed,
                regionWeightingMode,
                appearanceKey,
                baseFilamentId,
            ]),
        [
            autoPaintMaxHeight,
            enhancedColorMatch,
            failOnSeparationError,
            filteredKey,
            layerHeight,
            maxRepeatedSwaps,
            optimizerAlgorithm,
            optimizerSeed,
            paintMode,
            preserveSeparation,
            regionWeightingMode,
            separationMaxDeltaE,
            shadingFingerprint,
            slicerFirstLayerHeight,
            transitionOpacity,
        ]
    );
    const requestKey = useMemo(
        () => keyWith(filamentsKey, baseFilamentId, appearanceKey),
        [keyWith, filamentsKey, baseFilamentId, appearanceKey]
    );
    const plainRequestKey = useMemo(
        () => keyWith(filamentsKey, baseFilamentId, appearanceKey, plainFilteredKey),
        [keyWith, filamentsKey, baseFilamentId, appearanceKey, plainFilteredKey]
    );
    const keyFor = useCallback<UseAutoPaintWorkerResult['keyFor']>(
        (inputs) =>
            inputs
                ? keyWith(
                      filamentListKey(inputs.filaments),
                      effectiveBaseFilamentId(inputs.baseFilamentId, inputs.filaments),
                      fingerprintCompletedAppearanceEvidence(inputs.appearance)
                  )
                : requestKey,
        [keyWith, requestKey]
    );

    /**
     * Handles one worker message for request `id`: progress and diagnostics return undefined,
     * the final response is returned, and an error response throws.
     */
    const handleWorkerResponse = useCallback(
        (id: number, resp: AutoPaintWorkerResponse): AutoPaintWorkerResponse | undefined => {
            if (!isCurrentAutoPaintWorkerResponse(id, activeRequestIdRef.current)) return;

            if (isAutoPaintWorkerProgress(resp)) {
                setProgress((current) => Math.max(current, resp.progress));
                const activeDiagnostic = diagnosticSessionRef.current;
                const now = Date.now();
                const last = lastDiagnosticProgressRef.current;
                if (
                    activeDiagnostic?.requestId === id &&
                    shouldRecordAutoPaintDiagnosticProgress(last, resp.progress, now)
                ) {
                    appendAutoPaintDiagnostic(activeDiagnostic.session, 'progress', {
                        progress: resp.progress,
                        iteration: resp.iteration,
                        total: resp.total,
                        bestScore: resp.bestScore,
                    });
                    lastDiagnosticProgressRef.current = {
                        at: now,
                        progress: resp.progress,
                    };
                }
                return;
            }

            if (isAutoPaintWorkerDiagnostic(resp)) {
                const activeDiagnostic = diagnosticSessionRef.current;
                if (activeDiagnostic?.requestId === id) {
                    appendAutoPaintDiagnostic(activeDiagnostic.session, resp.kind, resp.payload);
                }
                return;
            }

            if (resp.error) throw errorFromWorker({ error: resp.error, errorCode: resp.errorCode });
            const activeDiagnostic = diagnosticSessionRef.current;
            if (resp.diagnosticResult && activeDiagnostic?.requestId === id) {
                appendAutoPaintDiagnostic(
                    activeDiagnostic.session,
                    'result',
                    resp.diagnosticResult
                );
            }
            return resp;
        },
        []
    );

    // Match buildOptimizerImageTargets: zero-weight regional colors are not scored.
    const targetColorCount = useMemo(
        () =>
            stableImageSwatches.reduce(
                (count, swatch) => count + ((swatch.count ?? 1) > 0 ? 1 : 0),
                0
            ),
        [stableImageSwatches]
    );
    const needsSearchGuidance = needsAutoPaintSearchGuidance(
        targetColorCount,
        enhancedColorMatch,
        shadingBorders !== undefined
    );
    // A choice applies only until the inputs change. Do not restore an old
    // approval/cancellation when a user changes settings and then reverts them.
    useEffect(() => {
        setDecision((current) => (current?.key === requestKey ? current : undefined));
    }, [requestKey]);
    const isCancelled = decision?.key === requestKey && decision.action === 'cancel';
    const isAwaitingStart =
        isCancelled ||
        (needsSearchGuidance && !(decision?.key === requestKey && decision.action === 'run'));
    const start = useCallback(() => setDecision({ key: requestKey, action: 'run' }), [requestKey]);
    const resetWorkerRequest = useCallback(
        (reason: string, nextProgress = 0, clearResult = false) => {
            activeRequestIdRef.current = 0;
            activeRequestKeyRef.current = null;
            cancelWorker(reason);
            if (clearResult) {
                completedRequestKeyRef.current = null;
                setSettledRequestKey(null);
                setAutoPaintResult(undefined);
            }
            setIsComputing(false);
            setProgress(nextProgress);
            setError(undefined);
        },
        [cancelWorker]
    );

    const cancel = useCallback(() => {
        // Invalidate first: delayed progress/results and an async diagnostic start
        // must not resurrect a cancelled request, including during the debounce.
        clearTimers();
        setDecision({ key: requestKey, action: 'cancel' });
        resetWorkerRequest('user-cancelled', 0, true);
    }, [clearTimers, requestKey, resetWorkerRequest]);

    const adopt = useCallback<UseAutoPaintWorkerResult['adopt']>(
        ({ result, plainResult }, key) => {
            clearTimers();
            resetWorkerRequest('result-adopted', 1);
            completedRequestKeyRef.current = key;
            setPlainResult(plainResult && withFrozenStack(plainResult));
            setSettledRequestKey(key);
            setAutoPaintResult(withFrozenStack(result));
            // The search it took is done, so a large one doesn't ask to start again.
            setDecision({ key, action: 'run' });
        },
        [clearTimers, resetWorkerRequest]
    );

    useEffect(() => {
        return () => {
            clearTimers();
            cancelWorker('hook-unmounted');
        };
    }, [cancelWorker, clearTimers]);

    useEffect(() => {
        clearTimers();

        const ready = paintMode === 'autopaint' && filaments.length > 0 && filtered.length > 0;
        if (!shouldRunThreeDBackgroundWork(active, ready)) {
            resetWorkerRequest(
                'auto-paint-inactive-or-inputs-unavailable',
                0,
                !shouldRetainCompletedThreeDWork(active, completedRequestKeyRef.current, requestKey)
            );
            return;
        }

        if (completedRequestKeyRef.current === requestKey) {
            resetWorkerRequest('completed-result-reused', 1, false);
            return;
        }

        // A diagnostic recording needs a real run.
        const finishedPlan =
            isCancelled || getAutoPaintDiagnosticsEnabled()
                ? undefined
                : finishedPlans.take(requestKey, serializedAppearance);
        if (finishedPlan) {
            adopt(finishedPlan, requestKey);
            return;
        }

        if (isAwaitingStart) {
            resetWorkerRequest('awaiting-user-start', 0, true);
            return;
        }

        // The worker algorithm is synchronous. Recreate the worker when inputs change so
        // stale optimizations cannot keep the only worker busy and block the latest request.
        cancelWorker('superseded-by-new-request');
        const id = nextRequestId++;
        activeRequestIdRef.current = id;
        activeRequestKeyRef.current = requestKey;
        completedRequestKeyRef.current = null;
        setSettledRequestKey(null);
        setAutoPaintResult(undefined);
        setIsComputing(true);
        setProgress(0);
        setError(undefined);

        debounceTimerRef.current = setTimeout(async () => {
            try {
                let diagnosticSession: DesktopDiagnosticSession | null = null;
                if (getAutoPaintDiagnosticsEnabled()) {
                    try {
                        diagnosticSession = await beginAutoPaintDiagnosticSession();
                    } catch (diagnosticError) {
                        console.error(
                            '[autoPaintDiagnostics] Could not start diagnostic recording:',
                            diagnosticError
                        );
                    }
                }
                if (id !== activeRequestIdRef.current) {
                    finishAutoPaintDiagnosticSession(diagnosticSession, 'run-cancelled', {
                        reason: 'request-became-stale-before-worker-start',
                    });
                    return;
                }
                if (diagnosticSession) {
                    diagnosticSessionRef.current = { requestId: id, session: diagnosticSession };
                    lastDiagnosticProgressRef.current = { at: Date.now(), progress: 0 };
                    const diagnosticInput: AutoPaintDiagnosticRunInputV1 = {
                        schemaVersion: 1,
                        appVersion: __APP_VERSION__,
                        requestId: id,
                        runtime: {
                            userAgent: navigator.userAgent,
                            hardwareConcurrency: navigator.hardwareConcurrency || null,
                            deviceMemoryGiB:
                                (navigator as Navigator & { deviceMemory?: number }).deviceMemory ??
                                null,
                            crossOriginIsolated: globalThis.crossOriginIsolated === true,
                        },
                        appearanceEvidenceFingerprint: appearanceKey,
                        regionWeightingMode,
                        filaments: stableFilaments,
                        calibrationDiagnostics: stableFilaments.map((filament) => ({
                            filamentId: filament.id,
                            filamentColor: filament.color,
                            calibration: frontlitCalibrationDiagnostics(filament),
                        })),
                        imageSwatches: stableImageSwatches,
                        settings: {
                            layerHeight,
                            firstLayerHeight: slicerFirstLayerHeight,
                            maxHeight: autoPaintMaxHeight ?? null,
                            enhancedColorMatch,
                            keepShading: stableShadingBorders !== undefined,
                            maxRepeatedSwaps,
                            optimizerAlgorithm,
                            optimizerSeed: optimizerSeed ?? null,
                            transitionOpacity,
                            preserveSeparation,
                            separationMaxDeltaE,
                            failOnSeparationError,
                            baseFilamentId,
                            ...(stableImportantArea && { importantAreaStrength }),
                        },
                        appearanceProfile: serializedAppearance
                            ? (JSON.parse(serializedAppearance) as AppearanceProfileV1)
                            : null,
                    };
                    appendAutoPaintDiagnostic(diagnosticSession, 'run-start', diagnosticInput);
                }
                const knownPlain = !stableImportantArea
                    ? undefined
                    : plainResultRef.current?.key === plainRequestKey
                      ? plainResultRef.current.result
                      : finishedPlans.take(plainRequestKey, serializedAppearance)?.result;
                const fitKey = JSON.stringify([
                    filamentsKey,
                    layerHeight,
                    slicerFirstLayerHeight,
                    transitionOpacity,
                ]);
                const knownFit =
                    !diagnosticSession &&
                    appearanceFitRef.current?.key === fitKey &&
                    appearanceFitRef.current.evidence === serializedAppearance
                        ? appearanceFitRef.current.model
                        : undefined;
                const request: Omit<AutoPaintWorkerRequest, 'id'> = {
                    filaments: stableFilaments,
                    imageSwatches: stableImageSwatches,
                    ...(stableImportantArea && { importantArea: stableImportantArea }),
                    ...(knownPlain && { plainResult: knownPlain }),
                    layerHeight,
                    firstLayerHeight: slicerFirstLayerHeight,
                    maxHeight: autoPaintMaxHeight,
                    enhancedColorMatch,
                    maxRepeatedSwaps,
                    optimizerOptions: {
                        algorithm: optimizerAlgorithm,
                        maxExtraRepeats: maxRepeatedSwaps,
                        transitionOpacity,
                        preserveSeparation,
                        separationMaxDeltaE,
                        failOnSeparationError,
                        ...(optimizerSeed !== undefined && { seed: optimizerSeed }),
                    },
                    baseFilamentId,
                    shadingBorders: stableShadingBorders,
                    appearanceJson: serializedAppearance,
                    ...(knownFit && { appearanceModel: knownFit }),
                    diagnostics: diagnosticSession !== null,
                };

                const workerRequest = new AbortController();
                workerRequestRef.current = workerRequest;
                void runWorkerRequest<
                    AutoPaintWorkerRequest,
                    AutoPaintWorkerResponse,
                    AutoPaintWorkerResponse
                >(
                    createAutoPaintWorker,
                    AUTO_PAINT_WORKER,
                    (workerId) => ({ ...request, id: workerId }),
                    {
                        signal: workerRequest.signal,
                        handle: (resp) => handleWorkerResponse(id, resp),
                    }
                ).then(
                    (resp) => {
                        if (workerRequestRef.current === workerRequest) {
                            workerRequestRef.current = null;
                        }
                        if ('type' in resp) return;
                        const { result } = resp;
                        const plainResult = resp.plainResult ?? knownPlain;
                        if (
                            result &&
                            isCurrentAutoPaintWorkerResponse(id, activeRequestIdRef.current)
                        ) {
                            const plain = stableImportantArea ? plainResult : result;
                            if (plain) {
                                plainResultRef.current = { key: plainRequestKey, result: plain };
                                finishedPlans.keep(plainRequestKey, serializedAppearance, {
                                    result: plain,
                                });
                            }
                            if (stableImportantArea) {
                                finishedPlans.keep(requestKey, serializedAppearance, {
                                    result,
                                    plainResult,
                                });
                            }
                            if (serializedAppearance) {
                                appearanceFitRef.current = {
                                    key: fitKey,
                                    evidence: serializedAppearance,
                                    model: result.finalStack.appearanceModel,
                                };
                            }
                        }
                        finishRequest(id, undefined, result, plainResult);
                    },
                    (workerError: unknown) => {
                        if (workerRequest.signal.aborted) return;
                        if (workerRequestRef.current === workerRequest) {
                            workerRequestRef.current = null;
                        }
                        finishRequest(id, workerError);
                    }
                );
            } catch (postError) {
                workerRequestRef.current?.abort();
                workerRequestRef.current = null;
                finishRequest(id, postError);
            }
        }, 250);

        return () => {
            if (debounceTimerRef.current) {
                clearTimeout(debounceTimerRef.current);
                debounceTimerRef.current = null;
            }
        };
    }, [
        active,
        adopt,
        isAwaitingStart,
        isCancelled,
        requestKey,
        plainRequestKey,
        paintMode,
        filaments.length,
        filamentsKey,
        filtered.length,
        filteredKey,
        layerHeight,
        slicerFirstLayerHeight,
        autoPaintMaxHeight,
        enhancedColorMatch,
        preserveSeparation,
        separationMaxDeltaE,
        failOnSeparationError,
        maxRepeatedSwaps,
        transitionOpacity,
        optimizerAlgorithm,
        optimizerSeed,
        regionWeightingMode,
        importantAreaStrength,
        appearanceKey,
        baseFilamentId,
        handleWorkerResponse,
        stableFilaments,
        stableImageSwatches,
        stableImportantArea,
        stableShadingBorders,
        serializedAppearance,
        clearTimers,
        cancelWorker,
        resetWorkerRequest,
        finishRequest,
    ]);

    return {
        autoPaintResult,
        plainResult: autoPaintResult && plainResult,
        imageSwatches: stableImageSwatches,
        importantAreaTargets: stableImportantArea,
        isComputing,
        isSettled: settledRequestKey === requestKey,
        progress,
        error,
        needsSearchGuidance,
        targetColorCount,
        isAwaitingStart,
        isCancelled,
        start,
        cancel,
        keyFor,
        adopt,
    };
}
