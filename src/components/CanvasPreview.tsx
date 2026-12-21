import { useTranslation } from 'react-i18next';
import React, {
    useEffect,
    useImperativeHandle,
    useLayoutEffect,
    useRef,
    useState,
    forwardRef,
    useCallback,
    useMemo,
} from 'react';
import { isAllDefault } from '../lib/applyAdjustments';
import { useImageEditRenderer } from '../hooks/useImageEditRenderer';
import { Check, Move, X } from 'lucide-react';
import CanvasZoomBar from './CanvasZoomBar';
import {
    brushSpans,
    floodFill,
    hardenAlphaToColor,
    parseHexColor,
    rgbToHex,
    stampSpansIntoSurface,
    strokeLinePoints,
    wrapTextLines,
} from '../lib/touchup';
import type {
    CanvasToolPreview,
    ColorReplacementPreview,
    SwatchCanvasPick,
    SwatchCanvasView,
    TouchUpTool,
} from '../types';
import type { CanvasPreviewHandle } from '../types/workspace';
import {
    densestWindow,
    dimOtherColors,
    findColorPixels,
    writePixels,
    type PixelWindow,
} from '../lib/colorMerge';
import { SwatchCanvasOverlay } from './SwatchCanvasOverlay';
import { canvasToPngBlob, useEscapeKey } from '../hooks/canvasTools';
import type { TextTouchUp } from '../lib/historySteps';
import { nextAnimationFrame } from '@/lib/yield';

/** Defined in src/types so hooks never import from components. */
export type { CanvasPreviewHandle };

interface Props {
    imageSrc: string | null;
    imageCanvas: HTMLCanvasElement | null;
    isCropMode?: boolean;
    showCheckerboard?: boolean;
    adjustments?: Record<string, number>;
    onCropSelectionChange?: (hasValid: boolean) => void;
    /** Active 2D touch-up tool; while set, left-drag edits instead of panning. */
    touchUpTool?: TouchUpTool | null;
    /** Temporarily pause tool input without leaving the tool or baking a text draft. */
    touchUpDisabled?: boolean;
    /** Ignores new touch-up input without rolling back saves already queued. */
    touchUpPaused?: boolean;
    touchUpColor?: string;
    touchUpBrushSize?: number;
    touchUpTextSize?: number;
    /**
     * Receives the edited full-resolution PNG after each committed edit and
     * returns the object URL it was published under, so the preview can keep
     * its live canvases when that same URL comes back as the new imageSrc.
     */
    /** `text`: what a text placement drew, kept with its history step. */
    onTouchUpCommit?: (blob: Blob, text?: TextTouchUp) => string | void;
    onTouchUpPickColor?: (hex: string) => void;
    /** Called when the user presses Escape while a tool is active. */
    onTouchUpExit?: () => void;
    /** Image colors highlight or merge preview; replaces the drawn image while set. */
    swatchView?: SwatchCanvasView | null;
    /** Image colors pick mode: a left click reports the clicked pixel's color. */
    swatchPick?: SwatchCanvasPick | null;
    /** Exact colors shown swapped (chosen filaments), rendered by the image worker. */
    colorPreview?: ColorReplacementPreview | null;
    /** A shape-edge tool's result, drawn instead of the image and fitted with its margins. */
    toolPreview?: CanvasToolPreview | null;
    /** Where canvas captions go; bottom while tool options cover the top of the canvas. */
    captionPlacement?: 'top' | 'bottom';
}

/**
 * Where the image sits in the preview at zoom 1: fitted and centered, or with a tool preview,
 * fitted so the preview's added margins show too.
 */
function fitImage(
    cw: number,
    ch: number,
    iw: number,
    ih: number,
    tool: CanvasToolPreview | null | undefined
) {
    const fw = tool ? tool.canvas.width : iw;
    const fh = tool ? tool.canvas.height : ih;
    const ox = tool ? tool.offsetX : 0;
    const oy = tool ? tool.offsetY : 0;
    const baseScale = Math.min(cw / fw, ch / fh);
    return {
        baseScale,
        dx: (cw - fw * baseScale) / 2 + ox * baseScale,
        dy: (ch - fh * baseScale) / 2 + oy * baseScale,
    };
}

/** Strength of the highlight's dimming: other colors keep 30% of their brightness. */
const SWATCH_DIM = 0.7;
/** Shown size of each before/after inset, in CSS pixels. */
const INSET_SIZE = 128;

interface ActiveTouchStroke {
    pointerId: number;
    lastPoint: { x: number; y: number } | null;
    spans: ReturnType<typeof brushSpans>;
    rgba: [number, number, number, number];
    /** CPU-side working copy of the image; stamped in JS, blitted per event. */
    buffer: ImageData;
    changed: boolean;
    /** Pending region of `buffer` not yet blitted to the offscreen canvases. */
    dirty: { x0: number; y0: number; x1: number; y1: number } | null;
}

/** In-progress text placement, in image-pixel coordinates. */
interface TextDraft {
    /** Monotonic id so a freshly placed box grabs keyboard focus once. */
    id: number;
    x: number;
    y: number;
    /** Wrap width of the box in image pixels. */
    width: number;
    text: string;
}

const CROP_CORNERS = ['nw', 'ne', 'sw', 'se'] as const;
const CROP_SIDES = ['n', 's', 'w', 'e'] as const;

const CanvasPreview = forwardRef<CanvasPreviewHandle, Props>(
    (
        {
            imageSrc,
            imageCanvas,
            isCropMode,
            showCheckerboard,
            adjustments,
            onCropSelectionChange,
            touchUpTool,
            touchUpDisabled = false,
            touchUpPaused = false,
            touchUpColor,
            touchUpBrushSize,
            touchUpTextSize,
            onTouchUpCommit,
            onTouchUpPickColor,
            onTouchUpExit,
            swatchView = null,
            swatchPick = null,
            colorPreview = null,
            toolPreview = null,
            captionPlacement = 'top',
        },
        ref
    ) => {
        const { t } = useTranslation('workspace');
        const canvasRef = useRef<HTMLCanvasElement | null>(null);
        const previewContainerRef = useRef<HTMLDivElement | null>(null);
        // Immutable committed pixels; the original canvas below is an editable copy.
        const committedCanvasRef = useRef<HTMLCanvasElement | null>(null);
        const zoomRef = useRef<number>(1);
        const [zoomState, setZoomState] = useState<number>(1);
        /** What the zoom bar shows; drawing keeps it in step with zooming, panning and resizing. */
        const [view, setView] = useState({ scale: 1, fitted: true });
        // Track identity so every newly loaded source schedules its own render,
        // even if the previous source was already loaded.
        const [loadedCanvas, setLoadedCanvas] = useState<HTMLCanvasElement | null>(null);
        const imageLoaded = loadedCanvas !== null;
        const offsetRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
        const panningRef = useRef(false);
        const panStartXRef = useRef(0);
        const panStartYRef = useRef(0);
        const panStartOffsetRef = useRef({ x: 0, y: 0 });
        // crop selection in CSS pixels relative to container
        const [selection, setSelection] = useState<null | {
            x: number;
            y: number;
            w: number;
            h: number;
        }>(null);
        const selectionRef = useRef(selection);
        selectionRef.current = selection;
        const [hasValidCropSelection, setHasValidCropSelection] = useState(false);
        const draggingRef = useRef<null | {
            type: 'move' | 'resize';
            handle?: string;
            startX: number;
            startY: number;
            orig: { x: number; y: number; w: number; h: number };
        }>(null);

        // Offscreen originals & processed versions
        const originalCanvasRef = useRef<HTMLCanvasElement | null>(null);
        // A shape-edge tool's preview and what is drawn for it (with live adjustments applied).
        // Both are set together in one effect, so layout and drawing never mix two previews.
        const toolPreviewRef = useRef<CanvasToolPreview | null>(null);
        const toolPreviewDisplayRef = useRef<HTMLCanvasElement | null>(null);
        // Image colors view (dim or merge preview) at image size; null draws the image itself.
        const swatchCanvasRef = useRef<HTMLCanvasElement | null>(null);
        const {
            adjustedPreview,
            invalidatePreview,
            refreshPreview,
            editPreview,
            exportAdjusted,
            nozzleSource,
            nozzlePreview,
            narrowMerge,
            adjustPixels,
            previewFailed,
            render,
        } = useImageEditRenderer(imageSrc);
        const mountedRef = useRef(true);
        const activeTouchStrokeRef = useRef<ActiveTouchStroke | null>(null);
        // Object URLs of our own pending commits. When one of them arrives back
        // as imageSrc, the live canvases already hold exactly those pixels and
        // are kept as-is — drawing never blocks on the round trip.
        const selfCommitSrcsRef = useRef<Set<string>>(new Set());
        const selfCommitSrcRef = useRef<string | null>(null);
        // A successful touch-up can reach history before its shared canvas
        // loads. Retain its existing snapshot only for that interval, so a
        // later failed save can restore the actual last committed pixels.
        const touchUpSnapshotRef = useRef<{ src: string; canvas: HTMLCanvasElement } | null>(null);
        const releaseTouchUpSnapshot = useCallback(() => {
            const snapshot = touchUpSnapshotRef.current;
            touchUpSnapshotRef.current = null;
            if (snapshot) snapshot.canvas.width = snapshot.canvas.height = 1;
        }, []);
        // External replacements or a failed save invalidate in-flight commits.
        const externalImageGenerationRef = useRef(0);
        const touchUpCommitChainRef = useRef<Promise<void>>(Promise.resolve());
        const onTouchUpCommitRef = useRef(onTouchUpCommit);
        onTouchUpCommitRef.current = onTouchUpCommit;

        const hasAdjustments = useMemo(
            () => !!adjustments && !isAllDefault(adjustments),
            [adjustments]
        );
        const adjustmentsSig = useMemo(
            () => (hasAdjustments && adjustments ? JSON.stringify(adjustments) : ''),
            [adjustments, hasAdjustments]
        );
        // Chosen filament colors join live adjustments in one worker render.
        const replacements = colorPreview?.replacements;
        const replacementsSig = useMemo(
            () =>
                replacements && Object.keys(replacements).length
                    ? JSON.stringify(Object.entries(replacements).sort())
                    : '',
            [replacements]
        );
        const hasReplacements = replacementsSig !== '';
        const workerPreview = hasAdjustments || hasReplacements;
        const previewSig = `${adjustmentsSig}|${replacementsSig}`;

        const drawToCanvas = useCallback(() => {
            const canvas = canvasRef.current;
            const container = previewContainerRef.current;
            if (!canvas || !container) return;

            const dpr = window.devicePixelRatio || 1;
            const cw = container.clientWidth;
            const ch = container.clientHeight;

            canvas.width = Math.max(1, Math.floor(cw * dpr));
            canvas.height = Math.max(1, Math.floor(ch * dpr));
            canvas.style.width = `${cw}px`;
            canvas.style.height = `${ch}px`;

            const ctx = canvas.getContext('2d');
            if (!ctx) return;
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.clearRect(0, 0, cw, ch);

            const img = committedCanvasRef.current;
            if (!img) return;
            // Touch-up edits can be ahead of the committed snapshot.
            const original = originalCanvasRef.current;
            const iw = original?.width || img.width;
            const ih = original?.height || img.height;
            if (!iw || !ih) return;

            const { baseScale, dx, dy } = fitImage(cw, ch, iw, ih, toolPreviewRef.current);

            const userZoom = zoomRef.current || 1;
            const totalScale = baseScale * userZoom;
            const fitted =
                Math.abs(userZoom - 1) < 1e-3 &&
                Math.abs(offsetRef.current.x) < 0.5 &&
                Math.abs(offsetRef.current.y) < 0.5;
            setView((shown) =>
                shown.scale === totalScale && shown.fitted === fitted
                    ? shown
                    : { scale: totalScale, fitted }
            );

            ctx.setTransform(
                dpr * totalScale,
                0,
                0,
                dpr * totalScale,
                dpr * (offsetRef.current.x + dx),
                dpr * (offsetRef.current.y + dy)
            );
            // disable smoothing for preview so we don't introduce blended
            // colors when the image is scaled; use nearest-neighbor display
            // to show the exact pixel values after quantization.
            ctx.imageSmoothingEnabled = false;
            // Image colors highlight or merge preview, built from the unadjusted pixels.
            const swatchCanvas = swatchCanvasRef.current;
            const source = original ?? img;
            const tool = toolPreviewRef.current;
            const toolDisplay = toolPreviewDisplayRef.current;
            if (tool && toolDisplay) {
                ctx.drawImage(
                    toolDisplay,
                    -tool.offsetX,
                    -tool.offsetY,
                    toolDisplay.width,
                    toolDisplay.height
                );
            } else {
                const display =
                    swatchCanvas && swatchCanvas.width === iw && swatchCanvas.height === ih
                        ? swatchCanvas
                        : workerPreview
                          ? adjustedPreview(
                                source,
                                previewSig,
                                {
                                    adjustments: adjustments ?? {},
                                    ...(hasReplacements ? { replacements } : {}),
                                },
                                () => drawToCanvasRef.current()
                            )
                          : source;
                ctx.drawImage(display, 0, 0, iw, ih);
            }
            // resolve any waiters that are awaiting the next draw
            try {
                const waiters = drawWaitersRef.current.splice(0);
                waiters.forEach((r) => r());
            } catch {
                // ignore
            }
        }, [
            adjustedPreview,
            adjustments,
            previewSig,
            workerPreview,
            hasReplacements,
            replacements,
        ]);

        const drawToCanvasRef = useRef(drawToCanvas);
        drawToCanvasRef.current = drawToCanvas;

        const drawRafRef = useRef<number | null>(null);
        const requestDraw = useCallback(() => {
            if (drawRafRef.current !== null) return;
            drawRafRef.current = requestAnimationFrame(() => {
                drawRafRef.current = null;
                drawToCanvasRef.current();
            });
        }, []);

        // list of pending resolvers that callers can await via waitForNextDraw
        const drawWaitersRef = useRef<Array<() => void>>([]);

        /** `tool` defaults to the shown tool preview; null lays out the image alone. */
        const computeImageLayout = (tool: CanvasToolPreview | null = toolPreviewRef.current) => {
            const container = previewContainerRef.current;
            const img = committedCanvasRef.current;
            if (!container || !img) return null;
            const cw = container.clientWidth;
            const ch = container.clientHeight;
            // Same fallback as drawToCanvas: the offscreen canvas keeps layout
            // (and tool coordinates) stable while a committed edit reloads.
            const original = originalCanvasRef.current;
            const iw = original?.width || img.width;
            const ih = original?.height || img.height;
            if (!iw || !ih) return null;
            const { baseScale, dx, dy } = fitImage(cw, ch, iw, ih, tool);
            const dw = iw * baseScale;
            const dh = ih * baseScale;
            return { baseScale, dx, dy, dw, dh, cw, ch, iw, ih };
        };

        useEffect(() => {
            // Our own commits come back with canvases already holding exactly
            // these pixels; keep the canvases (and any in-progress stroke)
            // untouched so drawing stays continuous across history commits.
            selfCommitSrcRef.current =
                imageSrc && selfCommitSrcsRef.current.has(imageSrc) ? imageSrc : null;
            if (selfCommitSrcRef.current) {
                // React may batch several successful commits into one render.
                // Earlier URLs are history entries now, not pending self-commits;
                // retaining their markers would make Undo skip restoring pixels.
                for (const src of selfCommitSrcsRef.current) {
                    selfCommitSrcsRef.current.delete(src);
                    if (src === imageSrc) break;
                }
            }
            if (!selfCommitSrcRef.current) {
                releaseTouchUpSnapshot();
                selfCommitSrcsRef.current.clear();
                externalImageGenerationRef.current += 1;
                activeTouchStrokeRef.current = null;
                // A text draft's coordinates belong to the replaced image.
                if (textDraftRef.current) setTextDraft(null);
            }
        }, [imageSrc, releaseTouchUpSnapshot]);

        useEffect(() => {
            // Keep the live preview while the next history entry is loading.
            // Adjustment changes only redraw; they never reload source pixels.
            if (imageSrc && !imageCanvas) return;
            const isSelfCommit = !!imageSrc && selfCommitSrcRef.current === imageSrc;

            if (!imageSrc) {
                committedCanvasRef.current = null;
                originalCanvasRef.current = null;
                invalidatePreview();
                setLoadedCanvas(null);
                const canvas = canvasRef.current;
                if (canvas) {
                    const ctx = canvas.getContext('2d');
                    if (ctx) {
                        ctx.clearRect(0, 0, canvas.width, canvas.height);
                    }
                }
                return;
            }

            // Capture the relative image position at the view center so we can preserve the
            // user's view when the underlying image is replaced (e.g. after
            // baking, dedithering, or cropping). If there's no previous layout
            // available we'll fall back to the existing offset.
            const container = previewContainerRef.current;
            let prevCenterImageCoord: { x: number; y: number } | null = null;
            if (!isSelfCommit && container && committedCanvasRef.current) {
                const rect = container.getBoundingClientRect();
                const cx = rect.width / 2;
                const cy = rect.height / 2;
                const prevTool = toolPreviewRef.current;
                const prevLayout = computeImageLayout(prevTool);
                if (prevLayout) {
                    const prevScale = prevLayout.baseScale * (zoomRef.current || 1);
                    const imgX = (cx - (offsetRef.current.x + prevLayout.dx)) / prevScale;
                    const imgY = (cy - (offsetRef.current.y + prevLayout.dy)) / prevScale;
                    // With a tool preview on screen, anchor to the preview's pixels: an
                    // applied border's image is exactly that preview, margins included.
                    prevCenterImageCoord = prevTool
                        ? {
                              x: (imgX + prevTool.offsetX) / prevTool.canvas.width,
                              y: (imgY + prevTool.offsetY) / prevTool.canvas.height,
                          }
                        : { x: imgX / prevLayout.iw, y: imgY / prevLayout.ih };
                }
            }

            const img = imageCanvas!;
            committedCanvasRef.current = img;
            if (touchUpSnapshotRef.current?.src === imageSrc) releaseTouchUpSnapshot();
            if (isSelfCommit) {
                // The live canvases may already include another stroke.
                setLoadedCanvas(img);
                drawToCanvasRef.current();
                return;
            }
            // preserve current zoom (don't reset) and try to restore the
            // same image coordinate under the container center so the view
            // doesn't jump when swapping the image source.
            const iw = img.width;
            const ih = img.height;
            if (iw && ih) {
                setLoadedCanvas(img);
                originalCanvasRef.current = document.createElement('canvas');
                originalCanvasRef.current.width = iw;
                originalCanvasRef.current.height = ih;
                const octx = originalCanvasRef.current.getContext('2d');
                if (octx) {
                    octx.imageSmoothingEnabled = false;
                    octx.drawImage(img, 0, 0, iw, ih);
                }
                invalidatePreview();
            }

            // restore view center if we computed it earlier
            if (prevCenterImageCoord && container) {
                const rect = container.getBoundingClientRect();
                const cx = rect.width / 2;
                const cy = rect.height / 2;
                // A new image outdates any tool preview, so lay it out alone.
                const newLayout = computeImageLayout(null);
                if (newLayout) {
                    const newScale = newLayout.baseScale * (zoomRef.current || 1);
                    const newOffsetX =
                        cx - newLayout.dx - prevCenterImageCoord.x * newLayout.iw * newScale;
                    const newOffsetY =
                        cy - newLayout.dy - prevCenterImageCoord.y * newLayout.ih * newScale;
                    offsetRef.current = { x: newOffsetX, y: newOffsetY };
                }
            }

            drawToCanvasRef.current();
        }, [imageSrc, imageCanvas, invalidatePreview, releaseTouchUpSnapshot]);

        // initialize selection when entering crop mode
        useEffect(() => {
            if (!isCropMode) return;
            const initSelection = () => {
                const layout = computeImageLayout();
                if (!layout) return false;
                const { dx, dy, dw, dh, cw, ch } = layout;
                const userZoom = zoomRef.current || 1;
                // account for user pan (offsetRef) and zoom when computing visible image rect
                const x = dx + offsetRef.current.x;
                const y = dy + offsetRef.current.y;
                const w = dw * userZoom;
                const h = dh * userZoom;

                // clamp to container
                const sx = Math.max(0, Math.min(cw - 1, x));
                const sy = Math.max(0, Math.min(ch - 1, y));
                const sw = Math.max(1, Math.min(cw - sx, w));
                const sh = Math.max(1, Math.min(ch - sy, h));
                setSelection({ x: sx, y: sy, w: sw, h: sh });
                return true;
            };

            // try to init immediately; if image hasn't loaded yet computeImageLayout may return null
            const ok = initSelection();
            if (ok) return;
            // retry once on next animation frame after layout/img may be ready
            let raf = 0 as number;
            raf = requestAnimationFrame(() => initSelection());
            return () => cancelAnimationFrame(raf);
        }, [isCropMode, imageSrc]);

        // update hasValidCropSelection when selection changes
        useEffect(() => {
            const img = committedCanvasRef.current;
            const sel = selectionRef.current;
            if (!img || !sel) {
                setHasValidCropSelection(false);
                onCropSelectionChange?.(false);
                return;
            }
            const layout = computeImageLayout();
            const isValid = !!layout;
            setHasValidCropSelection(isValid);
            onCropSelectionChange?.(isValid);
        }, [selection, onCropSelectionChange]);

        const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

        // native wheel handler (non-passive) so we can call preventDefault()
        const onWheelCanvasRef = useRef<(e: WheelEvent) => void | null>(null);
        /** Zooms by `factor`, keeping the image under a point of the container in place. */
        const zoomAt = (cx: number, cy: number, factor: number) => {
            // The same fit drawing uses, including a tool preview's margins.
            const layout = computeImageLayout();
            if (!layout) return;
            const { dx, dy } = layout;

            const z = zoomRef.current || 1;
            const z2 = clamp(z * factor, 0.1, 32);

            const newOffsetX = cx - dx - (cx - dx - offsetRef.current.x) * (z2 / z);
            const newOffsetY = cy - dy - (cy - dy - offsetRef.current.y) * (z2 / z);

            zoomRef.current = z2;
            // update React state so HUD re-renders with new crop size
            setZoomState(z2);
            offsetRef.current = { x: newOffsetX, y: newOffsetY };
            drawToCanvas();
        };
        const onWheelCanvas = (e: WheelEvent) => {
            const container = previewContainerRef.current;
            if (!container) return;
            e.preventDefault();
            const rect = container.getBoundingClientRect();
            zoomAt(e.clientX - rect.left, e.clientY - rect.top, Math.exp(-e.deltaY * 0.0015));
        };
        onWheelCanvasRef.current = onWheelCanvas;
        const zoomFromCenter = (factor: number) => {
            const container = previewContainerRef.current;
            if (container) zoomAt(container.clientWidth / 2, container.clientHeight / 2, factor);
        };
        const fitView = () => {
            zoomRef.current = 1;
            setZoomState(1);
            offsetRef.current = { x: 0, y: 0 };
            drawToCanvas();
        };

        // Touch: two fingers zoom and move the image, and one finger moves it while zoomed in.
        // Otherwise one finger scrolls the page, as phones place the canvas above the controls.
        // While a tool or crop is active, its own handling gets every touch.
        const touchGestureRef = useRef<{ x: number; y: number; distance: number } | null>(null);
        const onTouchGestureRef = useRef<(e: TouchEvent) => void>(() => {});
        onTouchGestureRef.current = (e) => {
            const container = previewContainerRef.current;
            const touches = Array.from(e.touches);
            const moves = touches.length === 2 || (touches.length === 1 && !view.fitted);
            const onControl = e.target instanceof Element && !!e.target.closest('button');
            if (!container || !moves || touchUpActive || swatchPickActive || isCropMode) {
                touchGestureRef.current = null;
                return;
            }
            const rect = container.getBoundingClientRect();
            const [a, b = a] = touches;
            const next = {
                x: (a.clientX + b.clientX) / 2 - rect.left,
                y: (a.clientY + b.clientY) / 2 - rect.top,
                distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
            };
            const last = touchGestureRef.current;
            touchGestureRef.current = next;
            if (e.type !== 'touchmove') {
                // Keep one-finger taps on the zoom bar working.
                if (touches.length === 2 && !onControl) e.preventDefault();
                return;
            }
            if (e.cancelable) e.preventDefault();
            // A finger added or lifted starts a new gesture from where the others are.
            if (!last || (last.distance === 0) !== (next.distance === 0)) return;
            offsetRef.current = {
                x: offsetRef.current.x + next.x - last.x,
                y: offsetRef.current.y + next.y - last.y,
            };
            zoomAt(next.x, next.y, last.distance > 0 ? next.distance / last.distance : 1);
        };

        // === 2D touch-up tools ===

        // A pending external history entry still shows the previous preview.
        // Only our own commits may use those live pixels before their shared
        // snapshot loads: they were already applied to the original canvas.
        const hasCurrentImagePixels = () =>
            !!imageSrc &&
            !!originalCanvasRef.current &&
            ((!!imageCanvas && committedCanvasRef.current === imageCanvas) ||
                selfCommitSrcRef.current === imageSrc ||
                selfCommitSrcsRef.current.has(imageSrc));

        const touchUpActive =
            !!touchUpTool &&
            !touchUpDisabled &&
            !touchUpPaused &&
            !isCropMode &&
            imageLoaded &&
            hasCurrentImagePixels();
        const showBrushOutline =
            touchUpActive && (touchUpTool === 'brush' || touchUpTool === 'eraser');
        const brushOutlineRef = useRef<HTMLDivElement | null>(null);
        const onTouchUpExitRef = useRef(onTouchUpExit);
        onTouchUpExitRef.current = onTouchUpExit;

        // In-progress text placement: edited directly on the image, movable,
        // and width-resizable (word wrap), then rasterized on commit.
        const [textDraft, setTextDraft] = useState<TextDraft | null>(null);
        const textDraftRef = useRef(textDraft);
        textDraftRef.current = textDraft;
        const textDraftIdRef = useRef(0);
        const textDraftBoxRef = useRef<HTMLDivElement | null>(null);
        const textDraftAreaRef = useRef<HTMLTextAreaElement | null>(null);
        const commitTextDraftRef = useRef<() => void>(() => {});
        const syncTextDraftGeometryRef = useRef<() => void>(() => {});
        const touchUpFontSize = Math.max(4, Math.round(touchUpTextSize ?? 24));
        const TEXT_DRAFT_LINE_HEIGHT = 1.25;

        useEffect(() => {
            if (!touchUpTool || touchUpDisabled) return;
            const onKey = (e: KeyboardEvent) => {
                if (e.key !== 'Escape' || e.defaultPrevented) return;
                // Escape in a dialog (such as the nozzle preview) only closes that dialog.
                const target = e.target instanceof Element ? e.target : null;
                if (target?.closest('[role="dialog"], [role="alertdialog"]')) return;
                // First Escape discards an open text draft, second exits the tool.
                if (textDraftRef.current) {
                    setTextDraft(null);
                    return;
                }
                onTouchUpExitRef.current?.();
            };
            window.addEventListener('keydown', onKey);
            return () => window.removeEventListener('keydown', onKey);
        }, [touchUpTool, touchUpDisabled]);

        // Processing refuses every touch-up that is not in history yet, so drop
        // them before it reads the canvas (and stop a stroke still in progress).
        const pendingTouchUpCommitsRef = useRef(0);
        const rollbackUnsavedTouchUpsRef = useRef<() => void>(() => {});
        useLayoutEffect(() => {
            if (!touchUpDisabled) return;
            if (!activeTouchStrokeRef.current && pendingTouchUpCommitsRef.current === 0) return;
            rollbackUnsavedTouchUpsRef.current();
        }, [touchUpDisabled]);

        // Leaving the text tool (or entering crop) commits whatever was typed
        // instead of silently dropping it.
        useEffect(() => {
            if (touchUpTool === 'text' && !isCropMode) return;
            if (textDraftRef.current) commitTextDraftRef.current();
        }, [touchUpTool, isCropMode]);

        const clientToImagePixel = (clientX: number, clientY: number) => {
            const container = previewContainerRef.current;
            const layout = computeImageLayout();
            if (!container || !layout) return null;
            const rect = container.getBoundingClientRect();
            const scale = layout.baseScale * (zoomRef.current || 1);
            return {
                x: Math.floor((clientX - rect.left - (offsetRef.current.x + layout.dx)) / scale),
                y: Math.floor((clientY - rect.top - (offsetRef.current.y + layout.dy)) / scale),
                scale,
            };
        };

        const isInsideImage = (x: number, y: number) => {
            const original = originalCanvasRef.current;
            return !!original && x >= 0 && y >= 0 && x < original.width && y < original.height;
        };

        // === Image colors: highlight, merge preview, and pick mode ===

        const swatchViewKey = swatchView
            ? swatchView.kind === 'dim'
                ? `dim:${swatchView.color.join(',')}`
                : `merge:${swatchView.from.join(',')}>${swatchView.to.join(',')}`
            : '';
        const swatchPickActive =
            !!swatchPick && !touchUpActive && !isCropMode && imageLoaded && !!imageSrc;
        const swatchViewRef = useRef(swatchView);
        swatchViewRef.current = swatchView;
        const adjustmentsRef = useRef(adjustments);
        adjustmentsRef.current = adjustments;
        /** Unadjusted pixels, read once per image; touch-up commits change imageSrc. */
        const swatchSourceRef = useRef<{
            canvas: HTMLCanvasElement;
            src: string | null;
            data: ImageData;
            /** The same pixels with live adjustments, for display, keyed by their signature. */
            adjusted?: { sig: string; data: ImageData };
            /** The merge source's pixels and inset, kept while only the target changes. */
            merge?: {
                key: string;
                pixels: Uint32Array;
                win: PixelWindow | null;
                before: HTMLCanvasElement | null;
            };
        } | null>(null);
        const swatchReadFailedRef = useRef<{
            canvas: HTMLCanvasElement;
            src: string | null;
        } | null>(null);
        const readSwatchSource = () => {
            // While a new image or edit loads, the canvases still hold the previous pixels.
            if (!hasCurrentImagePixels()) return null;
            const source = originalCanvasRef.current ?? committedCanvasRef.current;
            if (!source || !source.width || !source.height) return null;
            // A readback that failed on this image is not retried on every pointer move.
            const failed = swatchReadFailedRef.current;
            if (failed && failed.canvas === source && failed.src === imageSrc) return null;
            const cached = swatchSourceRef.current;
            if (
                cached &&
                cached.canvas === source &&
                cached.src === imageSrc &&
                cached.data.width === source.width &&
                cached.data.height === source.height
            ) {
                return cached;
            }
            const sctx = source.getContext('2d');
            if (!sctx) return null;
            let data: ImageData;
            try {
                data = sctx.getImageData(0, 0, source.width, source.height);
            } catch (err) {
                // The normal image stays drawn; the highlight doesn't apply, and picking reads
                // single pixels instead.
                console.warn('swatch readback failed', err);
                swatchReadFailedRef.current = { canvas: source, src: imageSrc };
                return null;
            }
            const entry: NonNullable<typeof swatchSourceRef.current> = {
                canvas: source,
                src: imageSrc,
                data,
            };
            swatchSourceRef.current = entry;
            return entry;
        };
        const readSwatchSourceRef = useRef(readSwatchSource);
        readSwatchSourceRef.current = readSwatchSource;
        // One reusable image-sized buffer and canvas for the highlight and the preview.
        const swatchOutRef = useRef<{ data: ImageData; canvas: HTMLCanvasElement } | null>(null);
        const [mergeInset, setMergeInset] = useState<{
            before: HTMLCanvasElement;
            after: HTMLCanvasElement;
        } | null>(null);
        useEffect(() => {
            const view = swatchViewRef.current;
            if (!view || !loadedCanvas) {
                if (!loadedCanvas) swatchSourceRef.current = null;
                swatchOutRef.current = null;
                if (swatchCanvasRef.current) {
                    swatchCanvasRef.current = null;
                    requestDraw();
                }
                setMergeInset(null);
                return;
            }
            // Adjusting the full image runs in the image worker; a newer view abandons it.
            const controller = new AbortController();
            const { signal } = controller;
            const build = async () => {
                const entry = readSwatchSourceRef.current();
                if (!entry) return;
                const raw = entry.data;
                const w = raw.width;
                const h = raw.height;
                // Matching uses the raw pixels, as the swatches do; the display keeps live,
                // unbaked adjustments so the preview looks like the result.
                const adj = adjustmentsRef.current;
                let shownBase = raw;
                if (adjustmentsSig && adj) {
                    if (entry.adjusted?.sig !== adjustmentsSig) {
                        const data = await adjustPixels(raw, adj, signal);
                        entry.adjusted = { sig: adjustmentsSig, data };
                        if (signal.aborted) return;
                    }
                    shownBase = entry.adjusted.data;
                }
                let out = swatchOutRef.current;
                if (!out || out.data.width !== w || out.data.height !== h) {
                    const canvas = document.createElement('canvas');
                    canvas.width = w;
                    canvas.height = h;
                    out = { data: new ImageData(w, h), canvas };
                    swatchOutRef.current = out;
                }
                const crop = (from: CanvasImageSource, area: PixelWindow) => {
                    const c = document.createElement('canvas');
                    c.width = area.width;
                    c.height = area.height;
                    c.getContext('2d')?.drawImage(
                        from,
                        area.x,
                        area.y,
                        area.width,
                        area.height,
                        0,
                        0,
                        area.width,
                        area.height
                    );
                    return c;
                };
                let inset: typeof mergeInset = null;
                if (view.kind === 'dim') {
                    dimOtherColors(raw.data, view.color, SWATCH_DIM, out.data.data, shownBase.data);
                    out.canvas.getContext('2d')?.putImageData(out.data, 0, 0);
                } else {
                    const key = `${view.from.join(',')}|${adjustmentsSig}`;
                    if (entry.merge?.key !== key) {
                        const pixels = findColorPixels(raw.data, view.from);
                        // A zoomed before/after of where the merged color is densest.
                        const side = Math.max(12, Math.min(64, Math.round(Math.min(w, h) / 24)));
                        const win = densestWindow(pixels, w, h, side);
                        let before: HTMLCanvasElement | null = null;
                        if (win) {
                            // Only the inset's area, straight from the pixels.
                            before = document.createElement('canvas');
                            before.width = win.width;
                            before.height = win.height;
                            before
                                .getContext('2d')
                                ?.putImageData(
                                    shownBase,
                                    -win.x,
                                    -win.y,
                                    win.x,
                                    win.y,
                                    win.width,
                                    win.height
                                );
                        }
                        entry.merge = { key, pixels, win, before };
                    }
                    const { pixels, win, before } = entry.merge!;
                    out.data.data.set(raw.data);
                    writePixels(out.data.data, pixels, view.to);
                    const merged =
                        adjustmentsSig && adj
                            ? await adjustPixels(out.data, adj, signal)
                            : out.data;
                    if (signal.aborted) return;
                    out.canvas.getContext('2d')?.putImageData(merged, 0, 0);
                    if (win && before) inset = { before, after: crop(out.canvas, win) };
                }
                swatchCanvasRef.current = out.canvas;
                setMergeInset(inset);
                drawToCanvasRef.current();
            };
            const run = () => {
                build().catch((err: unknown) => {
                    if (!signal.aborted) console.warn('Image colors preview failed', err);
                });
            };
            // Hovering across a row of swatches rebuilds once it settles; a merge preview
            // follows the next frame.
            if (view.kind === 'dim') {
                const timer = setTimeout(run, 80);
                return () => {
                    clearTimeout(timer);
                    controller.abort();
                };
            }
            const frame = requestAnimationFrame(run);
            return () => {
                cancelAnimationFrame(frame);
                controller.abort();
            };
            // The key captures the view; the image identity and adjustments trigger a rebuild.
        }, [swatchViewKey, loadedCanvas, imageSrc, adjustmentsSig, requestDraw, adjustPixels]);
        // A tool preview shows live adjustments too, so it looks like the applied result.
        useEffect(() => {
            if (!toolPreview) {
                if (toolPreviewRef.current) {
                    toolPreviewRef.current = null;
                    toolPreviewDisplayRef.current = null;
                    requestDraw();
                }
                return;
            }
            const show = (display: HTMLCanvasElement) => {
                toolPreviewRef.current = toolPreview;
                toolPreviewDisplayRef.current = display;
                requestDraw();
            };
            const adj = adjustmentsRef.current;
            if (!adjustmentsSig || !adj) {
                show(toolPreview.canvas);
                return;
            }
            // Adjusted in the image worker; the previous preview stays until this one is ready.
            const controller = new AbortController();
            const { width, height } = toolPreview.canvas;
            void (async () => {
                let display = toolPreview.canvas;
                try {
                    const data = toolPreview.canvas
                        .getContext('2d')
                        ?.getImageData(0, 0, width, height);
                    if (data) {
                        const adjustedData = await adjustPixels(data, adj, controller.signal);
                        const adjusted = document.createElement('canvas');
                        adjusted.width = width;
                        adjusted.height = height;
                        adjusted.getContext('2d')?.putImageData(adjustedData, 0, 0);
                        display = adjusted;
                    }
                } catch (err) {
                    if (controller.signal.aborted) return;
                    // The unadjusted preview still shows the border.
                    console.warn('Adjusted tool preview failed', err);
                }
                if (!controller.signal.aborted) show(display);
            })();
            return () => controller.abort();
        }, [toolPreview, adjustmentsSig, requestDraw, adjustPixels]);
        // Pick mode samples the cached readback too; free it once neither needs it.
        useEffect(() => {
            if (!swatchPickActive && !swatchViewKey) swatchSourceRef.current = null;
        }, [swatchPickActive, swatchViewKey]);

        const swatchPickRef = useRef(swatchPick);
        swatchPickRef.current = swatchPick;
        const pickLabelRef = useRef<HTMLDivElement | null>(null);
        const exitSwatchPick = useCallback(() => swatchPickRef.current?.onExit(), []);
        useEscapeKey(swatchPickActive, exitSwatchPick);
        const readPixelAt = (clientX: number, clientY: number) => {
            const pt = clientToImagePixel(clientX, clientY);
            if (!pt || !isInsideImage(pt.x, pt.y)) return null;
            // Sampled from the cached readback: no canvas read on every pointer move.
            const raw = readSwatchSource()?.data;
            let px: ArrayLike<number>;
            let i = 0;
            if (raw && pt.x < raw.width && pt.y < raw.height) {
                i = (pt.y * raw.width + pt.x) * 4;
                px = raw.data;
            } else {
                // No full readback (it failed on a very large image): read just this pixel.
                const source = originalCanvasRef.current;
                if (!hasCurrentImagePixels() || !source) return null;
                try {
                    const one = source.getContext('2d')?.getImageData(pt.x, pt.y, 1, 1).data;
                    if (!one) return null;
                    px = one;
                } catch {
                    return null;
                }
            }
            const color: [number, number, number, number] =
                px[i + 3] === 0 ? [0, 0, 0, 0] : [px[i], px[i + 1], px[i + 2], px[i + 3]];
            return color;
        };
        const onSwatchPickPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
            if (!swatchPickActive || e.button !== 0) return;
            const color = readPixelAt(e.clientX, e.clientY);
            if (!color) return;
            e.preventDefault();
            swatchPick?.onPick(color);
        };
        const updatePickLabel = (clientX: number, clientY: number) => {
            const el = pickLabelRef.current;
            const container = previewContainerRef.current;
            if (!el || !container) return;
            const color = readPixelAt(clientX, clientY);
            const text = color ? swatchPick?.describe(color) : null;
            if (!text) {
                el.style.display = 'none';
                return;
            }
            const rect = container.getBoundingClientRect();
            el.textContent = text;
            el.style.display = 'block';
            el.style.left = `${clientX - rect.left + 14}px`;
            el.style.top = `${clientY - rect.top - 30}px`;
        };
        const hidePickLabel = () => {
            const el = pickLabelRef.current;
            if (el) el.style.display = 'none';
        };

        // Stamps one stroke point into the CPU buffer (no canvas readbacks)
        // and grows the pending dirty rect by the stamp's clamped bounding box.
        const stampStrokePoint = (stroke: ActiveTouchStroke, x: number, y: number) => {
            if (!stampSpansIntoSurface(stroke.buffer, x, y, stroke.spans, stroke.rgba)) return;
            stroke.changed = true;

            let x0 = x;
            let x1 = x;
            let y0 = y;
            let y1 = y;
            for (const span of stroke.spans) {
                if (x + span.dx0 < x0) x0 = x + span.dx0;
                if (x + span.dx1 > x1) x1 = x + span.dx1;
                if (y + span.dy < y0) y0 = y + span.dy;
                if (y + span.dy > y1) y1 = y + span.dy;
            }
            x0 = Math.max(0, x0);
            y0 = Math.max(0, y0);
            x1 = Math.min(stroke.buffer.width - 1, x1);
            y1 = Math.min(stroke.buffer.height - 1, y1);
            if (x1 < x0 || y1 < y0) return;

            const dirty = stroke.dirty;
            if (!dirty) {
                stroke.dirty = { x0, y0, x1, y1 };
            } else {
                dirty.x0 = Math.min(dirty.x0, x0);
                dirty.y0 = Math.min(dirty.y0, y0);
                dirty.x1 = Math.max(dirty.x1, x1);
                dirty.y1 = Math.max(dirty.y1, y1);
            }
        };

        // Blits the pending buffer region onto the offscreen canvases.
        // putImageData writes raw RGBA (including transparent pixels), which
        // is exactly right for hard-edged edits; the processed canvas gets the
        // same raw pixels so live feedback survives active adjustments, and a
        // single recompute at commit time reconciles the adjusted view.
        const blitStrokeDirty = (stroke: ActiveTouchStroke) => {
            const dirty = stroke.dirty;
            if (!dirty) return;
            stroke.dirty = null;
            const w = dirty.x1 - dirty.x0 + 1;
            const h = dirty.y1 - dirty.y0 + 1;
            for (const canvas of [originalCanvasRef.current, editPreview()]) {
                const ctx = canvas?.getContext('2d');
                if (!ctx) continue;
                ctx.putImageData(stroke.buffer, 0, 0, dirty.x0, dirty.y0, w, h);
            }
            requestDraw();
        };

        // Roll back all unsaved strokes, including the active one and snapshots
        // still queued for history, to the last successful history entry.
        const rollbackUnsavedTouchUps = () => {
            externalImageGenerationRef.current += 1;
            activeTouchStrokeRef.current = null;
            const img = touchUpSnapshotRef.current?.canvas ?? committedCanvasRef.current;
            const liveOriginal = originalCanvasRef.current;
            const octx = liveOriginal?.getContext('2d');
            if (img && liveOriginal && octx) {
                octx.clearRect(0, 0, liveOriginal.width, liveOriginal.height);
                octx.imageSmoothingEnabled = false;
                octx.drawImage(img, 0, 0);
            }
            invalidatePreview();
            requestDraw();
        };
        rollbackUnsavedTouchUpsRef.current = rollbackUnsavedTouchUps;

        // Commits are serialized so rapid strokes land in history in order.
        // Drawing never waits on a commit: the offscreen canvases stay the
        // source of truth, and the imageSrc round trip is absorbed by the
        // self-commit fast path in the image-loading effect.
        const queueTouchUpCommit = (text?: TextTouchUp) => {
            const original = originalCanvasRef.current;
            const commitCallback = onTouchUpCommitRef.current;
            if (!original || !commitCallback) return;
            // Capture this edit now, before a later pointer event mutates the
            // shared live canvas while an earlier history commit is encoding.
            const snapshot = document.createElement('canvas');
            snapshot.width = original.width;
            snapshot.height = original.height;
            const snapshotContext = snapshot.getContext('2d');
            if (!snapshotContext) return;
            snapshotContext.imageSmoothingEnabled = false;
            snapshotContext.drawImage(original, 0, 0);
            const externalGeneration = externalImageGenerationRef.current;
            pendingTouchUpCommitsRef.current += 1;
            touchUpCommitChainRef.current = touchUpCommitChainRef.current.then(async () => {
                try {
                    if (!mountedRef.current) return;
                    // The image was replaced from outside (undo, quantize, …)
                    // after this edit was made — the edit is gone by design.
                    if (externalImageGenerationRef.current !== externalGeneration) return;

                    let blob: Blob | null;
                    try {
                        blob = await canvasToPngBlob(snapshot);
                    } catch {
                        // Browsers can throw instead of invoking the callback
                        // with null. Both failures must leave the queue usable.
                        blob = null;
                    }
                    if (
                        !mountedRef.current ||
                        externalImageGenerationRef.current !== externalGeneration
                    ) {
                        return;
                    }
                    // The owner may refuse the edit (processing started meanwhile);
                    // a refused edit must not stay on the canvas outside history.
                    const url = blob ? commitCallback(blob, text) : undefined;
                    if (typeof url === 'string') {
                        selfCommitSrcsRef.current.add(url);
                        releaseTouchUpSnapshot();
                        touchUpSnapshotRef.current = { src: url, canvas: snapshot };
                        // One recompute per commit keeps the adjusted preview exact
                        // without paying for it on every pointer move. The current adjusted
                        // image, which already shows the strokes, stays up until it lands.
                        refreshPreview();
                        requestDraw();
                    } else {
                        rollbackUnsavedTouchUps();
                    }
                } finally {
                    pendingTouchUpCommitsRef.current -= 1;
                    // The retained successful snapshot has one explicit owner;
                    // cancelled and failed snapshots can release their pixels now.
                    if (touchUpSnapshotRef.current?.canvas !== snapshot) {
                        snapshot.width = snapshot.height = 1;
                    }
                }
            });
        };

        // Rasterizes the draft box: canvas-measured word wrap at the draft
        // width, hardened to the exact tool color, drawn at the box origin.
        const commitTextDraft = () => {
            const draft = textDraftRef.current;
            setTextDraft(null);
            if (!draft || !draft.text.trim()) return;
            const rgb = parseHexColor(touchUpColor ?? '#000000');
            if (!rgb) return;
            const original = originalCanvasRef.current;
            const octx = original?.getContext('2d');
            if (!original || !octx) return;

            const fontSize = touchUpFontSize;
            const lineHeight = Math.round(fontSize * TEXT_DRAFT_LINE_HEIGHT);
            const font = `bold ${fontSize}px sans-serif`;
            const scratch = document.createElement('canvas');
            const measureCtx = scratch.getContext('2d');
            if (!measureCtx) return;
            measureCtx.font = font;
            const lines = wrapTextLines(
                draft.text,
                draft.width,
                (s) => measureCtx.measureText(s).width
            );
            scratch.width = Math.max(1, Math.ceil(draft.width) + 2);
            scratch.height = Math.max(1, lines.length * lineHeight + 2);
            const sctx = scratch.getContext('2d');
            if (!sctx) return;
            // Resizing the canvas reset the context state — set font again.
            sctx.font = font;
            sctx.textBaseline = 'top';
            const baselinePad = Math.round((lineHeight - fontSize) / 2);
            lines.forEach((line, index) => {
                if (line) sctx.fillText(line, 1, 1 + index * lineHeight + baselinePad);
            });
            // Harden anti-aliased glyph edges to the exact target color so
            // text does not leak blended colors into the palette.
            const stamp = sctx.getImageData(0, 0, scratch.width, scratch.height);
            hardenAlphaToColor(stamp.data, rgb);
            sctx.putImageData(stamp, 0, 0);
            for (const canvas of [originalCanvasRef.current, editPreview()]) {
                const ctx = canvas?.getContext('2d');
                if (!ctx) continue;
                ctx.imageSmoothingEnabled = false;
                ctx.drawImage(scratch, draft.x - 1, draft.y - 1);
            }
            requestDraw();
            queueTouchUpCommit({
                text: draft.text,
                size: fontSize,
                color: touchUpColor ?? '#000000',
                x: draft.x,
                y: draft.y,
            });
        };
        commitTextDraftRef.current = commitTextDraft;

        // Positions the draft box over its image-pixel rect. Applied outside
        // React so panning and zooming keep the box glued to the image.
        const syncTextDraftGeometry = () => {
            const el = textDraftBoxRef.current;
            const draft = textDraftRef.current;
            if (!el || !draft) return;
            const layout = computeImageLayout();
            if (!layout) return;
            const scale = layout.baseScale * (zoomRef.current || 1);
            el.style.left = `${draft.x * scale + offsetRef.current.x + layout.dx}px`;
            el.style.top = `${draft.y * scale + offsetRef.current.y + layout.dy}px`;
            el.style.width = `${draft.width * scale}px`;
            el.style.fontSize = `${touchUpFontSize * scale}px`;
            const area = textDraftAreaRef.current;
            if (area) {
                // Grow the textarea to its wrapped content.
                area.style.height = '0px';
                area.style.height = `${Math.max(area.scrollHeight, touchUpFontSize * scale * TEXT_DRAFT_LINE_HEIGHT)}px`;
            }
        };
        syncTextDraftGeometryRef.current = syncTextDraftGeometry;

        useEffect(() => {
            syncTextDraftGeometryRef.current();
        });

        // A freshly placed draft box grabs keyboard focus so typing starts
        // immediately after the click.
        useEffect(() => {
            if (textDraft?.id) textDraftAreaRef.current?.focus();
        }, [textDraft?.id]);

        // Dragging the move handle repositions the box; dragging the right
        // edge changes its wrap width. Both are in image-pixel space.
        const startTextDraftDrag = (e: React.PointerEvent, mode: 'move' | 'resize') => {
            const draft = textDraftRef.current;
            if (!draft || e.button !== 0) return;
            e.preventDefault();
            e.stopPropagation();
            const startClientX = e.clientX;
            const startClientY = e.clientY;
            const start = { x: draft.x, y: draft.y, width: draft.width };
            const original = originalCanvasRef.current;
            const iw = original?.width ?? draft.width;
            const ih = original?.height ?? 0;

            const onMove = (ev: PointerEvent) => {
                const layout = computeImageLayout();
                if (!layout) return;
                const scale = layout.baseScale * (zoomRef.current || 1);
                const dxImg = (ev.clientX - startClientX) / scale;
                const dyImg = (ev.clientY - startClientY) / scale;
                setTextDraft((current) => {
                    if (!current) return current;
                    if (mode === 'move') {
                        return {
                            ...current,
                            x: Math.round(
                                Math.max(-current.width + 8, Math.min(iw - 8, start.x + dxImg))
                            ),
                            y: Math.round(
                                Math.max(-touchUpFontSize, Math.min(ih - 4, start.y + dyImg))
                            ),
                        };
                    }
                    const minWidth = Math.max(16, touchUpFontSize * 2);
                    return {
                        ...current,
                        width: Math.round(Math.max(minWidth, Math.min(iw, start.width + dxImg))),
                    };
                });
            };
            const onUp = () => {
                window.removeEventListener('pointermove', onMove);
                window.removeEventListener('pointerup', onUp);
            };
            window.addEventListener('pointermove', onMove);
            window.addEventListener('pointerup', onUp);
        };

        const onTouchUpPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
            const tool = touchUpTool;
            if (!tool || !touchUpActive || e.button !== 0) return;
            const original = originalCanvasRef.current;
            const octx = original?.getContext('2d');
            if (!original || !octx) return;
            const pt = clientToImagePixel(e.clientX, e.clientY);
            if (!pt || !isInsideImage(pt.x, pt.y)) return;

            e.preventDefault();

            if (tool === 'brush' || tool === 'eraser') {
                const rgb = tool === 'eraser' ? null : parseHexColor(touchUpColor ?? '#000000');
                if (tool === 'brush' && !rgb) return;
                // One readback per stroke: every stamp afterwards works on this
                // CPU buffer and is blitted back with putImageData.
                const stroke: ActiveTouchStroke = {
                    pointerId: e.pointerId,
                    lastPoint: { x: pt.x, y: pt.y },
                    spans: brushSpans(touchUpBrushSize ?? 1),
                    rgba: rgb ? [rgb[0], rgb[1], rgb[2], 255] : [0, 0, 0, 0],
                    buffer: octx.getImageData(0, 0, original.width, original.height),
                    changed: false,
                    dirty: null,
                };
                stampStrokePoint(stroke, pt.x, pt.y);
                blitStrokeDirty(stroke);
                activeTouchStrokeRef.current = stroke;
                e.currentTarget.setPointerCapture(e.pointerId);
                return;
            }

            if (tool === 'picker') {
                const pixel = octx.getImageData(pt.x, pt.y, 1, 1).data;
                if (pixel[3] > 0) onTouchUpPickColor?.(rgbToHex(pixel[0], pixel[1], pixel[2]));
                return;
            }

            if (tool === 'fill') {
                const rgb = parseHexColor(touchUpColor ?? '#000000');
                if (!rgb) return;
                const surface = octx.getImageData(0, 0, original.width, original.height);
                if (!floodFill(surface, pt.x, pt.y, [rgb[0], rgb[1], rgb[2], 255])) return;
                octx.putImageData(surface, 0, 0);
                const pctx = editPreview()?.getContext('2d');
                if (pctx) pctx.putImageData(surface, 0, 0);
                requestDraw();
                queueTouchUpCommit();
                return;
            }

            if (tool === 'text') {
                // Clicking outside an open draft commits it, then a fresh box
                // opens at the click point and takes keyboard focus.
                if (textDraftRef.current) commitTextDraft();
                const iw = original.width;
                const ih = original.height;
                const minWidth = Math.max(16, touchUpFontSize * 2);
                const width = Math.max(minWidth, Math.min(iw - pt.x, Math.round(iw * 0.4)));
                setTextDraft({
                    id: ++textDraftIdRef.current,
                    x: Math.max(0, Math.min(iw - minWidth, pt.x)),
                    y: Math.max(0, Math.min(ih - touchUpFontSize, pt.y)),
                    width,
                    text: '',
                });
            }
        };

        const onTouchUpPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
            const stroke = activeTouchStrokeRef.current;
            if (!stroke || stroke.pointerId !== e.pointerId) return;
            e.preventDefault();

            const pt = clientToImagePixel(e.clientX, e.clientY);
            if (!pt) return;
            // Points outside the image are stamped too (clipped per span) so a
            // fast stroke across the image edge stays connected.
            const points = stroke.lastPoint
                ? strokeLinePoints(stroke.lastPoint.x, stroke.lastPoint.y, pt.x, pt.y)
                : [[pt.x, pt.y] as [number, number]];
            for (const [x, y] of points) stampStrokePoint(stroke, x, y);
            stroke.lastPoint = { x: pt.x, y: pt.y };
            blitStrokeDirty(stroke);
        };

        const finishTouchUpStroke = (e: React.PointerEvent<HTMLDivElement>) => {
            const stroke = activeTouchStrokeRef.current;
            if (!stroke || stroke.pointerId !== e.pointerId) return;

            activeTouchStrokeRef.current = null;
            if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                e.currentTarget.releasePointerCapture(e.pointerId);
            }
            blitStrokeDirty(stroke);
            if (stroke.changed) queueTouchUpCommit();
        };

        // Size-accurate hover outline for brush/eraser, updated via direct DOM
        // writes on pointermove to avoid re-rendering per pointer event.
        const updateBrushOutline = (clientX: number, clientY: number) => {
            const el = brushOutlineRef.current;
            if (!el) return;
            const pt = clientToImagePixel(clientX, clientY);
            const layout = computeImageLayout();
            if (!pt || !layout || !isInsideImage(pt.x, pt.y)) {
                el.style.display = 'none';
                return;
            }
            const size = Math.max(1, Math.floor(touchUpBrushSize ?? 1));
            const originX = pt.x - Math.floor((size - 1) / 2);
            const originY = pt.y - Math.floor((size - 1) / 2);
            el.style.display = 'block';
            el.style.left = `${originX * pt.scale + offsetRef.current.x + layout.dx}px`;
            el.style.top = `${originY * pt.scale + offsetRef.current.y + layout.dy}px`;
            el.style.width = `${size * pt.scale}px`;
            el.style.height = `${size * pt.scale}px`;
        };

        const hideBrushOutline = () => {
            const el = brushOutlineRef.current;
            if (el) el.style.display = 'none';
        };

        const startPan = (e: React.MouseEvent) => {
            // prevent browser's native drag behavior when dragging quickly
            e.preventDefault();
            if (e.button === 0 && (touchUpActive || swatchPickActive)) {
                return;
            }
            // Middle-drag always pans, so the view stays movable with a tool active.
            if (e.button !== 0 && e.button !== 1) return;
            panningRef.current = true;
            panStartXRef.current = e.clientX;
            panStartYRef.current = e.clientY;
            panStartOffsetRef.current = { ...offsetRef.current };
            document.body.style.cursor = 'grabbing';

            const onMove = (ev: MouseEvent) => {
                if (!panningRef.current) return;
                const dx = ev.clientX - panStartXRef.current;
                const dy = ev.clientY - panStartYRef.current;
                offsetRef.current = {
                    x: panStartOffsetRef.current.x + dx,
                    y: panStartOffsetRef.current.y + dy,
                };
                drawToCanvas();
                // Keep the text draft box glued to the image while panning.
                syncTextDraftGeometryRef.current();
            };
            const onUp = () => {
                panningRef.current = false;
                document.body.style.cursor = '';
                window.removeEventListener('mousemove', onMove);
                window.removeEventListener('mouseup', onUp);
            };
            window.addEventListener('mousemove', onMove);
            window.addEventListener('mouseup', onUp);
        };

        const selectionRafRef = useRef<number | null>(null);
        const pendingSelectionRef = useRef<null | { x: number; y: number; w: number; h: number }>(
            null
        );
        const scheduleSelection = (next: { x: number; y: number; w: number; h: number }) => {
            pendingSelectionRef.current = next;
            if (selectionRafRef.current !== null) return;
            selectionRafRef.current = requestAnimationFrame(() => {
                selectionRafRef.current = null;
                if (pendingSelectionRef.current) {
                    setSelection(pendingSelectionRef.current);
                    pendingSelectionRef.current = null;
                }
            });
        };
        const flushPendingSelection = () => {
            if (selectionRafRef.current !== null) {
                cancelAnimationFrame(selectionRafRef.current);
                selectionRafRef.current = null;
            }
            if (pendingSelectionRef.current) {
                setSelection(pendingSelectionRef.current);
                pendingSelectionRef.current = null;
            }
        };

        // Pointer interactions for crop selection
        const onSelectionPointerDown = (e: React.MouseEvent) => {
            // only handle left button
            // prevent native drag (images/anchors) and text selection
            e.preventDefault();
            if (e.button !== 0) return;
            const target = e.target as HTMLElement;
            const handle = target.dataset.handle;
            const rect = previewContainerRef.current?.getBoundingClientRect();
            if (!rect) return;
            const x = e.clientX - rect.left;
            const y = e.clientY - rect.top;
            const sel = selectionRef.current;
            if (!sel) return;
            if (handle) {
                // start resize
                draggingRef.current = {
                    type: 'resize',
                    handle,
                    startX: x,
                    startY: y,
                    orig: { ...sel },
                };
            } else {
                // inside selection -> move
                draggingRef.current = {
                    type: 'move',
                    startX: x,
                    startY: y,
                    orig: { ...sel },
                };
            }

            const onMove = (ev: MouseEvent) => {
                const r = previewContainerRef.current?.getBoundingClientRect();
                if (!r) return;
                const mx = ev.clientX - r.left;
                const my = ev.clientY - r.top;
                const drag = draggingRef.current;
                if (!drag) return;
                const minSize = 20;
                if (drag.type === 'move') {
                    const dx = mx - drag.startX;
                    const dy = my - drag.startY;
                    const nx = drag.orig.x + dx;
                    const ny = drag.orig.y + dy;
                    // clamp within container
                    const cw = r.width;
                    const ch = r.height;
                    const clampedX = Math.max(0, Math.min(cw - drag.orig.w, nx));
                    const clampedY = Math.max(0, Math.min(ch - drag.orig.h, ny));
                    scheduleSelection({
                        x: clampedX,
                        y: clampedY,
                        w: drag.orig.w,
                        h: drag.orig.h,
                    });
                } else if (drag.type === 'resize') {
                    const handle = drag.handle || '';
                    const { x: ox, y: oy, w: ow, h: oh } = drag.orig;
                    let nx = ox;
                    let ny = oy;
                    let nw = ow;
                    let nh = oh;
                    const cx = mx;
                    const cy = my;
                    // handle resize logic for corners/sides
                    if (handle.includes('n')) {
                        const newY = Math.min(oy + oh - minSize, cy);
                        nh = oy + oh - newY;
                        ny = newY;
                    }
                    if (handle.includes('s')) {
                        nh = Math.max(minSize, cy - oy);
                    }
                    if (handle.includes('w')) {
                        const newX = Math.min(ox + ow - minSize, cx);
                        nw = ox + ow - newX;
                        nx = newX;
                    }
                    if (handle.includes('e')) {
                        nw = Math.max(minSize, cx - ox);
                    }
                    // clamp to container
                    const cw = r.width;
                    const ch = r.height;
                    nx = Math.max(0, Math.min(nx, cw - 1));
                    ny = Math.max(0, Math.min(ny, ch - 1));
                    nw = Math.max(minSize, Math.min(nw, cw - nx));
                    nh = Math.max(minSize, Math.min(nh, ch - ny));
                    scheduleSelection({ x: nx, y: ny, w: nw, h: nh });
                }
            };

            const onUp = () => {
                draggingRef.current = null;
                flushPendingSelection();
                window.removeEventListener('mousemove', onMove);
                window.removeEventListener('mouseup', onUp);
            };
            window.addEventListener('mousemove', onMove);
            window.addEventListener('mouseup', onUp);
        };

        useEffect(() => {
            const container = previewContainerRef.current;
            if (!container) return;
            const ro = new ResizeObserver(() => requestDraw());
            ro.observe(container);
            window.addEventListener('resize', requestDraw);

            // attach native wheel listener as non-passive so we can call preventDefault()
            const wrapper = (ev: Event) => {
                const w = ev as WheelEvent;
                if (onWheelCanvasRef.current) onWheelCanvasRef.current(w);
            };
            container.addEventListener('wheel', wrapper as EventListener, {
                passive: false,
            });
            const onTouch = (ev: TouchEvent) => onTouchGestureRef.current(ev);
            const touchEvents = ['touchstart', 'touchmove', 'touchend', 'touchcancel'] as const;
            for (const type of touchEvents) {
                container.addEventListener(type, onTouch, { passive: false });
            }

            return () => {
                ro.disconnect();
                window.removeEventListener('resize', requestDraw);
                container.removeEventListener('wheel', wrapper as EventListener);
                for (const type of touchEvents) container.removeEventListener(type, onTouch);
            };
        }, [requestDraw]);

        // Drop pending adjustment work when reset makes the raw image current.
        useEffect(() => {
            if (!workerPreview) invalidatePreview();
            requestDraw();
        }, [workerPreview, previewSig, invalidatePreview, requestDraw]);

        useEffect(() => {
            mountedRef.current = true;
            return () => {
                mountedRef.current = false;
                releaseTouchUpSnapshot();
                externalImageGenerationRef.current += 1;
                activeTouchStrokeRef.current = null;
                originalCanvasRef.current = null;
                if (drawRafRef.current !== null) {
                    cancelAnimationFrame(drawRafRef.current);
                    // Reset so requestDraw works again after a StrictMode
                    // remount; a stale id here permanently gates scheduling.
                    drawRafRef.current = null;
                }
                if (selectionRafRef.current !== null) {
                    cancelAnimationFrame(selectionRafRef.current);
                    selectionRafRef.current = null;
                }
            };
        }, [releaseTouchUpSnapshot]);

        const mapCropSelectionToPixels = (
            sel: { x: number; y: number; w: number; h: number },
            iw: number,
            ih: number,
            userZoom: number
        ) => {
            const layout = computeImageLayout();
            if (!layout) return null;
            const scale = layout.baseScale * userZoom;
            const sx = clamp((sel.x - (offsetRef.current.x + layout.dx)) / scale, 0, iw);
            const sy = clamp((sel.y - (offsetRef.current.y + layout.dy)) / scale, 0, ih);
            const sw = Math.max(1, Math.min(iw - sx, sel.w / scale));
            const sh = Math.max(1, Math.min(ih - sy, sel.h / scale));
            return {
                sx,
                sy,
                sw,
                sh,
                outW: Math.max(1, Math.round(sw)),
                outH: Math.max(1, Math.round(sh)),
            };
        };

        useImperativeHandle(ref, () => ({
            redraw: () => drawToCanvas(),
            redrawAsync: async (): Promise<void> => {
                drawToCanvas();
                await nextAnimationFrame();
            },
            waitForNextDraw: (): Promise<void> => {
                return new Promise((resolve) => {
                    drawWaitersRef.current.push(resolve);
                });
            },
            exportCroppedImage: async () => {
                if (!hasCurrentImagePixels()) return null;
                const img = originalCanvasRef.current;
                const sel = selectionRef.current;
                if (!img || !sel) return null;
                const crop = mapCropSelectionToPixels(
                    sel,
                    img.width,
                    img.height,
                    zoomRef.current || 1
                );
                if (!crop) return null;
                // Whole pixels only, copied exactly, so a project can replay the crop.
                // The size shown while selecting; the origin moves in when it would overhang.
                const width = Math.min(img.width, crop.outW);
                const height = Math.min(img.height, crop.outH);
                const rect = {
                    x: Math.min(img.width - width, Math.max(0, Math.round(crop.sx))),
                    y: Math.min(img.height - height, Math.max(0, Math.round(crop.sy))),
                    width,
                    height,
                };
                const sourceCtx = img.getContext('2d', { willReadFrequently: true });
                if (!sourceCtx) return null;
                const pixels = sourceCtx.getImageData(rect.x, rect.y, rect.width, rect.height);
                const outCanvas = document.createElement('canvas');
                outCanvas.width = rect.width;
                outCanvas.height = rect.height;
                const ctx = outCanvas.getContext('2d');
                if (!ctx) return null;
                ctx.putImageData(pixels, 0, 0);
                const blob = await canvasToPngBlob(outCanvas);
                return blob ? { blob, rect } : null;
            },
            hasValidCropSelection: (): boolean => {
                return hasValidCropSelection;
            },
            exportImageBlob: async (): Promise<Blob | null> => {
                if (!hasCurrentImagePixels()) return null;
                const source = originalCanvasRef.current ?? committedCanvasRef.current;
                if (!source) return null;
                const iw = source.width;
                const ih = source.height;
                if (!iw || !ih) return null;
                const outCanvas = document.createElement('canvas');
                outCanvas.width = iw;
                outCanvas.height = ih;
                const ctx = outCanvas.getContext('2d');
                if (!ctx) return null;
                // draw without smoothing to ensure exported pixels match
                // the source image exactly (no interpolation artifacts)
                ctx.imageSmoothingEnabled = false;
                ctx.imageSmoothingQuality = 'low';
                ctx.drawImage(source, 0, 0, iw, ih);
                return await canvasToPngBlob(outCanvas);
            },
            // A stroke still being drawn has already changed the live pixels.
            hasPendingTouchUps: () =>
                pendingTouchUpCommitsRef.current > 0 || !!activeTouchStrokeRef.current,
            settleTouchUps: () => touchUpCommitChainRef.current,
            readImageData: (): ImageData | null => {
                if (!hasCurrentImagePixels()) return null;
                const source = originalCanvasRef.current ?? committedCanvasRef.current;
                if (!source || !source.width || !source.height) return null;
                const sctx = source.getContext('2d', { willReadFrequently: true });
                return sctx ? sctx.getImageData(0, 0, source.width, source.height) : null;
            },
            exportAdjustedImageBlob: async (
                adjustmentsOverride?: Record<string, number>,
                replacementsOverride?: Record<string, string>
            ): Promise<Blob | null> => {
                if (!hasCurrentImagePixels()) return null;
                const source = originalCanvasRef.current ?? committedCanvasRef.current;
                if (!source) return null;
                return exportAdjusted(source, {
                    adjustments: adjustmentsOverride ?? adjustments ?? {},
                    ...(replacementsOverride ? { replacements: replacementsOverride } : {}),
                });
            },
            captureEditedImage: async (signal) => {
                if (!hasCurrentImagePixels()) return null;
                const source = originalCanvasRef.current ?? committedCanvasRef.current;
                if (!source?.width || !source.height) return null;
                if (adjustments && !isAllDefault(adjustments))
                    return exportAdjusted(source, { adjustments }, signal);
                // Copy, so a later touch-up on the live canvas cannot change this session.
                const copy = document.createElement('canvas');
                copy.width = source.width;
                copy.height = source.height;
                const ctx = copy.getContext('2d');
                if (!ctx) return null;
                ctx.drawImage(source, 0, 0);
                return copy;
            },
            renderThresholdImage: (source, thresholds, output, signal) =>
                render(source, { adjustments: {}, thresholds }, output, signal),
            prepareNozzleSource: async (maxSide, signal) => {
                if (!hasCurrentImagePixels()) return null;
                const source = originalCanvasRef.current ?? committedCanvasRef.current;
                if (!source) return null;
                return nozzleSource(source, adjustments ?? {}, maxSide, signal);
            },
            renderNozzlePreview: nozzlePreview,
            mergeNarrowRegions: async (settings, signal) => {
                if (!hasCurrentImagePixels()) return null;
                const source = originalCanvasRef.current ?? committedCanvasRef.current;
                if (!source) return null;
                return narrowMerge(source, adjustments ?? {}, settings, signal);
            },
        }));

        const overlayShown =
            imageLoaded &&
            (swatchPickActive ||
                swatchView?.kind === 'merge' ||
                !!toolPreview ||
                (hasReplacements && !!colorPreview));
        const overlayCaption = !overlayShown
            ? null
            : swatchView?.kind === 'merge'
              ? swatchView.caption
              : swatchPickActive
                ? (swatchPick?.hint ?? null)
                : (toolPreview?.caption ?? colorPreview?.caption ?? null);

        return (
            <div
                ref={previewContainerRef}
                className="w-full h-full relative overflow-hidden bg-background"
                data-testid="canvas-preview"
                data-swatch-pick={swatchPickActive ? 'on' : undefined}
                onPointerDown={(e) => {
                    onTouchUpPointerDown(e);
                    onSwatchPickPointerDown(e);
                }}
                onPointerMove={(e) => {
                    onTouchUpPointerMove(e);
                    if (showBrushOutline) updateBrushOutline(e.clientX, e.clientY);
                    if (swatchPickActive) updatePickLabel(e.clientX, e.clientY);
                }}
                onPointerUp={finishTouchUpStroke}
                onPointerCancel={finishTouchUpStroke}
                onPointerLeave={
                    showBrushOutline
                        ? hideBrushOutline
                        : swatchPickActive
                          ? hidePickLabel
                          : undefined
                }
                onMouseDown={startPan}
                onDragStart={(e) => e.preventDefault()}
                style={{
                    ...(showCheckerboard
                        ? {
                              background:
                                  'repeating-conic-gradient(rgba(255,255,255,0.1) 0% 25%, rgba(0,0,0,0.1) 0% 50%) 50% / 16px 16px',
                          }
                        : null),
                    ...(touchUpActive
                        ? {
                              cursor: touchUpTool === 'text' ? 'text' : 'crosshair',
                              touchAction: 'none',
                          }
                        : swatchPickActive
                          ? { cursor: 'crosshair', touchAction: 'none' }
                          : null),
                }}
            >
                <canvas ref={canvasRef} style={{ imageRendering: 'pixelated' }} />
                {overlayShown ? (
                    <SwatchCanvasOverlay
                        caption={overlayCaption}
                        previewing={
                            swatchView?.kind === 'merge' ||
                            (!swatchPickActive && (!!toolPreview || hasReplacements))
                        }
                        placement={captionPlacement}
                        inset={swatchView?.kind === 'merge' ? mergeInset : null}
                        insetSize={INSET_SIZE}
                    />
                ) : null}
                {swatchPickActive ? (
                    <div
                        ref={pickLabelRef}
                        className="absolute z-30 pointer-events-none rounded-md border border-border/60 bg-card/95 px-2 py-0.5 text-xs font-mono text-foreground shadow-md whitespace-nowrap"
                        style={{ display: 'none' }}
                        data-testid="swatch-pick-label"
                        aria-hidden
                    />
                ) : null}
                {previewFailed && workerPreview && (
                    <div
                        role="alert"
                        className="absolute bottom-2 left-2 right-2 z-20 flex items-center justify-between gap-2 rounded border bg-background p-2 text-sm"
                    >
                        {t('adjustmentsPanel.previewRenderFailed')}
                        <button
                            type="button"
                            className="shrink-0 rounded border px-2 py-1"
                            onPointerDown={(event) => event.stopPropagation()}
                            onMouseDown={(event) => event.stopPropagation()}
                            onClick={() => {
                                invalidatePreview();
                                requestDraw();
                            }}
                        >
                            {t('adjustmentsPanel.retryPreviewRender')}
                        </button>
                    </div>
                )}

                {showBrushOutline ? (
                    <div
                        ref={brushOutlineRef}
                        className="absolute pointer-events-none rounded-full border border-white mix-blend-difference"
                        style={{ display: 'none' }}
                        aria-hidden
                    />
                ) : null}
                {touchUpActive && touchUpTool === 'text' && textDraft ? (
                    <div
                        ref={textDraftBoxRef}
                        className="absolute z-20"
                        data-testid="touchup-text-draft"
                        onPointerDown={(e) => e.stopPropagation()}
                        onMouseDown={(e) => e.stopPropagation()}
                    >
                        <div className="absolute -top-8 left-0 flex items-center gap-0.5 rounded-md border border-border/40 bg-card p-0.5 shadow-md select-none">
                            <button
                                type="button"
                                title={t('canvasPreview.dragToMoveTheText')}
                                aria-label={t('canvasPreview.moveText')}
                                onPointerDown={(e) => startTextDraftDrag(e, 'move')}
                                className="h-6 w-6 flex items-center justify-center rounded cursor-move text-muted-foreground hover:bg-accent hover:text-foreground"
                            >
                                <Move className="w-3.5 h-3.5" />
                            </button>
                            <button
                                type="button"
                                title={t('canvasPreview.applyTextCtrlEnter')}
                                aria-label={t('canvasPreview.applyText')}
                                data-testid="touchup-text-apply"
                                onClick={commitTextDraft}
                                className="h-6 w-6 flex items-center justify-center rounded cursor-pointer text-primary hover:bg-accent"
                            >
                                <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                                type="button"
                                title={t('canvasPreview.discardTextEsc')}
                                aria-label={t('canvasPreview.discardText')}
                                onClick={() => setTextDraft(null)}
                                className="h-6 w-6 flex items-center justify-center rounded cursor-pointer text-muted-foreground hover:bg-accent hover:text-destructive"
                            >
                                <X className="w-3.5 h-3.5" />
                            </button>
                        </div>
                        <textarea
                            ref={textDraftAreaRef}
                            value={textDraft.text}
                            onChange={(e) => {
                                const value = e.target.value;
                                setTextDraft((current) =>
                                    current ? { ...current, text: value } : current
                                );
                            }}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                                    e.preventDefault();
                                    commitTextDraft();
                                }
                            }}
                            placeholder={t('canvasPreview.type')}
                            aria-label={t('canvasPreview.textToPlaceOnTheImage')}
                            spellCheck={false}
                            className="block w-full resize-none overflow-hidden bg-transparent outline-none border border-dashed border-white/80 mix-blend-normal placeholder:text-white/40"
                            style={{
                                color: touchUpColor,
                                fontFamily: 'sans-serif',
                                fontWeight: 700,
                                lineHeight: TEXT_DRAFT_LINE_HEIGHT,
                                padding: 0,
                                whiteSpace: 'pre-wrap',
                                wordBreak: 'break-word',
                                caretColor: 'white',
                            }}
                        />
                        <div
                            title={t('canvasPreview.dragToChangeTheWrapWidth')}
                            aria-label={t('canvasPreview.resizeTextBox')}
                            onPointerDown={(e) => startTextDraftDrag(e, 'resize')}
                            className="absolute top-0 -right-1.5 h-full w-1.5 cursor-ew-resize rounded bg-primary/70 hover:bg-primary"
                        />
                    </div>
                ) : null}
                {/* Image size (and crop size while cropping); hidden while a preview caption
                shows, which would sit over it on a phone. */}
                {imageLoaded && committedCanvasRef.current && !overlayCaption ? (
                    <div
                        className="absolute bottom-2 left-2 z-40 rounded-full bg-background/70 px-2 py-1 text-xs font-medium text-muted-foreground tabular-nums"
                        aria-hidden
                    >
                        {(() => {
                            const img = committedCanvasRef.current!;
                            const iw = originalCanvasRef.current?.width || img.width;
                            const ih = originalCanvasRef.current?.height || img.height;
                            let text = t('canvasPreview.imageDimensions', {
                                width: iw,
                                height: ih,
                            });
                            if (isCropMode && selection) {
                                const crop = mapCropSelectionToPixels(
                                    selection,
                                    iw,
                                    ih,
                                    zoomState || zoomRef.current || 1
                                );
                                if (crop) {
                                    text = t('canvasPreview.imageAndCropDimensions', {
                                        width: iw,
                                        height: ih,
                                        cropWidth: crop.outW,
                                        cropHeight: crop.outH,
                                    });
                                }
                            }
                            return text;
                        })()}
                    </div>
                ) : null}
                {imageLoaded &&
                !isCropMode &&
                !(previewFailed && workerPreview) &&
                !(swatchView?.kind === 'merge' && mergeInset) ? (
                    <CanvasZoomBar
                        scale={view.scale}
                        fitted={view.fitted}
                        onZoom={zoomFromCenter}
                        onFit={fitView}
                        // A caption along the bottom needs the whole width of a phone.
                        className={
                            overlayCaption && captionPlacement === 'bottom'
                                ? 'max-sm:hidden'
                                : undefined
                        }
                    />
                ) : null}
                {/* crop overlay rendered on top of canvas when crop mode active */}
                {isCropMode && selection ? (
                    <div
                        className="crop-overlay"
                        onMouseDown={(e) => e.stopPropagation()}
                        onDragStart={(e) => e.preventDefault()}
                    >
                        {/* dimmed outside implemented as four panels so the inside of the crop box remains clear */}
                        {(
                            [
                                { left: 0, top: 0, right: 0, height: `${selection.y}px` },
                                {
                                    left: 0,
                                    top: `${selection.y}px`,
                                    width: `${selection.x}px`,
                                    height: `${selection.h}px`,
                                },
                                {
                                    left: `${selection.x + selection.w}px`,
                                    top: `${selection.y}px`,
                                    right: 0,
                                    height: `${selection.h}px`,
                                },
                                {
                                    left: 0,
                                    top: `${selection.y + selection.h}px`,
                                    right: 0,
                                    bottom: 0,
                                },
                            ] satisfies React.CSSProperties[]
                        ).map((style, index) => (
                            <div key={index} className="crop-dim" style={style} />
                        ))}
                        {/* selection box */}
                        <div
                            className="crop-box text-primary"
                            style={{
                                left: selection.x,
                                top: selection.y,
                                width: selection.w,
                                height: selection.h,
                            }}
                            onMouseDown={onSelectionPointerDown}
                        >
                            {/* grid lines */}
                            <div className="crop-grid">
                                <div className="v v1" />
                                <div className="v v2" />
                                <div className="h h1" />
                                <div className="h h2" />
                            </div>
                            {/* corners */}
                            {CROP_CORNERS.map((handle) => (
                                <div
                                    key={handle}
                                    className={`corner ${handle} bg-primary`}
                                    data-handle={handle}
                                    onMouseDown={onSelectionPointerDown}
                                />
                            ))}
                            {/* side handles */}
                            {CROP_SIDES.map((handle) => (
                                <div
                                    key={handle}
                                    className={`side ${handle}`}
                                    data-handle={handle}
                                    onMouseDown={onSelectionPointerDown}
                                />
                            ))}
                        </div>
                    </div>
                ) : null}
            </div>
        );
    }
);

export default CanvasPreview;
