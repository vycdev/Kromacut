import type { RegionStackPlan, RuntimeMessage, SmoothMeshingStrength } from '../types';
import { useTranslation } from 'react-i18next';
import { formatFixed, formatTrimmed } from '../lib/numberFormat';
import { messageCode } from '../lib/messageCode.ts';
import { errorMessage } from '../lib/messageError.ts';
import { translateMessage } from '../lib/runtimeMessages';
import {
    useCallback,
    useEffect,
    useImperativeHandle,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
} from 'react';
import type { KeyboardEvent, PointerEvent, ReactNode, Ref } from 'react';
import { createPortal } from 'react-dom';
import * as THREE from 'three';
import * as SliderPrimitive from '@radix-ui/react-slider';
import { useThreeScene } from '../hooks/useThreeScene';
import { normalizeHexColor as normalizeHexColorValue } from '../lib/colorUtils';
import { filamentNameForColor } from '../lib/filamentNames';
import {
    exportObjectTo3MFBlob,
    KROMACUT_BUILD_EXPORT_MESHES,
    KROMACUT_SOURCE_IMAGE,
} from '../lib/export3mf';
import { exportObjectToStlBlob } from '../lib/exportStl';
import { getWasmEnabled } from '../lib/experimentalFeatures';
import type { RgbaRowSource } from '../lib/png';
import {
    buildModelMeshes,
    modelStlUnavailable,
    opaqueBounds,
    type ModelBuildBounds,
    type ModelBuildResult,
    type ModelBuildSettings,
    type ModelBuildStep,
    type ModelLayerBuildMetrics,
} from '../lib/modelBuild';
import { modelPartMesh } from '../lib/modelPartMesh';
import {
    MeshWorkerUnavailableError,
    type MeshBuildClient,
    type MeshWorkerBuild,
} from '../lib/meshBuildClient';
import {
    KROMACUT_MODEL_EXPORTER,
    releaseModelExporter,
    type ModelExporter,
} from '../lib/modelExport';
import type { ModelMeshPart } from '../types/modelMesh';
import { useMeshBuildWorker } from '../hooks/useMeshBuildWorker';
import { clampProgress } from '../lib/progress';
import {
    applyPreviewRenderMode,
    createPreviewMaterialBaselines,
    disposePreviewModel,
} from '../lib/previewRenderMode';
import { applyPreviewColorMode } from '../lib/previewColorMode';
import {
    applyPreviewLayerRange,
    previewLayerHeights,
    snapPreviewRangeHeight,
} from '../lib/previewLayerRange';
import {
    clearPreviewWireframeOverlay,
    rebuildPreviewWireframeOverlay as buildPreviewWireframeOverlay,
    syncPreviewWireframeOverlayVisibility as syncPreviewWireframeVisibility,
} from '../lib/previewWireframe';
import type {
    Filament,
    MultiHeadRoutingPlan,
    PreviewColorMode,
    PreviewRenderMode,
    PrintableFeaturePixelSnapshot,
} from '../types';
import type { FinalPrintableStackSnapshot } from '../types/appearance';
import {
    Box,
    ChevronLeft,
    ChevronRight,
    createLucideIcon,
    Maximize,
    Maximize2,
    Minimize2,
    Pause,
    Play,
    TriangleAlert,
    X,
} from 'lucide-react';
import { layerPlayTick, loadPlaySpeed, nextPlaySpeed, savePlaySpeed } from '../lib/layerPlayback';
import { useEscapeKey } from '../hooks/canvasTools';
import { FIT_MODEL_KEY, useModelShortcuts, VIEW_KEYS } from '../hooks/useModelShortcuts';
import { cn } from '../lib/utils';
import LayerSwapNumbers from './LayerSwapNumbers';
import ModelSizeLabels, { type ModelSizeLabelsHandle } from './ModelSizeLabels';
import ModelSpotTip from './ModelSpotTip';
import type { FillerModel } from '../lib/fillerFilament';
import type { FillerSummary } from '../types';
import type { PictureOptions } from '../lib/pictureOptions';
import { trimPicture } from '../lib/trimPicture';
import { modelFilamentVolumes, type FilamentVolume } from '../lib/filamentUse';
import ProgressOverlay from './ProgressOverlay';
import { placeOnBed, type PrinterBed } from '../lib/printerBed';
import { printableFirstLayerHeight, printLayerStartingAt } from '../lib/colorSliceHeight';
import { nextAnimationFrame } from '@/lib/yield';
import { Button } from '@/components/ui/button';
import { segmentClass } from '@/components/ui/segmented';

/** What the parent's toolbar can ask of the 3D view. */
export interface ThreeDViewHandle {
    /** The model as it is on screen, without the controls; null when nothing can be drawn. */
    capturePicture: (options: PictureOptions) => HTMLCanvasElement | null;
    /** Shows the print up to a layer, that one included. */
    showToLayer: (layer: number) => void;
}

interface ThreeDViewProps {
    handleRef?: Ref<ThreeDViewHandle>;
    imageSrc?: string | null;
    imageCanvas: HTMLCanvasElement | null;
    layerHeight: number; // mm (granularity)
    slicerFirstLayerHeight?: number; // mm
    colorSliceHeights: number[]; // per color height increments (mm)
    colorOrder: number[]; // ordering (indices into swatches)
    swatches: { hex: string; a: number }[]; // filtered (non-transparent) swatches in original order
    filamentSwatches?: { hex: string; a: number }[]; // physical filament colors for preview/export overlays
    /** The built model's Auto-paint filaments, whose names the layer bar shows. */
    filaments?: Filament[];
    pixelSize?: number; // mm per pixel horizontally (X & Z). Default 0.01 => 100px = 1mm
    heightScale?: number; // vertical exaggeration (1 = real scale)
    rebuildSignal?: number;
    // Auto-paint mode props
    autoPaintEnabled?: boolean;
    autoPaintTotalHeight?: number; // Total model height when auto-paint is enabled
    autoPaintFilamentOrder?: string[]; // Filament IDs in order (for cache invalidation)
    autoPaintFinalStack?: FinalPrintableStackSnapshot;
    enhancedColorMatch?: boolean; // Use color-distance mapping instead of luminance
    preserveSeparation?: boolean; // Assign each image color to a distinct printable color
    separationMaxDeltaE?: number; // Raw ΔE limit for unique separated-color mappings
    heightDithering?: boolean; // Stucki error diffusion on height map
    ditherLineWidth?: number; // Effective extrusion width; also sets minimum dither-dot size
    printableFeaturePixels?: PrintableFeaturePixelSnapshot; // exact filtered pixels used for Auto-paint
    smoothMeshingStrength?: SmoothMeshingStrength; // Smooth connected boundaries using welded grid topology
    multiHeadPlan?: MultiHeadRoutingPlan;
    isOrtho?: boolean;
    flatPaint?: boolean; // Build a uniform Flat Paint slab (auto-paint only)
    flatPaintFaceUp?: boolean; // Expose the artwork on top without a transparent carrier
    /** Per-region filament stacks; every region prints its own stack instead of a shared prefix. */
    regionStackPlan?: RegionStackPlan;
    previewRenderMode?: PreviewRenderMode;
    /** Shows the print this many times as tall, in the preview only. */
    reliefScale?: number;
    onReliefScaleReset?: () => void;
    /** Auto-paint 3D preview color source: simulated blend vs. physical filament colors. */
    previewColorMode?: PreviewColorMode;
    /** Signals that mesh generation has taken over from the parent's preparation overlay. */
    onBuildStarted?: () => void;
    /** Reports a build stopped by the user, and whether the model before it is back on screen. */
    onBuildCanceled?: (modelKept: boolean) => void;
    /** The print bed of the chosen print profile. */
    printerBed?: PrinterBed | null;
    /** Where the build's progress shows while something covers this view. */
    buildOverlayHost?: HTMLElement | null;
    /** The build ended in an error, which the preview shows. */
    onBuildFailed?: () => void;
    /** Reports whether mesh generation is running, so the parent can block export meanwhile. */
    onBuildingChange?: (building: boolean) => void;
    /** Reports how far the build is, in whole percent, for the browser tab's title. */
    onBuildPercent?: (percent: number) => void;
    /** Pauses continuous preview rendering while the retained 3D workspace is hidden. */
    active?: boolean;
    /** Small status shown beside the model size in the top-left corner; must not cover the model. */
    topLeftAccessory?: ReactNode;
    /** Shown in the top-right corner while there is a model. */
    topRightAccessory?: ReactNode;
    /**
     * Reports whether a finished model is on screen, so the parent can offer its download, and
     * its height as the size label shows it.
     */
    onModelReadyChange?: (ready: boolean, heightMm: number) => void;
    /** Filler filament for hidden Auto-paint material (#275). */
    filler?: FillerModel;
    /** Reports what the built filler does, or null when the build has none. */
    onFillerSummary?: (summary: FillerSummary | null) => void;
    /** Reports how much of each filament the built model takes. */
    onFilamentVolumes?: (volumes: FilamentVolume[]) => void;
    /** The preview toolbar floats over the top corner, so labels on a narrow pane move below it. */
    floatingToolbar?: boolean;
    /** The settings are hidden, and the model has the whole workspace. */
    fullScreen?: boolean;
    onFullScreenChange?: (fullScreen: boolean) => void;
}

interface LayerPreviewSegment {
    color: string;
    startHeight: number;
    endHeight: number;
    transitionLayer: number;
    isBase: boolean;
}

const VIEW_BTN = 'h-8 w-8 border-border bg-card shadow-sm hover:border-border hover:bg-muted';
const STEP_BTN =
    'h-8 w-7 bg-transparent text-muted-foreground hover:bg-muted hover:text-foreground';
/** One solid layer, with the ones above and below it faint. */
const SingleLayerIcon = createLucideIcon('single-layer', [
    ['path', { d: 'M12 7.5 21 12l-9 4.5L3 12z', fill: 'currentColor', key: 'layer' }],
    ['path', { d: 'm4 7.5 8-4 8 4', opacity: '0.45', key: 'above' }],
    ['path', { d: 'm4 16.5 8 4 8-4', opacity: '0.45', key: 'below' }],
]);
const LAYER_PREVIEW_THUMB_SIZE_PX = 16;

function heightToPercent(height: number, maxHeight: number) {
    if (maxHeight <= 0) return 0;
    return Math.max(0, Math.min(100, (height / maxHeight) * 100));
}

function signedPx(value: number) {
    const rounded = Math.abs(Number(value.toFixed(4)));
    return value < 0 ? ` - ${rounded}px` : ` + ${rounded}px`;
}

function sliderCenterPercentCss(percent: number) {
    const clamped = Math.max(0, Math.min(100, percent));
    const thumbOffset = (0.5 - clamped / 100) * LAYER_PREVIEW_THUMB_SIZE_PX;
    return `calc(${Number(clamped.toFixed(4))}%${signedPx(thumbOffset)})`;
}

function sliderRightInsetPercentCss(percent: number) {
    const clamped = Math.max(0, Math.min(100, percent));
    const thumbOffset = (clamped / 100 - 0.5) * LAYER_PREVIEW_THUMB_SIZE_PX;
    return `calc(${Number((100 - clamped).toFixed(4))}%${signedPx(thumbOffset)})`;
}

function sliderSpanPercentCss(startPercent: number, endPercent: number) {
    const span = Math.max(0, endPercent - startPercent);
    return `calc(${Number(span.toFixed(4))}% - ${Number(
        ((span / 100) * LAYER_PREVIEW_THUMB_SIZE_PX).toFixed(4)
    )}px)`;
}

function normalizeHexColor(hex: string | undefined) {
    return normalizeHexColorValue(hex, '#3b82f6');
}

function getBuildOverlayStep(
    progress: number,
    layerCount: number,
    autoPaintEnabled: boolean
): ModelBuildStep {
    const stepCount = Math.max(1, Math.floor(layerCount) + 1);
    const clampedProgress = clampProgress(progress);
    const rawStepProgress = clampedProgress * stepCount;
    const stepIndex =
        progress >= 1
            ? stepCount
            : Math.max(1, Math.min(stepCount, Math.floor(rawStepProgress) + 1));
    const stepProgress = progress >= 1 ? 1 : clampProgress(rawStepProgress - (stepIndex - 1));

    if (stepCount === 1) {
        return {
            stepLabel: messageCode('printing:runtime.preparingMeshInputs'),
            stepIndex,
            stepCount,
            stepProgress,
        };
    }

    if (stepIndex === 1) {
        return {
            stepLabel: autoPaintEnabled
                ? messageCode('printing:runtime.mappingImageColors')
                : messageCode('printing:runtime.readingImageLayers'),
            stepIndex,
            stepCount,
            stepProgress,
        };
    }

    return {
        stepLabel: messageCode('printing:runtime.buildingLayer', {
            layer: stepIndex - 1,
            total: stepCount - 1,
        }),
        stepIndex,
        stepCount,
        stepProgress,
    };
}

interface E2EBuildMetrics {
    status: 'building' | 'complete' | 'failed';
    error?: string;
    startedAt?: number;
    completedAt?: number;
    elapsedMs?: number;
    imageWidth?: number;
    imageHeight?: number;
    cropWidth?: number;
    cropHeight?: number;
    meshCount?: number;
    visibleMeshCount?: number;
    vertexCount?: number;
    triangleCount?: number;
    layerMetrics?: E2ELayerBuildMetrics[];
    dimensions?: {
        width: number;
        height: number;
        depth: number;
    };
    settings?: {
        pixelSize: number;
        layerHeight: number;
        slicerFirstLayerHeight: number;
        smoothMeshingStrength: SmoothMeshingStrength;
        autoPaintEnabled: boolean;
        enhancedColorMatch: boolean;
        heightDithering: boolean;
        flatPaint?: boolean;
        flatPaintFaceUp?: boolean;
        regionStacks?: boolean;
    };
}

type BuildOverlayStep = ModelBuildStep;

type E2ELayerBuildMetrics = ModelLayerBuildMetrics;

declare global {
    interface Window {
        __KROMACUT_E2E?: {
            lastBuild?: E2EBuildMetrics;
            buildHistory?: E2EBuildMetrics[];
        };
    }
}

function updateE2EBuild(metrics: E2EBuildMetrics) {
    if (typeof window === 'undefined' || !window.__KROMACUT_E2E) return;
    const next =
        metrics.status === 'building'
            ? metrics
            : { ...(window.__KROMACUT_E2E.lastBuild ?? {}), ...metrics };
    window.__KROMACUT_E2E.lastBuild = next;
    if (metrics.status === 'complete') {
        window.__KROMACUT_E2E.buildHistory = [...(window.__KROMACUT_E2E.buildHistory ?? []), next];
    }
}

/**
 * The build's image for the 3MF export, which stores it as a lossless PNG and
 * makes its thumbnails from it. This is the processed 2D canvas the user sees
 * (after edits and quantization), not the `printableFeaturePixels` Auto-paint
 * may build the geometry from. Canvases keep premultiplied alpha, so fully
 * transparent pixels read back as transparent black and partly transparent
 * ones may have rounded colors. The canvas is an immutable snapshot, so every
 * read returns the pixels the model was built from. Rows are read a band at a
 * time, so the export never copies the whole canvas at once.
 */
function canvasSourceImage(canvas: HTMLCanvasElement): RgbaRowSource {
    const { width, height } = canvas;
    return {
        width,
        height,
        readRows(y, rows) {
            const context = canvas.getContext('2d', { willReadFrequently: true });
            if (!context) throw new Error('Unable to read the model image');
            return context.getImageData(0, y, width, rows).data;
        },
    };
}

/**
 * Exports a model the mesh worker built, in the worker. If the worker is gone, a model with
 * preview parts only is written on the page from its meshes instead.
 */
function workerModelExporter(
    client: MeshBuildClient,
    build: MeshWorkerBuild,
    parts: ModelMeshPart[],
    modelGroup: THREE.Object3D,
    canvas: HTMLCanvasElement
): ModelExporter {
    const onPage = async (inWorker: () => Promise<Blob>, local: () => Promise<Blob>) => {
        try {
            return await inWorker();
        } catch (error) {
            if (!(error instanceof MeshWorkerUnavailableError) || build.exportsSolids) throw error;
            console.warn('[ThreeDView] mesh worker export failed; exporting on the page', error);
            return local();
        }
    };
    return {
        stl: (onProgress) =>
            onPage(
                () => client.export({ buildId: build.buildId, format: 'stl', parts, onProgress }),
                () => exportObjectToStlBlob(modelGroup, onProgress)
            ),
        threeMf: (options = {}) =>
            onPage(
                () =>
                    client.export({
                        buildId: build.buildId,
                        format: '3mf',
                        // Slab layouts write the merged solids the worker keeps.
                        parts: build.exportsSolids ? [] : parts,
                        options,
                        onProgress: options.onProgress,
                        onZipProgress: options.onZipProgress,
                        wasm: getWasmEnabled(),
                        sourceImage:
                            options.sourceImage === null ? null : canvasSourceImage(canvas),
                    }),
                () => exportObjectTo3MFBlob(modelGroup, options)
            ),
        release: () => client.release(build.buildId),
    };
}

/** Models up to this size stay in memory while the next one builds, in case it is canceled. */
const SET_ASIDE_MAX_BYTES = 256 * 1024 * 1024;

function modelByteLength(root: THREE.Object3D) {
    let bytes = 0;
    root.traverse((child) => {
        if (!(child instanceof THREE.Mesh)) return;
        bytes += child.geometry.getAttribute('position')?.array.byteLength ?? 0;
        bytes += child.geometry.getIndex()?.array.byteLength ?? 0;
    });
    return bytes;
}

/** Moves a model's meshes and export data to another group. */
function moveModel(from: THREE.Object3D, to: THREE.Object3D) {
    for (const child of [...from.children]) to.add(child);
    to.userData = from.userData;
    from.userData = {};
}

function clearLastMeshRef(modelGroup: THREE.Object3D) {
    // Export geometry and the source image belong to the cleared build.
    releaseModelExporter(modelGroup);
    delete modelGroup.userData[KROMACUT_BUILD_EXPORT_MESHES];
    delete modelGroup.userData[KROMACUT_SOURCE_IMAGE];
    if (typeof window === 'undefined') return;
    const target = window as unknown as { __KROMACUT_LAST_MESH?: THREE.Object3D };
    if (target.__KROMACUT_LAST_MESH === modelGroup) target.__KROMACUT_LAST_MESH = undefined;
}

function collectMeshStats(root: THREE.Object3D) {
    let meshCount = 0;
    let visibleMeshCount = 0;
    let vertexCount = 0;
    let triangleCount = 0;

    root.traverse((child) => {
        if (!(child instanceof THREE.Mesh)) return;

        meshCount++;
        if (child.visible) visibleMeshCount++;

        const geometry = child.geometry;
        const position = geometry.getAttribute('position');
        const index = geometry.getIndex();
        vertexCount += position?.count ?? 0;
        triangleCount += index ? index.count / 3 : (position?.count ?? 0) / 3;
    });

    return { meshCount, visibleMeshCount, vertexCount, triangleCount };
}

export default function ThreeDView({
    imageSrc,
    imageCanvas,
    layerHeight,
    slicerFirstLayerHeight: requestedFirstLayerHeight = 0,
    colorSliceHeights,
    colorOrder,
    swatches,
    filamentSwatches,
    filaments,
    pixelSize = 0.01,
    heightScale = 1,
    rebuildSignal = 0,
    autoPaintEnabled = false,
    autoPaintTotalHeight,
    autoPaintFilamentOrder,
    autoPaintFinalStack,
    multiHeadPlan,
    enhancedColorMatch = false,
    preserveSeparation = false,
    separationMaxDeltaE,
    heightDithering = false,
    ditherLineWidth = 0.42,
    printableFeaturePixels,
    smoothMeshingStrength = 'none',
    isOrtho = false,
    flatPaint = false,
    flatPaintFaceUp = false,
    regionStackPlan,
    previewRenderMode = 'shaded',
    reliefScale = 1,
    onReliefScaleReset,
    previewColorMode = 'simulated',
    onBuildStarted,
    onBuildCanceled,
    printerBed = null,
    buildOverlayHost,
    onBuildFailed,
    onBuildingChange,
    onBuildPercent,
    active = true,
    topLeftAccessory,
    topRightAccessory,
    onModelReadyChange,
    filler,
    onFillerSummary,
    onFilamentVolumes,
    handleRef,
    floatingToolbar = false,
    fullScreen = false,
    onFullScreenChange,
}: ThreeDViewProps) {
    // Build on the printable first layer, so geometry, the layer slider and the
    // transition list share the grid that the exported 3MF gives the slicer (#195).
    const slicerFirstLayerHeight = printableFirstLayerHeight(
        layerHeight,
        requestedFirstLayerHeight
    );
    const { t, i18n } = useTranslation('printing');
    const onFillerSummaryRef = useRef(onFillerSummary);
    useEffect(() => {
        onFillerSummaryRef.current = onFillerSummary;
    }, [onFillerSummary]);
    const fillerSummaryRef = useRef<FillerSummary | null>(null);
    const filamentVolumesRef = useRef<FilamentVolume[]>([]);
    const onFilamentVolumesRef = useRef(onFilamentVolumes);
    useEffect(() => {
        onFilamentVolumesRef.current = onFilamentVolumes;
    }, [onFilamentVolumes]);
    const mountRef = useRef<HTMLDivElement | null>(null);
    const meshWorker = useMeshBuildWorker();
    const [isBuilding, setIsBuilding] = useState(false);
    const [buildError, setBuildError] = useState<RuntimeMessage | null>(null);
    // Flat Paint and per-region stacks build multi-layer slabs with several
    // filaments per layer, so Layer Preview steps by physical layer.
    const slabLayout = flatPaint || !!regionStackPlan;
    const [activeBuildSmoothMeshingStrength, setActiveBuildSmoothMeshingStrength] =
        useState(smoothMeshingStrength);
    const [buildProgress, setBuildProgress] = useState(0);
    const [buildOverlayStep, setBuildOverlayStep] = useState<BuildOverlayStep | null>(null);
    const [modelDimensions, setModelDimensions] = useState<{
        width: number;
        height: number;
        depth: number;
    } | null>(null);
    const [previewMinHeight, setPreviewMinHeight] = useState(0);
    const [previewHeight, setPreviewHeight] = useState<number | null>(null);
    const [maxModelHeight, setMaxModelHeight] = useState(0);
    const [hoveredSegment, setHoveredSegment] = useState<{
        segment: LayerPreviewSegment;
        xPercent: number;
    } | null>(null);
    const previewTrackRef = useRef<HTMLDivElement | null>(null);
    const buildTokenRef = useRef(0);
    const debounceTimerRef = useRef<number | null>(null);
    const previewRenderModeRef = useRef(previewRenderMode);
    const previewColorModeRef = useRef(previewColorMode);
    const previewMaterialBaselinesRef = useRef(createPreviewMaterialBaselines());
    const wireframeOverlayRef = useRef<THREE.Group | null>(null);
    const wireframeBuildGenerationRef = useRef(0);
    previewRenderModeRef.current = previewRenderMode;
    previewColorModeRef.current = previewColorMode;

    const clearWireframeOverlay = useCallback(() => {
        wireframeBuildGenerationRef.current += 1;
        const overlay = wireframeOverlayRef.current;
        if (overlay) clearPreviewWireframeOverlay(overlay);
    }, []);

    const clearModel = useCallback(
        (group: THREE.Group) => {
            clearWireframeOverlay();
            disposePreviewModel(group, previewMaterialBaselinesRef.current);
            clearLastMeshRef(group);
        },
        [clearWireframeOverlay]
    );

    /** The finished model while its replacement builds, with what the view showed of it. */
    const setAsideRef = useRef<{ model: THREE.Group; showAgain: () => void } | null>(null);
    const discardSetAside = useCallback(() => {
        const model = setAsideRef.current?.model;
        setAsideRef.current = null;
        if (!model) return;
        disposePreviewModel(model, previewMaterialBaselinesRef.current);
        clearLastMeshRef(model);
    }, []);

    // A project switch can unmount the entire scene without another build effect.
    const discardModel = useCallback(
        (group: THREE.Group) => {
            buildTokenRef.current++;
            meshWorker?.cancel();
            if (debounceTimerRef.current !== null) {
                window.clearTimeout(debounceTimerRef.current);
                debounceTimerRef.current = null;
            }
            clearModel(group);
            discardSetAside();
        },
        [clearModel, discardSetAside, meshWorker]
    );

    const {
        sceneRef,
        cameraRef,
        controlsRef,
        modelGroupRef,
        requestRender,
        switchCamera,
        frameModel,
        fitView,
        cameraView,
        showView,
        setReliefScale,
        capturePicture,
        pickSpot,
        cameraBoundsRef,
        onViewChangeRef,
        sceneReady,
        previewFailure,
    } = useThreeScene(mountRef, setIsBuilding, discardModel, active, printerBed);

    const sizeLabelsRef = useRef<ModelSizeLabelsHandle>(null);
    const fullScreenButtonRef = useRef<HTMLButtonElement>(null);
    const leaveFullScreen = useCallback(() => {
        onFullScreenChange?.(false);
        fullScreenButtonRef.current?.focus();
    }, [onFullScreenChange]);
    useEscapeKey(fullScreen && active, leaveFullScreen);

    const ensureWireframeOverlay = useCallback(() => {
        const existing = wireframeOverlayRef.current;
        if (existing) return existing;

        const scene = sceneRef.current;
        if (!scene) return null;

        const overlay = new THREE.Group();
        overlay.name = 'KromacutPreviewWireframe';
        scene.add(overlay);
        wireframeOverlayRef.current = overlay;
        return overlay;
    }, [sceneRef]);

    const syncWireframeOverlayVisibility = useCallback(() => {
        const overlay = wireframeOverlayRef.current;
        if (!overlay) return;

        syncPreviewWireframeVisibility(overlay);
    }, []);

    const rebuildWireframeOverlay = useCallback(async () => {
        const modelGroup = modelGroupRef.current;
        const overlay = ensureWireframeOverlay();
        if (!modelGroup || !overlay) return 'cancelled';

        const generation = wireframeBuildGenerationRef.current + 1;
        wireframeBuildGenerationRef.current = generation;

        return buildPreviewWireframeOverlay(modelGroup, overlay, {
            isCurrent: () =>
                wireframeBuildGenerationRef.current === generation &&
                previewRenderModeRef.current === 'wireframe',
            onYield: nextAnimationFrame,
            onLayerBuilt: () => {
                syncPreviewWireframeVisibility(overlay);
                requestRender();
            },
        });
    }, [ensureWireframeOverlay, modelGroupRef, requestRender]);

    useEffect(() => {
        return () => {
            wireframeBuildGenerationRef.current += 1;
            const overlay = wireframeOverlayRef.current;
            if (!overlay) return;

            clearPreviewWireframeOverlay(overlay);
            overlay.parent?.remove(overlay);
            wireframeOverlayRef.current = null;
        };
    }, []);

    useEffect(() => {
        const modelGroup = modelGroupRef.current;
        if (!modelGroup) return;

        if (previewRenderMode !== 'wireframe') {
            clearWireframeOverlay();
            applyPreviewRenderMode(
                modelGroup,
                previewRenderMode,
                previewMaterialBaselinesRef.current
            );
            requestRender();
            return;
        }

        applyPreviewRenderMode(modelGroup, 'wireframe', previewMaterialBaselinesRef.current);
        requestRender();

        let active = true;
        void rebuildWireframeOverlay().then(() => {
            if (active) requestRender();
        });

        return () => {
            active = false;
            clearWireframeOverlay();
        };
    }, [
        clearWireframeOverlay,
        modelGroupRef,
        previewRenderMode,
        rebuildWireframeOverlay,
        requestRender,
    ]);

    // Swaps built mesh colors between simulated and physical filament colors
    // without a rebuild. The wireframe overlay bakes colors from the model's
    // materials at build time, so it needs a refresh to pick up the new colors
    // whenever it is currently showing.
    useEffect(() => {
        const modelGroup = modelGroupRef.current;
        if (!modelGroup) return;

        applyPreviewColorMode(modelGroup, previewColorMode);
        requestRender();

        if (previewRenderModeRef.current === 'wireframe') {
            void rebuildWireframeOverlay().then(() => requestRender());
        }
    }, [modelGroupRef, previewColorMode, rebuildWireframeOverlay, requestRender]);

    useEffect(() => {
        if (!sceneReady) return;
        switchCamera(isOrtho);
    }, [isOrtho, sceneReady, switchCamera]);

    // Before paint, so the size lines move with the model.
    useLayoutEffect(() => setReliefScale(reliefScale), [reliefScale, setReliefScale]);

    const progressRef = useRef(0);
    const progressLastUpdateRef = useRef(0);
    const buildOverlayLastUpdateRef = useRef(0);
    const pushProgress = (value: number) => {
        const nextValue = clampProgress(value);
        progressRef.current = nextValue;
        const now = performance.now();
        if (nextValue <= 0 || nextValue >= 1 || now - progressLastUpdateRef.current > 60) {
            progressLastUpdateRef.current = now;
            setBuildProgress(nextValue);
        }
    };
    const pushBuildOverlayStep = (value: BuildOverlayStep) => {
        const now = performance.now();
        const stepProgress = clampProgress(value.stepProgress ?? 0);

        if (
            stepProgress <= 0 ||
            stepProgress >= 1 ||
            now - buildOverlayLastUpdateRef.current > 60
        ) {
            buildOverlayLastUpdateRef.current = now;
            setBuildOverlayStep({
                ...value,
                stepProgress,
            });
        }
    };

    useEffect(() => {
        if (controlsRef.current) {
            controlsRef.current.enabled = !isBuilding;
        }
    }, [controlsRef, isBuilding]);

    // Before paint, so the parent's export controls never show as ready under the overlay.
    useLayoutEffect(() => {
        onBuildingChange?.(isBuilding);
    }, [onBuildingChange, isBuilding]);
    const buildPercent = isBuilding ? Math.round(buildProgress * 100) : null;
    useEffect(() => {
        if (buildPercent !== null) onBuildPercent?.(buildPercent);
    }, [onBuildPercent, buildPercent]);
    /** Empties the scene for a build, keeping the finished model in it for {@link cancelBuild}. */
    const setModelAsideRef = useRef<(modelGroup: THREE.Group) => void>(() => {});
    setModelAsideRef.current = (modelGroup) => {
        // A model that is set aside already means the scene holds parts of an unfinished build.
        const keep =
            !setAsideRef.current &&
            modelDimensions !== null &&
            modelGroup.children.length > 0 &&
            modelByteLength(modelGroup) <= SET_ASIDE_MAX_BYTES;
        if (keep) {
            const model = new THREE.Group();
            moveModel(modelGroup, model);
            const fillerSummary = fillerSummaryRef.current;
            const filamentVolumes = filamentVolumesRef.current;
            setAsideRef.current = {
                model,
                showAgain: () => {
                    setModelDimensions(modelDimensions);
                    setMaxModelHeight(maxModelHeight);
                    setPreviewMinHeight(previewMinHeight);
                    setPreviewHeight(previewHeight);
                    setSingleLayer(singleLayer);
                    onFillerSummaryRef.current?.(fillerSummary);
                    onFilamentVolumesRef.current?.(filamentVolumes);
                },
            };
        }
        clearModel(modelGroup);
    };
    const focusBeforeBuildRef = useRef<Element | null>(null);
    const cancelBuild = () => {
        const modelGroup = modelGroupRef.current;
        if (!modelGroup) return;
        const kept = setAsideRef.current;
        setAsideRef.current = null;
        discardModel(modelGroup);
        if (kept) {
            moveModel(kept.model, modelGroup);
            (window as unknown as { __KROMACUT_LAST_MESH?: THREE.Object3D }).__KROMACUT_LAST_MESH =
                modelGroup;
            kept.showAgain();
            if (previewRenderMode === 'wireframe') {
                void rebuildWireframeOverlay().then(() => requestRender());
            }
        }
        onBuildCanceled?.(kept !== null);
        setIsBuilding(false);
        requestRender();
        // The Cancel button is about to go; the button that started the build takes over.
        if (focusBeforeBuildRef.current instanceof HTMLElement) focusBeforeBuildRef.current.focus();
    };
    const modelReady = !!modelDimensions && maxModelHeight > 0 && !isBuilding && !buildError;
    useLayoutEffect(() => {
        onModelReadyChange?.(modelReady, modelDimensions?.depth ?? 0);
    }, [onModelReadyChange, modelReady, modelDimensions?.depth]);

    // Update mesh visibility based on preview height slider
    useEffect(() => {
        const modelGroup = modelGroupRef.current;
        if (!modelGroup || previewHeight === null) return;

        applyPreviewLayerRange(modelGroup, previewMinHeight, previewHeight);

        syncWireframeOverlayVisibility();
        requestRender();
    }, [
        previewHeight,
        previewMinHeight,
        modelGroupRef,
        requestRender,
        syncWireframeOverlayVisibility,
    ]);

    const flatPreviewHeights = useMemo(
        () => previewLayerHeights(maxModelHeight, layerHeight, slicerFirstLayerHeight),
        [maxModelHeight, layerHeight, slicerFirstLayerHeight]
    );
    const flatPreviewIndex = (height: number) => {
        const index = flatPreviewHeights.findIndex((boundary) => boundary >= height - 1e-6);
        return index < 0 ? flatPreviewHeights.length - 1 : index;
    };

    const layerCount = flatPreviewHeights.length - 1;
    const topLayer = flatPreviewIndex(previewHeight ?? maxModelHeight);
    const bottomLayer = flatPreviewIndex(previewMinHeight) + 1;

    // Shows only the layer the upper cutoff is on: the lower cutoff follows right below it.
    const [singleLayer, setSingleLayer] = useState(false);
    if (singleLayer && !modelReady) setSingleLayer(false);
    const lowestTopLayer = singleLayer ? 1 : bottomLayer;
    const showTopLayer = (layer: number) => {
        const top = Math.max(lowestTopLayer, Math.min(layerCount, layer));
        if (singleLayer) setPreviewMinHeight(flatPreviewHeights[top - 1]);
        setPreviewHeight(flatPreviewHeights[top]);
    };
    const toggleSingleLayer = () => {
        const top = Math.max(1, topLayer);
        setPreviewMinHeight(singleLayer ? 0 : flatPreviewHeights[top - 1]);
        setPreviewHeight(flatPreviewHeights[top]);
        setSingleLayer(!singleLayer);
    };

    // Play raises the top cutoff one printed layer at a time, as the printer would.
    const [playingLayers, setPlayingLayers] = useState(false);
    const [playSpeed, setPlaySpeed] = useState(loadPlaySpeed);
    const canPlayLayers = active && modelReady && layerCount > 0;
    if (playingLayers && !canPlayLayers) setPlayingLayers(false);
    useEffect(() => {
        if (!playingLayers) return;
        const { ms, layers } = layerPlayTick(layerCount, playSpeed);
        const timer = window.setTimeout(() => {
            if (topLayer >= layerCount) setPlayingLayers(false);
            else {
                const next = Math.min(layerCount, topLayer + layers);
                if (singleLayer) setPreviewMinHeight(flatPreviewHeights[next - 1]);
                setPreviewHeight(flatPreviewHeights[next]);
            }
        }, ms);
        return () => window.clearTimeout(timer);
    }, [playingLayers, playSpeed, singleLayer, topLayer, layerCount, flatPreviewHeights]);
    const toggleLayerPlayback = () => {
        // At the top, start over from the lowest layer shown.
        if (!playingLayers && topLayer >= layerCount) showTopLayer(lowestTopLayer);
        setPlayingLayers(!playingLayers);
    };
    const stepTopLayer = (step: -1 | 1) => {
        setPlayingLayers(false);
        showTopLayer(topLayer + step);
    };

    useModelShortcuts({
        paneRef: mountRef,
        enabled: canPlayLayers,
        onPlay: toggleLayerPlayback,
        onStep: stepTopLayer,
        onFit: fitView,
        onView: showView,
    });
    const showToLayer = (layer: number | 'all') => {
        setPlayingLayers(false);
        setSingleLayer(false);
        setPreviewMinHeight(0);
        setPreviewHeight(layer === 'all' ? maxModelHeight : flatPreviewHeights[layer]);
    };

    const snapPreviewHeight = (value: number): number =>
        snapPreviewRangeHeight(value, maxModelHeight, layerHeight, slicerFirstLayerHeight);

    useImperativeHandle(handleRef, () => ({
        capturePicture: (options) => {
            const picture = capturePicture(options);
            if (picture && options.sizes) sizeLabelsRef.current?.draw(picture);
            return picture && options.transparent ? trimPicture(picture) : picture;
        },
        // The image may not reach the plan's highest layers.
        showToLayer: (layer) => showToLayer(layer < layerCount ? layer : 'all'),
    }));

    const layerPreviewSegments = useMemo<LayerPreviewSegment[]>(() => {
        if (maxModelHeight <= 0 || colorOrder.length === 0) return [];
        // Spatial material plans contain several filaments side by side, so a
        // single global color sequence cannot describe them — show a plain track.
        if (slabLayout || multiHeadPlan) return [];

        const segments: LayerPreviewSegment[] = [];
        let running = 0;

        colorOrder.forEach((swatchIndex, layerPosition) => {
            const thickness =
                layerPosition === 0
                    ? Math.max(colorSliceHeights[swatchIndex] || 0, slicerFirstLayerHeight)
                    : colorSliceHeights[swatchIndex] || 0;
            if (thickness <= 0.0001) return;

            const startHeight = running;
            running += thickness;
            const endHeight = running;
            const clampedStart = Math.max(0, Math.min(maxModelHeight, startHeight));
            const clampedEnd = Math.max(0, Math.min(maxModelHeight, endHeight));
            if (clampedEnd <= clampedStart + 0.0001) return;

            const filamentSwatch = filamentSwatches?.[swatchIndex] ?? swatches[swatchIndex];
            const color = normalizeHexColor(filamentSwatch?.hex);
            const previous = segments[segments.length - 1];

            if (previous && previous.color === color) {
                previous.endHeight = clampedEnd;
                return;
            }

            segments.push({
                color,
                startHeight: clampedStart,
                endHeight: clampedEnd,
                transitionLayer: printLayerStartingAt(
                    clampedStart,
                    layerHeight,
                    slicerFirstLayerHeight
                ),
                isBase: segments.length === 0 && clampedStart <= 0,
            });
        });

        return segments;
    }, [
        maxModelHeight,
        colorOrder,
        colorSliceHeights,
        slicerFirstLayerHeight,
        filamentSwatches,
        swatches,
        layerHeight,
        slabLayout,
        multiHeadPlan,
    ]);

    const updateHoveredSegment = (
        segment: LayerPreviewSegment,
        event: PointerEvent<HTMLDivElement>
    ) => {
        const rect = previewTrackRef.current?.getBoundingClientRect();
        if (!rect || rect.width <= 0) {
            setHoveredSegment({ segment, xPercent: 50 });
            return;
        }
        const xPercent = Math.max(
            2,
            Math.min(98, ((event.clientX - rect.left) / rect.width) * 100)
        );
        setHoveredSegment({ segment, xPercent });
    };

    // The filament printing the top layer shown. Layouts with several filaments per layer have none.
    const topSegment = layerPreviewSegments.find(
        (segment) => (previewHeight ?? maxModelHeight) <= segment.endHeight + 1e-6
    );

    const handlePreviewRangeChange = (value: number[]) => {
        setPlayingLayers(false);
        const low = slabLayout
            ? (flatPreviewHeights[value[0]] ?? 0)
            : snapPreviewHeight(value[0] ?? 0);
        const high = slabLayout
            ? (flatPreviewHeights[value[1]] ?? maxModelHeight)
            : snapPreviewHeight(value[1] ?? maxModelHeight);
        if (singleLayer) {
            // Either handle moves the layer.
            const upper = flatPreviewIndex(high);
            showTopLayer(upper === topLayer ? flatPreviewIndex(low) + 1 : upper);
            return;
        }
        setPreviewMinHeight(Math.min(low, high));
        setPreviewHeight(Math.max(low, high));
    };

    const handleReliefPreviewKeyDown = (event: KeyboardEvent<HTMLSpanElement>, upper: boolean) => {
        // Pointer positions remain proportional to height. Keyboard movement must
        // use printable boundaries: a 0.01 mm increment otherwise snaps back to
        // the same layer. Slab layouts already use integer boundary indices.
        if (slabLayout) return;
        const decreasing = ['ArrowLeft', 'ArrowDown', 'PageDown'].includes(event.key);
        const increasing = ['ArrowRight', 'ArrowUp', 'PageUp'].includes(event.key);
        if (!decreasing && !increasing && event.key !== 'Home' && event.key !== 'End') return;
        event.preventDefault();
        setPlayingLayers(false);
        const current = upper ? (previewHeight ?? maxModelHeight) : previewMinHeight;
        const page = event.shiftKey || event.key.startsWith('Page') ? 10 : 1;
        const index =
            event.key === 'Home'
                ? 0
                : event.key === 'End'
                  ? flatPreviewHeights.length - 1
                  : flatPreviewIndex(current) + (decreasing ? -page : page);
        const next =
            flatPreviewHeights[Math.max(0, Math.min(flatPreviewHeights.length - 1, index))];
        if (singleLayer) {
            showTopLayer(upper ? index : index + 1);
            return;
        }
        if (upper) setPreviewHeight(Math.max(previewMinHeight, next));
        else setPreviewMinHeight(Math.min(previewHeight ?? maxModelHeight, next));
    };

    // 2. Rebuild mesh geometry only when the parent sends an explicit build signal.
    const lastRebuildRef = useRef<number>(rebuildSignal);
    const lastImageSrcRef = useRef<string | null | undefined>(imageSrc);

    useEffect(() => {
        const modelGroup = modelGroupRef.current;
        if (!modelGroup) {
            // Without WebGL there is no scene to build into: answer the request so the
            // preparing overlay closes, and the preview notice explains why.
            if (previewFailure === 'unavailable' && rebuildSignal !== lastRebuildRef.current) {
                lastRebuildRef.current = rebuildSignal;
                onBuildStarted?.();
                onBuildFailed?.();
            }
            return;
        }

        const rebuildRequested = rebuildSignal !== lastRebuildRef.current;
        const acknowledgeRejectedBuild = () => {
            if (!rebuildRequested) return;
            lastRebuildRef.current = rebuildSignal;
            onBuildStarted?.();
        };

        const imageChanged = imageSrc !== lastImageSrcRef.current;
        lastImageSrcRef.current = imageSrc;

        const resetModelScene = (clearError: boolean, resetDimensions = true) => {
            if (clearError) setBuildError(null);
            discardModel(modelGroup);
            setIsBuilding(false);
            if (resetDimensions) {
                setModelDimensions(null);
                setMaxModelHeight(0);
                setPreviewMinHeight(0);
                setPreviewHeight(null);
            }
            requestRender();
        };

        if (!imageSrc || !imageCanvas) {
            resetModelScene(true);
            acknowledgeRejectedBuild();
            return;
        }

        if (imageChanged) resetModelScene(true);

        if (!rebuildRequested) return;

        lastRebuildRef.current = rebuildSignal;

        // Don't build if there are no layers configured
        if (!colorOrder || colorOrder.length === 0 || !swatches || swatches.length === 0) {
            resetModelScene(false, false);
            onBuildStarted?.();
            return;
        }

        const buildSmoothMeshingStrength = smoothMeshingStrength;
        const e2eBuildSettings: NonNullable<E2EBuildMetrics['settings']> = {
            pixelSize,
            layerHeight,
            slicerFirstLayerHeight,
            smoothMeshingStrength: buildSmoothMeshingStrength,
            autoPaintEnabled,
            enhancedColorMatch,
            heightDithering,
            flatPaint,
            flatPaintFaceUp,
            regionStacks: !!regionStackPlan,
        };

        // Coalesce rapidly repeated build requests.
        if (debounceTimerRef.current !== null) window.clearTimeout(debounceTimerRef.current);
        const token = ++buildTokenRef.current;
        setActiveBuildSmoothMeshingStrength(buildSmoothMeshingStrength);
        debounceTimerRef.current = window.setTimeout(() => {
            debounceTimerRef.current = null;
            const buildStartedAt = performance.now();
            focusBeforeBuildRef.current = document.activeElement;
            setModelAsideRef.current(modelGroup);
            setIsBuilding(true);
            setBuildError(null);
            setModelDimensions(null);
            setMaxModelHeight(0);
            setPreviewMinHeight(0);
            setPreviewHeight(null);
            onBuildStarted?.();
            pushProgress(0);
            setBuildOverlayStep(null);
            updateE2EBuild({
                status: 'building',
                startedAt: buildStartedAt,
                settings: e2eBuildSettings,
            });

            const requestIdle = (fn: () => void) => {
                const ric = (
                    window as unknown as {
                        requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => void;
                    }
                ).requestIdleCallback;
                if (typeof ric === 'function') ric(fn, { timeout: 300 });
                else setTimeout(fn, 0);
            };

            // Build multi-mesh geometry (one object per color layer)
            const buildPixelGeometry = async (
                img: HTMLCanvasElement,
                bbox: ModelBuildBounds,
                data: Uint8ClampedArray
            ) => {
                if (token !== buildTokenRef.current) return;
                const fullW = img.width;
                const fullH = img.height;
                const { boxW, boxH } = bbox;

                // Clear current model
                clearModel(modelGroup);

                const isCurrent = () => token === buildTokenRef.current;
                const image = { data, width: fullW, height: fullH };
                const settings: ModelBuildSettings = {
                    layerHeight,
                    slicerFirstLayerHeight,
                    colorSliceHeights,
                    colorOrder,
                    swatches,
                    filamentSwatches,
                    pixelSize,
                    heightScale,
                    smoothMeshingStrength: buildSmoothMeshingStrength,
                    autoPaintEnabled,
                    autoPaintTotalHeight,
                    autoPaintFinalStack,
                    multiHeadPlan,
                    enhancedColorMatch,
                    preserveSeparation,
                    separationMaxDeltaE,
                    heightDithering,
                    ditherLineWidth,
                    flatPaint,
                    flatPaintFaceUp,
                    regionStackPlan,
                    filler,
                };
                let built: Omit<ModelBuildResult, 'meshes'> | null = null;
                if (meshWorker) {
                    // The mesh worker builds the part buffers off the page; each part is
                    // shown as it arrives.
                    const parts: ModelMeshPart[] = [];
                    try {
                        const workerBuild = await meshWorker.build(
                            image,
                            bbox,
                            settings,
                            {
                                onStep: pushBuildOverlayStep,
                                onProgress: pushProgress,
                                onPart: (part) => {
                                    if (!isCurrent()) return;
                                    parts.push(part);
                                    modelGroup.add(modelPartMesh(part));
                                },
                            },
                            getWasmEnabled()
                        );
                        if (!workerBuild) return;
                        if (!isCurrent()) {
                            meshWorker.release(workerBuild.buildId);
                            return;
                        }
                        built = workerBuild;
                        modelGroup.userData[KROMACUT_MODEL_EXPORTER] = workerModelExporter(
                            meshWorker,
                            workerBuild,
                            parts,
                            modelGroup,
                            img
                        );
                    } catch (error) {
                        if (!(error instanceof MeshWorkerUnavailableError)) throw error;
                        if (!isCurrent()) return;
                        console.warn(
                            '[ThreeDView] mesh worker unavailable; building on the page',
                            error
                        );
                        clearModel(modelGroup);
                    }
                }
                if (!built) {
                    const local = await buildModelMeshes(image, bbox, settings, {
                        isCurrent,
                        yieldFrame: nextAnimationFrame,
                        onStep: pushBuildOverlayStep,
                        onProgress: pushProgress,
                        // Slab and multi-head parts appear as they finish.
                        onMesh: (mesh) => {
                            if (isCurrent()) modelGroup.add(mesh);
                        },
                    });
                    if (!local || !isCurrent()) return;
                    built = local;
                    if (local.buildExportMeshes) {
                        modelGroup.userData[KROMACUT_BUILD_EXPORT_MESHES] = local.buildExportMeshes;
                    }
                }
                const flatModelHeight = built.slabHeight;
                const meshBuildMetrics = built.layerMetrics;

                if (token !== buildTokenRef.current) return;

                // Freshly built meshes always start with simulated colors; apply
                // the current color mode before the wireframe overlay (below)
                // captures colors from the model's materials.
                applyPreviewColorMode(modelGroup, previewColorModeRef.current);

                const activePreviewRenderMode = previewRenderModeRef.current;
                if (activePreviewRenderMode === 'wireframe') {
                    applyPreviewRenderMode(
                        modelGroup,
                        'wireframe',
                        previewMaterialBaselinesRef.current
                    );
                    requestRender();
                    await rebuildWireframeOverlay();
                    if (token !== buildTokenRef.current) return;

                    const latestPreviewRenderMode = previewRenderModeRef.current;
                    if (latestPreviewRenderMode !== 'wireframe') {
                        clearWireframeOverlay();
                        applyPreviewRenderMode(
                            modelGroup,
                            latestPreviewRenderMode,
                            previewMaterialBaselinesRef.current
                        );
                    }
                } else {
                    clearWireframeOverlay();
                    applyPreviewRenderMode(
                        modelGroup,
                        activePreviewRenderMode,
                        previewMaterialBaselinesRef.current
                    );
                }

                // The STL export checks the mesh itself, because a newer build
                // snapshot can be committed before this one is replaced.
                modelGroup.userData.kromacutStlUnavailable = modelStlUnavailable({
                    flatPaint,
                    multiHeadPlan,
                    regionStackPlan,
                });
                modelGroup.userData[KROMACUT_SOURCE_IMAGE] = canvasSourceImage(img);
                fillerSummaryRef.current = autoPaintEnabled ? built.fillerSummary : null;
                onFillerSummaryRef.current?.(fillerSummaryRef.current);
                filamentVolumesRef.current = modelFilamentVolumes(modelGroup);
                onFilamentVolumesRef.current?.(filamentVolumesRef.current);
                discardSetAside();
                try {
                    (
                        window as unknown as { __KROMACUT_LAST_MESH?: THREE.Object3D }
                    ).__KROMACUT_LAST_MESH = modelGroup;
                } catch {
                    /* ignore */
                }

                // Calculate dimensions
                const box = new THREE.Box3().setFromObject(modelGroup);
                const maxDepth = box.max.z - box.min.z;
                const finalW = boxW;
                const finalH = boxH;
                const nextModelDimensions = {
                    width: finalW * pixelSize,
                    height: finalH * pixelSize,
                    depth: maxDepth,
                };
                setModelDimensions(nextModelDimensions);
                // Set max height for layer preview slider
                setMaxModelHeight(flatModelHeight ?? box.max.z);
                setPreviewMinHeight(0);
                setPreviewHeight(flatModelHeight ?? box.max.z); // Start at full height
                setHoveredSegment(null);
                updateE2EBuild({
                    status: 'complete',
                    startedAt: buildStartedAt,
                    completedAt: performance.now(),
                    elapsedMs: performance.now() - buildStartedAt,
                    imageWidth: fullW,
                    imageHeight: fullH,
                    cropWidth: finalW,
                    cropHeight: finalH,
                    ...collectMeshStats(modelGroup),
                    layerMetrics: meshBuildMetrics,
                    dimensions: nextModelDimensions,
                    settings: e2eBuildSettings,
                });

                frameModel(box);

                requestRender();
                pushProgress(1);
            };

            const finishCurrentBuild = () => {
                if (token !== buildTokenRef.current) return;
                setIsBuilding(false);
            };

            void (async () => {
                // Swatches, matching, and geometry must read the same immutable
                // pixels. Re-decoding the URL can round profiled colors differently.
                const img = imageCanvas;
                if (token !== buildTokenRef.current) return;
                const w = img.width;
                const h = img.height;
                // compute opaque bounding box
                const cx = img.getContext('2d', { willReadFrequently: true });
                if (!cx) {
                    throw new Error('Unable to read the model image');
                }
                const originalImageData = cx.getImageData(0, 0, w, h).data;
                const imgd =
                    autoPaintEnabled &&
                    printableFeaturePixels?.width === w &&
                    printableFeaturePixels.height === h &&
                    printableFeaturePixels.data.length === w * h * 4
                        ? printableFeaturePixels.data
                        : originalImageData;
                const bbox = opaqueBounds({ data: imgd, width: w, height: h });

                if (token !== buildTokenRef.current) return;

                // Schedule final build
                await new Promise<void>((resolve, reject) => {
                    requestIdle(() => {
                        if (token !== buildTokenRef.current) {
                            resolve();
                            return;
                        }
                        void buildPixelGeometry(img, bbox, imgd).then(resolve, reject);
                    });
                });
                if (token === buildTokenRef.current) {
                    finishCurrentBuild();
                    pushProgress(1);
                }
            })().catch((buildError) => {
                if (token !== buildTokenRef.current) return;
                console.error('[ThreeDView] build failed:', buildError);
                // Parts are rendered progressively. Never leave an unfinished
                // backing on screen or expose it as a completed export.
                clearModel(modelGroup);
                discardSetAside();
                setModelDimensions(null);
                setMaxModelHeight(0);
                setPreviewMinHeight(0);
                setPreviewHeight(null);
                const error = buildError instanceof Error ? buildError.message : String(buildError);
                setBuildError(errorMessage(buildError));
                updateE2EBuild({
                    status: 'failed',
                    error,
                    elapsedMs: performance.now() - buildStartedAt,
                });
                requestRender();
                finishCurrentBuild();
                onBuildFailed?.();
            });
        }, 120);
    }, [
        imageSrc,
        imageCanvas,
        layerHeight,
        slicerFirstLayerHeight,
        colorSliceHeights,
        colorOrder,
        swatches,
        filamentSwatches,
        pixelSize,
        heightScale,
        rebuildSignal,
        autoPaintEnabled,
        autoPaintTotalHeight,
        autoPaintFilamentOrder,
        autoPaintFinalStack,
        multiHeadPlan,
        enhancedColorMatch,
        preserveSeparation,
        separationMaxDeltaE,
        heightDithering,
        ditherLineWidth,
        printableFeaturePixels,
        smoothMeshingStrength,
        flatPaint,
        flatPaintFaceUp,
        regionStackPlan,
        filler,
        frameModel,
        modelGroupRef,
        requestRender,
        clearModel,
        discardModel,
        discardSetAside,
        clearWireframeOverlay,
        rebuildWireframeOverlay,
        onBuildStarted,
        onBuildFailed,
        sceneReady,
        previewFailure,
        meshWorker,
    ]);

    const fullScreenLabel = t(fullScreen ? 'threeDView.exitFullScreen' : 'threeDView.fullScreen');
    /** "100 mm" or "83.5 mm", in the app language. */
    const sizeLabel = (millimeters: number) => {
        const digits = Number(millimeters.toFixed(1)) % 1 === 0 ? 0 : 1;
        return `${formatFixed(millimeters, digits, i18n.resolvedLanguage)} mm`;
    };
    const currentBuildOverlayStep =
        buildOverlayStep ?? getBuildOverlayStep(buildProgress, colorOrder.length, autoPaintEnabled);
    const previewHeightLabel =
        previewHeight !== null && previewMinHeight > 0.0001
            ? `${formatFixed(previewMinHeight, 2, i18n.resolvedLanguage)} - ${formatFixed(previewHeight, 2, i18n.resolvedLanguage)} mm`
            : `${formatFixed(previewHeight ?? 0, 2, i18n.resolvedLanguage)} mm`;
    const previewMinPercent = slabLayout
        ? heightToPercent(flatPreviewIndex(previewMinHeight), flatPreviewHeights.length - 1)
        : heightToPercent(previewMinHeight, maxModelHeight);
    const previewMaxPercent = slabLayout
        ? heightToPercent(
              flatPreviewIndex(previewHeight ?? maxModelHeight),
              flatPreviewHeights.length - 1
          )
        : heightToPercent(previewHeight ?? maxModelHeight, maxModelHeight);
    const previewSelectionLeft = Math.min(previewMinPercent, previewMaxPercent);
    const previewSelectionRight = Math.max(previewMinPercent, previewMaxPercent);
    const previewSelectionClip = `inset(0 ${sliderRightInsetPercentCss(
        previewSelectionRight
    )} 0 ${sliderCenterPercentCss(previewSelectionLeft)})`;

    const tooBigForBed =
        !!printerBed &&
        !!modelDimensions &&
        !placeOnBed(modelDimensions.width, modelDimensions.height, printerBed).fits;

    const buildOverlay = (
        <ProgressOverlay
            title={
                activeBuildSmoothMeshingStrength !== 'none'
                    ? t('threeDView.generatingSmoothMesh')
                    : t('threeDView.generatingMesh')
            }
            stepLabel={currentBuildOverlayStep.stepLabel}
            progress={buildProgress}
            onCancel={cancelBuild}
        />
    );

    return (
        <div className="@container w-full h-full relative">
            {/* The camera already leaves about 14% clear below a fitted model. On short
                panes reserve the missing space for the layer control and a small gap. */}
            <div className="absolute inset-x-0 top-0 bottom-[clamp(0px,6rem_-_16%,50%)]">
                <div ref={mountRef} className="absolute inset-0" />
                {modelReady && modelDimensions && (
                    <ModelSizeLabels
                        width={sizeLabel(modelDimensions.width)}
                        depth={sizeLabel(modelDimensions.height)}
                        cameraRef={cameraRef}
                        boundsRef={cameraBoundsRef}
                        onViewChangeRef={onViewChangeRef}
                        handleRef={sizeLabelsRef}
                    />
                )}
                {modelReady && (
                    <ModelSpotTip
                        // What was under the pointer is gone once other layers show.
                        key={`${previewMinHeight} ${previewHeight}`}
                        paneRef={mountRef}
                        pickSpot={pickSpot}
                        layerHeights={flatPreviewHeights}
                        filaments={filaments}
                    />
                )}
            </div>
            {previewFailure && (
                <div
                    role="alert"
                    data-testid="preview-failure"
                    className="absolute top-4 left-4 right-4 z-10 rounded-md border border-destructive/50 bg-background/95 p-4 text-sm break-words"
                >
                    <p className="font-semibold text-destructive">
                        {t('threeDView.previewUnavailable')}
                    </p>
                    <p className="mt-1 text-muted-foreground">
                        {t(
                            previewFailure === 'lost'
                                ? 'threeDView.previewLost'
                                : 'threeDView.webglUnavailable'
                        )}
                    </p>
                </div>
            )}
            {buildError && (
                <div
                    role="alert"
                    data-testid="model-build-error"
                    className="absolute top-4 left-4 right-4 z-10 rounded-md border border-destructive/50 bg-background/95 p-4 text-sm break-words"
                >
                    <p className="font-semibold text-destructive">{t('threeDView.buildFailed')}</p>
                    <p className="mt-1 text-muted-foreground">
                        {t('threeDView.buildFailedDetails', {
                            error: translateMessage(buildError),
                        })}
                    </p>
                </div>
            )}
            {isBuilding &&
                (buildOverlayHost ? createPortal(buildOverlay, buildOverlayHost) : buildOverlay)}
            {!modelDimensions && !isBuilding && !buildError && !previewFailure && (
                <div
                    data-testid="empty-3d-hint"
                    className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2.5 p-6 text-center text-sm text-muted-foreground"
                >
                    <Box className="size-10 opacity-55" strokeWidth={1.5} aria-hidden />
                    <p>{t('threeDView.emptyHint')}</p>
                </div>
            )}
            {(modelDimensions || topLeftAccessory) && (
                <div
                    className={cn(
                        'pointer-events-none absolute top-2 left-2 right-2 z-10 flex items-start gap-2',
                        floatingToolbar && '@max-[38rem]:top-[4.25rem]'
                    )}
                >
                    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                        {modelDimensions && (
                            <div
                                className="rounded-full bg-background/85 px-2 py-1 text-xs font-medium text-muted-foreground tabular-nums"
                                data-covers-model
                                data-testid="model-size"
                            >
                                {t('threeDView.modelDimensions', {
                                    width: formatFixed(
                                        modelDimensions.width,
                                        1,
                                        i18n.resolvedLanguage
                                    ),
                                    height: formatFixed(
                                        modelDimensions.height,
                                        1,
                                        i18n.resolvedLanguage
                                    ),
                                    depth: formatFixed(
                                        modelDimensions.depth,
                                        2,
                                        i18n.resolvedLanguage
                                    ),
                                })}
                                {slabLayout &&
                                    ` ${t('autoPaintTab.physicalLayers', { count: flatPreviewHeights.length - 1 })}`}
                            </div>
                        )}
                        {printerBed && tooBigForBed && (
                            <div
                                className="flex items-center gap-1 rounded-full bg-background/85 px-2 py-1 text-xs font-medium tabular-nums"
                                data-covers-model
                                data-testid="too-big-for-bed"
                            >
                                <TriangleAlert className="size-3.5 text-amber-500" aria-hidden />
                                {t('threeDView.tooBigForBed', {
                                    size: `${formatTrimmed(printerBed.width, 1, i18n.resolvedLanguage)} × ${formatTrimmed(printerBed.depth, 1, i18n.resolvedLanguage)} mm`,
                                })}
                            </div>
                        )}
                        {modelDimensions && reliefScale !== 1 && (
                            <button
                                type="button"
                                onClick={onReliefScaleReset}
                                title={t('threeDView.reliefScaleReset')}
                                className="pointer-events-auto relative flex items-center gap-1 rounded-full bg-primary px-2 py-1 text-xs font-medium text-primary-foreground tabular-nums after:absolute after:-inset-1.5 hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                data-covers-model
                                data-testid="relief-scale-chip"
                            >
                                {t('threeDView.reliefScale', { scale: reliefScale })}
                                <X className="size-3" aria-hidden />
                            </button>
                        )}
                        {topLeftAccessory && (
                            <div className="pointer-events-auto min-w-0" data-covers-model>
                                {topLeftAccessory}
                            </div>
                        )}
                    </div>
                    {modelReady && topRightAccessory && (
                        <div
                            className={cn(
                                'pointer-events-auto shrink-0',
                                floatingToolbar && 'mr-2 @min-[38rem]:mt-14'
                            )}
                            data-covers-model
                        >
                            {topRightAccessory}
                        </div>
                    )}
                </div>
            )}
            {(modelReady || fullScreen) && (
                <div
                    className="absolute bottom-20 right-4 z-10 flex h-8 items-stretch gap-2 @max-[26rem]:gap-1.5"
                    data-covers-model
                >
                    {modelReady && (
                        <>
                            <div
                                role="group"
                                aria-label={t('threeDView.quickViews')}
                                className="flex gap-0.5 rounded-md border border-border bg-muted p-[3px] shadow-sm"
                            >
                                {(['tilted', 'top', 'front', 'bottom'] as const).map((view) => (
                                    <button
                                        key={view}
                                        type="button"
                                        aria-pressed={cameraView === view}
                                        onClick={() => showView(view)}
                                        title={t(`threeDView.view.${view}`)}
                                        aria-keyshortcuts={VIEW_KEYS[view]}
                                        data-testid={`3d-view-${view}`}
                                        className={segmentClass(
                                            cameraView === view,
                                            'cursor-pointer px-2.5 text-xs @max-[26rem]:px-1.5 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring'
                                        )}
                                    >
                                        {t(`threeDView.view.${view}`)}
                                    </button>
                                ))}
                            </div>
                            <Button
                                type="button"
                                variant="outline"
                                size="icon"
                                onClick={fitView}
                                title={t('threeDView.fitView')}
                                aria-label={t('threeDView.fitView')}
                                aria-keyshortcuts={FIT_MODEL_KEY}
                                data-testid="fit-3d-view"
                                className={VIEW_BTN}
                            >
                                <Maximize className="h-4 w-4" aria-hidden />
                            </Button>
                        </>
                    )}
                    {onFullScreenChange && (
                        <Button
                            ref={fullScreenButtonRef}
                            type="button"
                            variant="outline"
                            size="icon"
                            onClick={() => onFullScreenChange(!fullScreen)}
                            title={fullScreenLabel}
                            aria-label={fullScreenLabel}
                            data-testid="full-screen-3d-view"
                            className={VIEW_BTN}
                        >
                            {fullScreen ? (
                                <Minimize2 className="h-4 w-4" aria-hidden />
                            ) : (
                                <Maximize2 className="h-4 w-4" aria-hidden />
                            )}
                        </Button>
                    )}
                </div>
            )}
            {/* Layer Preview Slider */}
            {!isBuilding && maxModelHeight > 0 && previewHeight !== null && (
                <div
                    role="group"
                    aria-label={t('threeDView.layerPreview')}
                    data-covers-model
                    className="absolute bottom-2 left-4 right-4 bg-background/90 backdrop-blur-sm border border-border/50 rounded-md px-3 py-1.5 shadow-lg z-10"
                >
                    <div className="flex items-center gap-2 @max-[32rem]:items-end sm:gap-3">
                        <div className="-ml-1.5 flex shrink-0 items-center gap-0.5">
                            <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                onClick={() => stepTopLayer(-1)}
                                disabled={!canPlayLayers || topLayer <= lowestTopLayer}
                                title={t('threeDView.previousLayer')}
                                aria-label={t('threeDView.previousLayer')}
                                aria-keyshortcuts="ArrowLeft"
                                data-testid="layer-preview-back"
                                className={STEP_BTN}
                            >
                                <ChevronLeft aria-hidden />
                            </Button>
                            <Button
                                type="button"
                                size="icon"
                                onClick={toggleLayerPlayback}
                                disabled={!canPlayLayers}
                                title={t(
                                    playingLayers
                                        ? 'threeDView.pauseLayers'
                                        : 'threeDView.playLayers'
                                )}
                                aria-label={t(
                                    playingLayers
                                        ? 'threeDView.pauseLayers'
                                        : 'threeDView.playLayers'
                                )}
                                aria-keyshortcuts="Space"
                                data-testid="layer-preview-play"
                                className="h-8 w-8 shrink-0 rounded-full"
                            >
                                {playingLayers ? (
                                    <Pause className="h-3.5 w-3.5 fill-current" aria-hidden />
                                ) : (
                                    <Play className="h-3.5 w-3.5 fill-current" aria-hidden />
                                )}
                            </Button>
                            <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                onClick={() => stepTopLayer(1)}
                                disabled={!canPlayLayers || topLayer >= layerCount}
                                title={t('threeDView.nextLayer')}
                                aria-label={t('threeDView.nextLayer')}
                                aria-keyshortcuts="ArrowRight"
                                data-testid="layer-preview-forward"
                                className={STEP_BTN}
                            >
                                <ChevronRight aria-hidden />
                            </Button>
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => {
                                    const next = nextPlaySpeed(playSpeed);
                                    setPlaySpeed(next);
                                    savePlaySpeed(next);
                                }}
                                disabled={!canPlayLayers}
                                title={t('threeDView.playSpeed')}
                                aria-label={`${t('threeDView.playSpeed')}: ${playSpeed}×`}
                                data-testid="layer-preview-speed"
                                className="ml-1 h-8 w-9 border-border bg-transparent px-0 text-xs font-semibold tabular-nums shadow-none hover:border-border hover:bg-muted"
                            >
                                {`${playSpeed}×`}
                            </Button>
                        </div>
                        <div className="min-w-0 flex-1 space-y-1 @max-[32rem]:pt-4">
                            {/* On a narrow pane the names take the full width above the buttons. */}
                            <div className="flex items-center justify-between gap-3 text-xs leading-none @max-[32rem]:absolute @max-[32rem]:inset-x-3 @max-[32rem]:top-1.5">
                                <span
                                    className="flex min-w-0 items-center gap-1.5 font-semibold tabular-nums"
                                    data-testid="layer-preview-layer"
                                >
                                    <span className="truncate">
                                        {bottomLayer > 1 && bottomLayer < topLayer
                                            ? t('threeDView.layerRange', {
                                                  from: bottomLayer,
                                                  to: topLayer,
                                                  total: layerCount,
                                              })
                                            : t('threeDView.layerOf', {
                                                  layer: topLayer,
                                                  total: layerCount,
                                              })}
                                    </span>
                                    {topSegment && (
                                        <>
                                            <span
                                                className="h-3 w-3 shrink-0 rounded-full border border-border"
                                                style={{ backgroundColor: topSegment.color }}
                                                aria-hidden
                                            />
                                            <span
                                                className="min-w-0 shrink-[999] truncate font-normal text-muted-foreground"
                                                title={topSegment.color.toLowerCase()}
                                                data-testid="layer-preview-filament"
                                            >
                                                {filamentNameForColor(topSegment.color, filaments)}
                                            </span>
                                        </>
                                    )}
                                </span>
                                <span className="shrink-0 text-foreground font-semibold tabular-nums">
                                    {previewHeightLabel}
                                </span>
                            </div>
                            <div className="relative pt-0.5">
                                {hoveredSegment && (
                                    <div
                                        className="pointer-events-none absolute -top-1.5 z-20 min-w-36 -translate-x-1/2 -translate-y-full rounded-md border border-border/70 bg-popover px-2.5 py-2 text-popover-foreground shadow-lg"
                                        style={{ left: `${hoveredSegment.xPercent}%` }}
                                    >
                                        <div className="text-xs font-semibold leading-tight">
                                            {hoveredSegment.segment.isBase
                                                ? t('threeDView.startLayer1')
                                                : t('threeDView.swapLayer', {
                                                      layer: hoveredSegment.segment.transitionLayer,
                                                  })}
                                        </div>
                                        <div className="mt-1 text-[10px] text-muted-foreground">
                                            {t('threeDView.height', {
                                                height: formatFixed(
                                                    hoveredSegment.segment.startHeight,
                                                    2,
                                                    i18n.resolvedLanguage
                                                ),
                                            })}
                                        </div>
                                        <div className="mt-1 flex items-center gap-1.5 text-[11px] font-semibold">
                                            <span
                                                className="h-2.5 w-2.5 shrink-0 rounded-full border border-border/70 shadow-sm"
                                                style={{
                                                    backgroundColor: hoveredSegment.segment.color,
                                                }}
                                            />
                                            <span className="max-w-40 truncate">
                                                {filamentNameForColor(
                                                    hoveredSegment.segment.color,
                                                    filaments
                                                )}
                                            </span>
                                            <span className="font-mono font-normal text-muted-foreground">
                                                {hoveredSegment.segment.color.toLowerCase()}
                                            </span>
                                        </div>
                                        <div className="absolute left-1/2 top-full h-2 w-2 -translate-x-1/2 -translate-y-1/2 rotate-45 border-b border-r border-border/70 bg-popover" />
                                    </div>
                                )}
                                <SliderPrimitive.Root
                                    value={
                                        slabLayout
                                            ? [
                                                  flatPreviewIndex(previewMinHeight),
                                                  flatPreviewIndex(previewHeight),
                                              ]
                                            : [previewMinHeight, previewHeight]
                                    }
                                    onValueChange={handlePreviewRangeChange}
                                    min={0}
                                    max={
                                        slabLayout ? flatPreviewHeights.length - 1 : maxModelHeight
                                    }
                                    step={slabLayout ? 1 : 0.01}
                                    minStepsBetweenThumbs={0}
                                    className="relative flex h-4 w-full touch-none select-none items-center"
                                    data-testid="layer-preview-range"
                                >
                                    <SliderPrimitive.Track
                                        ref={previewTrackRef}
                                        className="relative h-2 w-full grow rounded-full bg-primary/15"
                                    >
                                        {(() => {
                                            const renderSegments = (active: boolean) =>
                                                layerPreviewSegments.map((segment, idx) => {
                                                    const left = heightToPercent(
                                                        segment.startHeight,
                                                        maxModelHeight
                                                    );
                                                    const right = heightToPercent(
                                                        segment.endHeight,
                                                        maxModelHeight
                                                    );
                                                    return (
                                                        <div
                                                            key={`${active ? 'visible-' : ''}${segment.color}-${idx}-${segment.startHeight}`}
                                                            data-testid={
                                                                active
                                                                    ? undefined
                                                                    : 'layer-preview-filament-segment'
                                                            }
                                                            className={
                                                                active
                                                                    ? 'absolute inset-y-0'
                                                                    : 'absolute inset-y-0 cursor-help transition-[filter] hover:brightness-110'
                                                            }
                                                            style={{
                                                                left: sliderCenterPercentCss(left),
                                                                width: sliderSpanPercentCss(
                                                                    left,
                                                                    right
                                                                ),
                                                                backgroundColor: segment.color,
                                                                ...(active
                                                                    ? undefined
                                                                    : {
                                                                          filter: 'grayscale(1)',
                                                                          opacity: 0.45,
                                                                      }),
                                                            }}
                                                            onPointerEnter={
                                                                active
                                                                    ? undefined
                                                                    : (e) =>
                                                                          updateHoveredSegment(
                                                                              segment,
                                                                              e
                                                                          )
                                                            }
                                                            onPointerMove={
                                                                active
                                                                    ? undefined
                                                                    : (e) =>
                                                                          updateHoveredSegment(
                                                                              segment,
                                                                              e
                                                                          )
                                                            }
                                                            onPointerLeave={
                                                                active
                                                                    ? undefined
                                                                    : () => setHoveredSegment(null)
                                                            }
                                                        />
                                                    );
                                                });
                                            const renderMarkers = (active: boolean) =>
                                                layerPreviewSegments
                                                    .slice(1)
                                                    .map((segment, idx) => (
                                                        <div
                                                            key={`${active ? 'visible-' : ''}marker-${segment.color}-${idx}-${segment.startHeight}`}
                                                            className={`pointer-events-none absolute top-1/2 h-3.5 w-px -translate-y-1/2 ${active ? 'bg-foreground/40' : 'bg-foreground/30'}`}
                                                            style={{
                                                                left: sliderCenterPercentCss(
                                                                    heightToPercent(
                                                                        segment.startHeight,
                                                                        maxModelHeight
                                                                    )
                                                                ),
                                                            }}
                                                        >
                                                            <span
                                                                className="absolute left-1/2 top-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-background shadow-sm"
                                                                style={{
                                                                    backgroundColor: segment.color,
                                                                    ...(active
                                                                        ? undefined
                                                                        : {
                                                                              filter: 'grayscale(1)',
                                                                              opacity: 0.55,
                                                                          }),
                                                                }}
                                                            />
                                                        </div>
                                                    ));
                                            return (
                                                <>
                                                    <div className="absolute inset-0 overflow-hidden rounded-full border border-border/40">
                                                        {renderSegments(false)}
                                                        <div
                                                            className="pointer-events-none absolute inset-0"
                                                            style={{
                                                                clipPath: previewSelectionClip,
                                                            }}
                                                        >
                                                            {renderSegments(true)}
                                                        </div>
                                                    </div>
                                                    {renderMarkers(false)}
                                                    <div
                                                        className="pointer-events-none absolute inset-0"
                                                        style={{ clipPath: previewSelectionClip }}
                                                    >
                                                        {renderMarkers(true)}
                                                    </div>
                                                </>
                                            );
                                        })()}
                                        <SliderPrimitive.Range className="pointer-events-none absolute h-full rounded-full bg-transparent ring-1 ring-primary/70" />
                                    </SliderPrimitive.Track>
                                    <SliderPrimitive.Thumb
                                        aria-label={t('threeDView.previewBottomLayerCutoff')}
                                        onKeyDown={(event) =>
                                            handleReliefPreviewKeyDown(event, false)
                                        }
                                        aria-valuetext={t('threeDView.height', {
                                            height: formatFixed(
                                                previewMinHeight,
                                                2,
                                                i18n.resolvedLanguage
                                            ),
                                        })}
                                        className="block h-4 w-4 rounded-full border border-primary/70 bg-background shadow transition-colors hover:shadow-md focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-offset-2"
                                    />
                                    <SliderPrimitive.Thumb
                                        aria-label={t('threeDView.previewTopLayerCutoff')}
                                        onKeyDown={(event) =>
                                            handleReliefPreviewKeyDown(event, true)
                                        }
                                        aria-valuetext={t('threeDView.height', {
                                            height: formatFixed(
                                                previewHeight,
                                                2,
                                                i18n.resolvedLanguage
                                            ),
                                        })}
                                        className="block h-4 w-4 rounded-full border border-primary/70 bg-background shadow transition-colors hover:shadow-md focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-offset-2"
                                    />
                                </SliderPrimitive.Root>
                            </div>
                            <LayerSwapNumbers
                                base={t('threeDView.base0')}
                                top={t('threeDView.topHeight', {
                                    height: formatFixed(maxModelHeight, 2, i18n.resolvedLanguage),
                                })}
                                swaps={layerPreviewSegments.slice(1).map((segment) => ({
                                    layer: segment.transitionLayer,
                                    left: sliderCenterPercentCss(
                                        heightToPercent(segment.startHeight, maxModelHeight)
                                    ),
                                }))}
                            />
                        </div>
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={toggleSingleLayer}
                            disabled={!canPlayLayers}
                            aria-pressed={singleLayer}
                            title={t('threeDView.singleLayer')}
                            aria-label={t('threeDView.singleLayer')}
                            data-testid="layer-preview-single"
                            className={cn(
                                STEP_BTN,
                                '-mr-1.5 w-8 shrink-0',
                                singleLayer && 'bg-muted text-foreground'
                            )}
                        >
                            <SingleLayerIcon aria-hidden />
                        </Button>
                    </div>
                </div>
            )}
        </div>
    );
}
