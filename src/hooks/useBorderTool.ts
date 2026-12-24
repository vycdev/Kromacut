/**
 * The Border tool in the 2D preview toolbar.
 *
 * While open it previews the bordered image on the canvas, computed in a worker from the
 * committed image (the snapshot the swatches show). Apply commits that result as one image
 * history entry, so one Undo removes the border, and closes the tool. A border that would change
 * nothing can't be applied.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatHexRgb, parseHexRgb } from '../lib/colorSpace';
import { hexLuminance } from '../lib/colorUtils';
import { commonImageColors } from '../lib/imageSwatches';
import { createHistoryImageUrl } from '../lib/historyImageBlobs';
import { recordGrownCanvas, recordHistoryOp } from '../lib/historySteps';
import {
    clampBorderWidth,
    loadBorderPrefs,
    saveBorderPrefs,
    type BorderToolPrefs,
} from '../lib/shapeBorder';
import type { Rgba } from '../lib/colorMerge';
import type { CanvasToolPreview, SwatchCanvasPick } from '../types';
import { messageCode } from '../lib/messageCode.ts';
import { importMaxSquareSide } from './useImageImport';
import { fitsImageCanvasLimits } from '../lib/imageFile';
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

interface Params extends ShapeEdgeToolCommonParams {
    swatches: readonly { hex: string; a: number; count: number }[];
}

interface PreviewResult {
    key: string;
    snapshot: number;
    canvas: HTMLCanvasElement;
    offsetX: number;
    offsetY: number;
    changedPixels: number;
    from: { width: number; height: number };
}

/** How many of the most used image colors the panel shows as chips; the default color is one of them. */
export const BORDER_CHIP_COUNT = 8;

function hexToRgb(hex: string): [number, number, number] {
    return parseHexRgb(hex) ?? [0, 0, 0];
}

const toHex = formatHexRgb;

/** Normalizes typed or picked colors to lowercase #rrggbb; null when unreadable. */
export function normalizeBorderHex(value: string): string | null {
    const m = /^#?([0-9a-f]{6})$/i.exec(value.trim());
    return m ? `#${m[1].toLowerCase()}` : null;
}

export function useBorderTool({
    active,
    imageSrc,
    imageCanvas,
    swatches,
    blocked,
    beginProcessingEdit,
    onWorkingChange,
    onProgress,
    commitImage,
    onClose,
}: Params) {
    const { t } = useTranslation('workspace');
    const { run, cancel } = useShapeEdgesWorker();
    const [prefs, setPrefs] = useState<BorderToolPrefs>(loadBorderPrefs);
    const [color, setColorState] = useState<string | null>(null);
    const [picking, setPicking] = useState(false);
    const [applying, setApplying] = useState(false);
    const [applyFailedKey, setApplyFailedKey] = useState<string | null>(null);

    const updatePrefs = useCallback((patch: Partial<BorderToolPrefs>) => {
        setPrefs((prev) => ({
            ...prev,
            ...patch,
            width: clampBorderWidth(patch.width ?? prev.width),
        }));
    }, []);
    useEffect(() => saveBorderPrefs(prefs), [prefs]);

    const [imageColors, chipColors] = useMemo(() => {
        const counts = new Map<string, number>();
        for (const { hex, a, count } of swatches) {
            const key = hex.toLowerCase();
            if (a === 255) counts.set(key, (counts.get(key) ?? 0) + count);
        }
        const colors = [...counts]
            .map(([hex, count]) => ({ hex, count }))
            .sort((x, y) => y.count - x.count || (x.hex < y.hex ? -1 : 1));
        return [colors.map(({ hex }) => hex), commonImageColors(colors, BORDER_CHIP_COUNT)];
    }, [swatches]);
    const isImageColor = color !== null && imageColors.includes(color);

    const customRef = useRef(false);
    useEffect(() => {
        if (!active) return;
        if (color && (customRef.current || imageColors.includes(color))) return;
        if (chipColors.length === 0) return;
        const darkest = chipColors.reduce((a, b) => (hexLuminance(b) < hexLuminance(a) ? b : a));
        customRef.current = false;
        setColorState(darkest);
    }, [active, color, imageColors, chipColors]);

    const setColor = useCallback(
        (hex: string) => {
            const next = normalizeBorderHex(hex);
            if (!next) return;
            customRef.current = !imageColors.includes(next);
            setColorState(next);
        },
        [imageColors]
    );

    useEffect(() => {
        if (blocked) setPicking(false);
    }, [blocked]);

    const snapshot = canvasSnapshotId(imageCanvas);
    const settingsKey = [prefs.width, prefs.position, prefs.corners, prefs.holes, color].join('|');
    const key = color ? `${snapshot}|${settingsKey}` : '';

    const runBorder = useCallback(
        async (
            canvas: HTMLCanvasElement,
            settings: BorderToolPrefs,
            hex: string,
            resultKey: string,
            progress?: (fraction: number) => void
        ): Promise<PreviewResult | null> => {
            const { width, height } = canvas;
            const result = await run(
                { kind: 'border', width, height, options: { ...settings, color: hexToRgb(hex) } },
                readCanvasPixels(canvas),
                progress
            );
            if (!result) return null;
            return {
                key: resultKey,
                snapshot: canvasSnapshotId(canvas),
                canvas: pixelsToCanvas(result.pixels, result.width, result.height),
                offsetX: result.padding.left,
                offsetY: result.padding.top,
                changedPixels: result.changedPixels,
                from: { width, height },
            };
        },
        [run]
    );

    const computePreview = useCallback(
        () =>
            imageCanvas && color
                ? runBorder(imageCanvas, prefs, color, key)
                : Promise.resolve(null),
        [imageCanvas, color, prefs, key, runBorder]
    );
    const onInactive = useCallback(() => {
        setPicking(false);
        setApplyFailedKey(null);
    }, []);
    const { current, shown, failed, setPreview, clearFailed } = useShapeEdgePreview({
        active,
        applying,
        wanted: active && !blocked && !applying && !!imageCanvas && !!color,
        key,
        snapshot,
        compute: computePreview,
        cancel,
        warnLabel: 'Border preview failed',
        onInactive,
    });

    const grownSize =
        current &&
        (current.canvas.width !== current.from.width ||
            current.canvas.height !== current.from.height)
            ? {
                  from: current.from,
                  to: { width: current.canvas.width, height: current.canvas.height },
              }
            : null;
    const maxSide = useMemo(() => importMaxSquareSide(), []);
    const tooLarge =
        !!grownSize &&
        !fitsImageCanvasLimits(grownSize.to.width, grownSize.to.height, maxSide * maxSide);
    const canApply =
        active &&
        !blocked &&
        !applying &&
        !!color &&
        !!imageSrc &&
        !tooLarge &&
        current?.changedPixels !== 0;

    // An Apply that waited for a stroke starts from the image the stroke made.
    const latest = useRef({ active, imageSrc, imageCanvas });
    latest.current = { active, imageSrc, imageCanvas };
    const apply = useCallback(async () => {
        if (!canApply || !color) return;
        const isCurrent = await beginProcessingEdit();
        if (!isCurrent) return;
        const { imageSrc: sourceUrl, imageCanvas: source } = latest.current;
        const sourceSnapshot = canvasSnapshotId(source);
        const sourceKey = `${sourceSnapshot}|${settingsKey}`;
        const label = messageCode('messages:progress.addBorder');
        setApplying(true);
        setApplyFailedKey(null);
        setPicking(false);
        onWorkingChange(true, label);
        onProgress(0.01);
        try {
            await nextFrameOrTask();
            // Closing the tool while it waited takes the Apply back.
            if (!isCurrent() || !source || !latest.current.active) return;
            const result =
                current?.snapshot === sourceSnapshot
                    ? current
                    : await runBorder(source, prefs, color, sourceKey, (f) =>
                          onProgress(0.01 + 0.89 * f)
                      );
            if (!result || !isCurrent()) return;
            if (result !== current) {
                setPreview(result);
                clearFailed();
            }
            if (result.changedPixels === 0) return;
            if (
                !fitsImageCanvasLimits(result.canvas.width, result.canvas.height, maxSide * maxSide)
            )
                return;
            onProgress(0.92);
            const blob = await canvasToPngBlob(result.canvas);
            if (!blob) throw new Error('PNG encoding failed');
            if (!isCurrent()) return;
            onProgress(1);
            const url = createHistoryImageUrl(blob);
            recordHistoryOp(url, sourceUrl, {
                type: 'border',
                ...prefs,
                color: hexToRgb(color),
            });
            recordGrownCanvas(url, {
                from: result.from,
                x: result.offsetX,
                y: result.offsetY,
                width: result.canvas.width,
                height: result.canvas.height,
            });
            commitImage(url, result.canvas);
            onClose();
        } catch (err) {
            if (!isCurrent()) return;
            console.warn('Adding border failed', err);
            setApplyFailedKey(sourceKey);
        } finally {
            setApplying(false);
            onWorkingChange(false, label);
        }
    }, [
        canApply,
        color,
        beginProcessingEdit,
        onWorkingChange,
        onProgress,
        current,
        runBorder,
        prefs,
        settingsKey,
        setPreview,
        clearFailed,
        maxSide,
        commitImage,
        onClose,
    ]);

    useEscapeKey(active && !picking && !applying, onClose);

    const canvasPick = useMemo<SwatchCanvasPick | null>(() => {
        if (!active || !picking || blocked) return null;
        return {
            hint: t('borderTool.pickHint'),
            onPick: (rgba: Rgba) => {
                if (rgba[3] === 0) return;
                setColor(toHex(rgba[0], rgba[1], rgba[2]));
                setPicking(false);
            },
            describe: (rgba: Rgba) =>
                rgba[3] === 0 ? t('swatchesPanel.transparent') : toHex(rgba[0], rgba[1], rgba[2]),
            onExit: () => setPicking(false),
        };
    }, [active, picking, blocked, t, setColor]);

    const canvasPreview = useMemo<CanvasToolPreview | null>(
        () =>
            active && shown && shown.changedPixels > 0
                ? {
                      canvas: shown.canvas,
                      offsetX: shown.offsetX,
                      offsetY: shown.offsetY,
                  }
                : null,
        [active, shown]
    );

    return {
        prefs,
        setWidth: (width: number) => updatePrefs({ width }),
        setPosition: (position: BorderToolPrefs['position']) => updatePrefs({ position }),
        setCorners: (corners: BorderToolPrefs['corners']) => updatePrefs({ corners }),
        setHoles: (holes: boolean) => updatePrefs({ holes }),
        color,
        isImageColor,
        setColor,
        imageColors,
        chipColors,
        picking,
        setPicking,
        canvasPick,
        canvasPreview,
        status: !color
            ? ('noColor' as const)
            : failed
              ? ('failed' as const)
              : applyFailedKey === key
                ? ('applyFailed' as const)
                : !current
                  ? ('computing' as const)
                  : current.changedPixels === 0
                    ? ('nothing' as const)
                    : tooLarge
                      ? ('tooLarge' as const)
                      : ('ready' as const),
        changedPixels: current?.changedPixels ?? 0,
        grownSize,
        maxSide,
        retry: clearFailed,
        applying,
        canApply,
        apply,
    };
}

export type BorderToolState = ReturnType<typeof useBorderTool>;
