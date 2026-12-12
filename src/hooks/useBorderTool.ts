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
import { createHistoryImageUrl } from '../lib/historyImageBlobs';
import {
    clampBorderWidth,
    loadBorderPrefs,
    saveBorderPrefs,
    type BorderToolPrefs,
} from '../lib/shapeBorder';
import type { Rgba } from '../lib/colorMerge';
import type { CanvasToolPreview, SwatchCanvasPick } from '../types';
import { importMaxSquareSide } from './useImageImport';
import { fitsImageCanvasLimits } from '../lib/imageFile';
import { useShapeEdgesWorker } from './useShapeEdgesWorker';

interface SwatchLike {
    hex: string;
    a: number;
    count: number;
}

interface Params {
    /** The tool is open. */
    active: boolean;
    imageSrc: string | null;
    /** The committed image snapshot the swatches are computed from. */
    imageCanvas: HTMLCanvasElement | null;
    swatches: readonly SwatchLike[];
    /** 3D mode, a load, or another edit in progress. */
    blocked: boolean;
    /** A touch-up stroke is still being saved; its Undo step must land first. */
    hasPendingTouchUps: () => boolean;
    beginProcessingEdit: () => (() => boolean) | null;
    onWorkingChange: (working: boolean, label: string) => void;
    onProgress: (fraction: number) => void;
    /** Commits the bordered image; `canvas` already holds its pixels. */
    commitImage: (url: string, canvas: HTMLCanvasElement) => void;
    onClose: () => void;
}

interface PreviewResult {
    key: string;
    /** The image snapshot it was made from. */
    snapshot: number;
    canvas: HTMLCanvasElement;
    offsetX: number;
    offsetY: number;
    changedPixels: number;
    /** Size before and after, so the panel can say when the canvas grows. */
    from: { width: number; height: number };
}

const PREVIEW_DELAY_MS = 120;
/** The most used image colors the panel shows as chips; the default color is one of them. */
export const BORDER_CHIP_COUNT = 8;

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

function hexToRgb(hex: string): [number, number, number] {
    const n = Number.parseInt(hex.slice(1, 7), 16) || 0;
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const toHex = (r: number, g: number, b: number) =>
    `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;

/** Normalizes typed or picked colors to lowercase #rrggbb; null when unreadable. */
export function normalizeBorderHex(value: string): string | null {
    const m = /^#?([0-9a-f]{6})$/i.exec(value.trim());
    return m ? `#${m[1].toLowerCase()}` : null;
}

const luminance = (hex: string) => {
    const [r, g, b] = hexToRgb(hex);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

export function useBorderTool({
    active,
    imageSrc,
    imageCanvas,
    swatches,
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
    const [prefs, setPrefs] = useState<BorderToolPrefs>(loadBorderPrefs);
    const [color, setColorState] = useState<string | null>(null);
    const [picking, setPicking] = useState(false);
    const [preview, setPreview] = useState<PreviewResult | null>(null);
    const [failedKey, setFailedKey] = useState<string | null>(null);
    const [applying, setApplying] = useState(false);

    const updatePrefs = useCallback((patch: Partial<BorderToolPrefs>) => {
        setPrefs((prev) => {
            const next = { ...prev, ...patch };
            next.width = clampBorderWidth(next.width);
            return next;
        });
    }, []);
    useEffect(() => saveBorderPrefs(prefs), [prefs]);

    /** Fully opaque image colors, most used first: the colors that add nothing new. */
    const imageColors = useMemo(() => {
        const seen = new Set<string>();
        return swatches
            .filter((s) => s.a === 255)
            .slice()
            .sort((x, y) => y.count - x.count || (x.hex < y.hex ? -1 : 1))
            .map((s) => s.hex.toLowerCase())
            .filter((hex) => !seen.has(hex) && !!seen.add(hex));
    }, [swatches]);
    const isImageColor = color !== null && imageColors.includes(color);

    // Opening the tool on an image picks the darkest of its most used colors, the usual outline
    // color. A color chosen earlier stays while it is still in the image; a custom color stays.
    const customRef = useRef(false);
    useEffect(() => {
        if (!active) return;
        if (color && (customRef.current || imageColors.includes(color))) return;
        if (imageColors.length === 0) return;
        const darkest = imageColors
            .slice(0, BORDER_CHIP_COUNT)
            .reduce((a, b) => (luminance(b) < luminance(a) ? b : a));
        customRef.current = false;
        setColorState(darkest);
    }, [active, color, imageColors]);

    const setColor = useCallback(
        (hex: string) => {
            const next = normalizeBorderHex(hex);
            if (!next) return;
            customRef.current = !imageColors.includes(next);
            setColorState(next);
        },
        [imageColors]
    );

    // Closing ends pick mode and drops the preview; a blocking edit ends pick mode too.
    useEffect(() => {
        if (blocked) setPicking(false);
    }, [blocked]);
    useEffect(() => {
        if (active) return;
        setPicking(false);
        setPreview(null);
        setFailedKey(null);
        cancel();
    }, [active, cancel]);

    const snapshot = snapshotId(imageCanvas);
    const key = color
        ? [snapshot, prefs.width, prefs.position, prefs.corners, prefs.holes, color].join('|')
        : '';
    const wanted = active && !blocked && !applying && !!imageCanvas && !!color;
    const current = preview && preview.key === key ? preview : null;
    const failed = failedKey === key;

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
                {
                    kind: 'border',
                    width,
                    height,
                    options: { ...settings, color: hexToRgb(hex) },
                },
                readPixels(canvas),
                progress
            );
            if (!result) return null;
            const out = document.createElement('canvas');
            out.width = result.width;
            out.height = result.height;
            // Applied, this canvas becomes the image snapshot that swatches and 3D read back.
            const ctx = out.getContext('2d', { willReadFrequently: true });
            if (!ctx) throw new Error('Canvas 2D context unavailable');
            ctx.putImageData(
                new ImageData(new Uint8ClampedArray(result.pixels), result.width, result.height),
                0,
                0
            );
            return {
                key: resultKey,
                snapshot: snapshotId(canvas),
                canvas: out,
                offsetX: result.padding.left,
                offsetY: result.padding.top,
                changedPixels: result.changedPixels,
                from: { width, height },
            };
        },
        [run]
    );

    // The live preview follows the settings once they settle.
    useEffect(() => {
        if (!wanted || current || failed || !imageCanvas || !color) return;
        let cancelled = false;
        const settings = prefs;
        const hex = color;
        const resultKey = key;
        const timer = setTimeout(() => {
            runBorder(imageCanvas, settings, hex, resultKey)
                .then((result) => {
                    if (!cancelled && result) setPreview(result);
                })
                .catch((err) => {
                    if (cancelled) return;
                    console.warn('Border preview failed', err);
                    setFailedKey(resultKey);
                });
        }, PREVIEW_DELAY_MS);
        return () => {
            cancelled = true;
            clearTimeout(timer);
            cancel();
        };
    }, [wanted, current, failed, imageCanvas, color, prefs, key, runBorder, cancel]);

    // A grown canvas must still fit what this device can import, or Apply could not encode it.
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

    const apply = useCallback(async () => {
        if (!canApply || !imageCanvas || !color || hasPendingTouchUps()) return;
        const isCurrent = beginProcessingEdit();
        if (!isCurrent) return;
        const label = 'Adding border';
        const source = imageCanvas;
        setApplying(true);
        setPicking(false);
        onWorkingChange(true, label);
        onProgress(0.01);
        try {
            await new Promise((r) => requestAnimationFrame(r));
            if (!isCurrent()) return;
            const result =
                current ??
                (await runBorder(source, prefs, color, key, (f) => onProgress(0.01 + 0.89 * f)));
            if (!result || !isCurrent()) return;
            // A fresh result also becomes the preview, so its status shows if it can't apply.
            if (result !== current) {
                setPreview(result);
                setFailedKey(null);
            }
            if (result.changedPixels === 0) return;
            const { width, height } = result.canvas;
            if (!fitsImageCanvasLimits(width, height, maxSide * maxSide)) return;
            onProgress(0.92);
            const blob = await new Promise<Blob | null>((resolve) =>
                result.canvas.toBlob(resolve, 'image/png')
            );
            if (!blob || !isCurrent()) return;
            onProgress(1);
            commitImage(createHistoryImageUrl(blob), result.canvas);
            onClose();
        } catch (err) {
            if (isCurrent()) console.warn('Adding border failed', err);
        } finally {
            setApplying(false);
            onWorkingChange(false, label);
        }
    }, [
        canApply,
        imageCanvas,
        color,
        hasPendingTouchUps,
        beginProcessingEdit,
        onWorkingChange,
        onProgress,
        current,
        runBorder,
        prefs,
        key,
        maxSide,
        commitImage,
        onClose,
    ]);

    // Escape closes the tool, unless pick mode, a popover or a dialog takes it first. While
    // Apply runs, Cancel is disabled and Escape waits too.
    useEffect(() => {
        if (!active || picking || applying) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== 'Escape' || e.defaultPrevented) return;
            const target = e.target instanceof Element ? e.target : null;
            if (target?.closest('[role="dialog"], [role="listbox"], [role="menu"]')) return;
            onClose();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [active, picking, applying, onClose]);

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

    // While new settings compute, the last preview of the same image stays on the canvas, so
    // the border and the view don't flicker between steps.
    const shown = !failed && preview && preview.snapshot === snapshot ? preview : null;
    const canvasPreview = useMemo<CanvasToolPreview | null>(
        () =>
            active && shown && shown.changedPixels > 0
                ? {
                      canvas: shown.canvas,
                      offsetX: shown.offsetX,
                      offsetY: shown.offsetY,
                      caption: t('borderTool.previewCaption'),
                  }
                : null,
        [active, shown, t]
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
        picking,
        setPicking,
        canvasPick,
        canvasPreview,
        status: !color
            ? ('noColor' as const)
            : failed
              ? ('failed' as const)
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
        retry: () => setFailedKey(null),
        applying,
        canApply,
        apply,
    };
}

export type BorderToolState = ReturnType<typeof useBorderTool>;
