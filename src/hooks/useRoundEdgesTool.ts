/**
 * The Round edges tool in the 2D preview toolbar.
 *
 * While open it previews the rounded image on the canvas, computed in a worker from the
 * committed image (the snapshot the swatches show). Apply commits that result as one image
 * history entry, so one Undo restores the corners, and closes the tool. Settings that would
 * change nothing can't be applied.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { createHistoryImageUrl } from '../lib/historyImageBlobs';
import {
    clampRoundEdgesRadius,
    loadRoundEdgesPrefs,
    saveRoundEdgesPrefs,
    type RoundEdgesPrefs,
} from '../lib/roundEdges';
import type { CanvasToolPreview } from '../types';
import { useShapeEdgesWorker } from './useShapeEdgesWorker';

interface Params {
    /** The tool is open. */
    active: boolean;
    imageSrc: string | null;
    /** The committed image snapshot the swatches are computed from. */
    imageCanvas: HTMLCanvasElement | null;
    /** 3D mode, a load, or another edit in progress. */
    blocked: boolean;
    /** A touch-up stroke is still being saved; its Undo step must land first. */
    hasPendingTouchUps: () => boolean;
    beginProcessingEdit: () => (() => boolean) | null;
    onWorkingChange: (working: boolean, label: string) => void;
    onProgress: (fraction: number) => void;
    /** Commits the result; `canvas` holds its pixels, to become the new image snapshot. */
    commitImage: (url: string, canvas: HTMLCanvasElement) => void;
    onClose: () => void;
}

interface PreviewResult {
    key: string;
    snapshot: number;
    canvas: HTMLCanvasElement;
    removed: number;
    added: number;
}

const PREVIEW_DELAY_MS = 120;

// A small id per snapshot, so cached results never hold on to a full-size canvas.
const snapshotIds = new WeakMap<HTMLCanvasElement, number>();
let nextSnapshotId = 1;
function snapshotId(canvas: HTMLCanvasElement | null): number {
    if (!canvas) return 0;
    let id = snapshotIds.get(canvas);
    if (id === undefined) {
        id = nextSnapshotId++;
        snapshotIds.set(canvas, id);
    }
    return id;
}

function readPixels(canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
}

export function useRoundEdgesTool({
    active,
    imageSrc,
    imageCanvas,
    blocked,
    hasPendingTouchUps,
    beginProcessingEdit,
    onWorkingChange,
    onProgress,
    commitImage,
    onClose,
}: Params) {
    const { t } = useTranslation('workspace');
    const { run, cancel } = useShapeEdgesWorker();
    const [prefs, setPrefs] = useState<RoundEdgesPrefs>(loadRoundEdgesPrefs);
    const [preview, setPreview] = useState<PreviewResult | null>(null);
    const [failedKey, setFailedKey] = useState<string | null>(null);
    // The preview whose Apply failed; Apply stays available to try again.
    const [applyFailedKey, setApplyFailedKey] = useState<string | null>(null);
    const [applying, setApplying] = useState(false);

    const updatePrefs = useCallback((patch: Partial<RoundEdgesPrefs>) => {
        setPrefs((prev) => {
            const next = { ...prev, ...patch };
            next.radius = clampRoundEdgesRadius(next.radius);
            // A slider reporting the same value again changes nothing.
            const same = (Object.keys(next) as (keyof RoundEdgesPrefs)[]).every(
                (name) => next[name] === prev[name]
            );
            return same ? prev : next;
        });
    }, []);
    useEffect(() => saveRoundEdgesPrefs(prefs), [prefs]);

    // Closing drops the preview.
    useEffect(() => {
        if (active) return;
        setPreview(null);
        setFailedKey(null);
        setApplyFailedKey(null);
        cancel();
    }, [active, cancel]);

    const snapshot = snapshotId(imageCanvas);
    const key = [snapshot, prefs.radius, prefs.fillInner, prefs.holes, prefs.protectThin].join('|');
    const wanted = active && !blocked && !applying && !!imageCanvas;
    const current = preview && preview.key === key ? preview : null;
    // While new settings compute, the canvas keeps the last preview of the same image instead
    // of flashing back to the original.
    const failed = failedKey === key;
    const shown = !failed && preview && preview.snapshot === snapshot ? preview : null;

    const runRound = useCallback(
        async (
            canvas: HTMLCanvasElement,
            settings: RoundEdgesPrefs,
            resultKey: string,
            resultSnapshot: number
        ): Promise<PreviewResult | null> => {
            const { width, height } = canvas;
            const result = await run(
                { kind: 'roundEdges', width, height, options: settings },
                readPixels(canvas)
            );
            if (!result) return null;
            const out = document.createElement('canvas');
            out.width = result.width;
            out.height = result.height;
            // Applied, this canvas becomes the image snapshot that the swatches read back.
            const ctx = out.getContext('2d', { willReadFrequently: true });
            if (!ctx) throw new Error('Canvas 2D context unavailable');
            ctx.putImageData(
                new ImageData(new Uint8ClampedArray(result.pixels), result.width, result.height),
                0,
                0
            );
            return {
                key: resultKey,
                snapshot: resultSnapshot,
                canvas: out,
                removed: result.removed,
                added: result.added,
            };
        },
        [run]
    );

    // The live preview follows the settings once they settle.
    useEffect(() => {
        if (!wanted || current || failed || !imageCanvas) return;
        let cancelled = false;
        const settings = prefs;
        const resultKey = key;
        const resultSnapshot = snapshot;
        const timer = setTimeout(() => {
            runRound(imageCanvas, settings, resultKey, resultSnapshot)
                .then((result) => {
                    if (!cancelled && result) setPreview(result);
                })
                .catch((err) => {
                    if (cancelled) return;
                    console.warn('Round edges preview failed', err);
                    setFailedKey(resultKey);
                });
        }, PREVIEW_DELAY_MS);
        return () => {
            cancelled = true;
            clearTimeout(timer);
            cancel();
        };
    }, [wanted, current, failed, imageCanvas, prefs, key, snapshot, runRound, cancel]);

    const changed = current ? current.removed + current.added : null;
    // Apply commits the preview on screen, so it waits until that preview is ready.
    const canApply =
        active && !blocked && !applying && !!imageSrc && changed !== null && changed > 0;

    const apply = useCallback(async () => {
        if (!canApply || !current || !imageCanvas || hasPendingTouchUps()) return;
        const isCurrent = beginProcessingEdit();
        if (!isCurrent) return;
        const label = 'Rounding edges';
        const result = current;
        setApplying(true);
        setApplyFailedKey(null);
        onWorkingChange(true, label);
        onProgress(0.01);
        try {
            await new Promise((r) => requestAnimationFrame(r));
            if (!isCurrent()) return;
            onProgress(0.5);
            const blob = await new Promise<Blob | null>((resolve) =>
                result.canvas.toBlob(resolve, 'image/png')
            );
            if (!blob) throw new Error('PNG encoding failed');
            if (!isCurrent()) return;
            onProgress(1);
            commitImage(createHistoryImageUrl(blob), result.canvas);
            onClose();
        } catch (err) {
            if (!isCurrent()) return;
            console.warn('Rounding edges failed', err);
            setApplyFailedKey(result.key);
        } finally {
            setApplying(false);
            onWorkingChange(false, label);
        }
    }, [
        canApply,
        current,
        imageCanvas,
        hasPendingTouchUps,
        beginProcessingEdit,
        onWorkingChange,
        onProgress,
        commitImage,
        onClose,
    ]);

    // Escape closes the tool, unless a popover or a dialog takes it first. While Apply saves,
    // the tool stays open like its X button, so a pressed Escape can't look like a cancel.
    useEffect(() => {
        if (!active || applying) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== 'Escape' || e.defaultPrevented) return;
            const target = e.target instanceof Element ? e.target : null;
            if (target?.closest('[role="dialog"], [role="listbox"], [role="menu"]')) return;
            onClose();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [active, applying, onClose]);

    const canvasPreview = useMemo<CanvasToolPreview | null>(
        () =>
            active && shown && shown.removed + shown.added > 0
                ? {
                      canvas: shown.canvas,
                      offsetX: 0,
                      offsetY: 0,
                      caption: t('roundEdgesTool.previewCaption'),
                  }
                : null,
        [active, shown, t]
    );

    return {
        prefs,
        setRadius: (radius: number) => updatePrefs({ radius }),
        setFillInner: (fillInner: boolean) => updatePrefs({ fillInner }),
        setHoles: (holes: boolean) => updatePrefs({ holes }),
        setProtectThin: (protectThin: boolean) => updatePrefs({ protectThin }),
        canvasPreview,
        status: failed
            ? ('failed' as const)
            : applyFailedKey === key && current
              ? ('applyFailed' as const)
              : !current
                ? ('computing' as const)
                : changed === 0
                  ? ('nothing' as const)
                  : ('ready' as const),
        removed: current?.removed ?? 0,
        added: current?.added ?? 0,
        retry: () => setFailedKey(null),
        applying,
        canApply,
        apply,
    };
}

export type RoundEdgesToolState = ReturnType<typeof useRoundEdgesTool>;
