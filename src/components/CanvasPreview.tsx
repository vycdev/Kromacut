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
import CanvasMeasure from './CanvasMeasure';
import CanvasZoomBar from './CanvasZoomBar';
import CanvasCompareButton from './CanvasCompareButton';
import CompareDivider from './CompareDivider';
import { CropOverlay } from './CropOverlay';
import CanvasMiniMap, { type CanvasMiniMapHandle } from './CanvasMiniMap';
import {
    brushOutlinePath,
    brushSpans,
    clipBrushSpans,
    firstVisiblePixel,
    floodFill,
    hardenAlphaToColor,
    parseHexColor,
    rgbToHex,
    stampOpaquePixels,
    stampSpansIntoSurface,
    strokeLinePoints,
    wrapTextLines,
} from '../lib/touchup';
import { areaFromMask, eachRowSpan, maskFromArea, type ImportantArea } from '../lib/importantArea';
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
    rgbaToHex,
    findPixelsOfColors,
    writePixels,
    type PixelWindow,
} from '../lib/colorMerge';
import { SwatchCanvasOverlay } from './SwatchCanvasOverlay';
import {
    canvasToPngBlob,
    isBlankCanvas,
    pixelsToPngBlob,
    useEscapeKey,
} from '../hooks/canvasTools';
import type {
    GrownCanvas,
    StepDescriptor,
    TextTouchUp,
    TouchUpEditTool,
} from '../lib/historySteps';
import { originalPlacement, type OriginalPlacement } from '../lib/originalPlacement';
import { loadImageCanvas } from '../lib/imageCanvas';
import { fitCropShape, type CropRect, type CropShape } from '../lib/cropBox';
import { canvasFont, DEFAULT_TEXT_STYLE, TEXT_FONTS, type TextStyle } from '../lib/textFonts';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { isWorkspaceCovered } from '../hooks/shortcutContext';
import { usePanKey } from '../hooks/usePanKey';
import type { CanvasBackground } from '../lib/canvasBackground';
import { straightEnd, type MeasurePoint } from '../lib/measure';
import { formatFixed } from '../lib/numberFormat';
import { opaqueBounds } from '../lib/modelBuild';
import { nextFrameOrTask } from '@/lib/yield';
import { cn } from '@/lib/utils';

/** Defined in src/types so hooks never import from components. */
export type { CanvasPreviewHandle };

interface Props {
    imageSrc: string | null;
    imageCanvas: HTMLCanvasElement | null;
    /** False with no `imageCanvas` when the image could not be decoded. */
    imageLoading: boolean;
    /** Changes with every opened image and project; each starts out fitted. */
    workspaceEpoch?: number;
    isCropMode?: boolean;
    /** What shows behind the image; display only. */
    background?: CanvasBackground;
    adjustments?: Record<string, number>;
    onCropSelectionChange?: (hasValid: boolean) => void;
    /** Proportions the crop selection keeps. */
    cropShape?: CropShape;
    /** The opened image behind the edits, shown while the compare button is held; display only. */
    original?: OriginalImage | null;
    /** Print size of the visible area, shown beside the pixel size. */
    printSizeMm?: { width: number; height: number } | null;
    /** The printed size of one image pixel, for the Measure tool. */
    pixelSizeMm?: number;
    /** Lines between image pixels, from 800% zoom. */
    pixelGrid?: boolean;
    onPixelGridChange?: (on: boolean) => void;
    /** The canvas fills the workspace, with the settings hidden. */
    fullScreen?: boolean;
    onFullScreenChange?: (fullScreen: boolean) => void;
    /** Active 2D touch-up tool; while set, left-drag edits instead of panning. */
    touchUpTool?: TouchUpTool | null;
    /** Temporarily pause tool input without leaving the tool or baking a text draft. */
    touchUpDisabled?: boolean;
    /** Ignores new touch-up input without rolling back saves already queued. */
    touchUpPaused?: boolean;
    /** An edit has started that `touchUpDisabled` may not show yet; new touch-ups are ignored. */
    isTouchUpLocked?: () => boolean;
    touchUpColor?: string;
    touchUpBrushSize?: number;
    touchUpFillTolerance?: number;
    touchUpTextSize?: number;
    touchUpTextStyle?: TextStyle;
    /** The marked part of the image, shown over it while the mark tool is open. */
    importantArea?: ImportantArea | null;
    /** The mark tool removes marks instead of adding them. */
    markErase?: boolean;
    /** Receives the new area after each mark stroke; returns its history URL, or nothing to refuse it. */
    onImportantAreaCommit?: (area: ImportantArea | null) => string | void;
    /** Decodes the current image again, and shares the new canvas if `accept` takes it. */
    onReloadImage: (accept: (canvas: HTMLCanvasElement) => boolean) => Promise<void>;
    /**
     * Receives the edited full-resolution PNG after each committed edit and
     * returns the object URL it was published under, so the preview can keep
     * its live canvases when that same URL comes back as the new imageSrc.
     */
    /** The tool names the history step; `text` is what a text placement drew, kept with it. */
    onTouchUpCommit?: (blob: Blob, tool: TouchUpEditTool, text?: TextTouchUp) => string | void;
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
    /** Sits over the canvas, under its captions and controls. */
    histogram?: React.ReactNode;
}

/** What the compare button shows: the image history starts from. */
export interface OriginalImage {
    src: string;
    /** The imported file behind `src`, decoded like the import was. */
    file?: Blob;
    /** How each later image was made, oldest first, to line the original up after a crop. */
    steps: ReadonlyArray<StepDescriptor | GrownCanvas | undefined>;
}

/** Free space kept around the fitted image, in CSS pixels. */
interface Insets {
    side: number;
    top: number;
    bottom: number;
}

/**
 * Room for the toolbar above and the zoom bar below. While cropping, the crop options sit under
 * the toolbar too, so the selection's top handles stay clear of them. On phones the toolbar and
 * the options have their own rows.
 */
function fitInsets(ch: number, phone: boolean, crop: boolean): Insets {
    if (phone) return { side: 12, top: 12, bottom: 12 };
    const bar = Math.min(68, ch * 0.18);
    return { side: 24, top: crop ? Math.min(124, ch * 0.3) : bar, bottom: bar };
}

/**
 * Where the image sits in the preview at zoom 1: fitted and centered in the free space, or with a
 * tool preview, fitted so the preview's added margins show too.
 */
function fitImage(
    cw: number,
    ch: number,
    iw: number,
    ih: number,
    insets: Insets,
    tool: CanvasToolPreview | null | undefined
) {
    const fw = tool ? tool.canvas.width : iw;
    const fh = tool ? tool.canvas.height : ih;
    const ox = tool ? tool.offsetX : 0;
    const oy = tool ? tool.offsetY : 0;
    const width = Math.max(1, cw - 2 * insets.side);
    const height = Math.max(1, ch - insets.top - insets.bottom);
    const baseScale = Math.min(width / fw, height / fh);
    return {
        baseScale,
        dx: insets.side + (width - fw * baseScale) / 2 + ox * baseScale,
        dy: insets.top + (height - fh * baseScale) / 2 + oy * baseScale,
    };
}

/** Screen pixels per image pixel from which the pixel grid shows; just under 800% for rounding. */
const PIXEL_GRID_SCALE = 7.99;
/** Alternating dark and light dots, so a grid line shows on any color and on transparency. */
function pixelGridFill(ctx: CanvasRenderingContext2D): CanvasPattern | string {
    const tile = document.createElement('canvas');
    tile.width = tile.height = 4;
    const tctx = tile.getContext('2d');
    if (tctx) {
        tctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
        tctx.fillRect(0, 0, 4, 4);
        tctx.clearRect(0, 0, 2, 2);
        tctx.clearRect(2, 2, 2, 2);
        tctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
        tctx.fillRect(0, 0, 2, 2);
        tctx.fillRect(2, 2, 2, 2);
    }
    return ctx.createPattern(tile, 'repeat') ?? '#808080';
}
const BACKGROUNDS: Record<CanvasBackground, string | undefined> = {
    checkerboard:
        'repeating-conic-gradient(rgba(255,255,255,0.1) 0% 25%, rgba(0,0,0,0.1) 0% 50%) 50% / 16px 16px',
    white: '#fff',
    black: '#000',
    plain: undefined,
};

/** Strength of the highlight's dimming: other colors keep 30% of their brightness. */
const SWATCH_DIM = 0.7;
/** Shown size of each before/after inset, in CSS pixels. */
const INSET_SIZE = 128;

interface ActiveTouchStroke {
    tool: 'brush' | 'eraser';
    pointerId: number;
    lastPoint: { x: number; y: number } | null;
    spans: ReturnType<typeof brushSpans>;
    rgba: [number, number, number, number];
    /** The image with this stroke, in plain memory; what gets saved. */
    buffer: ImageData;
    /** Shows `buffer` while drawing. Never read back, so the browser keeps it on the GPU. */
    view: HTMLCanvasElement;
    changed: boolean;
    /** Pending region of `buffer` not yet blitted to the canvases on screen. */
    dirty: { x0: number; y0: number; x1: number; y1: number } | null;
}

/** Where a tool is pressed on the image. */
interface ToolPress {
    pointerId: number;
    clientX: number;
    clientY: number;
    shiftKey: boolean;
}

/** How far a finger moves, in CSS pixels, before it draws. */
const FINGER_SLOP = 8;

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

/** The mark tool's live copy of the important area. */
interface MarkLayer {
    /** The area it was made from or last committed as. */
    area: ImportantArea | null;
    /** The marked pixels, at image size. */
    canvas: HTMLCanvasElement;
    /** One byte per pixel, made at the first stroke. */
    mask: Uint8Array | null;
}

interface MarkStroke {
    pointerId: number;
    lastPoint: { x: number; y: number };
    spans: ReturnType<typeof brushSpans>;
    erase: boolean;
    changed: boolean;
}

/** The marked area: the app's blue, see-through, with a white edge of the same width at any zoom. */
const MARK_COLOR = '#3b82f6';
const MARK_OPACITY = 0.42;
const MARK_EDGE = 1.5;

function createMarkLayer(
    area: ImportantArea | null,
    { width, height }: { width: number; height: number }
): MarkLayer {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (ctx && area) {
        ctx.fillStyle = MARK_COLOR;
        eachRowSpan(area, (y, x0, x1) => ctx.fillRect(x0, y, x1 - x0, 1));
    }
    return { area, canvas, mask: null };
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

const CanvasPreview = forwardRef<CanvasPreviewHandle, Props>(
    (
        {
            imageSrc,
            imageCanvas,
            imageLoading,
            workspaceEpoch = 0,
            isCropMode,
            background = 'plain',
            adjustments,
            onCropSelectionChange,
            cropShape = 'free',
            original: originalImage = null,
            printSizeMm = null,
            pixelSizeMm = 0,
            pixelGrid = false,
            onPixelGridChange,
            fullScreen = false,
            onFullScreenChange,
            touchUpTool,
            touchUpDisabled = false,
            touchUpPaused = false,
            isTouchUpLocked,
            touchUpColor,
            touchUpBrushSize,
            touchUpFillTolerance,
            touchUpTextSize,
            touchUpTextStyle = DEFAULT_TEXT_STYLE,
            importantArea = null,
            markErase = false,
            onImportantAreaCommit,
            onReloadImage,
            onTouchUpCommit,
            onTouchUpPickColor,
            onTouchUpExit,
            swatchView = null,
            swatchPick = null,
            colorPreview = null,
            toolPreview = null,
            captionPlacement = 'top',
            histogram,
        },
        ref
    ) => {
        const { t, i18n } = useTranslation('workspace');
        const canvasRef = useRef<HTMLCanvasElement | null>(null);
        const previewContainerRef = useRef<HTMLDivElement | null>(null);
        // Immutable committed pixels; the original canvas below is an editable copy.
        const committedCanvasRef = useRef<HTMLCanvasElement | null>(null);
        const zoomRef = useRef<number>(1);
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
        const phone = useMediaQuery('(max-width: 639.98px)');
        // Read while drawing and laying out, which also run outside React's renders.
        const measuring = touchUpTool === 'measure';
        const drawOptionsRef = useRef({ phone, crop: !!isCropMode, measuring, pixelGrid });
        drawOptionsRef.current = { phone, crop: !!isCropMode, measuring, pixelGrid };
        // Crop selection in whole image pixels, and where the image is on screen while cropping
        // or measuring.
        const [selection, setSelection] = useState<CropRect | null>(null);
        const selectionRef = useRef(selection);
        selectionRef.current = selection;
        const cropShapeRef = useRef(cropShape);
        cropShapeRef.current = cropShape;
        const [cropView, setCropView] = useState({ x: 0, y: 0, scale: 1 });
        // What shapes are fitted into: the last box dragged by hand, so trying one shape after
        // another does not shrink the selection each time.
        const cropBaseRef = useRef<CropRect | null>(null);
        const [hasValidCropSelection, setHasValidCropSelection] = useState(false);

        // Offscreen originals & processed versions
        const originalCanvasRef = useRef<HTMLCanvasElement | null>(null);
        // Canvases that hold no visible pixel because the image has none. Any other empty canvas
        // lost its pixels: a crash of the browser's graphics process can clear canvases, and not
        // every browser reports it.
        const transparentCanvasesRef = useRef(new WeakSet<HTMLCanvasElement>());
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
        const strokeViewRef = useRef<HTMLCanvasElement | null>(null);
        const markLayerRef = useRef<MarkLayer | null>(null);
        const markStrokeRef = useRef<MarkStroke | null>(null);
        const pendingMarksRef = useRef(0);
        const markEdgeRef = useRef<HTMLCanvasElement | null>(null);
        const onImportantAreaCommitRef = useRef(onImportantAreaCommit);
        onImportantAreaCommitRef.current = onImportantAreaCommit;
        const imageCanvasRef = useRef(imageCanvas);
        imageCanvasRef.current = imageCanvas;
        const imageFailedRef = useRef(false);
        imageFailedRef.current = !!imageSrc && !imageCanvas && !imageLoading;
        // Object URLs of our own pending commits. When one of them arrives back
        // as imageSrc, the live canvases already hold exactly those pixels and
        // are kept as-is — drawing never blocks on the round trip.
        const selfCommitSrcsRef = useRef<Set<string>>(new Set());
        const selfCommitSrcRef = useRef<string | null>(null);
        // A successful touch-up can reach history before its shared canvas
        // loads. Retain its pixels only for that interval, so a
        // later failed save can restore the actual last committed pixels.
        const touchUpSnapshotRef = useRef<{ src: string; pixels: ImageData } | null>(null);
        /** The newest edit's pixels, until the canvas decoded from its saved image is here. */
        const newestEditRef = useRef<ImageData | null>(null);
        const releaseTouchUpSnapshot = useCallback(() => {
            const snapshot = touchUpSnapshotRef.current;
            touchUpSnapshotRef.current = null;
            if (snapshot && newestEditRef.current === snapshot.pixels) newestEditRef.current = null;
        }, []);
        // External replacements or a failed save invalidate in-flight commits.
        const externalImageGenerationRef = useRef(0);
        // The opened image, drawn only while the compare button is held, or beside the edits while
        // its divider is open. Nothing else reads it.
        const [comparing, setComparing] = useState(false);
        const [compareSplit, setCompareSplit] = useState(false);
        /** The divider, as a share of the canvas width; null while the original shows alone. */
        const comparePositionRef = useRef<number | null>(null);
        const splitPositionRef = useRef(0.5);
        comparePositionRef.current = compareSplit && !comparing ? splitPositionRef.current : null;
        const compareRef = useRef<{
            canvas: HTMLCanvasElement;
            placement: OriginalPlacement;
        } | null>(null);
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

        const miniMapRef = useRef<CanvasMiniMapHandle | null>(null);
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

            const { phone, crop, measuring, pixelGrid } = drawOptionsRef.current;
            const { baseScale, dx, dy } = fitImage(
                cw,
                ch,
                iw,
                ih,
                fitInsets(ch, phone, crop),
                toolPreviewRef.current
            );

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

            const originX = offsetRef.current.x + dx;
            const originY = offsetRef.current.y + dy;
            if (crop || measuring) {
                setCropView((shown) =>
                    shown.x === originX && shown.y === originY && shown.scale === totalScale
                        ? shown
                        : { x: originX, y: originY, scale: totalScale }
                );
            }

            ctx.setTransform(
                dpr * totalScale,
                0,
                0,
                dpr * totalScale,
                dpr * originX,
                dpr * originY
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
            const compare = compareRef.current;
            const divider = comparePositionRef.current;
            const drawOriginal = () => {
                if (!compare) return;
                const { x, y, width, height, axes } = compare.placement;
                if (axes) {
                    // Turned like the image was, around the middle of where it lies.
                    const [w, h] = axes[0] === 0 ? [height, width] : [width, height];
                    ctx.save();
                    ctx.translate(x + width / 2, y + height / 2);
                    ctx.transform(...axes, 0, 0);
                    ctx.drawImage(compare.canvas, -w / 2, -h / 2, w, h);
                    ctx.restore();
                } else {
                    ctx.drawImage(compare.canvas, x, y, width, height);
                }
            };
            /** The overview shows what is drawn here, except the original while comparing. */
            const updateMiniMap = (image: HTMLCanvasElement, offsetX = 0, offsetY = 0) =>
                miniMapRef.current?.update({
                    image,
                    left: offsetX - originX / totalScale,
                    top: offsetY - originY / totalScale,
                    width: cw / totalScale,
                    height: ch / totalScale,
                });
            if (compare && divider === null) {
                drawOriginal();
            } else if (tool && toolDisplay) {
                ctx.drawImage(
                    toolDisplay,
                    -tool.offsetX,
                    -tool.offsetY,
                    toolDisplay.width,
                    toolDisplay.height
                );
                updateMiniMap(toolDisplay, tool.offsetX, tool.offsetY);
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
                const shown = (display === source && activeTouchStrokeRef.current?.view) || display;
                ctx.drawImage(shown, 0, 0, iw, ih);
                updateMiniMap(shown);
            }
            const strokeView = strokeViewRef.current;
            if (strokeView && strokeView !== activeTouchStrokeRef.current?.view) {
                // Nothing on screen uses it any more.
                strokeViewRef.current = null;
                strokeView.width = strokeView.height = 1;
            }
            if (compare && divider !== null) {
                // The original left of the divider, in place of the edits.
                const transform = ctx.getTransform();
                ctx.save();
                ctx.setTransform(1, 0, 0, 1, 0, 0);
                ctx.beginPath();
                ctx.rect(0, 0, Math.round(canvas.width * divider), canvas.height);
                ctx.clip();
                ctx.clearRect(0, 0, canvas.width, canvas.height);
                ctx.setTransform(transform);
                drawOriginal();
                ctx.restore();
            }
            const marks = markLayerRef.current?.canvas;
            if (marks && marks.width === iw && marks.height === ih && !compare) {
                const edge = (markEdgeRef.current ??= document.createElement('canvas'));
                // The marks grown by the edge's width, less the marks themselves.
                edge.width = canvas.width;
                edge.height = canvas.height;
                const ectx = edge.getContext('2d');
                if (ectx) {
                    const width = MARK_EDGE * dpr;
                    const drawMarks = (x: number, y: number) => {
                        ectx.setTransform(
                            dpr * totalScale,
                            0,
                            0,
                            dpr * totalScale,
                            dpr * originX + x,
                            dpr * originY + y
                        );
                        ectx.drawImage(marks, 0, 0);
                    };
                    ectx.imageSmoothingEnabled = false;
                    for (let step = 0; step < 8; step++) {
                        const angle = (step * Math.PI) / 4;
                        drawMarks(Math.cos(angle) * width, Math.sin(angle) * width);
                    }
                    ectx.globalCompositeOperation = 'destination-out';
                    drawMarks(0, 0);
                    ectx.globalCompositeOperation = 'source-in';
                    ectx.setTransform(1, 0, 0, 1, 0, 0);
                    ectx.fillStyle = '#fff';
                    ectx.fillRect(0, 0, edge.width, edge.height);
                    ctx.globalAlpha = MARK_OPACITY;
                    ctx.drawImage(marks, 0, 0, iw, ih);
                    ctx.globalAlpha = 1;
                    ctx.save();
                    ctx.setTransform(1, 0, 0, 1, 0, 0);
                    ctx.drawImage(edge, 0, 0);
                    ctx.restore();
                }
            }
            if (pixelGrid && totalScale >= PIXEL_GRID_SCALE && !compare) {
                // One device pixel wide, on the visible pixel edges.
                const scale = dpr * totalScale;
                const [left, top] = [dpr * originX, dpr * originY];
                const x0 = Math.max(0, Math.floor(-left / scale));
                const y0 = Math.max(0, Math.floor(-top / scale));
                const x1 = Math.min(iw, Math.ceil((canvas.width - left) / scale));
                const y1 = Math.min(ih, Math.ceil((canvas.height - top) / scale));
                const edgeX = (x: number) => Math.round(left + x * scale);
                const edgeY = (y: number) => Math.round(top + y * scale);
                ctx.setTransform(1, 0, 0, 1, 0, 0);
                ctx.fillStyle = pixelGridFill(ctx);
                ctx.beginPath();
                for (let x = x0; x <= x1; x++)
                    ctx.rect(edgeX(x), edgeY(y0), 1, edgeY(y1) - edgeY(y0));
                ctx.fill();
                ctx.beginPath();
                for (let y = y0; y <= y1; y++)
                    ctx.rect(edgeX(x0), edgeY(y), edgeX(x1) - edgeX(x0), 1);
                ctx.fill();
            }
            // The text draft box stays glued to the image however the view changed.
            syncTextDraftGeometryRef.current();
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
            const { phone, crop } = drawOptionsRef.current;
            const { baseScale, dx, dy } = fitImage(
                cw,
                ch,
                iw,
                ih,
                fitInsets(ch, phone, crop),
                tool
            );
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
                newestEditRef.current = null;
                selfCommitSrcsRef.current.clear();
                externalImageGenerationRef.current += 1;
                activeTouchStrokeRef.current = null;
                markStrokeRef.current = null;
                markLayerRef.current = null;
                // A text draft's coordinates belong to the replaced image.
                // Cleared at once, as closing the text tool in this render would place it.
                textDraftRef.current = null;
                setTextDraft(null);
            }
        }, [imageSrc, releaseTouchUpSnapshot]);

        const restoreImageRef = useRef<() => void>(() => {});
        const shownEpochRef = useRef(workspaceEpoch);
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

            // An opened image or project has nothing to do with the view of the one before.
            if (shownEpochRef.current !== workspaceEpoch) {
                shownEpochRef.current = workspaceEpoch;
                zoomRef.current = 1;
                offsetRef.current = { x: 0, y: 0 };
                committedCanvasRef.current = null;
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
                // Kept off the GPU: every edit starts from these pixels, and reading them back from
                // there can change half-transparent ones a little each time. While a stroke is
                // drawn, the screen shows a copy that is on the GPU (see `ActiveTouchStroke.view`).
                const octx = originalCanvasRef.current.getContext('2d', {
                    willReadFrequently: true,
                });
                if (octx) {
                    octx.imageSmoothingEnabled = false;
                    octx.drawImage(img, 0, 0, iw, ih);
                }
                invalidatePreview();
                if (transparentCanvasesRef.current.has(img))
                    transparentCanvasesRef.current.add(originalCanvasRef.current);
                else if (isBlankCanvas(img)) restoreImageRef.current();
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
        }, [imageSrc, imageCanvas, workspaceEpoch, invalidatePreview, releaseTouchUpSnapshot]);

        // Start with everything in view selected, and keep the selection when only the pixels
        // change, as when a stroke lands after Crop was opened.
        useEffect(() => {
            // The image makes room for the crop options.
            drawToCanvasRef.current();
            if (!isCropMode) {
                setSelection(null);
                cropBaseRef.current = null;
                return;
            }
            const initSelection = () => {
                const layout = computeImageLayout();
                if (!layout) return false;
                const { dx, dy, cw, ch, iw, ih, baseScale } = layout;
                const kept = selectionRef.current;
                if (kept && kept.x + kept.width <= iw && kept.y + kept.height <= ih) return true;
                const scale = baseScale * (zoomRef.current || 1);
                const left = offsetRef.current.x + dx;
                const top = offsetRef.current.y + dy;
                const x0 = clamp(Math.floor(-left / scale), 0, iw - 1);
                const y0 = clamp(Math.floor(-top / scale), 0, ih - 1);
                const x1 = clamp(Math.ceil((cw - left) / scale), x0 + 1, iw);
                const y1 = clamp(Math.ceil((ch - top) / scale), y0 + 1, ih);
                const visible = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
                cropBaseRef.current = visible;
                setSelection(fitCropShape(visible, cropShapeRef.current));
                return true;
            };

            // try to init immediately; if image hasn't loaded yet computeImageLayout may return null
            const ok = initSelection();
            if (ok) return;
            // retry once on next animation frame after layout/img may be ready
            const raf = requestAnimationFrame(() => initSelection());
            return () => cancelAnimationFrame(raf);
        }, [isCropMode, imageSrc]);

        useEffect(() => {
            // Free keeps the current box; the other shapes fit into the last dragged one.
            if (cropShape !== 'free' && cropBaseRef.current)
                setSelection(fitCropShape(cropBaseRef.current, cropShape));
        }, [cropShape]);

        // update hasValidCropSelection when selection changes
        useEffect(() => {
            const isValid = !!committedCanvasRef.current && !!selection;
            setHasValidCropSelection(isValid);
            onCropSelectionChange?.(isValid);
        }, [selection, onCropSelectionChange]);

        // native wheel handler (non-passive) so we can call preventDefault()
        const onWheelCanvasRef = useRef<(e: WheelEvent) => void | null>(null);
        /** Zooms by `factor`, keeping the image under a point of the container in place. */
        const zoomAt = (cx: number, cy: number, factor: number) => {
            // The same fit drawing uses, including a tool preview's margins.
            const layout = computeImageLayout();
            if (!layout) return;
            const { dx, dy, baseScale } = layout;

            const z = zoomRef.current || 1;
            // Always far enough for 50% to 1600%, however large or small the image is.
            const z2 = clamp(
                z * factor,
                Math.min(0.1, 0.5 / baseScale),
                Math.max(32, 16 / baseScale)
            );

            const newOffsetX = cx - dx - (cx - dx - offsetRef.current.x) * (z2 / z);
            const newOffsetY = cy - dy - (cy - dy - offsetRef.current.y) * (z2 / z);

            zoomRef.current = z2;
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
            offsetRef.current = { x: 0, y: 0 };
            drawToCanvas();
        };

        /** Moves a point of the drawn image, or of a tool's preview of it, to the middle. */
        const centerView = (x: number, y: number) => {
            const layout = computeImageLayout();
            if (!layout) return;
            const { dx, dy, cw, ch, baseScale } = layout;
            const scale = baseScale * (zoomRef.current || 1);
            const tool = toolPreviewRef.current;
            offsetRef.current = {
                x: cw / 2 - dx - (x - (tool?.offsetX ?? 0)) * scale,
                y: ch / 2 - dy - (y - (tool?.offsetY ?? 0)) * scale,
            };
            drawToCanvas();
        };

        // Touch: two fingers zoom and move the image, and one finger moves it while zoomed in.
        // Otherwise one finger scrolls the page, as phones place the canvas above the controls.
        // While a tool is active, one finger uses it and two still zoom, unless the first has
        // begun a stroke. Crop handles every touch itself.
        const touchGestureRef = useRef<{ x: number; y: number; distance: number } | null>(null);
        const onTouchGestureRef = useRef<(e: TouchEvent) => void>(() => {});
        onTouchGestureRef.current = (e) => {
            const container = previewContainerRef.current;
            const usesTool = touchUpActive || swatchPickActive;
            // A thumb that holds the tablet beside the image does not stop a tool.
            const touches = Array.from(e.touches).filter(
                ({ target }) => !usesTool || (target instanceof Node && container?.contains(target))
            );
            const onControl = e.target instanceof Element && !!e.target.closest('button');
            const moves =
                (touches.length === 2 && !(usesTool && isToolDragging())) ||
                (touches.length === 1 && !view.fitted && !onControl && !usesTool);
            if (touches.length > 1) pressingFingerRef.current = null;
            if (!container || !moves || isCropMode) {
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
            !comparing &&
            imageLoaded &&
            hasCurrentImagePixels();
        const panKey = usePanKey(
            previewContainerRef,
            imageLoaded && (!!touchUpTool || !!swatchPick || !!isCropMode)
        );
        const showBrushOutline =
            touchUpActive &&
            !panKey &&
            (touchUpTool === 'brush' || touchUpTool === 'eraser' || touchUpTool === 'mark');
        const brushOutlineRef = useRef<HTMLDivElement | null>(null);
        const lineGuideRef = useRef<HTMLDivElement | null>(null);
        /** Where the last stroke ended, and the image size it belongs to. Shift+click starts here. */
        const strokeEndRef = useRef<{ x: number; y: number; w: number; h: number } | null>(null);
        const linePointerRef = useRef<{ clientX: number; clientY: number } | null>(null);
        useEffect(() => {
            if (touchUpTool !== 'brush' && touchUpTool !== 'eraser') strokeEndRef.current = null;
        }, [touchUpTool]);

        // The marks show only while their tool is open. A stroke on its way to history is already
        // in the live layer, so the layer is made anew only for an area from elsewhere, like Undo.
        const marking = touchUpTool === 'mark';
        const [markReset, setMarkReset] = useState(0);
        useEffect(() => {
            if (!marking || !imageCanvas) {
                if (!marking) {
                    markLayerRef.current = null;
                    markStrokeRef.current = null;
                    markEdgeRef.current = null;
                }
                requestDraw();
                return;
            }
            const layer = markLayerRef.current;
            const fits =
                layer?.canvas.width === imageCanvas.width &&
                layer.canvas.height === imageCanvas.height;
            if (fits && (layer.area === importantArea || pendingMarksRef.current > 0)) return;
            if (layer && markStrokeRef.current) return;
            markLayerRef.current = createMarkLayer(importantArea, imageCanvas);
            requestDraw();
        }, [marking, importantArea, imageCanvas, imageSrc, markReset, requestDraw]);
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
                if (e.key !== 'Escape' || e.defaultPrevented || isWorkspaceCovered()) return;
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
        const lastTouchUpFailedRef = useRef(false);
        const rollbackUnsavedTouchUpsRef = useRef<() => void>(() => {});
        useLayoutEffect(() => {
            if (touchUpDisabled) rollbackUnsavedTouchUpsRef.current();
        }, [touchUpDisabled]);

        // Changing or closing the tool ends a stroke still being drawn, and keeps it.
        const finishStrokeRef = useRef<() => void>(() => {});
        useLayoutEffect(() => () => finishStrokeRef.current(), [touchUpTool]);

        // Leaving the text tool (or entering crop) commits whatever was typed
        // instead of silently dropping it.
        useEffect(() => {
            if (touchUpTool === 'text' && !isCropMode) return;
            if (textDraftRef.current) commitTextDraftRef.current();
        }, [touchUpTool, isCropMode]);

        const clientToImagePixel = (clientX: number, clientY: number, round = Math.floor) => {
            const container = previewContainerRef.current;
            const layout = computeImageLayout();
            if (!container || !layout) return null;
            const rect = container.getBoundingClientRect();
            const scale = layout.baseScale * (zoomRef.current || 1);
            return {
                x: round((clientX - rect.left - (offsetRef.current.x + layout.dx)) / scale),
                y: round((clientY - rect.top - (offsetRef.current.y + layout.dy)) / scale),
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
                        const pixels = findPixelsOfColors(raw.data, view.from);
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
        const pickSwatchAt = ({ clientX, clientY }: ToolPress) => {
            const color = swatchPickActive ? readPixelAt(clientX, clientY) : null;
            if (color) swatchPick?.onPick(color);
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

        // The pixel under a mouse or pen, beside the size label; written straight to the DOM.
        const pointerRef = useRef<{ x: number; y: number } | null>(null);
        const pixelInfoRef = useRef<HTMLDivElement | null>(null);
        const updatePixelInfo = () => {
            const el = pixelInfoRef.current;
            if (!el) return;
            const pointer = pointerRef.current;
            const pt = pointer && clientToImagePixel(pointer.x, pointer.y);
            if (!pt || comparing || !isInsideImage(pt.x, pt.y)) {
                el.style.display = 'none';
                return;
            }
            const stroke = activeTouchStrokeRef.current?.buffer;
            let rgba: ArrayLike<number> | undefined;
            if (stroke) {
                const i = (pt.y * stroke.width + pt.x) * 4;
                rgba = stroke.data.subarray(i, i + 4);
            } else {
                // The shared snapshot is kept for reading. While an edit is still landing there,
                // the last color stays; the render that brings the new pixels updates it.
                if (!imageCanvas || pendingTouchUpCommitsRef.current > 0) return;
                rgba = imageCanvas.getContext('2d')?.getImageData(pt.x, pt.y, 1, 1).data;
            }
            if (!rgba) return;
            const color = rgbaToHex([rgba[0], rgba[1], rgba[2], rgba[3]]);
            const [swatch, name, position] = el.children as unknown as HTMLElement[];
            swatch.style.setProperty('--pixel', color);
            name.textContent = rgba[3] === 0 ? t('swatchesPanel.transparent') : color;
            position.textContent = `${pt.x}, ${pt.y}`;
            el.style.display = '';
        };
        // Zooming, edits and Undo change the pixel under a still pointer.
        useEffect(() => updatePixelInfo());

        // The canvases were emptied without a word (see `transparentCanvasesRef`), or the image has
        // no visible pixel. Its encoded copy tells, and brings the pixels back.
        const restoringRef = useRef(false);
        const restoreImage = () => {
            if (restoringRef.current) return;
            restoringRef.current = true;
            const generation = externalImageGenerationRef.current;
            void onReloadImage((canvas) => {
                if (
                    !mountedRef.current ||
                    externalImageGenerationRef.current !== generation ||
                    activeTouchStrokeRef.current ||
                    pendingTouchUpCommitsRef.current > 0
                )
                    return false;
                if (isBlankCanvas(canvas)) {
                    for (const known of [committedCanvasRef.current, originalCanvasRef.current])
                        if (known) transparentCanvasesRef.current.add(known);
                    return false;
                }
                // The live canvas needs the new pixels too, also when they are our own commit's.
                selfCommitSrcRef.current = null;
                return true;
            })
                .catch((error: unknown) => console.warn('Image could not be restored', error))
                .finally(() => {
                    restoringRef.current = false;
                });
        };
        restoreImageRef.current = restoreImage;

        /** The live image, to edit and save; null while lost pixels are being brought back. */
        const readLivePixels = (): ImageData | null => {
            const original = originalCanvasRef.current;
            const octx = original?.getContext('2d');
            if (!original || !octx) return null;
            const read = () => octx.getImageData(0, 0, original.width, original.height);
            const pixels = read();
            if (firstVisiblePixel(pixels.data) >= 0 || transparentCanvasesRef.current.has(original))
                return pixels;
            if (newestEditRef.current) {
                octx.putImageData(newestEditRef.current, 0, 0);
                return read();
            }
            restoreImage();
            return null;
        };
        /** All of it, not only what changed: a crash may have emptied the canvas meanwhile. */
        const writeLivePixels = (pixels: ImageData) => {
            const original = originalCanvasRef.current;
            if (!original) return;
            original.getContext('2d')?.putImageData(pixels, 0, 0);
            if (firstVisiblePixel(pixels.data) < 0) transparentCanvasesRef.current.add(original);
            else transparentCanvasesRef.current.delete(original);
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

        // Blits the pending buffer region onto the canvases shown while drawing; the live canvas
        // gets the stroke when it ends. putImageData writes raw RGBA (including transparent
        // pixels), which is exactly right for hard-edged edits; the processed canvas gets the same
        // raw pixels so live feedback survives active adjustments, and a single recompute at
        // commit time reconciles the adjusted view.
        const blitStrokeDirty = (stroke: ActiveTouchStroke) => {
            const dirty = stroke.dirty;
            if (!dirty) return;
            stroke.dirty = null;
            const w = dirty.x1 - dirty.x0 + 1;
            const h = dirty.y1 - dirty.y0 + 1;
            for (const canvas of [stroke.view, editPreview()]) {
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
            if (markLayerRef.current) {
                markStrokeRef.current = null;
                markLayerRef.current = null;
                setMarkReset((count) => count + 1);
            }
            const saved = touchUpSnapshotRef.current?.pixels ?? null;
            newestEditRef.current = saved;
            const img = committedCanvasRef.current;
            const liveOriginal = originalCanvasRef.current;
            const octx = liveOriginal?.getContext('2d');
            if (saved) writeLivePixels(saved);
            else if (img && liveOriginal && octx) {
                octx.clearRect(0, 0, liveOriginal.width, liveOriginal.height);
                octx.imageSmoothingEnabled = false;
                octx.drawImage(img, 0, 0);
                const transparent = transparentCanvasesRef.current;
                if (transparent.has(img)) transparent.add(liveOriginal);
                else transparent.delete(liveOriginal);
            }
            invalidatePreview();
            requestDraw();
        };
        rollbackUnsavedTouchUpsRef.current = () => {
            if (
                activeTouchStrokeRef.current ||
                markStrokeRef.current ||
                pendingTouchUpCommitsRef.current > 0
            )
                rollbackUnsavedTouchUps();
        };

        // Commits are serialized so rapid strokes land in history in order.
        // Drawing never waits on a commit: the offscreen canvases stay the
        // source of truth, and the imageSrc round trip is absorbed by the
        // self-commit fast path in the image-loading effect.
        // `pixels` is the image with this edit and must not change any more: later
        // strokes draw on their own copy while an earlier commit is encoding.
        const queueTouchUpCommit = (
            tool: TouchUpEditTool,
            pixels: ImageData,
            text?: TextTouchUp
        ) => {
            const commitCallback = onTouchUpCommitRef.current;
            if (!commitCallback) return;
            newestEditRef.current = pixels;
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
                        blob = await pixelsToPngBlob(pixels);
                    } catch {
                        // Browsers can throw instead of invoking the callback
                        // with null. Both failures must leave the queue usable.
                        blob = null;
                    }
                    const failed = !blob;
                    if (
                        !mountedRef.current ||
                        externalImageGenerationRef.current !== externalGeneration
                    ) {
                        return;
                    }
                    // The owner may refuse the edit (processing started meanwhile);
                    // a refused edit must not stay on the canvas outside history.
                    const url = blob ? commitCallback(blob, tool, text) : undefined;
                    lastTouchUpFailedRef.current = typeof url !== 'string';
                    if (typeof url === 'string') {
                        selfCommitSrcsRef.current.add(url);
                        releaseTouchUpSnapshot();
                        touchUpSnapshotRef.current = { src: url, pixels };
                        // One recompute per commit keeps the adjusted preview exact
                        // without paying for it on every pointer move. The current adjusted
                        // image, which already shows the strokes, stays up until it lands.
                        refreshPreview();
                        requestDraw();
                    } else {
                        rollbackUnsavedTouchUps();
                        if (failed) alert(t('projects.actionFailed'));
                    }
                } finally {
                    pendingTouchUpCommitsRef.current -= 1;
                }
            });
        };

        // === Important area ===

        /**
         * Commits an area as a history step. Its image has the pixels of the one before it, so it
         * waits for touch-ups still on their way to history.
         */
        const queueMarkCommit = (area: ImportantArea | null) => {
            const generation = externalImageGenerationRef.current;
            const current = () =>
                mountedRef.current &&
                externalImageGenerationRef.current === generation &&
                // Without its image, unless a newer stroke is about to replace it.
                !(imageFailedRef.current && selfCommitSrcsRef.current.size === 0);
            if (markLayerRef.current) markLayerRef.current.area = area;
            pendingTouchUpCommitsRef.current += 1;
            pendingMarksRef.current += 1;
            touchUpCommitChainRef.current = touchUpCommitChainRef.current.then(async () => {
                let url: string | void = undefined;
                try {
                    while (
                        current() &&
                        (selfCommitSrcsRef.current.size > 0 ||
                            !imageCanvasRef.current ||
                            committedCanvasRef.current !== imageCanvasRef.current)
                    ) {
                        await nextFrameOrTask();
                    }
                    if (!current()) return;
                    url = onImportantAreaCommitRef.current?.(area);
                    if (typeof url === 'string') selfCommitSrcsRef.current.add(url);
                } finally {
                    pendingTouchUpCommitsRef.current -= 1;
                    pendingMarksRef.current -= 1;
                    lastTouchUpFailedRef.current = url === undefined;
                    // Refused, or the image changed meanwhile: show the area history has.
                    if (url === undefined && mountedRef.current) {
                        markLayerRef.current = null;
                        setMarkReset((count) => count + 1);
                    }
                }
            });
        };

        const stampMarks = (stroke: MarkStroke, points: ReadonlyArray<readonly number[]>) => {
            const layer = markLayerRef.current;
            const ctx = layer?.canvas.getContext('2d');
            if (!layer || !ctx) return;
            const { width, height } = layer.canvas;
            const mask = (layer.mask ??= layer.area
                ? maskFromArea(layer.area)
                : new Uint8Array(width * height));
            const value = stroke.erase ? 0 : 1;
            ctx.fillStyle = MARK_COLOR;
            for (const [x, y] of points) {
                for (const span of clipBrushSpans(stroke.spans, x, y, width, height)) {
                    const start = span.y * width + span.x0;
                    const end = span.y * width + span.x1 + 1;
                    if (!stroke.changed)
                        stroke.changed = mask.subarray(start, end).includes(1 - value);
                    mask.fill(value, start, end);
                    const length = span.x1 - span.x0 + 1;
                    if (stroke.erase) ctx.clearRect(span.x0, span.y, length, 1);
                    else ctx.fillRect(span.x0, span.y, length, 1);
                }
            }
            requestDraw();
        };

        const finishMarkStroke = () => {
            const stroke = markStrokeRef.current;
            if (!stroke) return;
            markStrokeRef.current = null;
            const layer = markLayerRef.current;
            if (stroke.changed && layer?.mask)
                queueMarkCommit(areaFromMask(layer.mask, layer.canvas.width, layer.canvas.height));
        };

        // Rasterizes the draft box: canvas-measured word wrap at the draft
        // width, hardened to the exact tool color, drawn at the box origin.
        const commitTextDraft = (draft = textDraftRef.current, fontReady = false) => {
            if (isTouchUpLocked?.()) {
                // The text would be refused: keep its draft, unless a newer one is open.
                setTextDraft((open) => open ?? draft);
                return;
            }
            if (!fontReady) {
                textDraftRef.current = null;
                setTextDraft(null);
            }
            if (!draft || !draft.text.trim()) return;
            const rgb = parseHexColor(touchUpColor ?? '#000000');
            if (!rgb) return;
            if (!originalCanvasRef.current) return;

            const fontSize = touchUpFontSize;
            const lineHeight = Math.round(fontSize * TEXT_DRAFT_LINE_HEIGHT);
            const font = canvasFont(touchUpTextStyle, fontSize);
            // A canvas draws with a fallback while a font loads, so wait the moment it takes.
            if (!fontReady && !document.fonts.check(font, draft.text)) {
                const image = externalImageGenerationRef.current;
                // Counted as an edit on its way to history, so 3D, Save and Undo wait for it too.
                pendingTouchUpCommitsRef.current += 1;
                const place = () => {
                    try {
                        if (image === externalImageGenerationRef.current)
                            commitTextDraft(draft, true);
                    } finally {
                        pendingTouchUpCommitsRef.current -= 1;
                    }
                };
                // Placed as soon as the font is there, also while older strokes are being saved:
                // strokes drawn after that belong on top of it.
                touchUpCommitChainRef.current = Promise.allSettled([
                    touchUpCommitChainRef.current,
                    document.fonts.load(font, draft.text).then(place, place),
                ]).then(() => {});
                return;
            }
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
            // Centered in its line by the font's own height, like the draft box shows it.
            const { fontBoundingBoxAscent: ascent, fontBoundingBoxDescent: descent } =
                sctx.measureText('x');
            const baseline = Math.round((lineHeight - ascent - descent) / 2 + ascent);
            lines.forEach((line, index) => {
                if (line) sctx.fillText(line, 1, 1 + index * lineHeight + baseline);
            });
            // Harden anti-aliased glyph edges to the exact target color so
            // text does not leak blended colors into the palette.
            const stamp = sctx.getImageData(0, 0, scratch.width, scratch.height);
            hardenAlphaToColor(stamp.data, rgb);
            sctx.putImageData(stamp, 0, 0);
            const pixels = readLivePixels();
            if (!pixels) {
                // The image is being brought back: keep the draft, unless a newer one is open.
                setTextDraft((open) => open ?? draft);
                return;
            }
            stampOpaquePixels(pixels, stamp, draft.x - 1, draft.y - 1);
            writeLivePixels(pixels);
            const pctx = editPreview()?.getContext('2d');
            if (pctx) {
                pctx.imageSmoothingEnabled = false;
                pctx.drawImage(scratch, draft.x - 1, draft.y - 1);
            }
            requestDraw();
            queueTouchUpCommit('text', pixels, {
                text: draft.text,
                size: fontSize,
                color: touchUpColor ?? '#000000',
                x: draft.x,
                y: draft.y,
                ...touchUpTextStyle,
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
            const { pointerId, clientX: startClientX, clientY: startClientY } = e;
            const start = { x: draft.x, y: draft.y, width: draft.width };
            const original = originalCanvasRef.current;
            const iw = original?.width ?? draft.width;
            const ih = original?.height ?? 0;

            const onMove = (ev: PointerEvent) => {
                if (ev.pointerId !== pointerId) return;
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
            const onUp = (ev: PointerEvent) => {
                if (ev.pointerId !== pointerId) return;
                window.removeEventListener('pointermove', onMove);
                window.removeEventListener('pointerup', onUp);
                window.removeEventListener('pointercancel', onUp);
            };
            window.addEventListener('pointermove', onMove);
            window.addEventListener('pointerup', onUp);
            window.addEventListener('pointercancel', onUp);
        };

        // The measured line, between pixel corners. It belongs to one image size.
        const [measured, setMeasured] = useState<{
            start: MeasurePoint;
            end: MeasurePoint;
            width: number;
            height: number;
        } | null>(null);
        const measurePointerRef = useRef<number | null>(null);
        if (measured && !measuring) setMeasured(null);
        const measurePoint = (e: ToolPress): MeasurePoint | null => {
            const original = originalCanvasRef.current;
            const point = clientToImagePixel(e.clientX, e.clientY, Math.round);
            return original && point
                ? {
                      x: clamp(point.x, 0, original.width),
                      y: clamp(point.y, 0, original.height),
                  }
                : null;
        };
        const measureTo = (e: ToolPress) => {
            const point = measurePoint(e);
            if (!point) return;
            setMeasured((shown) => {
                if (!shown) return shown;
                const end = e.shiftKey ? straightEnd(shown.start, point) : point;
                return end.x === shown.end.x && end.y === shown.end.y ? shown : { ...shown, end };
            });
        };

        /**
         * A finger on the image that has not used the tool yet. It draws once it moves, and fills,
         * picks or places text when lifted, so that a second finger can still make it a zoom.
         */
        const pressingFingerRef = useRef<ToolPress | null>(null);
        const isToolDragging = () => strokePointer() !== null || measurePointerRef.current !== null;
        const pressTool = (press: ToolPress) => {
            applyTouchUpTool(press);
            pickSwatchAt(press);
        };
        const onToolPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
            if (e.button !== 0 || panKey || !(touchUpActive || swatchPickActive)) return;
            const { pointerId, clientX, clientY, shiftKey } = e;
            const press = { pointerId, clientX, clientY, shiftKey };
            const point = clientToImagePixel(clientX, clientY);
            if (touchUpTool === 'measure' || (point && isInsideImage(point.x, point.y)))
                e.preventDefault();
            if (e.pointerType !== 'touch') {
                // A palm often lands before the pen.
                pressingFingerRef.current = null;
                pressTool(press);
            }
            // Without another finger on the screen, one still waiting was lifted unseen.
            else if (!isToolDragging() && (e.isPrimary || !pressingFingerRef.current))
                pressingFingerRef.current = press;
        };
        const onToolPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
            const press = pressingFingerRef.current;
            if (press?.pointerId === e.pointerId) {
                const draws =
                    touchUpActive && !['fill', 'picker', 'text'].includes(touchUpTool ?? '');
                const { clientX, clientY } = e;
                if (!draws) pressingFingerRef.current = { ...press, clientX, clientY };
                else if (
                    Math.hypot(clientX - press.clientX, clientY - press.clientY) > FINGER_SLOP
                ) {
                    pressingFingerRef.current = null;
                    pressTool(press);
                }
            }
            onTouchUpPointerMove(e);
        };
        const onToolPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
            const press = pressingFingerRef.current;
            if (press?.pointerId === e.pointerId) {
                pressingFingerRef.current = null;
                pressTool(press);
                // A stroke too short to have begun yet.
                onTouchUpPointerMove(e);
            }
            onTouchUpPointerEnd(e);
        };
        const onToolPointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
            if (pressingFingerRef.current?.pointerId === e.pointerId)
                pressingFingerRef.current = null;
            onTouchUpPointerEnd(e);
        };

        const applyTouchUpTool = (e: ToolPress) => {
            const tool = touchUpTool;
            const container = previewContainerRef.current;
            if (!tool || !touchUpActive || !container || isTouchUpLocked?.()) return;
            // A second finger waits for the first one's stroke to end. The same pointer can only
            // press again after a release that went unseen.
            if (strokePointer() === e.pointerId) finishStroke();
            else if (strokePointer() !== null) return;
            lastTouchUpFailedRef.current = false;
            const original = originalCanvasRef.current;
            if (tool === 'measure') {
                // A press beside the image starts at its edge.
                const start = measurePoint(e);
                if (!start || !original || measurePointerRef.current !== null) return;
                container.setPointerCapture(e.pointerId);
                measurePointerRef.current = e.pointerId;
                setMeasured({ start, end: start, width: original.width, height: original.height });
                return;
            }
            const octx = original?.getContext('2d');
            if (!original || !octx) return;
            const pt = clientToImagePixel(e.clientX, e.clientY);
            if (!pt || !isInsideImage(pt.x, pt.y)) return;

            if (tool === 'mark') {
                if (!markLayerRef.current) return;
                const stroke: MarkStroke = {
                    pointerId: e.pointerId,
                    lastPoint: { x: pt.x, y: pt.y },
                    spans: brushSpans(touchUpBrushSize ?? 1),
                    erase: markErase,
                    changed: false,
                };
                markStrokeRef.current = stroke;
                stampMarks(stroke, [[pt.x, pt.y]]);
                container.setPointerCapture(e.pointerId);
                return;
            }

            if (tool === 'brush' || tool === 'eraser') {
                const rgb = tool === 'eraser' ? null : parseHexColor(touchUpColor ?? '#000000');
                if (tool === 'brush' && !rgb) return;
                // One read per stroke: every stamp afterwards works on this buffer.
                const buffer = readLivePixels();
                if (!buffer) return;
                const view = strokeViewRef.current ?? document.createElement('canvas');
                view.width = original.width;
                view.height = original.height;
                const vctx = view.getContext('2d');
                if (!vctx) return;
                vctx.drawImage(original, 0, 0);
                strokeViewRef.current = view;
                const from = e.shiftKey ? lineStart() : null;
                const stroke: ActiveTouchStroke = {
                    tool,
                    pointerId: e.pointerId,
                    lastPoint: { x: pt.x, y: pt.y },
                    spans: brushSpans(touchUpBrushSize ?? 1),
                    rgba: rgb ? [rgb[0], rgb[1], rgb[2], 255] : [0, 0, 0, 0],
                    buffer,
                    view,
                    changed: false,
                    dirty: null,
                };
                const points = strokeLinePoints(from?.x ?? pt.x, from?.y ?? pt.y, pt.x, pt.y);
                for (const [x, y] of points) stampStrokePoint(stroke, x, y);
                blitStrokeDirty(stroke);
                activeTouchStrokeRef.current = stroke;
                updateLineGuide(null);
                container.setPointerCapture(e.pointerId);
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
                const surface = readLivePixels();
                if (!surface) return;
                const fill: [number, number, number, number] = [rgb[0], rgb[1], rgb[2], 255];
                if (!floodFill(surface, pt.x, pt.y, fill, touchUpFillTolerance)) return;
                writeLivePixels(surface);
                const pctx = editPreview()?.getContext('2d');
                if (pctx) pctx.putImageData(surface, 0, 0);
                requestDraw();
                queueTouchUpCommit('fill', surface);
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
            const { pointerType, clientX, clientY } = e;
            hoverPointRef.current = pointerType === 'touch' ? null : { clientX, clientY };
            if (measurePointerRef.current === e.pointerId) return measureTo(e);
            const marks = markStrokeRef.current;
            if (marks && marks.pointerId === e.pointerId) {
                e.preventDefault();
                const pt = clientToImagePixel(e.clientX, e.clientY);
                if (!pt) return;
                const { x, y } = marks.lastPoint;
                stampMarks(marks, strokeLinePoints(x, y, pt.x, pt.y));
                marks.lastPoint = { x: pt.x, y: pt.y };
                return;
            }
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

        /** Ends the stroke being drawn, if any, and saves what it changed. */
        const finishStroke = () => {
            finishMarkStroke();
            const stroke = activeTouchStrokeRef.current;
            if (!stroke) return;
            activeTouchStrokeRef.current = null;
            blitStrokeDirty(stroke);
            const { width: w, height: h } = stroke.buffer;
            if (stroke.lastPoint) strokeEndRef.current = { ...stroke.lastPoint, w, h };
            if (!stroke.changed) return;
            writeLivePixels(stroke.buffer);
            queueTouchUpCommit(stroke.tool, stroke.buffer);
        };
        finishStrokeRef.current = finishStroke;
        /** The pointer drawing the current stroke. */
        const strokePointer = () =>
            (activeTouchStrokeRef.current ?? markStrokeRef.current)?.pointerId ?? null;
        const onTouchUpPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
            if (measurePointerRef.current === e.pointerId) measurePointerRef.current = null;
            if (strokePointer() !== e.pointerId) return;
            if (e.currentTarget.hasPointerCapture(e.pointerId))
                e.currentTarget.releasePointerCapture(e.pointerId);
            finishStroke();
        };

        /** The last stroke's end, unless the image has changed its size since. */
        const lineStart = () => {
            const end = strokeEndRef.current;
            const image = originalCanvasRef.current;
            return end && end.w === image?.width && end.h === image.height ? end : null;
        };

        // The line Shift+click would draw, from the last stroke's end to the pointer.
        const updateLineGuide = (at: { clientX: number; clientY: number } | null) => {
            const el = lineGuideRef.current;
            if (!el) return;
            const from = at && !activeTouchStrokeRef.current ? lineStart() : null;
            const to = at && clientToImagePixel(at.clientX, at.clientY);
            const layout = computeImageLayout();
            if (!from || !to || !layout || !isInsideImage(to.x, to.y)) {
                el.style.display = 'none';
                return;
            }
            const [dx, dy] = [(to.x - from.x) * to.scale, (to.y - from.y) * to.scale];
            el.style.display = 'block';
            el.style.left = `${(from.x + 0.5) * to.scale + offsetRef.current.x + layout.dx}px`;
            el.style.top = `${(from.y + 0.5) * to.scale + offsetRef.current.y + layout.dy}px`;
            el.style.width = `${Math.hypot(dx, dy)}px`;
            el.style.transform = `rotate(${Math.atan2(dy, dx)}rad)`;
        };
        const updateLineGuideRef = useRef(updateLineGuide);
        updateLineGuideRef.current = updateLineGuide;
        useEffect(() => {
            if (!showBrushOutline) return;
            const onShift = (e: KeyboardEvent) => {
                if (e.key !== 'Shift') return;
                updateLineGuideRef.current(e.type === 'keydown' ? linePointerRef.current : null);
            };
            window.addEventListener('keydown', onShift);
            window.addEventListener('keyup', onShift);
            return () => {
                window.removeEventListener('keydown', onShift);
                window.removeEventListener('keyup', onShift);
            };
        }, [showBrushOutline]);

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
        // A new size, tool or zoom changes the outline under a pointer that stays put.
        const hoverPointRef = useRef<{ clientX: number; clientY: number } | null>(null);
        useEffect(() => {
            const at = hoverPointRef.current;
            if (!showBrushOutline || !at || !previewContainerRef.current?.matches(':hover')) return;
            updateBrushOutline(at.clientX, at.clientY);
        });

        const hideBrushOutline = () => {
            const el = brushOutlineRef.current;
            if (el) el.style.display = 'none';
            linePointerRef.current = null;
            updateLineGuide(null);
        };

        const startPan = (e: React.MouseEvent) => {
            // prevent browser's native drag behavior when dragging quickly
            e.preventDefault();
            if (e.button === 0 && !panKey && (touchUpActive || swatchPickActive)) {
                return;
            }
            // Middle-drag, or a drag with Space held, always pans, so the view stays movable
            // with a tool active.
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

        const changeSelection = (next: CropRect) => {
            cropBaseRef.current = next;
            setSelection(next);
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

        useEffect(() => requestDraw(), [pixelGrid, phone, measuring, requestDraw]);

        useEffect(() => {
            mountedRef.current = true;
            return () => {
                mountedRef.current = false;
                releaseTouchUpSnapshot();
                newestEditRef.current = null;
                externalImageGenerationRef.current += 1;
                activeTouchStrokeRef.current = null;
                markStrokeRef.current = null;
                originalCanvasRef.current = null;
                if (drawRafRef.current !== null) {
                    cancelAnimationFrame(drawRafRef.current);
                    // Reset so requestDraw works again after a StrictMode
                    // remount; a stale id here permanently gates scheduling.
                    drawRafRef.current = null;
                }
            };
        }, [releaseTouchUpSnapshot]);

        // Comparing with the opened image. The original is decoded on the first press only, and kept
        // while this view is open and history still starts from it.
        const originalSrc = originalImage?.src ?? null;
        const loadedOriginalRef = useRef<{
            src: string;
            canvas: Promise<HTMLCanvasElement | null>;
        } | null>(null);
        const originalImageRef = useRef(originalImage);
        originalImageRef.current = originalImage;
        const releaseLoadedOriginal = useCallback(() => {
            const loaded = loadedOriginalRef.current;
            loadedOriginalRef.current = null;
            void loaded?.canvas.then((canvas) => {
                if (canvas) canvas.width = canvas.height = 1;
            });
        }, []);
        useEffect(() => releaseLoadedOriginal, [originalSrc, releaseLoadedOriginal]);
        const showsOriginal = comparing || compareSplit;
        useEffect(() => {
            // The original is placed over the image on screen, once that has loaded.
            if (!showsOriginal || (imageSrc && !imageCanvas)) return;
            let cancelled = false;
            const show = (canvas: HTMLCanvasElement) => {
                const current = originalCanvasRef.current ?? committedCanvasRef.current;
                if (!current) return;
                compareRef.current = {
                    canvas,
                    placement: originalPlacement(
                        canvas,
                        current,
                        originalImageRef.current?.steps ?? []
                    ),
                };
                requestDraw();
            };
            const wanted = originalImageRef.current;
            const committed = committedCanvasRef.current;
            if (!wanted || wanted.src === imageSrc) {
                // Only live adjustments differ: the committed pixels are the original.
                if (committed) show(committed);
            } else {
                // A press shorter than the decode still keeps its result for the next one.
                if (loadedOriginalRef.current?.src !== wanted.src) {
                    loadedOriginalRef.current = {
                        src: wanted.src,
                        canvas: loadImageCanvas(wanted.src, undefined, wanted.file).catch(
                            (error: unknown) => {
                                console.warn('Original image could not be shown', error);
                                return null;
                            }
                        ),
                    };
                }
                void loadedOriginalRef.current.canvas.then((canvas) => {
                    if (canvas && !cancelled) show(canvas);
                });
            }
            return () => {
                cancelled = true;
                compareRef.current = null;
                requestDraw();
            };
        }, [showsOriginal, imageSrc, imageCanvas, originalSrc, requestDraw]);
        // Between the original alone and the divider, which only change how it is drawn.
        useEffect(() => requestDraw(), [comparing, compareSplit, requestDraw]);
        // The button goes away with nothing left to compare, which ends a press still held.
        const canCompare = originalSrc !== null || workerPreview;
        if (comparing && (!canCompare || isCropMode)) setComparing(false);
        // The divider is a mode of its own, like Crop: a tool that uses the canvas closes it.
        if (compareSplit && (!canCompare || isCropMode || touchUpTool || swatchPick))
            setCompareSplit(false);

        const zoomToScale = (scale: number) => zoomFromCenter(scale / view.scale);

        useImperativeHandle(ref, () => ({
            fitView,
            zoomBy: zoomFromCenter,
            zoomTo: zoomToScale,
            closeCompareDivider: () => {
                setCompareSplit(false);
                return compareSplit;
            },
            redraw: () => drawToCanvas(),
            forgetLastStroke: () => {
                strokeEndRef.current = null;
            },
            trimCropSelection: () => {
                const source = originalCanvasRef.current;
                if (!source || !hasCurrentImagePixels()) return;
                const image = source
                    .getContext('2d')
                    ?.getImageData(0, 0, source.width, source.height);
                if (!image) return;
                const { minX, minY, boxW, boxH } = opaqueBounds(image);
                const box = { x: minX, y: minY, width: boxW, height: boxH };
                cropBaseRef.current = box;
                setSelection(box);
            },
            exportCroppedImage: async () => {
                if (!hasCurrentImagePixels()) return null;
                const img = originalCanvasRef.current;
                const sel = selectionRef.current;
                if (!img || !sel) return null;
                // Whole pixels only, copied exactly, so a project can replay the crop.
                const width = Math.min(img.width, sel.width);
                const height = Math.min(img.height, sel.height);
                const rect = {
                    x: Math.min(img.width - width, sel.x),
                    y: Math.min(img.height - height, sel.y),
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
                pendingTouchUpCommitsRef.current > 0 ||
                !!activeTouchStrokeRef.current ||
                !!markStrokeRef.current,
            settleTouchUps: () => touchUpCommitChainRef.current,
            lastTouchUpFailed: () => lastTouchUpFailedRef.current,
            finishTouchUps: () => {
                finishStroke();
                if (textDraftRef.current) commitTextDraft();
            },
            dropUnsavedTouchUps: () => rollbackUnsavedTouchUpsRef.current(),
            clearImportantArea: () => {
                markStrokeRef.current = null;
                markLayerRef.current = imageCanvas && createMarkLayer(null, imageCanvas);
                requestDraw();
                queueMarkCommit(null);
            },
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
                : toolPreview
                  ? null
                  : (colorPreview?.caption ?? null);

        // Up to two decimals, without trailing zeros: 100 × 83.5 mm.
        const millimeters = (value: number) => {
            const digits = [0, 1].find((d) => Math.abs(value - Number(value.toFixed(d))) < 5e-3);
            return formatFixed(value, digits ?? 2, i18n.resolvedLanguage);
        };
        const measuredLabel = (start: MeasurePoint, end: MeasurePoint) => {
            const pixels = Math.hypot(end.x - start.x, end.y - start.y);
            return t('canvasPreview.measuredLength', {
                millimeters: millimeters(pixels * pixelSizeMm),
                pixels: formatFixed(
                    pixels,
                    Number.isInteger(pixels) ? 0 : 1,
                    i18n.resolvedLanguage
                ),
            });
        };
        const cropImage = originalCanvasRef.current ?? committedCanvasRef.current;
        /** A press on the image leaves a size field, so the tool and Undo keys work again. */
        const leaveField = (e: React.PointerEvent) => {
            const field = document.activeElement;
            if (!(field instanceof HTMLInputElement) || field === e.target) return;
            if (field.closest('[role="dialog"]')) return;
            field.blur();
        };

        const leaveImage = () => {
            if (showBrushOutline) hideBrushOutline();
            else if (swatchPickActive) hidePickLabel();
            pointerRef.current = null;
            updatePixelInfo();
        };

        return (
            <div
                ref={previewContainerRef}
                className={cn(
                    '@container w-full h-full relative overflow-hidden bg-canvas',
                    panKey &&
                        'cursor-grab active:cursor-grabbing [&_.crop-overlay_*]:cursor-[inherit]!'
                )}
                data-testid="canvas-preview"
                data-swatch-pick={swatchPickActive ? 'on' : undefined}
                onPointerDown={(e) => {
                    leaveField(e);
                    onToolPointerDown(e);
                }}
                onPointerMove={(e) => {
                    onToolPointerMove(e);
                    if (showBrushOutline) {
                        updateBrushOutline(e.clientX, e.clientY);
                        linePointerRef.current = { clientX: e.clientX, clientY: e.clientY };
                        updateLineGuide(e.shiftKey ? linePointerRef.current : null);
                    }
                    if (swatchPickActive) updatePickLabel(e.clientX, e.clientY);
                    if (e.pointerType === 'touch') return;
                    pointerRef.current = { x: e.clientX, y: e.clientY };
                    updatePixelInfo();
                }}
                onPointerUp={onToolPointerUp}
                onPointerCancel={onToolPointerCancel}
                onPointerLeave={leaveImage}
                onMouseDown={startPan}
                onDragStart={(e) => e.preventDefault()}
                style={{
                    background: BACKGROUNDS[background],
                    ...(touchUpActive
                        ? {
                              cursor: panKey
                                  ? undefined
                                  : touchUpTool === 'text'
                                    ? 'text'
                                    : 'crosshair',
                              touchAction: 'none',
                          }
                        : swatchPickActive
                          ? { cursor: panKey ? undefined : 'crosshair', touchAction: 'none' }
                          : null),
                }}
            >
                <canvas ref={canvasRef} style={{ imageRendering: 'pixelated' }} />
                {imageLoaded && histogram}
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
                        className="absolute pointer-events-none"
                        style={{ display: 'none' }}
                        data-testid="touchup-brush-outline"
                        aria-hidden
                    >
                        {/* The exact pixels, in black and white so it shows on every color. */}
                        <svg
                            viewBox={`0 0 ${touchUpBrushSize ?? 1} ${touchUpBrushSize ?? 1}`}
                            className="block size-full overflow-visible fill-none"
                        >
                            {['stroke-black stroke-3', 'stroke-white stroke-1'].map((stroke) => (
                                <path
                                    key={stroke}
                                    d={brushOutlinePath(touchUpBrushSize ?? 1)}
                                    vectorEffect="non-scaling-stroke"
                                    className={stroke}
                                />
                            ))}
                        </svg>
                    </div>
                ) : null}
                {showBrushOutline ? (
                    <div
                        ref={lineGuideRef}
                        className="absolute pointer-events-none h-px origin-left bg-white shadow-[0_0_0_1px_rgb(0_0_0/0.55)]"
                        style={{ display: 'none' }}
                        data-testid="touchup-line-guide"
                        aria-hidden
                    />
                ) : null}
                {touchUpActive &&
                measured &&
                measured.width === originalCanvasRef.current?.width &&
                measured.height === originalCanvasRef.current?.height ? (
                    <CanvasMeasure
                        start={measured.start}
                        end={measured.end}
                        view={cropView}
                        canvasSize={{
                            width: previewContainerRef.current?.clientWidth ?? 0,
                            height: previewContainerRef.current?.clientHeight ?? 0,
                        }}
                        label={measuredLabel(measured.start, measured.end)}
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
                                onClick={() => commitTextDraft()}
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
                                fontFamily: TEXT_FONTS[touchUpTextStyle.font],
                                fontWeight: touchUpTextStyle.bold ? 700 : 400,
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
                {compareSplit && imageLoaded ? (
                    <CompareDivider
                        hidden={comparing}
                        initial={splitPositionRef.current}
                        onMove={(position) => {
                            splitPositionRef.current = position;
                            comparePositionRef.current = position;
                            requestDraw();
                        }}
                        onClose={() => setCompareSplit(false)}
                    />
                ) : null}
                {/* Image and print size, on two lines in a narrow pane; hidden while a preview
                caption shows, which would sit over it on a phone. */}
                {imageLoaded && committedCanvasRef.current && !overlayCaption ? (
                    <div
                        className={cn(
                            'pointer-events-none absolute bottom-2 left-2 z-40 flex flex-col rounded-md bg-background/90 px-2 py-1 text-xs font-medium text-muted-foreground tabular-nums sm:bottom-4 sm:left-4 @min-[36rem]:bottom-[1.4rem] @min-[36rem]:flex-row @min-[36rem]:gap-1 @min-[36rem]:rounded-full',
                            // The crop box needs the corner of a phone, and the pressed compare
                            // button the width of a narrow pane.
                            isCropMode && 'max-sm:hidden',
                            comparing && '@max-[36rem]:hidden'
                        )}
                        data-testid="canvas-size"
                        aria-hidden
                    >
                        <span>
                            {t('canvasPreview.imageDimensions', {
                                width:
                                    originalCanvasRef.current?.width ||
                                    committedCanvasRef.current.width,
                                height:
                                    originalCanvasRef.current?.height ||
                                    committedCanvasRef.current.height,
                            })}
                        </span>
                        {printSizeMm ? (
                            <>
                                <span className="@max-[36rem]:hidden">·</span>
                                <span>
                                    {t('canvasPreview.printSize', {
                                        width: millimeters(printSizeMm.width),
                                        height: millimeters(printSizeMm.height),
                                    })}
                                </span>
                            </>
                        ) : null}
                        {/* The pixel under the pointer: beside the size, or above it without room. */}
                        <span
                            ref={pixelInfoRef}
                            className="absolute bottom-full left-0 mb-1 flex items-center gap-1.5 whitespace-nowrap rounded-md bg-inherit px-2 py-1 @min-[36rem]:rounded-full @min-[46rem]:bottom-0 @min-[46rem]:left-full @min-[46rem]:mb-0 @min-[46rem]:ml-2"
                            style={{ display: 'none' }}
                            data-testid="canvas-pixel"
                        >
                            <span className="size-3 rounded-[3px] border border-foreground/25 bg-[linear-gradient(var(--pixel),var(--pixel)),repeating-conic-gradient(#fff_0%_25%,#bbb_0%_50%)] bg-[length:auto,6px_6px]" />
                            <span className="text-foreground" />
                            <span />
                        </span>
                    </div>
                ) : null}
                {imageLoaded &&
                !isCropMode &&
                !(previewFailed && workerPreview) &&
                !(swatchView?.kind === 'merge' && mergeInset) ? (
                    <div
                        className={cn(
                            'absolute bottom-2 right-2 z-40 flex items-center gap-2 sm:bottom-4 sm:right-4',
                            // A caption along the bottom needs the whole width of a phone.
                            overlayCaption && captionPlacement === 'bottom' && 'max-sm:hidden'
                        )}
                        // The canvas pans, paints and picks colors on presses; these are not for it.
                        onPointerDown={(event) => event.stopPropagation()}
                        onMouseDown={(event) => event.stopPropagation()}
                        // Nor is the pixel under the overview or a button the one pointed at.
                        onPointerMove={(event) => {
                            event.stopPropagation();
                            leaveImage();
                        }}
                    >
                        <div className="absolute bottom-full right-0 mb-2">
                            <CanvasMiniMap
                                ref={miniMapRef}
                                size={phone ? 96 : 144}
                                onCenter={centerView}
                            />
                        </div>
                        {canCompare ? (
                            <CanvasCompareButton
                                active={comparing}
                                split={compareSplit}
                                onChange={setComparing}
                                onSplitChange={(split) => {
                                    setCompareSplit(split);
                                    if (split && touchUpTool) onTouchUpExit?.();
                                    if (split) swatchPick?.onExit();
                                }}
                            />
                        ) : null}
                        <CanvasZoomBar
                            scale={view.scale}
                            fitted={view.fitted}
                            onZoom={zoomFromCenter}
                            onZoomTo={zoomToScale}
                            onFit={fitView}
                            pixelGrid={pixelGrid}
                            onPixelGridChange={onPixelGridChange}
                            fullScreen={fullScreen}
                            onFullScreenChange={onFullScreenChange}
                        />
                    </div>
                ) : null}
                {/* crop overlay rendered on top of canvas when crop mode active */}
                {isCropMode && selection && cropImage ? (
                    <CropOverlay
                        selection={selection}
                        image={cropImage}
                        shape={cropShape}
                        view={cropView}
                        canvasSize={{
                            width: previewContainerRef.current?.clientWidth ?? 0,
                            height: previewContainerRef.current?.clientHeight ?? 0,
                        }}
                        panning={panKey}
                        onChange={changeSelection}
                    />
                ) : null}
            </div>
        );
    }
);

export default CanvasPreview;
