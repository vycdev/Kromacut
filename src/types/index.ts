import type { FinalPrintableStackSnapshot, TargetSampleContext } from './appearance';
import type { PrintProfile } from './printProfile';
import type { ImportantArea } from './importantArea';

export type {
    PrintProfile,
    PrintProfileBrim,
    PrintProfileSettings,
    SlicerPreset,
    SlicerPresets,
    SlicerValue,
} from './printProfile';

export type {
    ImageEditSnapshot,
    NarrowMergeRule,
    NarrowMergeSettings,
    NozzlePreviewResult,
    NozzleSourceImage,
    ThresholdBands,
    ThresholdCapture,
} from './imageEditing';

export type Rgba = readonly [r: number, g: number, b: number, a: number];

/** Per-window output from the run-based search. */
export interface WindowResult {
    /** Index of the first layer in the window (1-based; required foundation layers stay fixed). */
    windowStart: number;
    /** Index of the last layer in the window (inclusive). */
    windowEnd: number;
    windowBottomZ: number;
    windowTopZ: number;
    /** Display names in filamentIds order. */
    currentFilaments: string[];
    /** Physical filaments available to this window. */
    filamentIds: string[];
    /** Weighted usage of groups whose original mapped surface reaches this window. */
    affectedSwatches: number;
    /** Full-model weighted CIEDE2000 opportunity across affected groups, always ≥ 0. */
    errorFactor: number;
}

/**
 * The three arrays ThreeDView needs to build a layered mesh, derived from the
 * patched printer-layer stack.  Structurally identical to what App.tsx normally
 * derives from autoPaintSliceData, so ThreeDView requires no changes.
 *
 * colorOrder is always the identity mapping [0, 1, …, N-1] so that
 * colorSliceHeights[colorOrder[i]] == colorSliceHeights[i] == thickness of layer i.
 */
export interface PatchedSliceData {
    colorOrder: number[];
    colorSliceHeights: number[];
    swatches: { hex: string; a: number }[];
}

export type Palette = {
    id: string;
    label: string;
    colors: string[];
    size: number;
    /** Dropdown grouping: downloaded supplier palettes; generic palettes leave this unset. */
    group?: 'supplier';
    /** Optional display names parallel to `colors` (supplier filament names). */
    colorNames?: string[];
};

export interface CalibrationPrintOptions {
    layerHeight: number;
    firstLayerHeight: number;
    /** Wedge runs 1..maxLayers. */
    maxLayers: number;
    /** Black base thickness, in layers. Just enough to be opaque + provide a base. */
    baseLayers: number;
    /** Patch footprint (mm). */
    patchSize: number;
    /** Gap between patches (mm). */
    gap: number;
}

export type SmoothMeshingStrength = 'none' | 'minimal' | 'medium' | 'aggressive';

/**
 * How the printer changes filament (#450): `automatic` with an AMS, a toolchanger or several
 * heads, `by-hand` with one nozzle, where the 3MF pauses at every swap.
 */
export type FilamentSwaps = 'automatic' | 'by-hand';

export type {
    AppearanceGeometryClass,
    CanonicalSrgbColor,
    FinalPrintableStackSnapshot,
    FinalStackLayerSnapshot,
    FinalStackPaletteEntrySnapshot,
    FinalStackSwapSnapshot,
    FinalStackTargetMappingSnapshot,
    FinalStackZoneSnapshot,
    TargetSampleContext,
} from './appearance';

export const AUTO_PAINT_REPEAT_LIMITS = [0, 2, 4, 6, 8, 12] as const;
export type AutoPaintRepeatLimit = (typeof AUTO_PAINT_REPEAT_LIMITS)[number];

export const AUTO_PAINT_TRANSITION_OPACITIES = [0.8, 0.9, 0.95] as const;
export type AutoPaintTransitionOpacity = (typeof AUTO_PAINT_TRANSITION_OPACITIES)[number];

/** Visual inspection style for the 3D preview. Never changes the printable model. */
export type PreviewRenderMode = 'color-accurate' | 'shaded' | 'transparent' | 'wireframe';

/**
 * Auto-paint 3D preview color source: the estimated blended appearance, or the
 * real physical filament colors stacked at each layer. Preview-only — never
 * changes STL/3MF export content.
 */
export type PreviewColorMode = 'simulated' | 'physical';

/**
 * 2D touch-up tool active in the preview toolbar. Every tool edits the
 * unadjusted source image and commits through the shared image history, so
 * undo/redo treats each stroke, fill, or text stamp as one edit. `mark` marks the important area
 * instead (#451): its strokes are history steps too, but never change pixels.
 */
export type TouchUpTool = 'brush' | 'eraser' | 'fill' | 'text' | 'picker' | 'measure' | 'mark';

/**
 * 2D shape-edge tools in the preview toolbar: they work on the edge between the image's shape
 * (alpha > 0) and transparency. One at a time, and never together with crop or a touch-up tool.
 */
export type ShapeEdgeTool = 'border' | 'round-edges';

/**
 * A shape-edge tool's result, shown on the 2D canvas in place of the image until it is applied
 * or cancelled. The result may be larger than the image; the image sits at (offsetX, offsetY).
 */
export interface CanvasToolPreview {
    canvas: HTMLCanvasElement;
    offsetX: number;
    offsetY: number;
}

/**
 * What the 2D canvas shows for the Image colors panel, drawn from the unadjusted pixels like the
 * swatches themselves: every other color dimmed around one color, or a merge previewed before it
 * is applied. Display only; the image is not changed.
 */
export type SwatchCanvasView =
    | { kind: 'dim'; color: Rgba }
    | { kind: 'merge'; from: Rgba[]; to: Rgba; caption: string };

/** While set, a left click on the 2D canvas reports the clicked pixel's color instead of panning. */
export interface SwatchCanvasPick {
    /** Short instruction shown over the canvas. */
    hint: string;
    onPick: (color: Rgba) => void;
    /** Label for the color under the pointer, such as "#461924 · 0.11%". */
    describe: (color: Rgba) => string | null;
    /** Escape pressed. */
    onExit: () => void;
}

/**
 * The 2D canvas shows the image with some exact RGB colors swapped (the filament matcher's
 * choices), rendered by the shared image worker. Display only until applied.
 */
export interface ColorReplacementPreview {
    /** Image color (#rrggbb) → shown color (#RRGGBB); alpha is kept. */
    replacements: Record<string, string>;
    caption: string;
}

export type FilamentMaterial = 'PLA' | 'PETG';

/**
 * One supplier reference color: an approximate sRGB swatch from a brand's chart, not a measured
 * or calibrated print color. `id` is the stable catalog ID (`<set id>/<color slug>`).
 */
export interface ReferenceFilament {
    id: string;
    name: string;
    /** Canonical #RRGGBB uppercase hex. */
    hex: string;
    brand: string;
    line: string;
    material: FilamentMaterial;
}

export type Swatch = {
    hex: string;
    a: number;
    /** Raw pixel count, kept for display and non-spatial consumers. */
    count?: number;
    /** Sum of center-priority weights for this color's source pixels. */
    centerWeight?: number;
    /** Sum of edge-priority weights for this color's source pixels. */
    edgeWeight?: number;
    /** Pixels of this color inside the marked important area; missing when nothing is marked. */
    markedCount?: number;
    /** Optional spatial transfer context for appearance-proof evidence. */
    sampleContext?: TargetSampleContext;
};

export interface CustomPalette {
    id: string;
    name: string;
    version: number;
    colors: string[];
    /** Indices into `colors` excluded from quantization. Absent = all enabled. */
    disabledColors?: number[];
    /**
     * Optional display names parallel to `colors` (e.g. "Pumpkin Orange");
     * empty string = unnamed. Absent = no names.
     */
    colorNames?: string[];
    /**
     * Present on a supplier palette downloaded from the community catalog. The filament matcher
     * searches palettes that have it. Absent on palettes the user made.
     */
    supplier?: SupplierPaletteInfo;
    createdAt: number;
    updatedAt: number;
}

/** Which filament line a supplier palette's colors come from. */
export interface SupplierPaletteInfo {
    brand: string;
    line: string;
    material: FilamentMaterial;
}

/** Optional slicer settings a filament carries into the 3MF (#331); unset ones are left out. */
export interface FilamentSlicerSettings {
    /** A filament profile the user's slicer has. It brings every setting, so no other is kept. */
    profile?: string;
    /** Filament type, by the slicers' name for it. */
    material?: string;
    /** Nozzle temperature in °C, and the first layer's when it differs. */
    nozzleTemp?: number;
    nozzleTempFirst?: number;
    /** Bed temperature in °C, for every plate type, and the first layer's when it differs. */
    bedTemp?: number;
    bedTempFirst?: number;
    flowRatio?: number;
    /** Largest volumetric flow in mm³/s. */
    maxFlow?: number;
    pressureAdvance?: number;
    /** Retraction length in mm. */
    retraction?: number;
    /** Retraction speed in mm/s. */
    retractionSpeed?: number;
    /** Part cooling fan limits in percent. */
    fanMin?: number;
    fanMax?: number;
}

export interface Filament {
    id: string;
    color: string;
    td: number;
    calibration?: FrontlitCalibration;
    name?: string;
    brand?: string;
    slicer?: FilamentSlicerSettings;
}

/** The exact pixels after optional isolated-speck cleanup used by a built Auto-paint model. */
export interface PrintableFeaturePixelSnapshot {
    width: number;
    height: number;
    data: Uint8ClampedArray;
    fingerprint: string;
}

/** Exact image and block settings used to resolve multi-head dithered surfaces. */
export interface MultiHeadDitherContext {
    pixels: Pick<PrintableFeaturePixelSnapshot, 'width' | 'height' | 'data'>;
    pixelSize: number;
    ditherLineWidth: number;
    /** The marked part of `pixels`, to count its printed layers apart. */
    importantArea?: ImportantArea | null;
}

/** How many pixels of a color print up to each layer, in the important area and in the rest. */
export interface LayerPixels {
    marked: number[];
    rest: number[];
}

/** Realized nozzle state for a non-windowed layer range (pre-window, gap, or post-window). */
export interface MultiHeadRangeAssignment {
    /** First layer index (0-indexed, inclusive). */
    rangeStart: number;
    /** Last layer index (0-indexed, inclusive). */
    rangeEnd: number;
    /**
     * Which filament is loaded on each head during this range (length = N heads).
     * nozzleFilaments[k] = filament ID for head k+1. '' = head is unused.
     */
    nozzleFilaments: string[];
}

/** The filler filament for hidden Auto-paint material (#275), as a build uses it. */
export interface FillerChoice {
    filamentId: string;
    /** Normalized `#RRGGBB`. */
    hex: string;
    name: string;
}

/** Filler data a build snapshot carries to the preview, export and instructions. */
export interface BuiltFiller extends FillerChoice {
    /**
     * First stack layer the filler may print. Layers below it are the fixed
     * base layer (#95), which always keeps its filament. Missing is 0.
     */
    startLayer?: number;
    /** Shared swap sequence: stack layers from `startLayer` printed in the filler. */
    sharedLayers?: number;
    /**
     * Multi-head: per image color (normalized hex), the stack layer where its
     * filler ends (exclusive); it starts at `startLayer`.
     */
    colorLayers?: Record<string, number>;
    /** Shared swap sequence: change in manual swaps. Multi-head: change in head swaps. */
    swapDelta?: number;
    /** Multi-head: change in estimated tool changes. */
    toolChangeDelta?: number;
    /** Multi-head: some hidden material kept its filament because no head was free. */
    noFreeHead?: boolean;
}

/** What the built filler does, for the result line and Print Instructions. */
export interface FillerSummary {
    filamentId: string;
    /** Share of the printed volume, 0–1, that prints in the filler. */
    share: number;
    toolChangeDelta?: number;
    swapDelta?: number;
    /** Most filaments in one printed layer, when it is above `peakLimit`. */
    peakFilaments?: number;
    peakLimit?: number;
    /** Slabs: colors of the filaments that still print beside the filler. */
    printedHexes?: string[];
    /** The filler filament also prints visible material. */
    alsoVisible: boolean;
    /** Shared swap sequence: the filler is a normal swap step, not one more filament. */
    sharedSwap?: boolean;
    /** Multi-head: the Head Schedule loads the filler. */
    multiHead?: boolean;
    /** Multi-head: some hidden material kept its filament because no head was free. */
    noFreeHead?: boolean;
}

/** The fixed base layer (#95) a build prints, for Print Instructions. */
export interface InstructionBaseLayer {
    filamentId: string;
    /** Normalized `#RRGGBB`. */
    hex: string;
    name: string;
    /** Printed thickness of the base in mm. */
    thickness: number;
}

/** The built filler with what it does, once the preview reports it. */
export interface InstructionFiller extends BuiltFiller {
    summary?: FillerSummary;
}

/** The Filler result line: waiting for a build, or what the built filler does. */
export type FillerResult = { status: 'pending' } | { status: 'built'; summary: FillerSummary };

/**
 * The settings a user picks in the 3D panel for the next build: print settings, the paint mode,
 * the Auto-paint filaments and every Auto-paint, Flat Paint, multi-head, filler and base option.
 * One store owns them (`useBuildSettings`); defaults and the reducer live in
 * `src/lib/buildSettings.ts`. A build snapshot (`ThreeDControlsStateShape`) copies them.
 */
export interface BuildSettings {
    layerHeight: number;
    slicerFirstLayerHeight: number;
    pixelSize: number;
    smoothMeshingStrength: SmoothMeshingStrength;
    /** Changes the 3MF, never the model, so a build stays up to date. */
    filamentSwaps: FilamentSwaps;
    paintMode: 'manual' | 'autopaint';
    filaments: Filament[];
    /** Max height cap for the Auto-paint stack; unset is Auto. */
    autoPaintMaxHeight: number | undefined;
    /** Layer height the hiding-distance calibration prints were made at. */
    calibrationLayerHeight: number;
    enhancedColorMatch: boolean;
    /** Trade some color match to keep touching image colors apart (#449). */
    keepShading: boolean;
    preserveSeparation: boolean;
    separationMaxDeltaE: number;
    failOnSeparationError: boolean;
    maxRepeatedSwaps: AutoPaintRepeatLimit;
    transitionOpacity: AutoPaintTransitionOpacity;
    heightDithering: boolean;
    ditherLineWidth: number;
    omitAtRiskPixels: boolean;
    flatPaint: boolean;
    flatPaintFaceUp: boolean;
    regionStacks: boolean;
    regionStacksMaxFilaments: number;
    optimizerAlgorithm: 'fast' | 'balanced' | 'thorough' | 'deep' | 'exact';
    /** Unset derives the seed from the inputs, so the same inputs give the same plan. */
    optimizerSeed: number | undefined;
    regionWeightingMode: 'uniform' | 'center' | 'edge';
    /** Share of the whole weight the marked important area gets, in percent (#451). */
    importantAreaStrength: number;
    multiHeadMode: boolean;
    multiHeadCount: number;
    multiHeadSearchDepth: 'fast' | 'balanced' | 'thorough';
    multiHeadColorMode: 'luminance' | 'color';
    /** Filler for hidden material (#275); null is Auto. */
    fillerFilamentId: string | null;
    /** Fixed base layer under the Auto-paint stack (#95); null is None. */
    baseFilamentId: string | null;
    /**
     * The chosen print profile (#330) with its values as last saved or opened; null is none. It
     * changes what a 3MF tells the slicer, never the model.
     */
    printProfile: PrintProfile | null;
}

export interface ThreeDControlsStateShape {
    /**
     * The settings a build was asked for. The build's own fields can differ, as when multi-head
     * falls back, so checks for later changes compare these.
     */
    requestedSettings?: BuildSettings;
    /** The Auto-paint stack the build was asked for, when an important area kept another one. */
    requestedStackFingerprint?: string;
    /** The stack planned without the important area, when the build could choose it. */
    requestedPlainFingerprint?: string;
    /** Fingerprint of the profile's finished calibration when the build was asked for. */
    requestedCalibration?: string;
    /** The filament profile selected for the build, whose calibration shaped the plan. */
    requestedProfileId?: string | null;
    /** The filament library when the build was asked for, to follow later edits of its filaments. */
    requestedLibrary?: readonly Omit<Filament, 'calibration'>[];
    /** The print profile (#330) a headless build exports with; the app uses the panel's. */
    printProfile?: PrintProfile | null;
    layerHeight: number;
    slicerFirstLayerHeight: number;
    calibrationLayerHeight?: number;
    colorSliceHeights: number[];
    colorOrder: number[];
    filteredSwatches: Swatch[];
    pixelSize: number; // mm per pixel (XY)
    smoothMeshingStrength?: SmoothMeshingStrength;
    /** How a headless build's 3MF swaps filament; the app uses the panel's current setting. */
    filamentSwaps?: FilamentSwaps;
    filaments: Filament[];
    paintMode: 'manual' | 'autopaint';
    /** Optional user-selected cap for the generated Auto-paint stack height. */
    autoPaintMaxHeight?: number;
    // Enhanced color matching options
    enhancedColorMatch?: boolean;
    /** Trade some color match to keep touching image colors apart (#449). */
    keepShading?: boolean;
    /** Assign each image color to a distinct printable color (no collapse). */
    preserveSeparation?: boolean;
    /** Raw ΔE limit for each unique printable-color assignment (1–100). */
    separationMaxDeltaE?: number;
    /** Reject the build unless every image color receives a unique mapping within the limit. */
    failOnSeparationError?: boolean;
    /** Legacy persisted value. Migrate to maxRepeatedSwaps when loading. */
    allowRepeatedSwaps?: boolean;
    /** Maximum extra non-adjacent filament occurrences the optimizer may add. */
    maxRepeatedSwaps?: AutoPaintRepeatLimit;
    /** Target transition opacity used to create the printable color ramp. */
    transitionOpacity?: AutoPaintTransitionOpacity;
    heightDithering?: boolean;
    /** Effective extrusion width for printable-detail simulation and height-dither blocks. */
    ditherLineWidth?: number;
    /** Legacy key: omit only colors confined to compact, unambiguously enclosed specks. */
    omitAtRiskPixels?: boolean;
    /** Flat Paint: build a uniform multi-material slab (auto-paint only). */
    flatPaint?: boolean;
    /** Print Flat Paint face-up without the transparent carrier layer. */
    flatPaintFaceUp?: boolean;
    /** Give each Auto-paint target color its own filament stack (#151). */
    regionStacks?: boolean;
    /** Most distinct filaments per printed layer with per-region stacks (2–16). */
    regionStacksMaxFilaments?: number;
    /** Built per-region stacks; present only when the build used them. */
    regionStackPlan?: RegionStackPlan;
    /**
     * Filament that prints hidden material (#275), from the Auto-paint profile.
     * null or a missing or unknown ID is Auto: today's foundation and backing.
     */
    fillerFilamentId?: string | null;
    /**
     * Fixed base layer filament under the Auto-paint stack (#95), from the
     * profile. Auto-paint plans the stack over it. null or a missing or
     * unknown ID is None: no base layer.
     */
    baseFilamentId?: string | null;
    /** The filler the build applied; present only when it applied one. */
    builtFiller?: BuiltFiller;
    // Optimizer options (effort tier; legacy values migrate on load)
    optimizerAlgorithm?: 'fast' | 'balanced' | 'thorough' | 'deep' | 'exact';
    optimizerSeed?: number;
    regionWeightingMode?: 'uniform' | 'center' | 'edge';
    /** Share of the whole weight the marked important area gets, in percent (#451). */
    importantAreaStrength?: number;
    // Multi-head mode (per-pixel layer order optimization)
    multiHeadMode?: boolean;
    multiHeadCount?: number; // any integer ≥ 2
    multiHeadSearchDepth?: 'fast' | 'balanced' | 'thorough';
    /**
     * Palette grouping for multi-head analysis. 'luminance' (default) collapses
     * colors sharing a printer layer (distinct colors capped at layer count);
     * 'color' groups hues separately within their original layers and budget. See
     * multiHeadAnalysisColorFirst.ts.
     */
    multiHeadColorMode?: 'luminance' | 'color';
    multiHeadWindows?: WindowResult[];
    /** Reordered transition zones derived from the multi-head patched layer stack. */
    patchedTransitionZones?: TransitionZone[];
    /** Slice data for ThreeDView mesh generation derived from the patched layer stack. */
    patchedSliceData?: PatchedSliceData;
    /**
     * Per image-colour blended colour per printer layer (keys = image palette hex).
     * Drives per-pixel filament mixing in the 3D render: a pixel of colour `hex`
     * shows perColorLayerColors.get(hex)[layerIdx] at each layer.
     */
    perColorLayerColors?: Map<string, string[]>;
    /**
     * Per image-colour filament index per printer layer (keys = image palette hex).
     * colorLayerFilaments.get(hex)[layerIdx] is the global filament-array index
     * that a pixel of colour `hex` uses at that layer.  Used with nozzleAssignments
     * to tag each sub-mesh with the physical nozzle that prints it.
     */
    colorLayerFilaments?: Map<string, number[]>;
    /** Highest printed layer per color from actual dithered pixels; -1 means absent. */
    colorPrintTopLayers?: Map<string, number>;
    /** Lowest layer any dithered pixel of each color prints up to; -1 means absent. */
    colorPrintBottomLayers?: Map<string, number>;
    /** With an important area, the layers each color's dithered pixels print up to. */
    colorPrintLayerPixels?: Map<string, LayerPixels>;
    /**
     * Unique filament IDs required by final printable color paths per window.
     * Slots here are independent of the original window's filament/LUT indices.
     */
    windowRunFilaments?: string[][];
    /**
     * Nozzle-to-required-filament assignment per window.
     * nozzleAssignments[w][k] indexes windowRunFilaments[w] for nozzle (k+1),
     * or -1 when idle (retaining its previous load).
     */
    nozzleAssignments?: number[][];
    /** Filament IDs used in non-windowed layers before the first window. */
    preWindowFilaments?: string[];
    /** Nozzle assignments for non-windowed layer ranges (pre-window, gaps, post-window). */
    nonWindowedRanges?: MultiHeadRangeAssignment[];
    // Auto-paint computed state (only used when paintMode is 'autopaint')
    autoPaintResult?: AutoPaintResult;
    /** Where the print ends when no color uses the top planned layers (`printedTopHeight`). */
    printedTop?: number;
    autoPaintSwatches?: Swatch[];
    autoPaintFilamentSwatches?: Swatch[];
    printableFeaturePixels?: PrintableFeaturePixelSnapshot;
}

/** Complete built routing data shared by the preview and 3MF export. */
export type MultiHeadRoutingPlan = Required<
    Pick<
        ThreeDControlsStateShape,
        | 'multiHeadCount'
        | 'patchedSliceData'
        | 'perColorLayerColors'
        | 'colorLayerFilaments'
        | 'multiHeadWindows'
        | 'windowRunFilaments'
        | 'nozzleAssignments'
        | 'nonWindowedRanges'
        | 'filaments'
    >
>;

/**
 * Which end of per-region stacks lines up across the image. Relief stacks all
 * start on the plate ('bottom'); Flat Paint stacks all end at the viewing face
 * ('top'), with foundation filling the rest of each column.
 */
export type RegionStackAlignment = 'bottom' | 'top';

/** One contiguous run of a single filament in a region's stack. */
export interface RegionStackRun {
    filamentId: string;
    filamentColor: string;
    /** Printed layers in this run, on the Auto-paint layer grid. */
    layerCount: number;
    /** Profile name, to tell same-colored filaments apart in the slicer. */
    filamentName?: string;
}

/** The filament stack chosen for one Auto-paint target color. */
export interface RegionStack {
    targetHex: string;
    usageWeight: number;
    /** Bottom-up runs; the first run is always the shared opaque foundation. */
    runs: RegionStackRun[];
    layerCount: number;
    predictedHex: string;
    /** CIEDE2000 between the target and the predicted stack color. */
    deltaE: number;
    /** True when this is the target's prefix of the shared Auto-paint sequence. */
    shared: boolean;
}

/** Per-region stacks for every Auto-paint target, with per-layer filament use. */
export interface RegionStackPlan {
    alignment: RegionStackAlignment;
    layerHeight: number;
    firstLayerHeight: number;
    foundationFilamentId: string;
    stacks: RegionStack[];
    /** Layers in the tallest stack. */
    layerCount: number;
    /** Requested cap on distinct filaments in any printed layer. */
    maxFilamentsPerLayer: number;
    /**
     * Most distinct filaments used in one layer. Above the cap only when the
     * shared sequence's own layout already needs more, as Flat Paint faces can.
     */
    peakFilamentsPerLayer: number;
    toolChangeEstimate: number;
    /** Usage-weighted mean CIEDE2000 of the shared sequence's prefixes. */
    sharedDeltaE: number;
    /** Usage-weighted mean CIEDE2000 of the chosen stacks. */
    deltaE: number;
}

/**
 * A value a message code passes to its catalog template: text, a number, or another code or
 * list (rendered in the same language first).
 */
export type MessageParam = string | number | MessageCode | MessageList;

/**
 * A translatable message as lib and worker code hands it to the UI: a namespace-qualified
 * catalog key such as `messages:instructions.swapPlan` and its `{{name}}` values. Render it
 * with `t()` at display time so a language switch never reruns the work that produced it.
 */
export interface MessageCode {
    key: string;
    params?: Record<string, MessageParam>;
}

/** Codes shown as one message, each rendered and joined by `separator` (such as `'; '`). */
export interface MessageList {
    list: MessageCode[];
    separator: string;
}

/** A displayed message: a code or list, or a legacy English string or OS/browser error text. */
export type RuntimeMessage = string | MessageCode | MessageList;

/** One step of a long job as a progress overlay shows it ("Step 2 of 5" and its label). */
export interface ProgressStep {
    stepIndex: number;
    stepCount: number;
    label: MessageCode;
    stepProgress?: number;
}
// ============================================================================
// Frontlit calibration (re-exported by src/lib/calibration.ts)
// ============================================================================

export type CalibrationRgb = [number, number, number];

export type FrontlitChannelSource = 'heuristic' | 'constrained' | 'measured';

export interface FrontlitCalibrationFitDiagnostics {
    modelVersion: 'selectivity-v1';
    quickSelectivityStrength: number;
    selectivityStrength: number;
    selectivityRange: [number, number];
    opacityRmsLayers: number;
    mergeReadCount: number;
    mergeRmsLayers?: number;
}

export interface FrontlitCalibrationRead {
    baseColor: string;
    opacityLayers: number;
    /** Optional adjacent-step merge point, stored as model-form evidence. */
    mergeLayers?: number;
}

export interface FrontlitCalibration {
    /** Layer count at which the wedge first matched the opaque reference. */
    opacityLayers: number;
    /** Layer height the calibration print used (mm). */
    layerHeight: number;
    /** First-layer height the calibration print used (mm). */
    firstLayerHeight: number;
    /** Per-channel frontlit TD derived from the read (mm). */
    td: CalibrationRgb;
    /** Scalar working TD used by auto-paint (mm). */
    tdSingleValue: number;
    /** JND used for the opacity solve. */
    jnd: number;
    /** Base color the wedge was calibrated over (hex). */
    baseColor: string;
    /** 0-1 quality score. */
    confidence: number;
    /** Calibration method. `baseColor` records the actual base used. */
    basis: 'frontlit';
    /** ISO timestamp. */
    calibrationDate: string;
    /** All opacity reads used by a multi-base fit. Absent means Phase-1 single read. */
    reads?: FrontlitCalibrationRead[];
    /** How RGB HD ratios were obtained. `measured` is retained for legacy profiles. */
    channelSource?: FrontlitChannelSource;
    /** Versioned constrained wedge fit. Absent on legacy calibration records. */
    fitModelVersion?: 'selectivity-v1';
    /** Evidence and uncertainty retained for diagnostics and UI explanations. */
    fitDiagnostics?: FrontlitCalibrationFitDiagnostics;
    /** Whether the JND was the default constant or fitted across the session. */
    jndSource?: 'default' | 'session-fit';
    /**
     * Swatch color (hex) the wedge was calibrated for. A calibration only
     * applies while the filament still has this color — editing the swatch
     * deactivates it (see activeFrontlitCalibration) instead of silently
     * blending with measurements from a different material. Absent on records
     * saved before the field existed; those are backfilled on load.
     */
    filamentColor?: string;
    notes?: string;
}

export type FrontlitOpticsSource = 'swatch-heuristic' | 'wedge-quick' | 'wedge-constrained';

// ============================================================================
// Auto-paint results (re-exported by src/lib/autoPaint.ts and src/lib/effectiveOptics.ts)
// ============================================================================

/** One contiguous run, including its conservative continuation beyond measured support. */
export interface EffectiveTransitionOptics {
    color: readonly [number, number, number];
    hdChannels: readonly [number, number, number];
    transmissionExponent: number;
    substrateHdMultiplier: number;
    maxFittedThickness: number;
    fallbackColor: readonly [number, number, number];
    fallbackHdChannels: readonly [number, number, number];
}

/** RGB color representation (0-255 range) */
export interface RGB {
    r: number;
    g: number;
    b: number;
}

/** A transition zone between two filaments */
export interface TransitionZone {
    filamentId: string;
    filamentColor: string;
    filamentTd: number; // Transmission Distance of this filament
    filamentTdChannels?: CalibrationRgb; // Calibrated R, G, B TDs when available
    /** Runtime optical properties jointly fitted from Stack Matrix measurements. */
    effectiveColor?: RGB;
    effectiveTdChannels?: CalibrationRgb;
    transmissionExponent?: number;
    substrateFilamentId?: string;
    substrateHdMultiplier?: number;
    transitionOptics?: EffectiveTransitionOptics;
    /** Opaque foundation floor; not compressible or a selectable thinner surface. */
    minimumThickness?: number;
    /** Explicit evidence tier used to simulate this zone. */
    opticsSource?:
        | FrontlitOpticsSource
        | 'matrix-foundation'
        | 'matrix-supported'
        | 'matrix-continuation';
    startHeight: number; // mm from Z=0
    endHeight: number; // mm from Z=0
    idealThickness: number; // Uncompressed zone thickness
    actualThickness: number; // After compression
}

/** A generated layer segment from the auto-paint algorithm */
export interface AutoPaintLayer {
    filamentId: string;
    filamentColor: string;
    startHeight: number; // mm from Z=0
    endHeight: number; // mm from Z=0
}

/** How well a plan matches the marked important area and the rest of the picture (#451). */
export interface ImportantAreaMatch {
    /** Average CIEDE2000 without the marks; missing when only one plan was made. */
    before?: { marked: number | null; rest: number | null };
    /** Average CIEDE2000 of this plan; null where no color has a prediction. */
    after: { marked: number | null; rest: number | null };
}

/** Result from the auto-paint generator */
export interface AutoPaintResult {
    /** Set when part of the image is marked as important. */
    importantArea?: ImportantAreaMatch;
    layers: AutoPaintLayer[];
    totalHeight: number; // Actual height of the discrete printable stack
    idealHeight: number; // Continuous optical height before compression
    autoHeight: number; // Default discrete printable height when no cap is set
    compressionRatio: number; // 1.0 = no compression, 0.5 = 50% compressed
    filamentOrder: string[]; // Filament IDs in order (dark to light)
    transitionZones: TransitionZone[]; // Detailed zone info
    /** Frozen, serializable single source of truth for preview, proof, and export. */
    finalStack: FinalPrintableStackSnapshot;
    /** Present when hard color-separation constraints were requested. */
    colorSeparation?: ColorSeparationReport;
    // Confidence metrics
    confidence: number; // Overall confidence score (0-1)
    confidenceFactors: {
        calibrationQuality: number; // 0-1: Quality of filament calibrations
        filamentCoverage: number; // 0-1: How well filaments cover image colors
        compressionImpact: number; // 0-1: Impact of height compression
    };
    // Optimizer metadata (for advanced optimizer only)
    optimizerMetadata?: {
        algorithm: string; // concrete tier path, such as 'beam', 'deep-hybrid', or 'exact-base'
        score: number; // Quality score achieved
        iterations: number; // Iterations performed
        converged: boolean; // Whether algorithm converged
        cacheHit: boolean; // Whether result came from cache
        extraRepeatCount: number; // Actual repeated occurrences used by the chosen stack
        repeatTiersEvaluated: number;
        minimizationEvaluations: number;
        optimality: 'exact' | 'best-found';
        singleRemovalMinimal: boolean;
        usedFilamentOccurrenceCount: number;
        usedPrintableLayerCount: number;
        usedHeight: number;
    };
}

export interface ColorSeparationReport {
    requestedColorCount: number;
    /** Distinct printable colors available after collapsing perceptually equivalent entries. */
    printableColorCount: number;
    /** Maximum number of targets that can receive different printable colors within the limit. */
    assignedDistinctColorCount: number;
    /** Distinct, within-limit printable colors actually used by the final target mappings. */
    uniquelyPreservedWithinThresholdCount: number;
    /** Internal hard-constraint deficit retained for optimizer scoring and legacy benchmarks. */
    unacceptableColorCount: number;
    /** Final target mappings, including fallbacks, whose raw color error is within the limit. */
    mappedWithinThresholdCount: number;
    /** Final target mappings, including fallbacks, whose raw color error exceeds the limit. */
    overThresholdColorCount: number;
    /** Target colors for which no printable mapping exists at all. */
    unmappedColorCount: number;
    /** Final target mappings beyond the first use of each distinct printable color. */
    reusedPrintableColorCount: number;
    /** Worst raw color error across every final target mapping, including fallbacks. */
    maximumDeltaE: number;
    /** Worst raw color error among the uniquely preserved mappings only. */
    maximumPreservedDeltaE: number;
    /** Total normalized image weight owned by uniquely preserved source colors. */
    preservedTargetWeight: number;
    /** Weighted mean error among uniquely preserved source colors. */
    preservedWeightedMeanDeltaE: number;
    /** Source colors merged into the surviving printable mappings. */
    mergedColorCount: number;
    maximumAllowedDeltaE: number;
    satisfied: boolean;
}

// ============================================================================
// Image swatches and filament matching (re-exported by src/lib/imageSwatches.ts and
// src/lib/filamentMatch.ts)
// ============================================================================

export interface ImageSwatchEntry {
    hex: string;
    a: number;
    count: number;
    centerWeight?: number;
    edgeWeight?: number;
    isTransparent?: boolean;
}

export interface FilamentFilters {
    /** Only this brand; null or undefined for every brand. */
    brand?: string | null;
    /** Only this material; null or undefined for every material. */
    material?: FilamentMaterial | null;
}

export interface FilamentSuggestion {
    filament: ReferenceFilament;
    /** CIEDE2000 between the image color and the reference swatch. */
    deltaE: number;
}

export interface ResolvedFilamentChoice {
    /** Image color, `#rrggbb` lowercase. */
    from: string;
    filament: ReferenceFilament;
}
