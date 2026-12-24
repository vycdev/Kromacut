/**
 * The Image colors cleanup actions: Clean edges and Merge small colors.
 *
 * Both read the committed image (the snapshot the swatches show), work in a worker and commit one
 * image-history entry, so one Undo restores the image. An action that changes nothing commits
 * nothing. The Merge small colors helper's preview count comes from a separate statistics job on
 * the same snapshot, so the preview and the merge use the same pixels and the same plan.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { COLOR_CLEANUP_MAX_COLORS, type EdgeCleanStats } from '../lib/edgeClean';
import { createHistoryImageUrl } from '../lib/historyImageBlobs';
import { recordHistoryOp, type HistoryOp } from '../lib/historySteps';
import {
    planMergeSmallColors,
    type MergeColorStats,
    type MergeSmallColorsPlan,
} from '../lib/mergeSmallColors';
import { TooManyColorsError, useColorCleanupWorker } from './useColorCleanupWorker';
import { canvasSnapshotId, canvasToPngBlob, pixelsToCanvas, readCanvasPixels } from './canvasTools';
import { nextAnimationFrame } from '../lib/yield';
import { failureText } from '../lib/failureMessage.ts';
import { messageCode } from '../lib/messageCode.ts';
import { englishMessageText } from '../lib/messageError.ts';
import type { MessageCode } from '../types';

const MERGE_THRESHOLD_DEFAULT = 0.5;
export const MERGE_THRESHOLD_MIN = 0.01;
export const MERGE_THRESHOLD_MAX = 10;

interface SwatchLike {
    a: number;
}

interface Params {
    imageSrc: string | null;
    /** The committed image snapshot the swatches are computed from. */
    imageCanvas: HTMLCanvasElement | null;
    swatches: readonly SwatchLike[];
    swatchesLoading: boolean;
    /** 3D mode, crop mode, a load, or another edit in progress. */
    blocked: boolean;
    /** A touch-up stroke is still being saved; its Undo step must land first. */
    hasPendingTouchUps: () => boolean;
    beginProcessingEdit: () => (() => boolean) | null;
    onWorkingChange: (working: boolean, label: MessageCode) => void;
    onProgress: (fraction: number) => void;
    commitImage: (url: string) => void;
}

type ColorCleanupUnavailable = 'noImage' | 'tooManyColors' | 'tooFewColors' | null;

interface CleanEdgesResult extends EdgeCleanStats {
    /** The image this result belongs to; the note hides once the image changes (Undo, edits). */
    url: string;
}

export function useColorCleanup({
    imageSrc,
    imageCanvas,
    swatches,
    swatchesLoading,
    blocked,
    hasPendingTouchUps,
    beginProcessingEdit,
    onWorkingChange,
    onProgress,
    commitImage,
}: Params) {
    const { t } = useTranslation('workspace');
    const { run: runJob } = useColorCleanupWorker();
    const { run: runStats, cancel: cancelStats } = useColorCleanupWorker();
    const [working, setWorking] = useState(false);
    const [cleanResult, setCleanResult] = useState<CleanEdgesResult | null>(null);
    const [mergeOpen, setMergeOpen] = useState(false);
    const [threshold, setThreshold] = useState(MERGE_THRESHOLD_DEFAULT);
    const [keepThinLines, setKeepThinLines] = useState(true);
    const [stats, setStats] = useState<{
        snapshot: number;
        detectLines: boolean;
        value: MergeColorStats;
    } | null>(null);
    const [statsFailure, setStatsFailure] = useState<{
        snapshot: number;
        detectLines: boolean;
    } | null>(null);
    // A snapshot the worker refused for having too many colors (the swatch list is capped).
    const [refusedSnapshot, setRefusedSnapshot] = useState(0);

    const snapshot = canvasSnapshotId(imageCanvas);
    const opaqueColors = useMemo(() => swatches.filter((s) => s.a === 255).length, [swatches]);
    // Semi-transparent colors take no part but still count in the swatch badge.
    const otherColors = useMemo(
        () => swatches.filter((s) => s.a !== 0 && s.a !== 255).length,
        [swatches]
    );
    const unavailable: ColorCleanupUnavailable = !imageSrc
        ? 'noImage'
        : opaqueColors > COLOR_CLEANUP_MAX_COLORS ||
            (snapshot !== 0 && refusedSnapshot === snapshot)
          ? 'tooManyColors'
          : opaqueColors < 2 && !swatchesLoading
            ? 'tooFewColors'
            : null;
    const disabled = blocked || working || swatchesLoading || !imageCanvas || unavailable !== null;

    // Preview statistics for the open helper.
    const statsReady =
        stats !== null && stats.snapshot === snapshot && stats.detectLines === keepThinLines;
    const statsFailed =
        statsFailure !== null &&
        statsFailure.snapshot === snapshot &&
        statsFailure.detectLines === keepThinLines;
    const statsWanted = mergeOpen && !disabled && !statsReady && !statsFailed;
    useEffect(() => {
        if (!statsWanted || !imageCanvas) return;
        let cancelled = false;
        const detectLines = keepThinLines;
        const id = canvasSnapshotId(imageCanvas);
        const { width, height } = imageCanvas;
        const failed = (err: unknown) => {
            if (cancelled) return;
            if (err instanceof TooManyColorsError) setRefusedSnapshot(id);
            else {
                console.warn('Merge small colors preview failed', err);
                setStatsFailure({ snapshot: id, detectLines });
            }
        };
        // Start on the next task: a new snapshot first renders with the previous image's
        // swatches, and the swatch reload that follows cancels this before any pixels are read.
        const timer = setTimeout(() => {
            if (cancelled) return;
            try {
                runStats(
                    { kind: 'mergeStats', width, height, detectLines },
                    readCanvasPixels(imageCanvas)
                )
                    .then((result) => {
                        if (!cancelled && result)
                            setStats({ snapshot: id, detectLines, value: result.stats });
                    })
                    .catch(failed);
            } catch (err) {
                failed(err);
            }
        }, 0);
        return () => {
            cancelled = true;
            clearTimeout(timer);
            cancelStats();
        };
    }, [statsWanted, imageCanvas, keepThinLines, runStats, cancelStats]);

    const preview: MergeSmallColorsPlan | null = useMemo(
        () =>
            statsReady && stats
                ? planMergeSmallColors(stats.value, { thresholdPercent: threshold, keepThinLines })
                : null,
        [statsReady, stats, threshold, keepThinLines]
    );

    /**
     * Runs one action on the committed snapshot. `work` returns the new pixels, or null pixels
     * when nothing changed, in which case nothing is committed.
     */
    const runAction = useCallback(
        async <T>(
            label: MessageCode,
            op: HistoryOp,
            work: (
                pixels: Uint8ClampedArray,
                width: number,
                height: number
            ) => Promise<{ pixels: ArrayBuffer | null; value: T } | null>
        ): Promise<{ url: string | null; value: T } | null> => {
            if (disabled || !imageCanvas || !imageSrc || hasPendingTouchUps()) return null;
            const isCurrent = beginProcessingEdit();
            if (!isCurrent) return null;
            const source = imageCanvas;
            setWorking(true);
            onWorkingChange(true, label);
            onProgress(0.01);
            try {
                await nextAnimationFrame();
                if (!isCurrent()) return null;
                const { width, height } = source;
                const result = await work(readCanvasPixels(source), width, height);
                if (!result || !isCurrent()) return null;
                if (!result.pixels) {
                    onProgress(1);
                    return { url: null, value: result.value };
                }
                onProgress(0.95);
                const blob = await canvasToPngBlob(pixelsToCanvas(result.pixels, width, height));
                if (!isCurrent()) return null;
                if (!blob) throw new Error('The image could not be encoded');
                onProgress(1);
                const url = createHistoryImageUrl(blob);
                recordHistoryOp(url, imageSrc, op);
                commitImage(url);
                return { url, value: result.value };
            } catch (err) {
                if (err instanceof TooManyColorsError) setRefusedSnapshot(canvasSnapshotId(source));
                else if (isCurrent()) {
                    console.warn(`${englishMessageText(label)} failed`, err);
                    alert(failureText(t('threshold.error'), err, t));
                }
                return null;
            } finally {
                setWorking(false);
                onWorkingChange(false, label);
            }
        },
        [
            disabled,
            imageCanvas,
            imageSrc,
            hasPendingTouchUps,
            beginProcessingEdit,
            onWorkingChange,
            onProgress,
            commitImage,
            t,
        ]
    );

    const workerProgress = useCallback(
        (fraction: number) => onProgress(0.01 + 0.94 * fraction),
        [onProgress]
    );

    const cleanEdges = useCallback(async () => {
        const sourceUrl = imageSrc;
        const done = await runAction(
            messageCode('messages:progress.cleanEdges'),
            { type: 'cleanEdges' },
            async (pixels, width, height) => {
                const result = await runJob(
                    { kind: 'cleanEdges', width, height },
                    pixels,
                    workerProgress
                );
                return (
                    result && {
                        pixels: result.stats.changedPixels > 0 ? result.pixels : null,
                        value: result.stats,
                    }
                );
            }
        );
        const url = done ? (done.url ?? sourceUrl) : null;
        if (done && url) setCleanResult({ ...done.value, url });
    }, [imageSrc, runAction, runJob, workerProgress]);

    const mergeSmall = useCallback(async () => {
        const options = { thresholdPercent: threshold, keepThinLines };
        await runAction(
            messageCode('messages:progress.mergeSmallColors'),
            { type: 'mergeSmallColors', ...options },
            async (pixels, width, height) => {
                const result = await runJob(
                    { kind: 'mergeSmallColors', width, height, options },
                    pixels,
                    workerProgress
                );
                return (
                    result && {
                        pixels: result.summary.merged > 0 ? result.pixels : null,
                        value: result.summary,
                    }
                );
            }
        );
    }, [runAction, runJob, workerProgress, threshold, keepThinLines]);

    const shownCleanResult =
        cleanResult && cleanResult.url === imageSrc
            ? {
                  ...cleanResult,
                  colorsBefore: cleanResult.colorsBefore + otherColors,
                  colorsAfter: cleanResult.colorsAfter + otherColors,
              }
            : null;

    return {
        disabled,
        working,
        unavailable,
        maxColors: COLOR_CLEANUP_MAX_COLORS,
        cleanEdges,
        cleanResult: shownCleanResult,
        merge: {
            open: mergeOpen,
            setOpen: setMergeOpen,
            threshold,
            setThreshold,
            keepThinLines,
            setKeepThinLines,
            preview: preview && { ...preview, colorsAfter: preview.colorsAfter + otherColors },
            failed: statsFailed,
            retry: () => setStatsFailure(null),
            apply: mergeSmall,
        },
    };
}

export type ColorCleanupState = ReturnType<typeof useColorCleanup>;
