/**
 * The Round edges tool in the 2D preview toolbar.
 *
 * While open it previews the rounded image on the canvas, computed in a worker from the
 * committed image (the snapshot the swatches show). Apply commits that result as one image
 * history entry, so one Undo restores the corners, and closes the tool. Settings that would
 * change nothing can't be applied.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createHistoryImageUrl } from '../lib/historyImageBlobs';
import { recordHistoryOp } from '../lib/historySteps';
import {
    clampRoundEdgesRadius,
    loadRoundEdgesPrefs,
    saveRoundEdgesPrefs,
    type RoundEdgesPrefs,
} from '../lib/roundEdges';
import type { CanvasToolPreview } from '../types';
import { messageCode } from '../lib/messageCode.ts';
import {
    canvasSnapshotId,
    canvasToPngBlob,
    pixelsToCanvas,
    readCanvasPixels,
    useEscapeKey,
} from './canvasTools';
import {
    useShapeEdgePreview,
    useShapeEdgesWorker,
    type ShapeEdgeToolCommonParams,
} from './useShapeEdgesWorker';
import { nextFrameOrTask } from '../lib/yield';

interface PreviewResult {
    key: string;
    snapshot: number;
    canvas: HTMLCanvasElement;
    removed: number;
    added: number;
}

export function useRoundEdgesTool({
    active,
    imageSrc,
    imageCanvas,
    blocked,
    beginProcessingEdit,
    onWorkingChange,
    onProgress,
    commitImage,
    onClose,
}: ShapeEdgeToolCommonParams) {
    const { run, cancel } = useShapeEdgesWorker();
    const [prefs, setPrefs] = useState<RoundEdgesPrefs>(loadRoundEdgesPrefs);
    const [applyFailedKey, setApplyFailedKey] = useState<string | null>(null);
    const [applying, setApplying] = useState(false);

    const updatePrefs = useCallback((patch: Partial<RoundEdgesPrefs>) => {
        setPrefs((prev) => {
            const next = {
                ...prev,
                ...patch,
                radius: clampRoundEdgesRadius(patch.radius ?? prev.radius),
            };
            const same = (Object.keys(next) as (keyof RoundEdgesPrefs)[]).every(
                (name) => next[name] === prev[name]
            );
            return same ? prev : next;
        });
    }, []);
    useEffect(() => saveRoundEdgesPrefs(prefs), [prefs]);

    const snapshot = canvasSnapshotId(imageCanvas);
    const keyFor = useCallback(
        (image: number) =>
            [image, prefs.radius, prefs.fillInner, prefs.holes, prefs.protectThin].join('|'),
        [prefs]
    );
    const key = keyFor(snapshot);

    const round = useCallback(
        async (canvas: HTMLCanvasElement): Promise<PreviewResult | null> => {
            const { width, height } = canvas;
            const result = await run(
                { kind: 'roundEdges', width, height, options: prefs },
                readCanvasPixels(canvas)
            );
            if (!result) return null;
            const image = canvasSnapshotId(canvas);
            return {
                key: keyFor(image),
                snapshot: image,
                canvas: pixelsToCanvas(result.pixels, result.width, result.height),
                removed: result.removed,
                added: result.added,
            };
        },
        [prefs, keyFor, run]
    );
    const computePreview = useCallback(
        () => (imageCanvas ? round(imageCanvas) : Promise.resolve(null)),
        [imageCanvas, round]
    );

    const clearApplyFailed = useCallback(() => setApplyFailedKey(null), []);
    const { current, shown, failed, clearFailed } = useShapeEdgePreview({
        active,
        applying,
        wanted: active && !blocked && !applying && !!imageCanvas,
        key,
        snapshot,
        compute: computePreview,
        cancel,
        warnLabel: 'Round edges preview failed',
        onInactive: clearApplyFailed,
    });

    const changed = current ? current.removed + current.added : null;
    const canApply =
        active && !blocked && !applying && !!imageSrc && changed !== null && changed > 0;

    // An Apply that waited for a stroke starts from the image the stroke made.
    const latest = useRef({ active, imageSrc, imageCanvas });
    latest.current = { active, imageSrc, imageCanvas };
    const apply = useCallback(async () => {
        if (!canApply || !current) return;
        const isCurrent = await beginProcessingEdit();
        if (!isCurrent) return;
        const { imageSrc: sourceUrl, imageCanvas: source } = latest.current;
        const sourceSnapshot = canvasSnapshotId(source);
        const label = messageCode('messages:progress.roundEdges');
        setApplying(true);
        setApplyFailedKey(null);
        onWorkingChange(true, label);
        onProgress(0.01);
        try {
            await nextFrameOrTask();
            // Closing the tool while it waited takes the Apply back.
            if (!isCurrent() || !source || !latest.current.active) return;
            const result = current.snapshot === sourceSnapshot ? current : await round(source);
            if (!result || !isCurrent() || result.removed + result.added === 0) return;
            onProgress(0.5);
            const blob = await canvasToPngBlob(result.canvas);
            if (!blob) throw new Error('PNG encoding failed');
            if (!isCurrent()) return;
            onProgress(1);
            const url = createHistoryImageUrl(blob);
            recordHistoryOp(url, sourceUrl, { type: 'roundEdges', ...prefs });
            commitImage(url, result.canvas);
            onClose();
        } catch (err) {
            if (!isCurrent()) return;
            console.warn('Rounding edges failed', err);
            setApplyFailedKey(keyFor(sourceSnapshot));
        } finally {
            setApplying(false);
            onWorkingChange(false, label);
        }
    }, [
        canApply,
        current,
        prefs,
        round,
        keyFor,
        beginProcessingEdit,
        onWorkingChange,
        onProgress,
        commitImage,
        onClose,
    ]);

    useEscapeKey(active && !applying, onClose);

    const canvasPreview = useMemo<CanvasToolPreview | null>(
        () =>
            active && shown && shown.removed + shown.added > 0
                ? {
                      canvas: shown.canvas,
                      offsetX: 0,
                      offsetY: 0,
                  }
                : null,
        [active, shown]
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
        retry: clearFailed,
        applying,
        canApply,
        apply,
    };
}

export type RoundEdgesToolState = ReturnType<typeof useRoundEdgesTool>;
