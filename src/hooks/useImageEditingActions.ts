import { useRef, useState, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import type { CanvasPreviewHandle } from '../types/workspace';
import { ADJUSTMENT_DEFAULTS } from '../lib/applyAdjustments';
import { useImageEditGuard } from './useImageEditGuard';
import type { useImageImport } from './useImageImport';
import type { useImageCanvas } from './useImageCanvas';
import type { useProcessingState } from './useProcessingState';
import type { useQuantize } from './useQuantize';
import { canvasToPngBlob, decodeBlobPixels, pixelsToCanvas } from './canvasTools';
import { createHistoryImageUrl } from '../lib/historyImageBlobs';
import {
    recordHistoryOp,
    recordTextTouchUp,
    recordTouchUpTool,
    type HistoryOp,
    type TextTouchUp,
    type TouchUpEditTool,
} from '../lib/historySteps';
import { resampleImage, type ResizeMode } from '../lib/resample';
import { turnPixels, type ImageTurn } from '../lib/turnImage';
import { NARROW_MERGE_TOO_LARGE } from '../lib/narrowRegionMerge';
import type { MessageCode, NarrowMergeSettings, ProgressStep, ThresholdCapture } from '../types';
import { messageCode } from '../lib/messageCode.ts';
import { failureText } from '../lib/failureMessage.ts';
import { afterNextPaint, nextFrameOrTask, yieldToEventLoop } from '../lib/yield';

/** Lets strokes still being saved land as their own steps, and waits for the image they made. */
export async function settleTouchUpsBeforeCapture(preview: CanvasPreviewHandle) {
    await preview.settleTouchUps?.();
    // Let React render the image those saves committed before taking the guard.
    await afterNextPaint();
}

interface Params {
    imageSrc: string | null;
    workspaceLock?: { readonly current: boolean };
    imageCanvasLoading: boolean;
    canvasPreviewRef: RefObject<CanvasPreviewHandle | null>;
    inputRef: RefObject<HTMLInputElement | null>;
    importFile: ReturnType<typeof useImageImport>['importFile'];
    cancelPendingImport: () => void;
    prepareImageCanvas: ReturnType<typeof useImageCanvas>['prepareImageCanvas'];
    invalidate: () => void;
    setImage: (url: string, pushHistory: boolean) => void;
    /** A new image, the sample or none starts a new project: history starts again from it. */
    startImage: (url: string | null) => void;
    clearCurrent: () => void;
    /** Takes back `clearCurrent`. */
    restoreRemoved: () => void;
    /** The live adjustments, which threshold captures read. */
    adjustments: Record<string, number>;
    resetTouchUp: () => void;
    setAdjustments: (values: Record<string, number>) => void;
    resetAdjustmentsPanel: () => void;
    exitCrop: () => void;
    processing: ReturnType<typeof useProcessingState>;
    setProcessingStep: (step: ProgressStep) => void;
    quantize: ReturnType<typeof useQuantize>['applyQuantize'];
    /** A new image or project, the sample, or Remove image replaces the workspace. */
    onWorkspaceReplaced?: () => void;
}

/** Own the edit lifecycle without changing image history or the shared canvas cache. */
export function useImageEditingActions({
    imageSrc,
    workspaceLock,
    imageCanvasLoading,
    canvasPreviewRef,
    inputRef,
    importFile,
    cancelPendingImport,
    prepareImageCanvas,
    invalidate,
    setImage,
    startImage,
    clearCurrent,
    restoreRemoved,
    adjustments,
    resetTouchUp,
    setAdjustments,
    resetAdjustmentsPanel,
    exitCrop,
    processing,
    setProcessingStep,
    quantize,
    onWorkspaceReplaced,
}: Params) {
    const { t } = useTranslation('common');
    const processingActive =
        processing.isQuantizing || processing.isDedithering || processing.isCleaningColors;
    const beginGuardedEdit = useImageEditGuard(imageSrc, processingActive);
    const beginSourceEdit = useImageEditGuard(imageSrc, false);
    // Synchronous ownership closes the gap before React renders the processing flag.
    const operation = useRef({ busy: false, generation: 0 });
    // Cancel Crop ends the crop session, so a crop still encoding cannot land afterwards.
    const cropSession = useRef(0);
    const waitingForStrokes = useRef<Promise<unknown> | null>(null);
    const editRead = useRef<Promise<void> | null>(null);
    const beginEdit = () => {
        if (operation.current.busy || workspaceLock?.current) return null;
        const current = beginGuardedEdit();
        if (!current) return null;
        const generation = operation.current.generation;
        return () =>
            current() &&
            // Landing now would replace the image a stroke, and the edit waiting for it, belong to.
            !waitingForStrokes.current &&
            !workspaceLock?.current &&
            !operation.current.busy &&
            generation === operation.current.generation;
    };
    // Edits that wait for a pending stroke run on after it lands, so the image they start from
    // is the latest one, not the one this render saw.
    const latestImageSrc = useRef(imageSrc);
    latestImageSrc.current = imageSrc;
    const latestCanvasLoading = useRef(imageCanvasLoading);
    latestCanvasLoading.current = imageCanvasLoading;
    // Images added with `pushImage`, counted at once and as rendered: apart, one has yet to render.
    const pushes = useRef(0);
    const [renderedPushes, setRenderedPushes] = useState(0);
    const latestRenderedPushes = useRef(renderedPushes);
    latestRenderedPushes.current = renderedPushes;
    const pushUnrendered = () => pushes.current !== latestRenderedPushes.current;
    /** For input that arrives before the processing state renders. */
    const isProcessingLocked = () => operation.current.busy;
    const beginProcessingEdit = () => {
        if (latestCanvasLoading.current || !beginEdit() || !latestImageSrc.current) return null;
        operation.current.busy = true;
        const generation = ++operation.current.generation;
        cancelPendingImport();
        // Now, not when the processing state renders: the edit may read the image before that.
        canvasPreviewRef.current?.dropUnsavedTouchUps?.();
        const current = beginSourceEdit()!;
        // This operation owns the lock; setting its own processing flag must not cancel it.
        return () => current() && generation === operation.current.generation;
    };
    const endProcessingEdit = () => {
        operation.current.busy = false;
        operation.current.generation++;
    };
    const settlePendingTouchUps = async () => {
        const preview = canvasPreviewRef.current;
        while (preview?.hasPendingTouchUps?.()) await settleTouchUpsBeforeCapture(preview);
    };
    // While an edit waits for strokes, or Apply adjustments renders, the edit controls, history
    // and touch-up input are paused and slider commits are ignored, so nothing changes the image
    // or the adjustments in between. Touch-up saves already queued still land.
    const [editsPaused, setEditsPaused] = useState(false);
    const pauses = useRef(0);
    const pausesStarted = useRef(0);
    const whileEditsPaused = async <T>(work: () => Promise<T>): Promise<T> => {
        pauses.current++;
        pausesStarted.current++;
        setEditsPaused(true);
        try {
            return await work();
        } finally {
            if (--pauses.current === 0) setEditsPaused(false);
        }
    };
    const areEditsPaused = () => pauses.current > 0;
    /** How many times edits have been paused, to tell whether one started since. */
    const editPauses = () => pausesStarted.current;
    /** Keeps the 2D view until the edit that `started` resolves for has read the image. */
    const holdView = (started: Promise<unknown>) => {
        // It reads the image in the next frame.
        const read = started.then(afterNextPaint).then(() => {
            if (editRead.current === read) editRead.current = null;
        });
        editRead.current = read;
    };
    /**
     * Takes an edit guard with `begin` once strokes still being saved are in history: starting
     * first would refuse them, and the user would lose them. `needsImage` also waits for an image
     * that is still decoding.
     */
    const beginSettled = async (begin: () => (() => boolean) | null, needsImage = false) => {
        if (operation.current.busy) return null;
        const preview = canvasPreviewRef.current;
        // A stroke just saved counts too: the edit would be dropped before its image is ready.
        const unsettled =
            pushUnrendered() ||
            preview?.hasPendingTouchUps?.() ||
            (needsImage && latestCanvasLoading.current);
        if (!preview || !unsettled) {
            const current = begin();
            if (current) holdView(Promise.resolve());
            return current;
        }
        // An import already loading must not replace the image this edit waits for.
        cancelPendingImport();
        const waiting = whileEditsPaused(async () => {
            // A stroke finished during a round starts another.
            for (let saves; saves !== preview.settleTouchUps?.(); ) {
                saves = preview.settleTouchUps?.();
                await settleTouchUpsBeforeCapture(preview);
                while (pushUnrendered() || latestCanvasLoading.current) await afterNextPaint();
            }
            return begin();
        });
        waitingForStrokes.current = waiting;
        holdView(waiting);
        try {
            return await waiting;
        } finally {
            if (waitingForStrokes.current === waiting) waitingForStrokes.current = null;
        }
    };
    /**
     * Null unless an edit waits for strokes or has yet to read the image; otherwise resolves once
     * it has. Leaving 2D sooner would drop the stroke and the edit.
     */
    const waitingEditRead = () => editRead.current;
    const beginSettledProcessingEdit = () => beginSettled(beginProcessingEdit, true);
    /** Adds an image to the history; a waiting edit does not start until it has rendered. */
    const pushImage = (url: string) => {
        setRenderedPushes(++pushes.current);
        setImage(url, true);
    };
    const commit = (blob: Blob, op?: HistoryOp) => {
        const url = createHistoryImageUrl(blob);
        if (op) recordHistoryOp(url, latestImageSrc.current, op);
        invalidate();
        pushImage(url);
        return url;
    };
    /** Commits an image that has the live adjustments baked in, and resets their controls. */
    const commitBaked = (blob: Blob, op?: HistoryOp) => {
        commit(blob, op);
        setAdjustments(ADJUSTMENT_DEFAULTS);
        resetAdjustmentsPanel();
    };
    const handleFiles = async (file?: File) => {
        const current = beginEdit();
        if (!file || !current) return;
        await importFile(file, imageSrc !== null, (url, canvas, sourceFile) => {
            if (!current()) {
                URL.revokeObjectURL(url);
                return;
            }
            resetTouchUp();
            invalidate();
            prepareImageCanvas(url, canvas, sourceFile);
            startImage(url);
            onWorkspaceReplaced?.();
        });
    };
    /** Loads a bundled image, such as the start screen's sample, as a committed image change. */
    const loadBundledImage = (src: string) => {
        if (!beginEdit()) return;
        resetTouchUp();
        invalidate();
        startImage(src);
        onWorkspaceReplaced?.();
    };
    const clearImage = () => {
        if (!beginEdit()) return;
        resetTouchUp();
        clearCurrent();
        onWorkspaceReplaced?.();
        if (inputRef.current) inputRef.current.value = '';
    };
    /** Brings the removed image back. False when another edit holds the workspace. */
    const restoreImage = () => {
        if (!beginEdit()) return false;
        restoreRemoved();
        return true;
    };
    /** Starts over without an image. False when another edit holds the workspace. */
    const startEmptyProject = () => {
        if (!beginEdit()) return false;
        resetTouchUp();
        invalidate();
        startImage(null);
        setAdjustments(ADJUSTMENT_DEFAULTS);
        resetAdjustmentsPanel();
        onWorkspaceReplaced?.();
        return true;
    };
    // Everything else waits until the resized image lands: an edit made meanwhile would start from
    // the image before the resize, and one of the two would be lost.
    const resizeCurrentImage = (target: { width: number; height: number }, mode: ResizeMode) =>
        whileEditsPaused(async () => {
            // A stroke still being saved lands as its own step first, so the resize reads the
            // image its history step is recorded from.
            const current = await beginSettled(beginEdit);
            if (!current || !canvasPreviewRef.current || !latestImageSrc.current) return;
            try {
                const sourceBlob = await canvasPreviewRef.current.exportImageBlob();
                if (!current()) return;
                if (!sourceBlob) throw new Error('The image could not be encoded');
                const data = await decodeBlobPixels(sourceBlob);
                if (!current()) return;
                // Resize only shrinks.
                if (target.width > data.width || target.height > data.height) return;
                if (target.width === data.width && target.height === data.height) return;
                // Kromacut's own resamplers give the same pixels in every browser.
                const pixels = await resampleImage(data, target.width, target.height, mode, {
                    yieldNow: yieldToEventLoop,
                });
                if (!current()) return;
                const canvas = pixelsToCanvas(
                    pixels.buffer as ArrayBuffer,
                    target.width,
                    target.height
                );
                const blob = await canvasToPngBlob(canvas);
                canvas.width = canvas.height = 1;
                if (!current()) return;
                if (!blob) throw new Error('The resized image could not be encoded');
                commit(blob, {
                    type: 'resize',
                    width: target.width,
                    height: target.height,
                    mode,
                });
            } catch (error) {
                if (current()) {
                    console.warn('Image resize failed', error);
                    alert(failureText(t('app.resizeFailed'), error, t));
                }
            }
        });
    const commitAdjustedImage = (blob: Blob, op?: HistoryOp) => {
        if (!beginEdit()) return false;
        commitBaked(blob, op);
        return true;
    };
    // Apply renders in the background, and starts from the image that touch-up saves already
    // queued leave as their own Undo steps.
    const bakeAdjustments = async (values: Record<string, number>) => {
        if (!canvasPreviewRef.current || operation.current.busy) return;
        await whileEditsPaused(async () => {
            let current: (() => boolean) | null = null;
            try {
                current = await beginSettled(beginEdit);
                if (!current || !canvasPreviewRef.current) return;
                const blob = await canvasPreviewRef.current.exportAdjustedImageBlob?.(values);
                if (!blob || !current()) return;
                commitAdjustedImage(blob, { type: 'adjust', adjustments: values });
            } catch (error) {
                if (current?.()) {
                    console.warn('Bake adjustments failed', error);
                    alert(t('workspace:adjustmentsPanel.applyRenderFailed'));
                }
            }
        });
    };
    /** Null when aborted or superseded; the caller's guard reopens the session then. */
    const captureThresholdSnapshot = async (
        signal: AbortSignal
    ): Promise<ThresholdCapture | null> => {
        if (!canvasPreviewRef.current || signal.aborted) return null;
        await settlePendingTouchUps();
        if (signal.aborted) return null;
        const current = beginEdit();
        if (!current) return { error: 'busy' };
        // The adjustments the capture renders with, recorded with the threshold step.
        const captured = { ...adjustments };
        const image = await canvasPreviewRef.current?.captureEditedImage(signal);
        if (signal.aborted) return null;
        if (!current()) return { error: 'busy' };
        return image ? { image, adjustments: captured } : { error: 'empty' };
    };
    const encodeCrop = async () => {
        const session = cropSession.current;
        await settlePendingTouchUps();
        if (session !== cropSession.current) return;
        const current = beginEdit();
        if (!current || !canvasPreviewRef.current) return;
        const crop = await canvasPreviewRef.current.exportCroppedImage().catch((error) => {
            console.warn('Crop failed', error);
            return null;
        });
        if (!current() || session !== cropSession.current) return;
        if (!crop) {
            alert(t('workspace:projects.actionFailed'));
            return;
        }
        commit(crop.blob, { type: 'crop', ...crop.rect });
        exitCrop();
    };
    const savingCrop = useRef<Promise<void> | null>(null);
    const stopCropPause = useRef<(() => void) | null>(null);
    const saveCrop = () => {
        // Other edits wait for the crop, like for a resize, until it lands or is canceled.
        const saving = whileEditsPaused(() =>
            Promise.race([
                encodeCrop(),
                new Promise<void>((resolve) => (stopCropPause.current = resolve)),
            ])
        ).finally(() => {
            if (savingCrop.current === saving) savingCrop.current = null;
        });
        savingCrop.current = saving;
        return saving;
    };
    const cancelCrop = () => {
        cropSession.current++;
        stopCropPause.current?.();
        exitCrop();
    };
    /** Closes Crop. One that is still being saved lands first; null when there is none. */
    const leaveCrop = () => {
        const saving = savingCrop.current;
        const session = cropSession.current;
        // Crop can be closed and opened again before the save is done.
        const close = () => {
            if (session === cropSession.current) cancelCrop();
        };
        if (saving) return saving.then(close, close);
        cancelCrop();
        return null;
    };
    const runTurn = async (turn: ImageTurn) => {
        await settlePendingTouchUps();
        const current = beginEdit();
        const pixels = current && canvasPreviewRef.current?.readImageData();
        if (!pixels) return;
        const { data, width, height } = turnPixels(pixels, turn);
        const canvas = pixelsToCanvas(data.buffer as ArrayBuffer, width, height);
        const blob = await canvasToPngBlob(canvas);
        if (!current()) return;
        if (!blob) throw new Error('The turned image could not be encoded');
        const url = createHistoryImageUrl(blob);
        recordHistoryOp(url, latestImageSrc.current, { type: turn });
        invalidate();
        // Shared at once, so the next turn need not wait for the image to load.
        prepareImageCanvas(url, canvas);
        pushImage(url);
        await afterNextPaint();
    };
    const latestTurn = useRef(runTurn);
    latestTurn.current = runTurn;
    const turnQueue = useRef(Promise.resolve());
    const turnsWaiting = useRef(0);
    /** Resolves once the turns asked for so far are done; null when there are none. */
    const waitingTurns = () => (turnsWaiting.current ? turnQueue.current : null);
    /** Rotates or mirrors the image. Quick clicks wait for each other, so two make a half turn. */
    const turnImage = (turn: ImageTurn) => {
        turnsWaiting.current++;
        turnQueue.current = turnQueue.current
            .then(() => latestTurn.current(turn))
            .catch((error: unknown) => {
                console.warn('Image could not be turned', error);
                alert(t('workspace:projects.actionFailed'));
            })
            .finally(() => {
                turnsWaiting.current--;
            });
    };
    // CanvasPreview already binds asynchronous strokes to their source and tool session.
    const touchUpGeneration = operation.current.generation;
    const commitTouchUp = (blob: Blob, tool: TouchUpEditTool, text?: TextTouchUp) => {
        if (
            processingActive ||
            operation.current.busy ||
            touchUpGeneration !== operation.current.generation
        )
            return;
        const url = commit(blob);
        recordTouchUpTool(url, tool);
        if (text) recordTextTouchUp(url, text);
        return url;
    };
    const applyQuantize: Params['quantize'] = async (canvasRef, chosenAlgorithm) => {
        const current = await beginSettledProcessingEdit();
        if (!current) return;
        processing.setIsQuantizing(true);
        processing.setProcessingLabel(messageCode('messages:progress.quantize'));
        setProcessingStep({
            stepIndex: 1,
            stepCount: 5,
            label: messageCode('messages:progress.loadImage'),
            stepProgress: 0,
        });
        processing.setProcessingProgress(0);
        processing.setProcessingIndeterminate(false);
        try {
            await nextFrameOrTask();
            if (current()) await quantize(canvasRef, chosenAlgorithm);
        } catch (error) {
            console.warn('Quantize failed', error);
            if (current()) alert(failureText(t('app.quantizeFailed'), error, t));
        } finally {
            endProcessingEdit();
            processing.setIsQuantizing(false);
            processing.setProcessingProgress(1);
            processing.setProcessingIndeterminate(false);
        }
    };
    const setToolWorking = (
        setFlag: (working: boolean) => void,
        working: boolean,
        processingLabel: MessageCode,
        stepLabel = processingLabel
    ) => {
        setFlag(working);
        if (working) {
            processing.setProcessingLabel(processingLabel);
            setProcessingStep({ stepIndex: 1, stepCount: 1, label: stepLabel, stepProgress: 0 });
            processing.setProcessingProgress(0);
            processing.setProcessingIndeterminate(false);
        } else {
            endProcessingEdit();
        }
    };
    /**
     * Merges regions too narrow for the nozzle line at full resolution (the nozzle preview's
     * Apply). It owns the image-edit lock like Merge small colors, so it waits for Quantize or
     * Dedither and they wait for it. The live adjustments are baked in, as with Apply in the
     * adjustments panel, and the result is one history entry, so one Undo restores the image.
     */
    const mergeNarrowRegions = async (settings: NarrowMergeSettings) => {
        if (!canvasPreviewRef.current?.mergeNarrowRegions) return;
        const current = await beginSettledProcessingEdit();
        if (!current) return;
        const label = messageCode('messages:progress.mergeNarrowRegions');
        // The adjustments the merge bakes in, recorded with its history step.
        const baked = { ...adjustments };
        const controller = new AbortController();
        setToolWorking(processing.setIsCleaningColors, true, label);
        processing.setProcessingIndeterminate(true);
        try {
            await nextFrameOrTask();
            if (!current()) return;
            const result = await canvasPreviewRef.current?.mergeNarrowRegions?.(
                settings,
                controller.signal
            );
            if (!current() || !result) return;
            if (!result.image) {
                alert(t('workspace:nozzlePreview.mergeNothing'));
                return;
            }
            commitBaked(result.image, { type: 'narrowMerge', adjustments: baked, ...settings });
        } catch (error) {
            if (!current()) return;
            console.warn('Merging narrow regions failed', error);
            alert(
                t(
                    error instanceof Error && error.message === NARROW_MERGE_TOO_LARGE
                        ? 'workspace:nozzlePreview.mergeTooLargeAlert'
                        : 'workspace:nozzlePreview.mergeFailed'
                )
            );
        } finally {
            controller.abort();
            processing.setProcessingIndeterminate(false);
            setToolWorking(processing.setIsCleaningColors, false, label);
        }
    };
    const onDeditherWorkingChange = (working: boolean) =>
        setToolWorking(
            processing.setIsDedithering,
            working,
            messageCode('messages:progress.dedither'),
            messageCode('messages:progress.deditherPass', { pass: 1 })
        );
    /** Clean edges and Merge small colors own the edit lock like Dedither does. */
    const onColorCleanupWorkingChange = (working: boolean, label: MessageCode) =>
        setToolWorking(processing.setIsCleaningColors, working, label);
    return {
        beginEdit,
        beginProcessingEdit,
        beginSettledProcessingEdit,
        endProcessingEdit,
        isProcessingLocked,
        pushImage,
        commitBaked,
        handleFiles,
        clearImage,
        restoreImage,
        startEmptyProject,
        loadBundledImage,
        resizeCurrentImage,
        bakeAdjustments,
        editsPaused,
        areEditsPaused,
        pushUnrendered,
        editPauses,
        waitingEditRead,
        waitingTurns,
        captureThresholdSnapshot,
        commitAdjustedImage,
        saveCrop,
        cancelCrop,
        leaveCrop,
        turnImage,
        commitTouchUp,
        applyQuantize,
        onDeditherWorkingChange,
        onColorCleanupWorkingChange,
        mergeNarrowRegions,
    };
}
