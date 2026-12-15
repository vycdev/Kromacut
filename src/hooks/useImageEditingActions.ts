import { useRef, useState, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import type { CanvasPreviewHandle } from '../components/CanvasPreview';
import { ADJUSTMENT_DEFAULTS } from '../lib/applyAdjustments';
import { decodeImage } from '../lib/decodeImage';
import { calculateImageResizeDimensions } from '../lib/imageResize';
import { useImageEditGuard } from './useImageEditGuard';
import type { useImageImport } from './useImageImport';
import type { useImageCanvas } from './useImageCanvas';
import type { useProcessingState } from './useProcessingState';
import type { useQuantize } from './useQuantize';
import { canvasToPngBlob } from './canvasTools';
import { createHistoryImageUrl } from '../lib/historyImageBlobs';
import { NARROW_MERGE_TOO_LARGE } from '../lib/narrowRegionMerge';
import type { NarrowMergeSettings, ThresholdCapture } from '../types';

async function settleTouchUpsBeforeCapture(preview: CanvasPreviewHandle) {
    await preview.settleTouchUps?.();
    // Let React render the image those saves committed before taking the guard.
    await new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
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
    clearCurrent: () => void;
    resetTouchUp: () => void;
    setAdjustments: (values: Record<string, number>) => void;
    resetAdjustmentsPanel: () => void;
    exitCrop: () => void;
    processing: ReturnType<typeof useProcessingState>;
    setProcessingStep: (step: {
        stepIndex: number;
        stepCount: number;
        label?: string;
        stepProgress?: number;
    }) => void;
    quantize: ReturnType<typeof useQuantize>['applyQuantize'];
    /** A new image, the sample, or Remove image replaces the workspace. */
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
    clearCurrent,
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
    const commit = (blob: Blob) => {
        const url = createHistoryImageUrl(blob);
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
            setImage(url, true);
            onWorkspaceReplaced?.();
        });
    };
    /** Loads a bundled image, such as the start screen's sample, as a committed image change. */
    const loadBundledImage = (src: string) => {
        if (!beginEdit()) return;
        resetTouchUp();
        invalidate();
        setImage(src, true);
        onWorkspaceReplaced?.();
    };
    const clearImage = () => {
        if (!beginEdit()) return;
        resetTouchUp();
        clearCurrent();
        onWorkspaceReplaced?.();
        if (inputRef.current) inputRef.current.value = '';
    };
    const resizeCurrentImage = async (percent: number) => {
        const current = beginEdit();
        if (!current || !canvasPreviewRef.current || !imageSrc) return;
        let sourceUrl: string | null = null;
        try {
            const sourceBlob = await canvasPreviewRef.current.exportImageBlob();
            if (!sourceBlob || !current()) return;
            sourceUrl = URL.createObjectURL(sourceBlob);
            const img = await decodeImage(sourceUrl);
            if (!img || !current()) return;
            const target = calculateImageResizeDimensions(
                img.naturalWidth,
                img.naturalHeight,
                percent
            );
            if (target.width >= img.naturalWidth && target.height >= img.naturalHeight) return;
            const canvas = document.createElement('canvas');
            canvas.width = target.width;
            canvas.height = target.height;
            const ctx = canvas.getContext('2d');
            if (!ctx) return;
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(img, 0, 0, target.width, target.height);
            const blob = await canvasToPngBlob(canvas);
            if (blob && current()) commit(blob);
        } catch (error) {
            if (current()) {
                console.warn('Image resize failed', error);
                alert(t('app.resizeFailed'));
            }
        } finally {
            if (sourceUrl) URL.revokeObjectURL(sourceUrl);
        }
    };
    const commitAdjustedImage = (blob: Blob) => {
        if (!beginEdit()) return false;
        commit(blob);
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
            commitAdjustedImage(blob);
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
        const image = await canvasPreviewRef.current?.captureEditedImage(signal);
        if (signal.aborted) return null;
        if (!current()) return { error: 'busy' };
        return image ? { image } : { error: 'empty' };
    };
    /** True while an Apply is rendering; slider commits wait for it. */
    const isBakingAdjustments = () => baking.current > 0;
    const saveCrop = async () => {
        const current = beginEdit();
        if (!current || !canvasPreviewRef.current) return;
        const session = cropSession.current;
        const blob = await canvasPreviewRef.current.exportCroppedImage();
        if (!blob || !current() || session !== cropSession.current) return;
        commit(blob);
        exitCrop();
    };
    const cancelCrop = () => {
        cropSession.current++;
        exitCrop();
    };
    // CanvasPreview already binds asynchronous strokes to their source and tool session.
    const touchUpGeneration = operation.current.generation;
    const commitTouchUp = (blob: Blob) => {
        if (
            processingActive ||
            operation.current.busy ||
            touchUpGeneration !== operation.current.generation
        )
            return;
        return commit(blob);
    };
    const applyQuantize: Params['quantize'] = async (canvasRef) => {
        const current = beginProcessingEdit();
        if (!current) return;
        processing.setIsQuantizing(true);
        processing.setProcessingLabel('Quantizing...');
        setProcessingStep({
            stepIndex: 1,
            stepCount: 5,
            label: 'Loading image data',
            stepProgress: 0,
        });
        processing.setProcessingProgress(0);
        processing.setProcessingIndeterminate(false);
        try {
            await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
            if (current()) await quantize(canvasRef);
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
        processingLabel: string,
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
        const label = 'Merging narrow regions';
        const controller = new AbortController();
        setToolWorking(processing.setIsCleaningColors, true, label);
        processing.setProcessingIndeterminate(true);
        try {
            await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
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
            commit(result.image);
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
            'Dedithering...',
            'Dedithering pass 1'
        );
    /** Clean edges and Merge small colors own the edit lock like Dedither does. */
    const onColorCleanupWorkingChange = (working: boolean, label: string) =>
        setToolWorking(processing.setIsCleaningColors, working, label);
    return {
        beginEdit,
        beginProcessingEdit,
        endProcessingEdit,
        handleFiles,
        clearImage,
        loadBundledImage,
        resizeCurrentImage,
        bakeAdjustments,
        bakingAdjustments,
        isBakingAdjustments,
        captureThresholdSnapshot,
        commitAdjustedImage,
        saveCrop,
        cancelCrop,
        commitTouchUp,
        applyQuantize,
        onDeditherWorkingChange,
        onColorCleanupWorkingChange,
        mergeNarrowRegions,
    };
}
