import { createHeightProjector, getLuminance } from '../lib/colorHeight';
import type { RegionStackPlan, SmoothMeshingStrength } from '../types';
import { buildRegionStackLayout, regionStackLabels } from '../lib/regionStacks';
import { useTranslation } from 'react-i18next';
import { translateRuntimeMessage } from '../lib/runtimeMessages';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent, ReactNode } from 'react';
import * as THREE from 'three';
import * as SliderPrimitive from '@radix-ui/react-slider';
import useThreeScene from '../hooks/useThreeScene';
import {
    generateGreedyMesh,
    generateSmoothMesh,
    type MeshData,
    type MeshMetrics,
    type MeshProgress,
} from '../lib/meshing';
import { LAYER_ACTIVATION_EPSILON } from '../lib/layerActivation';
import { createFlatPaintMesher, createFlatPaintSolidMesher } from '../lib/flatPaintMeshing';
import {
    createMultiHeadTargetHeightCache,
    generateMultiHeadMeshes,
} from '../lib/multiHeadGeometry';
import { translate } from '../lib/i18n';
import { quantizeHeightMap } from '../lib/heightDithering';
import { normalizeHexColor as normalizeHexColorValue } from '../lib/colorUtils';
import { srgbChannelsToLab } from '../lib/colorDifference';
import {
    buildFlatPaintLayout,
    heightMapToFlatPaintLayerCounts,
    heightMapToLayerCounts,
    layoutFilamentColumns,
    orientFlatPaintLayerCounts,
} from '../lib/flatPaint';
import {
    KROMACUT_BUILD_EXPORT_MESHES,
    KROMACUT_LOAD_EXPORT_GEOMETRY,
    KROMACUT_SOURCE_IMAGE,
    type BuildExportMeshes,
    type LoadExportGeometry,
} from '../lib/export3mf';
import type { RgbaRowSource } from '../lib/png';
import {
    createFinalStackTargetHeightCache,
    mapTargetsToPrintablePalette,
    type WeightedLab,
} from '../lib/autoPaint';
import { clampProgress, layeredBuildScanProgress, progressInSpan } from '../lib/progress';
import {
    applyPreviewRenderMode,
    createPreviewMaterialBaselines,
    disposePreviewModel,
} from '../lib/previewRenderMode';
import { applyPreviewColorMode } from '../lib/previewColorMode';
import { applyPreviewLayerRange, previewLayerHeights } from '../lib/previewLayerRange';
import {
    clearPreviewWireframeOverlay,
    rebuildPreviewWireframeOverlay as buildPreviewWireframeOverlay,
    syncPreviewWireframeOverlayVisibility as syncPreviewWireframeVisibility,
} from '../lib/previewWireframe';
import type {
    MultiHeadRoutingPlan,
    PreviewColorMode,
    PreviewRenderMode,
    PrintableFeaturePixelSnapshot,
} from '../types';
import type { FinalPrintableStackSnapshot } from '../types/appearance';
import { Layers } from 'lucide-react';
import { summarizeLayoutFiller, type FillerModel } from '../lib/fillerFilament';
import type { FillerSummary } from '../types';
import ProgressOverlay from './ProgressOverlay';
import { printableFirstLayerHeight, printLayerStartingAt } from '../lib/colorSliceHeight';

interface ThreeDViewProps {
    imageSrc?: string | null;
    imageCanvas: HTMLCanvasElement | null;
    layerHeight: number; // mm (granularity)
    slicerFirstLayerHeight?: number; // mm
    colorSliceHeights: number[]; // per color height increments (mm)
    colorOrder: number[]; // ordering (indices into swatches)
    swatches: { hex: string; a: number }[]; // filtered (non-transparent) swatches in original order
    filamentSwatches?: { hex: string; a: number }[]; // physical filament colors for preview/export overlays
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
    /** Auto-paint 3D preview color source: simulated blend vs. physical filament colors. */
    previewColorMode?: PreviewColorMode;
    /** Signals that mesh generation has taken over from the parent's preparation overlay. */
    onBuildStarted?: () => void;
    /** Reports whether mesh generation is running, so the parent can block export meanwhile. */
    onBuildingChange?: (building: boolean) => void;
    /** Pauses continuous preview rendering while the retained 3D workspace is hidden. */
    active?: boolean;
    /** Small status shown beside the model size in the top-left corner; must not cover the model. */
    topLeftAccessory?: ReactNode;
    /** Filler filament for hidden Auto-paint material (#275). */
    filler?: FillerModel;
    /** Reports what the built filler does, or null when the build has none. */
    onFillerSummary?: (summary: FillerSummary | null) => void;
}

// Convert hex color to RGB tuple
function hexToRGB(hex: string): [number, number, number] {
    const h = hex.replace(/^#/, '');
    const r = parseInt(h.slice(0, 2), 16) || 0;
    const g = parseInt(h.slice(2, 4), 16) || 0;
    const b = parseInt(h.slice(4, 6), 16) || 0;
    return [r, g, b];
}

// Nearest-color match with small cache to avoid exact equality issues
function buildNearestSwatchFinder(swatches: { hex: string; a: number }[]) {
    const rgb = swatches.map((s) => hexToRGB(s.hex));
    const cache = new Map<number, number>(); // key = (r<<16)|(g<<8)|b -> swatch index
    return (r: number, g: number, b: number) => {
        const key = ((r & 0xff) << 16) | ((g & 0xff) << 8) | (b & 0xff);
        const cached = cache.get(key);
        if (cached !== undefined) return cached;
        let best = -1;
        let bestD = Infinity;
        for (let i = 0; i < rgb.length; i++) {
            const [sr, sg, sb] = rgb[i];
            const dr = sr - r;
            const dg = sg - g;
            const db = sb - b;
            const d = dr * dr + dg * dg + db * db;
            if (d < bestD) {
                bestD = d;
                best = i;
                if (d === 0) break; // exact match
            }
        }
        cache.set(key, best);
        return best;
    };
}

interface KromacutExportLayerData {
    activePixels: Uint8Array;
    width: number;
    height: number;
    pixelSize: number;
    topZ: number;
    /** Layer bottom in output units, for the smoothed relief STL solid. */
    baseZ?: number;
    compactHeightfield?: boolean;
    /** Smoothed relief layers export to STL as one solid (#111). */
    smoothReliefStrength?: SmoothMeshingStrength;
}

interface LayerPreviewSegment {
    color: string;
    startHeight: number;
    endHeight: number;
    transitionLayer: number;
    isBase: boolean;
}

const LAYER_PREVIEW_THUMB_SIZE_PX = 14;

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

function getBuildOverlayStep(progress: number, layerCount: number, autoPaintEnabled: boolean) {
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
            stepLabel: 'Preparing mesh inputs',
            stepIndex,
            stepCount,
            stepProgress,
        };
    }

    if (stepIndex === 1) {
        return {
            stepLabel: autoPaintEnabled
                ? 'Mapping image colors to printable heights'
                : 'Reading image color layers',
            stepIndex,
            stepCount,
            stepProgress,
        };
    }

    return {
        stepLabel: `Building color layer ${stepIndex - 1} of ${stepCount - 1}`,
        stepIndex,
        stepCount,
        stepProgress,
    };
}

function createFlatShadedGeometry(
    positions: Float32Array,
    indices: number[],
    exportLayer?: KromacutExportLayerData
) {
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geom.setIndex(indices);
    geom.userData.kromacutExportGeometry = { positions, indices, ...exportLayer };
    return geom;
}

function remapMeshZRange(
    mesh: MeshData,
    baseZ: number,
    topZ: number,
    heightScale: number
): MeshData {
    const positions = new Float32Array(mesh.positions.length);
    let minZ = Infinity;
    let maxZ = -Infinity;

    for (let i = 2; i < mesh.positions.length; i += 3) {
        minZ = Math.min(minZ, mesh.positions[i]);
        maxZ = Math.max(maxZ, mesh.positions[i]);
    }

    const sourceSpan = maxZ - minZ || 1;
    const targetBase = baseZ * heightScale;
    const targetSpan = (topZ - baseZ) * heightScale;

    for (let i = 0; i < mesh.positions.length; i += 3) {
        positions[i] = mesh.positions[i];
        positions[i + 1] = mesh.positions[i + 1];
        positions[i + 2] = targetBase + ((mesh.positions[i + 2] - minZ) / sourceSpan) * targetSpan;
    }

    return {
        positions,
        indices: mesh.indices,
        metrics: mesh.metrics,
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

type BuildOverlayStep = ReturnType<typeof getBuildOverlayStep>;

interface E2ELayerBuildMetrics {
    layerIndex: number;
    swatchIndex: number;
    activePixelCount: number;
    vertexCount: number;
    triangleCount: number;
    metrics?: MeshMetrics;
}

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

function clearLastMeshRef(modelGroup: THREE.Object3D) {
    // Export geometry and the source image belong to the cleared build.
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
    previewColorMode = 'simulated',
    onBuildStarted,
    onBuildingChange,
    active = true,
    topLeftAccessory,
    filler,
    onFillerSummary,
}: ThreeDViewProps) {
    // Build on the printable first layer, so geometry, the layer slider and the
    // transition list share the grid that the exported 3MF gives the slicer (#195).
    const slicerFirstLayerHeight = printableFirstLayerHeight(
        layerHeight,
        requestedFirstLayerHeight
    );
    const { t } = useTranslation('printing');
    const onFillerSummaryRef = useRef(onFillerSummary);
    useEffect(() => {
        onFillerSummaryRef.current = onFillerSummary;
    }, [onFillerSummary]);
    const mountRef = useRef<HTMLDivElement | null>(null);
    const [isBuilding, setIsBuilding] = useState(false);
    const [buildError, setBuildError] = useState<string | null>(null);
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

    // A project switch can unmount the entire scene without another build effect.
    const discardModel = useCallback(
        (group: THREE.Group) => {
            buildTokenRef.current++;
            if (debounceTimerRef.current !== null) {
                window.clearTimeout(debounceTimerRef.current);
                debounceTimerRef.current = null;
            }
            clearModel(group);
        },
        [clearModel]
    );

    const {
        sceneRef,
        controlsRef,
        modelGroupRef,
        requestRender,
        switchCamera,
        frameModel,
        sceneReady,
    } = useThreeScene(mountRef, setIsBuilding, discardModel, active);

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
            onYield: () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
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

    const snapPreviewHeight = (value: number): number => {
        const bounded = Math.max(0, Math.min(maxModelHeight, value));
        if (layerHeight <= 0) return bounded;

        const first = Math.max(0, slicerFirstLayerHeight || 0);
        if (first <= 0) {
            return Math.max(
                0,
                Math.min(maxModelHeight, Math.round(bounded / layerHeight) * layerHeight)
            );
        }

        if (bounded <= first / 2) return 0;
        if (bounded <= first + layerHeight / 2) return first;

        const delta = Math.max(0, bounded - first);
        const snapped = first + Math.round(delta / layerHeight) * layerHeight;
        return Math.max(0, Math.min(maxModelHeight, snapped));
    };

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

    const handlePreviewRangeChange = (value: number[]) => {
        const low = slabLayout
            ? (flatPreviewHeights[value[0]] ?? 0)
            : snapPreviewHeight(value[0] ?? 0);
        const high = slabLayout
            ? (flatPreviewHeights[value[1]] ?? maxModelHeight)
            : snapPreviewHeight(value[1] ?? maxModelHeight);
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
        if (upper) setPreviewHeight(Math.max(previewMinHeight, next));
        else setPreviewMinHeight(Math.min(previewHeight ?? maxModelHeight, next));
    };

    // 2. Rebuild mesh geometry only when the parent sends an explicit build signal.
    const lastRebuildRef = useRef<number>(rebuildSignal);
    const lastImageSrcRef = useRef<string | null | undefined>(imageSrc);

    useEffect(() => {
        const modelGroup = modelGroupRef.current;
        if (!modelGroup) return;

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
        const buildSmoothMeshing = buildSmoothMeshingStrength !== 'none';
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
                bbox: { minX: number; minY: number; boxW: number; boxH: number },
                data: Uint8ClampedArray
            ) => {
                const nearestSwatchIndex = buildNearestSwatchFinder(swatches);
                if (token !== buildTokenRef.current) return;
                const fullW = img.width;
                const fullH = img.height;
                const { minX, minY, boxW, boxH } = bbox;

                // Clear current model
                clearModel(modelGroup);

                const YIELD_MS = 12;
                let lastYield = performance.now();
                const meshBuildMetrics: E2ELayerBuildMetrics[] = [];
                let flatModelHeight: number | undefined;
                let fillerSummary: FillerSummary | null = null;
                const buildStepCount = Math.max(1, colorOrder.length + 1);
                const pushScanDetail = (label: string, progress: number) => {
                    pushBuildOverlayStep({
                        stepLabel: label,
                        stepIndex: 1,
                        stepCount: buildStepCount,
                        stepProgress: progress,
                    });
                };
                const pushLayerDetail = (
                    buildLayerIndex: number,
                    label: string,
                    progress: number
                ) => {
                    const stepProgress = clampProgress(progress);
                    pushBuildOverlayStep({
                        stepLabel: `Layer ${buildLayerIndex + 1} of ${colorOrder.length}: ${label}`,
                        stepIndex: Math.min(buildStepCount, buildLayerIndex + 2),
                        stepCount: buildStepCount,
                        stepProgress,
                    });
                    pushProgress(
                        progressInSpan(
                            (buildLayerIndex + 1) / buildStepCount,
                            1 / buildStepCount,
                            stepProgress
                        )
                    );
                };
                const meshProgressReporter =
                    (buildLayerIndex: number) => (progress: MeshProgress) => {
                        pushLayerDetail(
                            buildLayerIndex,
                            progress.label,
                            progressInSpan(0.35, 0.55, progress.progress)
                        );
                    };

                const cumulativeHeights: number[] = [];
                let runningHeight = 0;
                colorOrder.forEach((fi, pos) => {
                    const h = colorSliceHeights[fi] || 0;
                    runningHeight += pos === 0 ? Math.max(h, slicerFirstLayerHeight) : h;
                    cumulativeHeights[pos] = runningHeight;
                });

                const buildReliefLayerMeshes = async (
                    fillActiveMask: (
                        layerIndex: number,
                        topZ: number,
                        activePixels: Uint8Array,
                        y: number
                    ) => number,
                    options: { attachPreviewHexes: boolean; scaleTopZ: boolean }
                ) => {
                    const builtLayerMeshes: Array<THREE.Mesh | undefined> = new Array(
                        colorOrder.length
                    );
                    for (let i = 0; i < colorOrder.length; i++) {
                        if (token !== buildTokenRef.current) return false;
                        const swatchIdx = colorOrder[i];
                        if (!swatches[swatchIdx]) continue;
                        const colorHex = swatches[swatchIdx].hex;
                        const thickness =
                            i === 0
                                ? Math.max(
                                      colorSliceHeights[swatchIdx] || 0,
                                      slicerFirstLayerHeight
                                  )
                                : colorSliceHeights[swatchIdx] || 0;
                        if (thickness <= 0.0001) continue;

                        const baseZ = i === 0 ? 0 : cumulativeHeights[i - 1];
                        const topZ = options.scaleTopZ
                            ? baseZ + thickness * heightScale
                            : cumulativeHeights[i];

                        const activePixels = new Uint8Array(boxW * boxH);
                        let activeCount = 0;
                        for (let y = 0; y < boxH; y++) {
                            activeCount += fillActiveMask(i, topZ, activePixels, y);
                            pushLayerDetail(
                                i,
                                'Selecting active pixels',
                                progressInSpan(0, 0.35, (y + 1) / boxH)
                            );
                            if (performance.now() - lastYield > YIELD_MS) {
                                await new Promise((r) => requestAnimationFrame(r));
                                if (token !== buildTokenRef.current) return false;
                                lastYield = performance.now();
                            }
                        }
                        if (activeCount === 0) continue;

                        const generatedMesh = await (
                            buildSmoothMeshing ? generateSmoothMesh : generateGreedyMesh
                        )(activePixels, boxW, boxH, thickness, baseZ, pixelSize, heightScale, {
                            yieldIntervalMs: 8,
                            strength: buildSmoothMeshingStrength,
                            onProgress: meshProgressReporter(i),
                        });
                        meshBuildMetrics.push({
                            layerIndex: i,
                            swatchIndex: swatchIdx,
                            activePixelCount: activeCount,
                            vertexCount: generatedMesh.positions.length / 3,
                            triangleCount: generatedMesh.indices.length / 3,
                            metrics: generatedMesh.metrics,
                        });

                        const geom = createFlatShadedGeometry(
                            generatedMesh.positions,
                            generatedMesh.indices,
                            {
                                activePixels,
                                width: boxW,
                                height: boxH,
                                pixelSize,
                                topZ: (baseZ + thickness) * heightScale,
                                baseZ: baseZ * heightScale,
                                compactHeightfield: !buildSmoothMeshing,
                                smoothReliefStrength: buildSmoothMeshing
                                    ? buildSmoothMeshingStrength
                                    : undefined,
                            }
                        );
                        pushLayerDetail(i, 'Preparing preview geometry', 0.96);
                        const mat = new THREE.MeshStandardMaterial({
                            color: colorHex,
                            side: THREE.FrontSide,
                            metalness: 0,
                            roughness: 0.7,
                            flatShading: true,
                        });
                        const mesh = new THREE.Mesh(geom, mat);
                        mesh.userData.baseZ = baseZ;
                        mesh.userData.topZ = topZ;
                        if (options.attachPreviewHexes) {
                            mesh.userData.kromacutPreviewVirtualHex = colorHex;
                            mesh.userData.kromacutPreviewFilamentHex =
                                filamentSwatches?.[swatchIdx]?.hex ?? colorHex;
                        }
                        builtLayerMeshes[i] = mesh;
                        pushLayerDetail(i, 'Layer mesh complete', 1);

                        if (performance.now() - lastYield > YIELD_MS) {
                            await new Promise((r) => requestAnimationFrame(r));
                            if (token !== buildTokenRef.current) return false;
                            lastYield = performance.now();
                        }
                    }
                    for (const mesh of builtLayerMeshes) {
                        if (mesh) modelGroup.add(mesh);
                    }
                    return true;
                };

                if (autoPaintEnabled && autoPaintTotalHeight && autoPaintTotalHeight > 0) {
                    // === AUTO-PAINT MODE ===
                    const pixelHeightMap = new Float32Array(boxW * boxH);
                    const minimumSurfaceHeight =
                        autoPaintFinalStack?.palette.find(
                            (entry) => entry.surfaceEligible !== false
                        )?.height ??
                        cumulativeHeights[0] ??
                        0;

                    if (regionStackPlan) {
                        // Per-region stacks label pixels by target color below;
                        // each region's own stack sets its height.
                    } else if (multiHeadPlan && autoPaintFinalStack) {
                        // Analysis uses the final printable target assignments,
                        // including when enhanced matching is off. Preserve those
                        // surface heights while changing each pixel's filament path.
                        const maxHeight = cumulativeHeights[cumulativeHeights.length - 1];
                        const targets = createMultiHeadTargetHeightCache(
                            autoPaintFinalStack,
                            multiHeadPlan.colorLayerFilaments.keys(),
                            minimumSurfaceHeight,
                            maxHeight,
                            heightDithering && !preserveSeparation ? { layerHeight } : undefined
                        );
                        for (let y = 0; y < boxH; y++) {
                            for (let x = 0; x < boxW; x++) {
                                const source = ((minY + y) * fullW + minX + x) * 4;
                                if (!data[source + 3]) continue;
                                const key =
                                    (data[source] << 16) |
                                    (data[source + 1] << 8) |
                                    data[source + 2];
                                const height = targets.get(key);
                                if (height === undefined)
                                    throw new Error(translate('printing:multiHead.invalidPlan'));
                                pixelHeightMap[y * boxW + x] = height;
                            }
                            pushScanDetail(
                                'Mapping image colors to printable heights',
                                (y + 1) / boxH
                            );
                            if (performance.now() - lastYield > YIELD_MS) {
                                await new Promise((resolve) => requestAnimationFrame(resolve));
                                if (token !== buildTokenRef.current) return;
                                lastYield = performance.now();
                            }
                        }
                        quantizeHeightMap(pixelHeightMap, boxW, boxH, {
                            layerHeight,
                            slicerFirstLayerHeight,
                            minModelH: minimumSurfaceHeight,
                            maxModelH: maxHeight,
                            heightDithering: heightDithering && !preserveSeparation,
                            ditherLineWidth,
                            pixelSize,
                        });
                    } else if (enhancedColorMatch) {
                        // Pre-compute Lab + cumulative height for every virtual swatch
                        const swatchEntries: Array<{
                            lab: { L: number; a: number; b: number };
                            rgb: { r: number; g: number; b: number };
                            height: number;
                        }> = [];
                        for (let si = 0; si < swatches.length; si++) {
                            const entry = autoPaintFinalStack?.palette[si];
                            if (entry?.surfaceEligible === false) continue;
                            const rgb = hexToRGB(swatches[si].hex);
                            swatchEntries.push({
                                lab: entry
                                    ? {
                                          L: entry.predictedLab[0],
                                          a: entry.predictedLab[1],
                                          b: entry.predictedLab[2],
                                      }
                                    : srgbChannelsToLab(rgb[0], rgb[1], rgb[2]),
                                rgb: { r: rgb[0], g: rgb[1], b: rgb[2] },
                                height: cumulativeHeights[si] || 0,
                            });
                        }

                        // Pre-scan image luminance range for flat-zone sub-detail,
                        // and (in separation mode) the distinct image colors.
                        let imgMinLum = 1,
                            imgMaxLum = 0;
                        const sepColors = preserveSeparation
                            ? new Map<
                                  number,
                                  { lab: { L: number; a: number; b: number }; weight: number }
                              >()
                            : null;
                        for (let py = minY; py < minY + boxH; py++) {
                            for (let px = minX; px < minX + boxW; px++) {
                                const idx = (py * fullW + px) * 4;
                                if (data[idx + 3] === 0) continue;
                                const pr0 = data[idx],
                                    pg0 = data[idx + 1],
                                    pb0 = data[idx + 2];
                                const lum = getLuminance(pr0, pg0, pb0);
                                if (lum < imgMinLum) imgMinLum = lum;
                                if (lum > imgMaxLum) imgMaxLum = lum;
                                if (sepColors) {
                                    const key =
                                        ((pr0 & 0xff) << 16) | ((pg0 & 0xff) << 8) | (pb0 & 0xff);
                                    const existing = sepColors.get(key);
                                    if (existing) existing.weight++;
                                    else
                                        sepColors.set(key, {
                                            lab: srgbChannelsToLab(pr0, pg0, pb0),
                                            weight: 1,
                                        });
                                }
                            }
                        }
                        if (imgMaxLum <= imgMinLum) imgMaxLum = imgMinLum + 0.001;
                        const imgLumRange = imgMaxLum - imgMinLum;

                        const maxModelH = cumulativeHeights[cumulativeHeights.length - 1] || 1;
                        const minModelH = minimumSurfaceHeight;
                        const projectHeight = createHeightProjector(
                            swatchEntries,
                            imgMinLum,
                            imgLumRange,
                            minModelH,
                            maxModelH
                        );

                        // Separation mode: assign each distinct image color to a
                        // DISTINCT printable color through the shared mapper, so no
                        // two image colors collapse onto the same surface color.
                        const separationHeights = new Map<number, number>();
                        if (sepColors && sepColors.size > 0) {
                            const sepPalette = swatchEntries;
                            const keys = [...sepColors.keys()];
                            const sepTargets: WeightedLab[] = keys.map((key) => {
                                const c = sepColors.get(key)!;
                                return { L: c.lab.L, a: c.lab.a, b: c.lab.b, weight: c.weight };
                            });
                            const mapped = mapTargetsToPrintablePalette(sepPalette, sepTargets, {
                                preserveSeparation: true,
                                separationMaxDeltaE:
                                    autoPaintFinalStack?.settings.separationMaxDeltaE ??
                                    separationMaxDeltaE,
                            });
                            mapped.forEach((m, i) => {
                                separationHeights.set(
                                    keys[i],
                                    Math.max(minModelH, Math.min(maxModelH, m.projectedHeight))
                                );
                            });
                        }

                        // --- Pass 1: Compute per-color height targets ---
                        // Keep fractional targets until spatial dithering in Pass 2.
                        // Without dithering, preserve the shared mapper's discrete
                        // choices. With dithering, recover fractional targets only
                        // between adjacent layers around those choices. Otherwise
                        // this cache bypasses projection and makes dithering a no-op.
                        const colorHeightCache = autoPaintFinalStack
                            ? createFinalStackTargetHeightCache(
                                  autoPaintFinalStack.targetMappings,
                                  minModelH,
                                  maxModelH,
                                  heightDithering && !preserveSeparation
                                      ? { palette: autoPaintFinalStack.palette, layerHeight }
                                      : undefined
                              )
                            : new Map<number, number>();
                        for (const [key, height] of separationHeights) {
                            if (!colorHeightCache.has(key)) colorHeightCache.set(key, height);
                        }

                        for (let py = minY; py < minY + boxH; py++) {
                            for (let px = minX; px < minX + boxW; px++) {
                                const idx = (py * fullW + px) * 4;
                                const a = data[idx + 3];
                                const mapIdx = (py - minY) * boxW + (px - minX);
                                if (a === 0) {
                                    pixelHeightMap[mapIdx] = 0;
                                    continue;
                                }

                                const pr = data[idx],
                                    pg = data[idx + 1],
                                    pb = data[idx + 2];
                                const cacheKey =
                                    ((pr & 0xff) << 16) | ((pg & 0xff) << 8) | (pb & 0xff);
                                const cached = colorHeightCache.get(cacheKey);
                                if (cached !== undefined) {
                                    pixelHeightMap[mapIdx] = cached;
                                    continue;
                                }

                                const targetHeight = projectHeight(pr, pg, pb);
                                pixelHeightMap[mapIdx] = targetHeight;
                                colorHeightCache.set(cacheKey, targetHeight);
                            }
                            pushScanDetail(
                                'Mapping image colors to printable heights',
                                (py - minY + 1) / boxH
                            );
                            pushProgress(
                                layeredBuildScanProgress(py - minY, boxH, colorOrder.length)
                            );
                        }

                        quantizeHeightMap(pixelHeightMap, boxW, boxH, {
                            layerHeight,
                            slicerFirstLayerHeight,
                            minModelH,
                            maxModelH,
                            heightDithering: heightDithering && !preserveSeparation,
                            ditherLineWidth,
                            pixelSize,
                        });
                    } else {
                        // === STANDARD: Luminance-based mapping ===
                        // First, find the luminance range of the image
                        let minLum = 1,
                            maxLum = 0;
                        for (let py = minY; py < minY + boxH; py++) {
                            for (let px = minX; px < minX + boxW; px++) {
                                const idx = (py * fullW + px) * 4;
                                const a = data[idx + 3];
                                if (a > 0) {
                                    const lum = getLuminance(
                                        data[idx],
                                        data[idx + 1],
                                        data[idx + 2]
                                    );
                                    minLum = Math.min(minLum, lum);
                                    maxLum = Math.max(maxLum, lum);
                                }
                            }
                        }
                        if (maxLum <= minLum) maxLum = minLum + 0.001;

                        for (let py = minY; py < minY + boxH; py++) {
                            for (let px = minX; px < minX + boxW; px++) {
                                const idx = (py * fullW + px) * 4;
                                const a = data[idx + 3];
                                const mapIdx = (py - minY) * boxW + (px - minX);
                                if (a === 0) {
                                    pixelHeightMap[mapIdx] = 0;
                                    continue;
                                }

                                const lum = getLuminance(data[idx], data[idx + 1], data[idx + 2]);
                                const normalizedLum = (lum - minLum) / (maxLum - minLum);

                                const firstLayerH = Math.max(
                                    minimumSurfaceHeight,
                                    slicerFirstLayerHeight,
                                    colorSliceHeights[colorOrder[0]] || slicerFirstLayerHeight
                                );
                                let pixelHeight =
                                    firstLayerH +
                                    normalizedLum * (autoPaintTotalHeight - firstLayerH);

                                // Snap to layer height grid
                                if (layerHeight > 0) {
                                    const delta = Math.max(0, pixelHeight - slicerFirstLayerHeight);
                                    pixelHeight =
                                        slicerFirstLayerHeight +
                                        Math.round(delta / layerHeight) * layerHeight;
                                    pixelHeight = Math.max(minimumSurfaceHeight, pixelHeight);
                                }

                                pixelHeightMap[mapIdx] = pixelHeight;
                            }
                            pushScanDetail(
                                'Mapping image luminance to printable heights',
                                (py - minY + 1) / boxH
                            );
                            pushProgress(
                                layeredBuildScanProgress(py - minY, boxH, colorOrder.length)
                            );
                        }
                    }

                    if (flatPaint || regionStackPlan) {
                        // === SLAB LAYOUTS: several filaments side by side per layer ===
                        // Flat Paint face-down reverses and mirrors each color stack
                        // under a clear carrier. Face-up keeps the normal stack order,
                        // does not mirror it, and fills beneath shorter columns.
                        // Per-region stacks give each target color its own stack,
                        // in relief or in either Flat Paint orientation.
                        const flatPaintOrientation = flatPaintFaceUp ? 'face-up' : 'face-down';
                        const carrierThickness = Math.max(slicerFirstLayerHeight, layerHeight);
                        let labelGrid: Uint16Array;
                        let layout: ReturnType<typeof buildFlatPaintLayout>;
                        if (regionStackPlan) {
                            const orientation = flatPaint ? flatPaintOrientation : 'relief';
                            labelGrid = orientFlatPaintLayerCounts(
                                regionStackLabels({
                                    plan: regionStackPlan,
                                    data,
                                    imageWidth: fullW,
                                    minX,
                                    minY,
                                    width: boxW,
                                    height: boxH,
                                }),
                                boxW,
                                boxH,
                                orientation === 'face-down' ? 'face-down' : 'face-up'
                            );
                            const regionLayout = (withFiller: boolean) =>
                                buildRegionStackLayout({
                                    plan: regionStackPlan,
                                    labels: labelGrid,
                                    orientation,
                                    carrierThickness,
                                    filler:
                                        withFiller && filler
                                            ? {
                                                  hex: filler.hex,
                                                  key: filler.filamentId,
                                                  hiddenLayers: filler.hiddenLayers,
                                              }
                                            : undefined,
                                });
                            layout = regionLayout(true);
                            if (filler) {
                                fillerSummary = summarizeLayoutFiller(
                                    filler.filamentId,
                                    layout,
                                    regionLayout(false),
                                    layerHeight,
                                    regionStackPlan.maxFilamentsPerLayer
                                );
                            }
                        } else {
                            const rawCounts = flatPaintFaceUp
                                ? heightMapToLayerCounts(pixelHeightMap, cumulativeHeights)
                                : heightMapToFlatPaintLayerCounts(
                                      pixelHeightMap,
                                      cumulativeHeights,
                                      layerHeight
                                  );
                            labelGrid = orientFlatPaintLayerCounts(
                                rawCounts,
                                boxW,
                                boxH,
                                flatPaintOrientation
                            );
                            const flatLayout = (withFiller: boolean) =>
                                buildFlatPaintLayout({
                                    layerCounts: labelGrid,
                                    width: boxW,
                                    height: boxH,
                                    layerCount: colorOrder.length,
                                    layerHeight,
                                    carrierThickness,
                                    orientation: flatPaintOrientation,
                                    firstLayerThickness: carrierThickness,
                                    layerVirtualHexes: colorOrder.map(
                                        (swatchIdx) => swatches[swatchIdx]?.hex ?? '#888888'
                                    ),
                                    layerFilamentHexes: colorOrder.map(
                                        (swatchIdx) =>
                                            (filamentSwatches?.[swatchIdx] ?? swatches[swatchIdx])
                                                ?.hex ?? '#888888'
                                    ),
                                    layerFilamentIds: autoPaintFinalStack
                                        ? colorOrder.map(
                                              (swatchIdx) =>
                                                  autoPaintFinalStack.layers[swatchIdx]
                                                      ?.filamentId ?? ''
                                          )
                                        : undefined,
                                    filler: withFiller ? filler : undefined,
                                });
                            layout = flatLayout(true);
                            if (filler) {
                                fillerSummary = summarizeLayoutFiller(
                                    filler.filamentId,
                                    layout,
                                    flatLayout(false),
                                    layerHeight
                                );
                            }
                        }

                        const partCount = Math.max(1, layout.parts.length);
                        flatModelHeight = layout.totalHeight;
                        const scanSpanEnd = 1 / (colorOrder.length + 1);
                        const pushPartDetail = (
                            partIndex: number,
                            label: string,
                            progress: number
                        ) => {
                            const stepProgress = clampProgress(progress);
                            pushBuildOverlayStep({
                                stepLabel: `${regionStackPlan ? 'Region stack' : 'Flat Paint'} mesh part ${partIndex + 1} of ${partCount}: ${label}`,
                                stepIndex: Math.min(partCount + 1, partIndex + 2),
                                stepCount: partCount + 1,
                                stepProgress,
                            });
                            pushProgress(
                                progressInSpan(
                                    scanSpanEnd,
                                    1 - scanSpanEnd,
                                    (partIndex + stepProgress) / partCount
                                )
                            );
                        };

                        const meshFlatMask = await createFlatPaintMesher(
                            labelGrid,
                            boxW,
                            boxH,
                            pixelSize,
                            buildSmoothMeshingStrength
                        );
                        if (token !== buildTokenRef.current) return;
                        const flatMeshCache = new WeakMap<Uint8Array, Promise<MeshData>>();
                        const partIdxForProgress = (part: (typeof layout.parts)[number]) =>
                            layout.parts.indexOf(part);
                        const getFlatMaskMesh = (part: (typeof layout.parts)[number]) => {
                            const cached = flatMeshCache.get(part.mask);
                            if (cached) return cached;

                            const promise = meshFlatMask(part.mask, {
                                yieldIntervalMs: 8,
                                onProgress: (progress: MeshProgress) => {
                                    pushPartDetail(
                                        partIdxForProgress(part),
                                        progress.label,
                                        progressInSpan(0, 0.9, progress.progress)
                                    );
                                },
                            });
                            flatMeshCache.set(part.mask, promise);
                            return promise;
                        };

                        for (let partIdx = 0; partIdx < layout.parts.length; partIdx++) {
                            const part = layout.parts[partIdx];
                            if (token !== buildTokenRef.current) return;
                            if (part.activeCount === 0) continue;

                            // Reuse the shared XY tessellation at each slab Z range.
                            const generatedMesh = remapMeshZRange(
                                await getFlatMaskMesh(part),
                                part.baseZ,
                                part.topZ,
                                heightScale
                            );
                            meshBuildMetrics.push({
                                layerIndex: partIdx,
                                swatchIndex: part.classIndex,
                                activePixelCount: part.activeCount,
                                vertexCount: generatedMesh.positions.length / 3,
                                triangleCount: generatedMesh.indices.length / 3,
                                metrics: generatedMesh.metrics,
                            });

                            const geom = createFlatShadedGeometry(
                                generatedMesh.positions,
                                generatedMesh.indices,
                                {
                                    activePixels: part.mask,
                                    width: boxW,
                                    height: boxH,
                                    pixelSize,
                                    topZ: part.topZ * heightScale,
                                    compactHeightfield: false,
                                }
                            );
                            const isCarrier = part.kind === 'carrier';
                            const mat = new THREE.MeshStandardMaterial({
                                color: part.previewHex,
                                side: THREE.FrontSide,
                                metalness: 0,
                                roughness: isCarrier ? 0.3 : 0.7,
                                flatShading: true,
                                transparent: isCarrier,
                                opacity: isCarrier ? 0.3 : 1,
                            });

                            const mesh = new THREE.Mesh(geom, mat);
                            // Store slab Z range for the preview slider
                            mesh.userData.baseZ = part.baseZ;
                            mesh.userData.topZ = part.topZ;
                            mesh.userData.kromacutFlatPaintHeightScale = heightScale;
                            // Export metadata: one 3MF object per physical filament
                            mesh.userData.kromacutExportGroup = part.exportGroup;
                            mesh.userData.kromacutFilamentHex = part.filamentHex;
                            mesh.userData.kromacutMaterialKey = part.exportGroup;
                            mesh.userData.kromacutPartName = part.partName;
                            // Preview-only color-mode toggle (never read by export).
                            mesh.userData.kromacutPreviewVirtualHex = part.previewHex;
                            mesh.userData.kromacutPreviewFilamentHex = part.filamentHex;
                            modelGroup.add(mesh);
                            pushPartDetail(partIdx, 'Part mesh complete', 1);

                            if (performance.now() - lastYield > YIELD_MS) {
                                await new Promise((r) => requestAnimationFrame(r));
                                if (token !== buildTokenRef.current) return;
                                lastYield = performance.now();
                            }
                        }

                        // The preview keeps one part per class for its colors.
                        // Export meshes each filament as one stepped solid:
                        // touching shells make slicers trace walls.
                        const exportParts = layout.parts;
                        const exportGrid = labelGrid;
                        const exportStrength = buildSmoothMeshingStrength;
                        const exportHeightScale = heightScale;
                        // Timers keep yielding while the window is hidden. Each
                        // yield can wait for a preview frame, so yield rarely.
                        const exportYield = {
                            yieldIntervalMs: 100,
                            onYield: () => new Promise<void>((r) => setTimeout(r, 0)),
                        };
                        const buildExportMeshes: BuildExportMeshes = async (onProgress) => {
                            const meshSolid = await createFlatPaintSolidMesher(
                                exportGrid,
                                boxW,
                                boxH,
                                pixelSize,
                                exportStrength,
                                exportYield
                            );
                            const columns = layoutFilamentColumns(exportParts, boxW * boxH);
                            const levels = columns.heights.map(
                                (height) => height * exportHeightScale
                            );
                            onProgress?.(1);
                            // Each solid is made as the export writes its object
                            // and dropped after, so one is in memory at a time.
                            // The last one also lets the tessellation and columns go.
                            let shared:
                                | {
                                      meshSolid: typeof meshSolid;
                                      profiles: Int32Array;
                                      levels: number[];
                                  }
                                | undefined = { meshSolid, profiles: columns.profiles, levels };
                            let unmade = columns.filaments.length;
                            return columns.filaments.map((filament) => {
                                const exportMesh = new THREE.Mesh();
                                exportMesh.userData.kromacutExportGroup = filament.exportGroup;
                                exportMesh.userData.kromacutFilamentHex = filament.filamentHex;
                                exportMesh.userData.kromacutMaterialKey = filament.exportGroup;
                                exportMesh.userData.kromacutPartName = filament.partName;
                                // Self-contacts keep a vertex per side.
                                exportMesh.userData.kromacutPreserveVertexIndices = true;
                                const loadGeometry: LoadExportGeometry = async (onMeshProgress) => {
                                    if (!shared) throw new Error('Export solids already made');
                                    const data = await shared.meshSolid(
                                        {
                                            levels: shared.levels,
                                            profiles: shared.profiles,
                                            runs: filament.runs,
                                        },
                                        {
                                            ...exportYield,
                                            onProgress: (progress) =>
                                                onMeshProgress?.(progress.progress),
                                        }
                                    );
                                    if (--unmade === 0) shared = undefined;
                                    return data;
                                };
                                exportMesh.userData[KROMACUT_LOAD_EXPORT_GEOMETRY] = loadGeometry;
                                return exportMesh;
                            });
                        };
                        modelGroup.userData[KROMACUT_BUILD_EXPORT_MESHES] = buildExportMeshes;
                    } else if (multiHeadPlan) {
                        let fillerVolume = 0;
                        let totalVolume = 0;
                        let fillerAlsoVisible = false;
                        for await (const part of generateMultiHeadMeshes({
                            plan: multiHeadPlan,
                            data,
                            imageWidth: fullW,
                            minX,
                            minY,
                            width: boxW,
                            height: boxH,
                            pixelHeights: pixelHeightMap,
                            pixelSize,
                            heightScale,
                            strength: buildSmoothMeshingStrength,
                            yieldIntervalMs: 8,
                            onYield: () =>
                                new Promise((resolve) => requestAnimationFrame(() => resolve())),
                            isCurrent: () => token === buildTokenRef.current,
                            onLayerProgress: (layer, progress) =>
                                pushLayerDetail(layer, progress.label, progress.progress),
                            fillerLayers: filler?.colorLayers,
                        })) {
                            if (token !== buildTokenRef.current) {
                                part.mesh.geometry.dispose();
                                (part.mesh.material as THREE.Material).dispose();
                                return;
                            }
                            modelGroup.add(part.mesh);
                            meshBuildMetrics.push({
                                layerIndex: part.layerIndex,
                                swatchIndex: part.layerIndex,
                                activePixelCount: part.activePixelCount,
                                vertexCount: part.mesh.geometry.getAttribute('position').count,
                                triangleCount: (part.mesh.geometry.index?.count ?? 0) / 3,
                                metrics: part.metrics,
                            });
                            if (filler) {
                                const volume =
                                    part.activePixelCount *
                                    (part.mesh.userData.topZ - part.mesh.userData.baseZ);
                                totalVolume += volume;
                                if (part.filler) fillerVolume += volume;
                                else if (
                                    normalizeHexColorValue(part.mesh.userData.kromacutFilamentHex, '') ===
                                    filler.hex
                                ) {
                                    fillerAlsoVisible = true;
                                }
                            }
                        }
                        if (filler) {
                            fillerSummary = {
                                filamentId: filler.filamentId,
                                share: totalVolume > 0 ? fillerVolume / totalVolume : 0,
                                swapDelta: filler.swapDelta ?? 0,
                                toolChangeDelta: filler.toolChangeDelta ?? 0,
                                alsoVisible: fillerAlsoVisible,
                                multiHead: true,
                                ...(filler.noFreeHead ? { noFreeHead: true } : {}),
                            };
                        }
                    } else {
                        if (filler) {
                            // Shared swap sequence: the bottom layers under every
                            // column print in the filler.
                            const sharedLayers = Math.min(
                                filler.sharedLayers ?? 0,
                                cumulativeHeights.length
                            );
                            const fillerTop =
                                sharedLayers > 0 ? cumulativeHeights[sharedLayers - 1] : 0;
                            let fillerVolume = 0;
                            let totalVolume = 0;
                            for (const height of pixelHeightMap) {
                                if (!(height > 0)) continue;
                                totalVolume += height;
                                fillerVolume += Math.min(height, fillerTop);
                            }
                            fillerSummary = {
                                filamentId: filler.filamentId,
                                share: totalVolume > 0 ? fillerVolume / totalVolume : 0,
                                // Absorbed runs or a filler that is also the next
                                // filament can make this 0 or negative.
                                swapDelta: sharedLayers > 0 ? (filler.swapDelta ?? 0) : 0,
                                alsoVisible: !!autoPaintFinalStack?.layers.some(
                                    (layer, index) =>
                                        index >= sharedLayers &&
                                        layer.filamentId === filler.filamentId
                                ),
                                sharedSwap: true,
                            };
                        }
                        const ok = await buildReliefLayerMeshes(
                            (_layerIndex, topZ, activePixels, y) => {
                                let count = 0;
                                const flippedRow = (boxH - 1 - y) * boxW;
                                for (let x = 0; x < boxW; x++) {
                                    const pixelHeight = pixelHeightMap[y * boxW + x];
                                    if (
                                        pixelHeight > 0 &&
                                        pixelHeight >= topZ - LAYER_ACTIVATION_EPSILON
                                    ) {
                                        activePixels[flippedRow + x] = 1;
                                        count++;
                                    }
                                }
                                return count;
                            },
                            { attachPreviewHexes: true, scaleTopZ: false }
                        );
                        if (!ok) return;
                    }
                } else {
                    // === STANDARD MODE ===
                    const layerIndexBySwatch = new Int32Array(swatches.length).fill(-1);
                    colorOrder.forEach((swatchIdx, pos) => {
                        if (swatchIdx >= 0 && swatchIdx < layerIndexBySwatch.length) {
                            layerIndexBySwatch[swatchIdx] = pos;
                        }
                    });

                    // Precompute each pixel's swatch layer position once.
                    const pixelLayerPos = new Int16Array(boxW * boxH).fill(-1);

                    for (let y = 0; y < boxH; y++) {
                        const rowOffset = (minY + y) * fullW;
                        const flippedRowOffset = (boxH - 1 - y) * boxW;

                        for (let x = 0; x < boxW; x++) {
                            const idx = (rowOffset + minX + x) * 4;
                            if (data[idx + 3] === 0) continue;

                            const sIdx = nearestSwatchIndex(
                                data[idx],
                                data[idx + 1],
                                data[idx + 2]
                            );
                            if (sIdx === -1) continue;

                            pixelLayerPos[flippedRowOffset + x] = layerIndexBySwatch[sIdx];
                        }

                        pushScanDetail('Reading image color layers', (y + 1) / boxH);
                        pushProgress(layeredBuildScanProgress(y, boxH, colorOrder.length));
                        if (performance.now() - lastYield > YIELD_MS) {
                            await new Promise((r) => requestAnimationFrame(r));
                            if (token !== buildTokenRef.current) return;
                            lastYield = performance.now();
                        }
                    }

                    const ok = await buildReliefLayerMeshes(
                        (layerIndex, _topZ, activePixels, y) => {
                            let count = 0;
                            const rowOffset = y * boxW;
                            for (let x = 0; x < boxW; x++) {
                                if (pixelLayerPos[rowOffset + x] >= layerIndex) {
                                    activePixels[rowOffset + x] = 1;
                                    count++;
                                }
                            }
                            return count;
                        },
                        { attachPreviewHexes: false, scaleTopZ: true }
                    );
                    if (!ok) return;
                }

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
                modelGroup.userData.kromacutStlUnavailable =
                    flatPaint || !!multiHeadPlan || !!regionStackPlan;
                modelGroup.userData[KROMACUT_SOURCE_IMAGE] = canvasSourceImage(img);
                onFillerSummaryRef.current?.(autoPaintEnabled ? fillerSummary : null);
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
                let minX = w,
                    minY = h,
                    maxX = 0,
                    maxY = 0;
                for (let y = 0; y < h; y++) {
                    for (let x = 0; x < w; x++) {
                        const a = imgd[(y * w + x) * 4 + 3];
                        if (a > 0) {
                            if (x < minX) minX = x;
                            if (y < minY) minY = y;
                            if (x > maxX) maxX = x;
                            if (y > maxY) maxY = y;
                        }
                    }
                }
                if (maxX < minX || maxY < minY) {
                    minX = 0;
                    minY = 0;
                    maxX = w - 1;
                    maxY = h - 1;
                }
                const boxW = maxX - minX + 1;
                const boxH = maxY - minY + 1;
                const bbox = { minX, minY, boxW, boxH };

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
                setModelDimensions(null);
                setMaxModelHeight(0);
                setPreviewMinHeight(0);
                setPreviewHeight(null);
                const error = buildError instanceof Error ? buildError.message : String(buildError);
                setBuildError(error);
                updateE2EBuild({
                    status: 'failed',
                    error,
                    elapsedMs: performance.now() - buildStartedAt,
                });
                requestRender();
                finishCurrentBuild();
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
        clearWireframeOverlay,
        rebuildWireframeOverlay,
        onBuildStarted,
        sceneReady,
    ]);

    const currentBuildOverlayStep =
        buildOverlayStep ?? getBuildOverlayStep(buildProgress, colorOrder.length, autoPaintEnabled);
    const previewHeightLabel =
        previewHeight !== null && previewMinHeight > 0.0001
            ? `${previewMinHeight.toFixed(2)} - ${previewHeight.toFixed(2)} mm`
            : `${(previewHeight ?? 0).toFixed(2)} mm`;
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

    return (
        <div className="w-full h-full relative" ref={mountRef}>
            {buildError && (
                <div
                    role="alert"
                    data-testid="model-build-error"
                    className="absolute top-4 left-4 right-4 z-10 rounded-md border border-destructive/50 bg-background/95 p-4 text-sm break-words"
                >
                    <p className="font-semibold text-destructive">{t('threeDView.buildFailed')}</p>
                    <p className="mt-1 text-muted-foreground">
                        {t('threeDView.buildFailedDetails', { error: buildError })}
                    </p>
                </div>
            )}
            {isBuilding && (
                <ProgressOverlay
                    title={
                        activeBuildSmoothMeshingStrength !== 'none'
                            ? t('threeDView.generatingSmoothMesh')
                            : t('threeDView.generatingMesh')
                    }
                    stepLabel={translateRuntimeMessage(currentBuildOverlayStep.stepLabel)}
                    stepIndex={currentBuildOverlayStep.stepIndex}
                    stepCount={currentBuildOverlayStep.stepCount}
                    stepProgress={currentBuildOverlayStep.stepProgress}
                    progress={buildProgress}
                />
            )}
            {(modelDimensions || topLeftAccessory) && (
                <div className="pointer-events-none absolute top-2 left-2 right-2 z-10 flex flex-wrap items-center gap-2">
                    {modelDimensions && (
                        <div
                            className="px-2 py-1 rounded-full bg-primary/10 text-primary text-xs font-mono font-semibold"
                            aria-hidden
                        >
                            {t('threeDView.modelDimensions', {
                                width: modelDimensions.width.toFixed(1),
                                height: modelDimensions.height.toFixed(1),
                                depth: modelDimensions.depth.toFixed(1),
                            })}
                            {slabLayout &&
                                ` ${t('autoPaintTab.physicalLayers', { count: flatPreviewHeights.length - 1 })}`}
                        </div>
                    )}
                    {topLeftAccessory && (
                        <div className="pointer-events-auto">{topLeftAccessory}</div>
                    )}
                </div>
            )}
            {/* Layer Preview Slider */}
            {!isBuilding && maxModelHeight > 0 && previewHeight !== null && (
                <div className="absolute bottom-2 left-4 right-4 bg-background/90 backdrop-blur-sm border border-border/50 rounded-md px-3 py-1.5 shadow-lg z-10">
                    <div className="flex items-center gap-2.5">
                        <Layers className="w-3.5 h-3.5 text-primary flex-shrink-0" />
                        <div className="flex-1 space-y-0.5">
                            <div className="flex items-center justify-between text-[11px] leading-none">
                                <span className="text-muted-foreground font-medium">
                                    {t('threeDView.layerPreview')}
                                </span>
                                <span className="text-foreground font-mono font-semibold">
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
                                                height: hoveredSegment.segment.startHeight.toFixed(
                                                    2
                                                ),
                                            })}
                                        </div>
                                        <div className="mt-1 flex items-center gap-1.5 font-mono text-[11px] font-semibold">
                                            <span
                                                className="h-2.5 w-2.5 rounded-full border border-border/70 shadow-sm"
                                                style={{
                                                    backgroundColor: hoveredSegment.segment.color,
                                                }}
                                            />
                                            <span>{hoveredSegment.segment.color}</span>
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
                                        className="relative h-1.5 w-full grow rounded-full bg-primary/15"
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
                                                            title={
                                                                active
                                                                    ? undefined
                                                                    : t(
                                                                          segment.isBase
                                                                              ? 'threeDView.startSegment'
                                                                              : 'threeDView.swapSegment',
                                                                          {
                                                                              layer: segment.transitionLayer,
                                                                              color: segment.color,
                                                                              height: segment.startHeight.toFixed(
                                                                                  2
                                                                              ),
                                                                          }
                                                                      )
                                                            }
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
                                            height: previewMinHeight.toFixed(2),
                                        })}
                                        className="block h-3.5 w-3.5 rounded-full border border-primary/70 bg-background shadow transition-colors hover:shadow-md focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-offset-2"
                                    />
                                    <SliderPrimitive.Thumb
                                        aria-label={t('threeDView.previewTopLayerCutoff')}
                                        onKeyDown={(event) =>
                                            handleReliefPreviewKeyDown(event, true)
                                        }
                                        aria-valuetext={t('threeDView.height', {
                                            height: previewHeight.toFixed(2),
                                        })}
                                        className="block h-3.5 w-3.5 rounded-full border border-primary/70 bg-background shadow transition-colors hover:shadow-md focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-offset-2"
                                    />
                                </SliderPrimitive.Root>
                            </div>
                            <div className="flex justify-between text-[8px] leading-none text-muted-foreground">
                                <span>{t('threeDView.base0')}</span>
                                <span>
                                    {t('threeDView.topHeight', {
                                        height: maxModelHeight.toFixed(2),
                                    })}
                                </span>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
