/**
 * The Image colors cleanup actions: Clean edges and Merge small colors.
 *
 * Both work on the current reduced image in a worker and commit one image-history entry, so one
 * Undo restores the image. The Merge small colors helper's preview count comes from a separate
 * statistics job that runs while the helper is open.
 */

import { useCallback, useEffect, useMemo, useState, type RefObject } from 'react';
import type { CanvasPreviewHandle } from '../components/CanvasPreview';
import { decodeImage } from '../lib/decodeImage';
import { COLOR_CLEANUP_MAX_COLORS, type EdgeCleanStats } from '../lib/edgeClean';
import { createHistoryImageUrl } from '../lib/historyImageBlobs';
import {
    planMergeSmallColors,
    type MergeColorStats,
    type MergeSmallColorsPlan,
} from '../lib/mergeSmallColors';
import { useColorCleanupWorker } from './useColorCleanupWorker';

export const MERGE_THRESHOLD_DEFAULT = 0.5;
export const MERGE_THRESHOLD_MIN = 0.01;
export const MERGE_THRESHOLD_MAX = 10;

interface SwatchLike {
    a: number;
}

interface Params {
    imageSrc: string | null;
    imageCanvas: HTMLCanvasElement | null;
    swatches: readonly SwatchLike[];
    swatchesLoading: boolean;
    /** Crop mode, a load, or another edit in progress. */
    blocked: boolean;
    canvasPreviewRef: RefObject<CanvasPreviewHandle | null>;
    beginProcessingEdit: () => (() => boolean) | null;
    onWorkingChange: (working: boolean, label: string) => void;
    onProgress: (fraction: number) => void;
    commitImage: (url: string) => void;
}

export type ColorCleanupUnavailable = 'noImage' | 'tooManyColors' | 'tooFewColors' | null;

export interface CleanEdgesResult extends EdgeCleanStats {
    /** The image this result produced; the note hides once the image changes (Undo, edits). */
    url: string;
}

async function readImagePixels(blob: Blob) {
    const url = URL.createObjectURL(blob);
    try {
        const img = await decodeImage(url);
        if (!img) return null;
        const w = img.naturalWidth;
        const h = img.naturalHeight;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return null;
        ctx.drawImage(img, 0, 0);
        return { canvas, ctx, data: ctx.getImageData(0, 0, w, h) };
    } finally {
        URL.revokeObjectURL(url);
    }
}

async function encodePixels(
    canvas: HTMLCanvasElement,
    ctx: CanvasRenderingContext2D,
    pixels: ArrayBuffer
) {
    const out = new ImageData(new Uint8ClampedArray(pixels), canvas.width, canvas.height);
    ctx.putImageData(out, 0, 0);
    return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
}

export function useColorCleanup({
    imageSrc,
    imageCanvas,
    swatches,
    swatchesLoading,
    blocked,
    canvasPreviewRef,
    beginProcessingEdit,
    onWorkingChange,
    onProgress,
    commitImage,
}: Params) {
    const actionWorker = useColorCleanupWorker();
    const statsWorker = useColorCleanupWorker();
    const [working, setWorking] = useState(false);
    const [cleanResult, setCleanResult] = useState<CleanEdgesResult | null>(null);
    const [mergeOpen, setMergeOpen] = useState(false);
    const [threshold, setThreshold] = useState(MERGE_THRESHOLD_DEFAULT);
    const [keepThinLines, setKeepThinLines] = useState(true);
    const [stats, setStats] = useState<{
        canvas: HTMLCanvasElement;
        detectLines: boolean;
        value: MergeColorStats;
    } | null>(null);

    const opaqueColors = useMemo(() => swatches.filter((s) => s.a === 255).length, [swatches]);
    const unavailable: ColorCleanupUnavailable = !imageSrc
        ? 'noImage'
        : opaqueColors > COLOR_CLEANUP_MAX_COLORS
          ? 'tooManyColors'
          : opaqueColors < 2 && !swatchesLoading
            ? 'tooFewColors'
            : null;
    const disabled = blocked || working || swatchesLoading || unavailable !== null;

    // Preview statistics for the open helper, from the committed image the swatches show.
    const statsReady =
        stats !== null && stats.canvas === imageCanvas && stats.detectLines === keepThinLines;
    const statsWanted =
        mergeOpen && !!imageCanvas && !swatchesLoading && unavailable === null && !working;
    const { run: runStats, cancel: cancelStats } = statsWorker;
    useEffect(() => {
        if (!statsWanted || statsReady || !imageCanvas) return;
        let cancelled = false;
        const ctx = imageCanvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return;
        const { width, height } = imageCanvas;
        const pixels = ctx.getImageData(0, 0, width, height).data;
        const detectLines = keepThinLines;
        runStats({ kind: 'mergeStats', width, height, detectLines }, pixels)
            .then((result) => {
                if (!cancelled && result)
                    setStats({ canvas: imageCanvas, detectLines, value: result.stats });
            })
            .catch((err) => {
                if (!cancelled) console.warn('Merge small colors preview failed', err);
            });
        return () => {
            cancelled = true;
            cancelStats();
        };
    }, [statsWanted, statsReady, imageCanvas, keepThinLines, runStats, cancelStats]);

    const preview: MergeSmallColorsPlan | null = useMemo(
        () =>
            statsReady && stats
                ? planMergeSmallColors(stats.value, { thresholdPercent: threshold, keepThinLines })
                : null,
        [statsReady, stats, threshold, keepThinLines]
    );
    // Semi-transparent colors take no part but still count in the swatch badge.
    const otherColors = swatches.filter((s) => s.a !== 0 && s.a !== 255).length;

    const runAction = useCallback(
        async <T>(
            label: string,
            work: (
                pixels: Uint8ClampedArray,
                width: number,
                height: number
            ) => Promise<{ pixels: ArrayBuffer; value: T } | null>
        ): Promise<{ url: string; value: T } | null> => {
            if (disabled || !canvasPreviewRef.current) return null;
            const isCurrent = beginProcessingEdit();
            if (!isCurrent) return null;
            setWorking(true);
            onWorkingChange(true, label);
            onProgress(0.01);
            try {
                await new Promise((r) => requestAnimationFrame(r));
                const blob = await canvasPreviewRef.current?.exportImageBlob();
                if (!blob || !isCurrent()) return null;
                const image = await readImagePixels(blob);
                if (!image || !isCurrent()) return null;
                onProgress(0.05);
                const { canvas, ctx, data } = image;
                const result = await work(data.data, canvas.width, canvas.height);
                if (!result || !isCurrent()) return null;
                onProgress(0.95);
                const outBlob = await encodePixels(canvas, ctx, result.pixels);
                if (!outBlob || !isCurrent()) return null;
                onProgress(1);
                const url = createHistoryImageUrl(outBlob);
                commitImage(url);
                return { url, value: result.value };
            } catch (err) {
                if (isCurrent()) console.warn(`${label} failed`, err);
                return null;
            } finally {
                setWorking(false);
                onWorkingChange(false, label);
            }
        },
        [disabled, canvasPreviewRef, beginProcessingEdit, onWorkingChange, onProgress, commitImage]
    );

    const workerProgress = useCallback(
        (fraction: number) => onProgress(0.05 + 0.9 * fraction),
        [onProgress]
    );
    const { run: runJob } = actionWorker;

    const cleanEdges = useCallback(async () => {
        const done = await runAction('Cleaning edges', async (pixels, width, height) => {
            const result = await runJob(
                { kind: 'cleanEdges', width, height },
                pixels,
                workerProgress
            );
            return result && { pixels: result.pixels, value: result.stats };
        });
        if (done) setCleanResult({ ...done.value, url: done.url });
    }, [runAction, runJob, workerProgress]);

    const mergeSmall = useCallback(async () => {
        const options = { thresholdPercent: threshold, keepThinLines };
        await runAction('Merging small colors', async (pixels, width, height) => {
            const result = await runJob(
                { kind: 'mergeSmallColors', width, height, options },
                pixels,
                workerProgress
            );
            return result && { pixels: result.pixels, value: result.summary };
        });
    }, [runAction, runJob, workerProgress, threshold, keepThinLines]);

    return {
        disabled,
        working,
        unavailable,
        maxColors: COLOR_CLEANUP_MAX_COLORS,
        cleanEdges,
        cleanResult: cleanResult && cleanResult.url === imageSrc ? cleanResult : null,
        merge: {
            open: mergeOpen,
            setOpen: setMergeOpen,
            threshold,
            setThreshold,
            keepThinLines,
            setKeepThinLines,
            preview: preview && { ...preview, colorsAfter: preview.colorsAfter + otherColors },
            apply: mergeSmall,
        },
    };
}

export type ColorCleanupState = ReturnType<typeof useColorCleanup>;
