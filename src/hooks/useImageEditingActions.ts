import { useRef, useState, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import type { CanvasPreviewHandle } from '../types/workspace';
import { ADJUSTMENT_DEFAULTS } from '../lib/applyAdjustments';
import { decodeImage } from '../lib/decodeImage';
import { useImageEditGuard } from './useImageEditGuard';
import type { useImageImport } from './useImageImport';
import type { useImageCanvas } from './useImageCanvas';
import type { useProcessingState } from './useProcessingState';
import type { useQuantize } from './useQuantize';
import { canvasToPngBlob, pixelsToCanvas } from './canvasTools';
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
import { afterNextPaint, nextAnimationFrame, yieldToEventLoop } from '../lib/yield';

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
    const beginEdit = () => {
        if (operation.current.busy || workspaceLock?.current) return null;
        const current = beginGuardedEdit();
        if (!current) return null;
        const generation = operation.current.generation;
        return () =>
            current() &&
            !workspaceLock?.current &&
            !operation.current.busy &&
            generation === operation.current.generation;
    };
    const beginProcessingEdit = () => {
        if (imageCanvasLoading || !beginEdit() || !imageSrc) return null;
        operation.current.busy = true;
        const generation = ++operation.current.generation;
        cancelPendingImport();
        const current = beginSourceEdit()!;
        // This operation owns the lock; setting its own processing flag must not cancel it.
        return () => current() && generation === operation.current.generation;
    };
    const endProcessingEdit = () => {
        operation.current.busy = false;
        operation.current.generation++;
    };
    // Edits that wait for a pending stroke run on after it lands, so the image they start from
    // is the latest one, not the one this render saw.
    const latestImageSrc = useRef(imageSrc);
    latestImageSrc.current = imageSrc;
    const commit = (blob: Blob, op?: HistoryOp) => {
        const url = createHistoryImageUrl(blob);
        if (op) recordHistoryOp(url, latestImageSrc.current, op);
        invalidate();
        setImage(url, true);
        return url;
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
    const resizeCurrentImage = async (
        target: { width: number; height: number },
        mode: ResizeMode
    ) => {
        // A stroke still being saved lands as its own step first, so the resize reads the
        // image its history step is recorded from.
        const preview = canvasPreviewRef.current;
        if (preview?.hasPendingTouchUps?.()) await settleTouchUpsBeforeCapture(preview);
        const current = beginEdit();
        if (!current || !canvasPreviewRef.current || !imageSrc) return;
        let sourceUrl: string | null = null;
        try {
            const sourceBlob = await canvasPreviewRef.current.exportImageBlob();
            if (!sourceBlob || !current()) return;
            sourceUrl = URL.createObjectURL(sourceBlob);
            const img = await decodeImage(sourceUrl);
            if (!img || !current()) return;
            // Resize only shrinks.
            if (target.width > img.naturalWidth || target.height > img.naturalHeight) return;
            if (target.width === img.naturalWidth && target.height === img.naturalHeight) return;
            const source = document.createElement('canvas');
            source.width = img.naturalWidth;
            source.height = img.naturalHeight;
            const sourceCtx = source.getContext('2d');
            if (!sourceCtx) return;
            sourceCtx.drawImage(img, 0, 0, source.width, source.height);
            const data = sourceCtx.getImageData(0, 0, source.width, source.height);
            source.width = source.height = 1;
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
            if (blob && current())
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
        } finally {
            if (sourceUrl) URL.revokeObjectURL(sourceUrl);
        }
    };
    const commitAdjustedImage = (blob: Blob, op?: HistoryOp) => {
        if (!beginEdit()) return false;
        commit(blob, op);
        setAdjustments(ADJUSTMENT_DEFAULTS);
        resetAdjustmentsPanel();
        return true;
    };
    // Apply renders in the background. Until it lands, the adjustment controls and touch-up
    // input are paused and slider commits are ignored, so a change made meanwhile is not baked
    // over and then reset with the panel. Touch-up saves already queued land first, as their
    // own Undo steps, and Apply starts from the image they leave.
    const [bakingAdjustments, setBakingAdjustments] = useState(false);
    const baking = useRef(0);
    const bakeAdjustments = async (values: Record<string, number>) => {
        const preview = canvasPreviewRef.current;
        if (!preview || operation.current.busy) return;
        baking.current++;
        setBakingAdjustments(true);
        let current: (() => boolean) | null = null;
        try {
            if (preview.hasPendingTouchUps?.()) await settleTouchUpsBeforeCapture(preview);
            current = beginEdit();
            if (!current || !canvasPreviewRef.current) return;
            const blob = await canvasPreviewRef.current.exportAdjustedImageBlob?.(values);
            if (!blob || !current()) return;
            commitAdjustedImage(blob, { type: 'adjust', adjustments: values });
        } catch (error) {
            if (current?.()) {
                console.warn('Bake adjustments failed', error);
                alert(t('workspace:adjustmentsPanel.applyRenderFailed'));
            }
        } finally {
            if (--baking.current === 0) setBakingAdjustments(false);
        }
    };
    /** Null when aborted or superseded; the caller's guard reopens the session then. */
    const captureThresholdSnapshot = async (
        signal: AbortSignal
    ): Promise<ThresholdCapture | null> => {
        const preview = canvasPreviewRef.current;
        if (!preview || signal.aborted) return null;
        if (preview.hasPendingTouchUps?.()) await settleTouchUpsBeforeCapture(preview);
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
    /** True while an Apply is rendering; slider commits wait for it. */
    const isBakingAdjustments = () => baking.current > 0;
    const saveCrop = async () => {
        const session = cropSession.current;
        const preview = canvasPreviewRef.current;
        if (preview?.hasPendingTouchUps?.()) await settleTouchUpsBeforeCapture(preview);
        if (session !== cropSession.current) return;
        const current = beginEdit();
        if (!current || !canvasPreviewRef.current) return;
        const crop = await canvasPreviewRef.current.exportCroppedImage();
        if (!crop || !current() || session !== cropSession.current) return;
        commit(crop.blob, { type: 'crop', ...crop.rect });
        exitCrop();
    };
    const cancelCrop = () => {
        cropSession.current++;
        exitCrop();
    };
    const runTurn = async (turn: ImageTurn) => {
        const preview = canvasPreviewRef.current;
        if (preview?.hasPendingTouchUps?.()) await settleTouchUpsBeforeCapture(preview);
        const current = beginEdit();
        const pixels = current && canvasPreviewRef.current?.readImageData();
        if (!pixels) return;
        const { data, width, height } = turnPixels(pixels, turn);
        const canvas = pixelsToCanvas(data.buffer as ArrayBuffer, width, height);
        const blob = await canvasToPngBlob(canvas);
        if (!blob || !current()) return;
        const url = createHistoryImageUrl(blob);
        recordHistoryOp(url, latestImageSrc.current, { type: turn });
        invalidate();
        // Shared at once, so the next turn need not wait for the image to load.
        prepareImageCanvas(url, canvas);
        setImage(url, true);
        await afterNextPaint();
    };
    const latestTurn = useRef(runTurn);
    latestTurn.current = runTurn;
    const turnQueue = useRef(Promise.resolve());
    /** Rotates or mirrors the image. Quick clicks wait for each other, so two make a half turn. */
    const turnImage = (turn: ImageTurn) => {
        turnQueue.current = turnQueue.current
            .then(() => latestTurn.current(turn))
            .catch((error: unknown) => console.warn('Image could not be turned', error));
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
        const current = beginProcessingEdit();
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
            await nextAnimationFrame();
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
        const preview = canvasPreviewRef.current;
        if (!preview?.mergeNarrowRegions) return;
        if (preview.hasPendingTouchUps?.()) await settleTouchUpsBeforeCapture(preview);
        const current = beginProcessingEdit();
        if (!current) return;
        const label = messageCode('messages:progress.mergeNarrowRegions');
        // The adjustments the merge bakes in, recorded with its history step.
        const baked = { ...adjustments };
        const controller = new AbortController();
        setToolWorking(processing.setIsCleaningColors, true, label);
        processing.setProcessingIndeterminate(true);
        try {
            await nextAnimationFrame();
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
            commit(result.image, { type: 'narrowMerge', adjustments: baked, ...settings });
            setAdjustments(ADJUSTMENT_DEFAULTS);
            resetAdjustmentsPanel();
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
        endProcessingEdit,
        handleFiles,
        clearImage,
        restoreImage,
        startEmptyProject,
        loadBundledImage,
        resizeCurrentImage,
        bakeAdjustments,
        bakingAdjustments,
        isBakingAdjustments,
        captureThresholdSnapshot,
        commitAdjustedImage,
        saveCrop,
        cancelCrop,
        turnImage,
        commitTouchUp,
        applyQuantize,
        onDeditherWorkingChange,
        onColorCleanupWorkingChange,
        mergeNarrowRegions,
    };
}
