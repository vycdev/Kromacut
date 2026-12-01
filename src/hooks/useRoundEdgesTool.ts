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
    commitImage: (url: string) => void;
    onClose: () => void;
}

interface PreviewResult {
    key: string;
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
    const [applying, setApplying] = useState(false);

    const updatePrefs = useCallback((patch: Partial<RoundEdgesPrefs>) => {
        setPrefs((prev) => {
            const next = { ...prev, ...patch };
            next.radius = clampRoundEdgesRadius(next.radius);
            saveRoundEdgesPrefs(next);
            return next;
        });
    }, []);

    // Closing drops the preview.
    useEffect(() => {
        if (active) return;
        setPreview(null);
        setFailedKey(null);
        cancel();
    }, [active, cancel]);

    const snapshot = snapshotId(imageCanvas);
    const key = [snapshot, prefs.radius, prefs.fillInner, prefs.holes, prefs.protectThin].join('|');
    const wanted = active && !blocked && !applying && !!imageCanvas;
    const current = preview && preview.key === key ? preview : null;
    const failed = failedKey === key;

    const runRound = useCallback(
        async (
            canvas: HTMLCanvasElement,
            settings: RoundEdgesPrefs,
            resultKey: string,
            progress?: (fraction: number) => void
        ): Promise<PreviewResult | null> => {
            const { width, height } = canvas;
            const result = await run(
                { kind: 'roundEdges', width, height, options: settings },
                readPixels(canvas),
                progress
            );
            if (!result) return null;
            const out = document.createElement('canvas');
            out.width = result.width;
            out.height = result.height;
            const ctx = out.getContext('2d');
            if (!ctx) throw new Error('Canvas 2D context unavailable');
            ctx.putImageData(
                new ImageData(new Uint8ClampedArray(result.pixels), result.width, result.height),
                0,
                0
            );
            return { key: resultKey, canvas: out, removed: result.removed, added: result.added };
        },
        [run]
    );

    // The live preview follows the settings once they settle.
    useEffect(() => {
        if (!wanted || current || failed || !imageCanvas) return;
        let cancelled = false;
        const settings = prefs;
        const resultKey = key;
        const timer = setTimeout(() => {
            runRound(imageCanvas, settings, resultKey)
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
    }, [wanted, current, failed, imageCanvas, prefs, key, runRound, cancel]);

    const changed = current ? current.removed + current.added : null;
    const canApply = active && !blocked && !applying && !!imageSrc && changed !== 0;

    const apply = useCallback(async () => {
        if (!canApply || !imageCanvas || hasPendingTouchUps()) return;
        const isCurrent = beginProcessingEdit();
        if (!isCurrent) return;
        const label = 'Rounding edges';
        const source = imageCanvas;
        setApplying(true);
        onWorkingChange(true, label);
        onProgress(0.01);
        try {
            await new Promise((r) => requestAnimationFrame(r));
            if (!isCurrent()) return;
            const result =
                current ?? (await runRound(source, prefs, key, (f) => onProgress(0.01 + 0.89 * f)));
            if (!result || !isCurrent() || result.removed + result.added === 0) return;
            onProgress(0.92);
            const blob = await new Promise<Blob | null>((resolve) =>
                result.canvas.toBlob(resolve, 'image/png')
            );
            if (!blob || !isCurrent()) return;
            onProgress(1);
            commitImage(createHistoryImageUrl(blob));
            onClose();
        } catch (err) {
            if (isCurrent()) console.warn('Rounding edges failed', err);
        } finally {
            setApplying(false);
            onWorkingChange(false, label);
        }
    }, [
        canApply,
        imageCanvas,
        hasPendingTouchUps,
        beginProcessingEdit,
        onWorkingChange,
        onProgress,
        current,
        runRound,
        prefs,
        key,
        commitImage,
        onClose,
    ]);

    // Escape closes the tool, unless a popover or a dialog takes it first.
    useEffect(() => {
        if (!active) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== 'Escape' || e.defaultPrevented) return;
            const target = e.target instanceof Element ? e.target : null;
            if (target?.closest('[role="dialog"], [role="listbox"], [role="menu"]')) return;
            onClose();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [active, onClose]);

    const canvasPreview = useMemo<CanvasToolPreview | null>(
        () =>
            active && current && current.removed + current.added > 0
                ? {
                      canvas: current.canvas,
                      offsetX: 0,
                      offsetY: 0,
                      caption: t('roundEdgesTool.previewCaption'),
                  }
                : null,
        [active, current, t]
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
