/**
 * Contracts between the workspace hooks and the components that render them. Kept here so hooks
 * never import from components and components never import types from hooks.
 */
import type {
    ColorReplacementPreview,
    FilamentFilters,
    FilamentMaterial,
    FilamentSuggestion,
    ImageSwatchEntry,
    NarrowMergeRule,
    NarrowMergeSettings,
    NozzlePreviewResult,
    NozzleSourceImage,
    Palette,
    ReferenceFilament,
    ResolvedFilamentChoice,
    SwatchCanvasPick,
    SwatchCanvasView,
    ThresholdBands,
} from './index';

export interface CanvasPreviewHandle {
    redraw: () => void;
    /** Shows the whole image again. */
    fitView: () => void;
    /** Zooms by a factor, or to a number of screen pixels per image pixel, around the center. */
    zoomBy: (factor: number) => void;
    zoomTo: (scale: number) => void;
    /** Closes the divider over the original; false when it was not open. */
    closeCompareDivider: () => boolean;
    // promise-based helpers so callers can await the next draw cycle
    redrawAsync?: () => Promise<void>;
    waitForNextDraw?: () => Promise<void>;
    /** The selection as whole image pixels, and those pixels as a PNG. */
    exportCroppedImage: () => Promise<{
        blob: Blob;
        rect: { x: number; y: number; width: number; height: number };
    } | null>;
    /** Fits the crop selection to the visible pixels. */
    trimCropSelection: () => void;
    /** Shift+click draws no line from the last stroke any more, as the image has turned. */
    forgetLastStroke: () => void;
    exportImageBlob: () => Promise<Blob | null>;
    /** The current full-size pixels (touch-ups included), or null while no image is shown. */
    readImageData: () => ImageData | null;
    /** True while a touch-up edit is still being saved to history. */
    hasPendingTouchUps?: () => boolean;
    /** Resolves once the touch-up saves queued so far have landed or been dropped. */
    settleTouchUps?: () => Promise<void>;
    /** True when the newest touch-up could not be saved and has been taken off the image. */
    lastTouchUpFailed?: () => boolean;
    /** Ends a stroke still being drawn and places an open text draft; both are kept. */
    finishTouchUps?: () => void;
    /** Takes touch-ups that are not in history yet, also one still being drawn, off the image. */
    dropUnsavedTouchUps?: () => void;
    /** Removes every mark of the important area as one undo step. */
    clearImportantArea?: () => void;
    hasValidCropSelection: () => boolean;
    onCropSelectionChange?: (hasValid: boolean) => void;
    /**
     * Full-resolution PNG rendered by the image worker: the given (or live) adjustments, plus
     * optional exact-color replacements. Resolves null if the image changed meanwhile.
     */
    exportAdjustedImageBlob?: (
        adjustmentsOverride?: Record<string, number>,
        replacements?: Record<string, string>
    ) => Promise<Blob | null>;
    /**
     * The current image with its adjustments. Without adjustments this is a canvas copy, which
     * skips a full-resolution PNG encode; otherwise the adjusted PNG.
     */
    captureEditedImage: (signal: AbortSignal) => Promise<HTMLCanvasElement | Blob | null>;
    renderThresholdImage: (
        source: HTMLCanvasElement | Blob,
        bands: ThresholdBands,
        output: 'preview' | 'png',
        signal: AbortSignal
    ) => Promise<HTMLCanvasElement | ImageBitmap | Blob>;
    /**
     * The adjusted image cropped to its visible pixels and sampled for the read-only nozzle
     * preview, or null while no image is shown. Never changes the image.
     */
    prepareNozzleSource?: (
        maxSide: number,
        signal: AbortSignal
    ) => Promise<NozzleSourceImage | null>;
    /** Estimates one nozzle preview in the shared image worker. */
    renderNozzlePreview?: (
        source: NozzleSourceImage,
        printWidthMm: number,
        lineWidthMm: number,
        mergeRule: NarrowMergeRule,
        signal: AbortSignal
    ) => Promise<NozzlePreviewResult>;
    /**
     * Merges narrow regions of the adjusted image at full resolution. `image` is the merged PNG
     * (adjustments baked in), or null when nothing changed; null overall while no image is shown.
     * Never commits anything itself.
     */
    mergeNarrowRegions?: (
        settings: NarrowMergeSettings,
        signal: AbortSignal
    ) => Promise<{ image: Blob | null; mergedPixelCount: number } | null>;
}

export type SwatchEntry = ImageSwatchEntry;

export interface ImageDimensions {
    width: number;
    height: number;
    opaqueWidth: number;
    opaqueHeight: number;
}

export interface MergeSuggestion {
    swatch: SwatchEntry;
    /** Perceptual distance; Infinity for the transparent swatch, which has none. */
    deltaE: number;
    /** Shares an edge with the selected color in the image. */
    touching: boolean;
}

export interface SwatchInspector {
    /** Whether the Image colors tools can be used right now. */
    enabled: boolean;
    /** "Pick from image": a canvas click selects that pixel's swatch. */
    pickActive: boolean;
    setPickActive: (on: boolean) => void;
    /** The swatch whose "Merge into…" popover is open. */
    selected: SwatchEntry | null;
    /** The selected color's share of the nontransparent pixels (0–1). */
    selectedShare: number;
    select: (swatch: SwatchEntry | null) => void;
    /** Hovered or focused swatch in the panel, dimming the rest of the canvas. */
    setHighlightKey: (key: string | null) => void;
    /** "Merge several colors": the swatches chosen so far and the one to keep; null when off. */
    group: { swatches: SwatchEntry[]; target: SwatchEntry | null } | null;
    /** Sets the chosen swatches by key, and which one to keep if it changes; null turns it off. */
    setGroup: (keys: string[] | null, target?: string) => void;
    target: SwatchEntry | null;
    setTarget: (swatch: SwatchEntry | null) => void;
    /** The closest colors and those with the most shared edges, each once, closest first. */
    suggestions: MergeSuggestion[];
    /** Display props for the 2D canvas. */
    canvasView: SwatchCanvasView | null;
    canvasPick: SwatchCanvasPick | null;
    /** Close the popover, clear the target, and leave pick mode. */
    reset: () => void;
}

export interface FilamentMatch {
    /** Whether the matcher can be used right now. */
    enabled: boolean;
    /** The opaque image color whose suggestions are shown (`#rrggbb`), or null. */
    openColor: string | null;
    /** Opens the suggestions for an opaque image color and asks the panel to take focus. */
    openFor: (hex: string) => void;
    /**
     * Counts `openFor` calls. The panel takes focus only when this grows, never because the
     * suggestions reappear after crop mode, the guide or another pause.
     */
    focusRequest: number;
    /** True once per new `focusRequest`, for whichever panel instance asks first. */
    takeFocusRequest: () => boolean;
    close: () => void;
    filters: FilamentFilters;
    setFilters: (filters: FilamentFilters) => void;
    brands: string[];
    materials: FilamentMaterial[];
    /** The closest reference filaments for `openColor`, closest first. */
    suggestions: FilamentSuggestion[];
    /** Chosen filaments on this image, by stable filament ID. */
    choices: ResolvedFilamentChoice[];
    /** The filament chosen for an image color, if any. */
    choiceFor: (hex: string) => ReferenceFilament | undefined;
    /** Choose a filament for an image color; choosing the current one again clears it. */
    toggle: (hex: string, filamentId: string) => void;
    remove: (hex: string) => void;
    clear: () => void;
    /** Exact opaque image color (`#rrggbbff`) → filament RGB, for the preview and Apply. */
    replacements: Record<string, string>;
    /** The chosen filament colors, each hex once, for Save as palette. */
    palette: { colors: string[]; names: string[] };
    /**
     * A touch-up or shape-edge tool covers the canvas, so the choices can't be previewed: Apply
     * waits until the tool closes instead of baking in colors the user can't see.
     */
    previewPaused: boolean;
    /** What the 2D canvas previews; null while nothing is chosen or the tools are paused. */
    canvasPreview: ColorReplacementPreview | null;
}

export type MergedPalette = Palette & { custom?: boolean; totalColors?: number; missing?: true };
