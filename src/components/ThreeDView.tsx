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
    type BuildExportMeshes,
    type LoadExportGeometry,
} from '../lib/export3mf';
import {
    createFinalStackTargetHeightCache,
    mapTargetsToPrintablePalette,
    type WeightedLab,
} from '../lib/autoPaint';
import { clampProgress, layeredBuildScanProgress, progressInSpan } from '../lib/progress';
import { applyPreviewRenderMode, createPreviewMaterialBaselines } from '../lib/previewRenderMode';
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
import ProgressOverlay from './ProgressOverlay';
import { printableFirstLayerHeight, printLayerStartingAt } from '../lib/colorSliceHeight';

interface ThreeDViewProps {
    imageSrc?: string | null;
    imageCanvas: HTMLCanvasElement | null;
    baseSliceHeight: number; // mm
    layerHeight: number; // mm (granularity)
    slicerFirstLayerHeight?: number; // mm
    colorSliceHeights: number[]; // per color height increments (mm)
    colorOrder: number[]; // ordering (indices into swatches)
    swatches: { hex: string; a: number }[]; // filtered (non-transparent) swatches in original order
    filamentSwatches?: { hex: string; a: number }[]; // physical filament colors for preview/export overlays
    pixelSize?: number; // mm per pixel horizontally (X & Z). Default 0.01 => 100px = 1mm
    heightScale?: number; // vertical exaggeration (1 = real scale)
    stepped?: boolean; // if true, flatten each cell to a uniform height (square plateaus instead of spikes)
    pixelColumns?: boolean; // if true, final build uses one plateau per image pixel (rectangular towers)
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
}

// Convert hex color to RGB tuple
function hexToRGB(hex: string): [number, number, number] {
    const h = hex.replace(/^#/, '');
    const r = parseInt(h.slice(0, 2), 16) || 0;
    const g = parseInt(h.slice(2, 4), 16) || 0;
    const b = parseInt(h.slice(4, 6), 16) || 0;
    return [r, g, b];
}

// Calculate perceived luminance (0-1 range)
function getLuminance(r: number, g: number, b: number): number {
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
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

function clearLastMeshRef(modelGroup: THREE.Object3D) {
    // Export geometry belongs to the cleared build.
    delete modelGroup.userData[KROMACUT_BUILD_EXPORT_MESHES];
    if (typeof window === 'undefined') return;
    (window as unknown as { __KROMACUT_LAST_MESH?: THREE.Object3D }).__KROMACUT_LAST_MESH =
        undefined;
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
    baseSliceHeight,
    layerHeight,
    slicerFirstLayerHeight: requestedFirstLayerHeight = 0,
    colorSliceHeights,
    colorOrder,
    swatches,
    filamentSwatches,
    pixelSize = 0.01,
    heightScale = 1,
    stepped = false,
    pixelColumns = true,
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
}: ThreeDViewProps) {
    // Build on the printable first layer, so geometry, the layer slider and the
    // transition list share the grid that the exported 3MF gives the slicer (#195).
    const slicerFirstLayerHeight = printableFirstLayerHeight(
        layerHeight,
        requestedFirstLayerHeight
    );
    const { t } = useTranslation('printing');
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
    const {
        sceneRef,
        controlsRef,
        modelGroupRef,
        materialRef,
        requestRender,
        switchCamera,
        frameModel,
        sceneReady,
    } = useThreeScene(mountRef, setIsBuilding, active);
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
    const buildTokenRef = useRef(0);
    const debounceTimerRef = useRef<number | null>(null);
    const lastRebuildRef = useRef<number>(rebuildSignal);
    const lastImageSrcRef = useRef<string | null | undefined>(imageSrc);

    useEffect(() => {
        return () => {
            if (debounceTimerRef.current !== null) {
                window.clearTimeout(debounceTimerRef.current);
                debounceTimerRef.current = null;
            }
        };
    }, []);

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

        if (!imageSrc || !imageCanvas) {
            setBuildError(null);
            buildTokenRef.current++;
            if (debounceTimerRef.current !== null) {
                window.clearTimeout(debounceTimerRef.current);
                debounceTimerRef.current = null;
            }
            clearWireframeOverlay();
            modelGroup.clear();
            clearLastMeshRef(modelGroup);
            setIsBuilding(false);
            setModelDimensions(null);
            setMaxModelHeight(0);
            setPreviewMinHeight(0);
            setPreviewHeight(null);
            requestRender();
            acknowledgeRejectedBuild();
            return;
        }

        if (imageChanged) {
            setBuildError(null);
            buildTokenRef.current++;
            if (debounceTimerRef.current !== null) {
                window.clearTimeout(debounceTimerRef.current);
                debounceTimerRef.current = null;
            }
            clearWireframeOverlay();
            modelGroup.clear();
            clearLastMeshRef(modelGroup);
            setIsBuilding(false);
            setModelDimensions(null);
            setMaxModelHeight(0);
            setPreviewMinHeight(0);
            setPreviewHeight(null);
            requestRender();
        }

        if (!rebuildRequested) return;

        lastRebuildRef.current = rebuildSignal;

        // Don't build if there are no layers configured
        if (!colorOrder || colorOrder.length === 0 || !swatches || swatches.length === 0) {
            buildTokenRef.current++;
            if (debounceTimerRef.current !== null) {
                window.clearTimeout(debounceTimerRef.current);
                debounceTimerRef.current = null;
            }
            clearWireframeOverlay();
            modelGroup.clear();
            clearLastMeshRef(modelGroup);
            setIsBuilding(false);
            onBuildStarted?.();
            return;
        }

        const buildSmoothMeshingStrength = smoothMeshingStrength;
        const buildSmoothMeshing = buildSmoothMeshingStrength !== 'none';

        // The build signal already guards against incidental rerenders. Every
        // explicit Build must regenerate geometry and reset the inspection cut,
        // even with identical settings (including after a development update).
        // Coalesce rapidly repeated build requests.
        if (debounceTimerRef.current !== null) window.clearTimeout(debounceTimerRef.current);
        const token = ++buildTokenRef.current;
        setActiveBuildSmoothMeshingStrength(buildSmoothMeshingStrength);
        debounceTimerRef.current = window.setTimeout(() => {
            debounceTimerRef.current = null;
            const buildStartedAt = performance.now();
            // mark that a build is in progress for the overlay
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
                settings: {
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
                },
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
                clearWireframeOverlay();
                modelGroup.clear();
                clearLastMeshRef(modelGroup);

                const YIELD_MS = 12;
                let lastYield = performance.now();
                const meshBuildMetrics: E2ELayerBuildMetrics[] = [];
                let flatModelHeight: number | undefined;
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

                if (autoPaintEnabled && autoPaintTotalHeight && autoPaintTotalHeight > 0) {
                    // === AUTO-PAINT MODE ===

                    // Build layers from the colorSliceHeights
                    const cumulativeHeights: number[] = [];
                    let running = 0;
                    colorOrder.forEach((fi, pos) => {
                        const h = colorSliceHeights[fi] || 0;
                        const eff = pos === 0 ? Math.max(h, slicerFirstLayerHeight) : h;
                        running += eff;
                        cumulativeHeights[pos] = running;
                    });

                    // Precompute pixel height map (same size as image crop)
                    // This avoids recomputing per-layer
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
                            heightDithering && !preserveSeparation
                                ? { layerHeight }
                                : undefined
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
                                if (height === undefined) throw new Error(translate('printing:multiHead.invalidPlan'));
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
                        // === ENHANCED: Polyline projection in Lab color space ===
                        // The virtual swatches trace a path (polyline) through
                        // CIE-Lab space, parameterized by height.  For each image
                        // pixel we find the nearest point on this polyline via
                        // segment projection, yielding a continuous height that
                        // varies smoothly even among similar colors.
                        //
                        // Flat zones (consecutive identical-color swatches from
                        // the same filament) are collapsed into single nodes with
                        // a height *range*.  Within these ranges we fall back to
                        // luminance-based sub-detail, preserving surface texture
                        // without affecting color accuracy (the printed color is
                        // constant across the flat zone).

                        // Inline sRGB -> Lab conversion helper
                        const toLab = (
                            sr: number,
                            sg: number,
                            sb: number
                        ): { L: number; a: number; b: number } => {
                            let rr = sr / 255,
                                gg = sg / 255,
                                bb = sb / 255;
                            rr = rr > 0.04045 ? Math.pow((rr + 0.055) / 1.055, 2.4) : rr / 12.92;
                            gg = gg > 0.04045 ? Math.pow((gg + 0.055) / 1.055, 2.4) : gg / 12.92;
                            bb = bb > 0.04045 ? Math.pow((bb + 0.055) / 1.055, 2.4) : bb / 12.92;
                            rr *= 100;
                            gg *= 100;
                            bb *= 100;
                            let x = rr * 0.4124564 + gg * 0.3575761 + bb * 0.1804375;
                            let y = rr * 0.2126729 + gg * 0.7151522 + bb * 0.072175;
                            let z = rr * 0.0193339 + gg * 0.119192 + bb * 0.9503041;
                            x /= 95.047;
                            y /= 100.0;
                            z /= 108.883;
                            x = x > 0.008856 ? Math.cbrt(x) : (903.3 * x + 16) / 116;
                            y = y > 0.008856 ? Math.cbrt(y) : (903.3 * y + 16) / 116;
                            z = z > 0.008856 ? Math.cbrt(z) : (903.3 * z + 16) / 116;
                            return {
                                L: 116 * y - 16,
                                a: 500 * (x - y),
                                b: 200 * (y - z),
                            };
                        };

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
                                    : toLab(rgb[0], rgb[1], rgb[2]),
                                rgb: { r: rgb[0], g: rgb[1], b: rgb[2] },
                                height: cumulativeHeights[si] || 0,
                            });
                        }

                        // --- Collapse consecutive same-color runs into polyline nodes ---
                        // Only truly identical colors collapse (DeltaE < 0.5).
                        // Each node keeps its height range so flat zones can use
                        // luminance for sub-detail.
                        const polyNodes: Array<{
                            lab: { L: number; a: number; b: number };
                            minHeight: number;
                            maxHeight: number;
                        }> = [];
                        const COLLAPSE_DE_SQ = 0.25; // 0.5^2 -- very conservative
                        if (swatchEntries.length > 0) {
                            let runStart = 0;
                            for (let si = 1; si <= swatchEntries.length; si++) {
                                let split = si === swatchEntries.length;
                                if (!split) {
                                    const ref = swatchEntries[runStart].lab;
                                    const cur = swatchEntries[si].lab;
                                    const deSq =
                                        (cur.L - ref.L) ** 2 +
                                        (cur.a - ref.a) ** 2 +
                                        (cur.b - ref.b) ** 2;
                                    split = deSq >= COLLAPSE_DE_SQ;
                                }
                                if (split) {
                                    // Average Lab over the run
                                    let sL = 0,
                                        sa = 0,
                                        sb = 0;
                                    const cnt = si - runStart;
                                    for (let j = runStart; j < si; j++) {
                                        sL += swatchEntries[j].lab.L;
                                        sa += swatchEntries[j].lab.a;
                                        sb += swatchEntries[j].lab.b;
                                    }
                                    polyNodes.push({
                                        lab: { L: sL / cnt, a: sa / cnt, b: sb / cnt },
                                        minHeight: swatchEntries[runStart].height,
                                        maxHeight: swatchEntries[si - 1].height,
                                    });
                                    runStart = si;
                                }
                            }
                        }

                        // --- Pre-compute transition segments between consecutive nodes ---
                        // A segment connects the END of one flat zone to the START of
                        // the next, tracing the color-blend path through Lab space.
                        const polySegs: Array<{
                            aL: number;
                            aa: number;
                            ab: number;
                            dL: number;
                            da: number;
                            db: number;
                            lenSq: number;
                            hStart: number;
                            hEnd: number;
                        }> = [];
                        for (let ni = 0; ni < polyNodes.length - 1; ni++) {
                            const A = polyNodes[ni],
                                B = polyNodes[ni + 1];
                            const dL = B.lab.L - A.lab.L;
                            const da = B.lab.a - A.lab.a;
                            const db = B.lab.b - A.lab.b;
                            polySegs.push({
                                aL: A.lab.L,
                                aa: A.lab.a,
                                ab: A.lab.b,
                                dL,
                                da,
                                db,
                                lenSq: dL * dL + da * da + db * db,
                                hStart: A.maxHeight, // transition begins at end of A
                                hEnd: B.minHeight, // transition ends at start of B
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
                                            lab: toLab(pr0, pg0, pb0),
                                            weight: 1,
                                        });
                                }
                            }
                        }
                        if (imgMaxLum <= imgMinLum) imgMaxLum = imgMinLum + 0.001;
                        const imgLumRange = imgMaxLum - imgMinLum;

                        const maxModelH = cumulativeHeights[cumulativeHeights.length - 1] || 1;
                        const minModelH = minimumSurfaceHeight;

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

                                const pLab = toLab(pr, pg, pb);

                                let bestDist = Infinity;
                                let targetHeight = 0;

                                // --- Match against flat-zone nodes ---
                                for (let ni = 0; ni < polyNodes.length; ni++) {
                                    const nd = polyNodes[ni];
                                    const dist = Math.sqrt(
                                        (pLab.L - nd.lab.L) ** 2 +
                                            (pLab.a - nd.lab.a) ** 2 +
                                            (pLab.b - nd.lab.b) ** 2
                                    );
                                    if (dist < bestDist) {
                                        bestDist = dist;
                                        const range = nd.maxHeight - nd.minHeight;
                                        if (range > 1e-6) {
                                            const lum = getLuminance(pr, pg, pb);
                                            const lumT = (lum - imgMinLum) / imgLumRange;
                                            targetHeight = nd.minHeight + lumT * range;
                                        } else {
                                            targetHeight = (nd.minHeight + nd.maxHeight) * 0.5;
                                        }
                                    }
                                }

                                // --- Match against transition segments ---
                                for (let si = 0; si < polySegs.length; si++) {
                                    const seg = polySegs[si];
                                    if (seg.lenSq < 0.01) continue;

                                    const pL = pLab.L - seg.aL;
                                    const pa = pLab.a - seg.aa;
                                    const pba = pLab.b - seg.ab;
                                    let t = (pL * seg.dL + pa * seg.da + pba * seg.db) / seg.lenSq;
                                    t = Math.max(0, Math.min(1, t));

                                    const projL = seg.aL + t * seg.dL;
                                    const proja = seg.aa + t * seg.da;
                                    const projb = seg.ab + t * seg.db;
                                    const dist = Math.sqrt(
                                        (pLab.L - projL) ** 2 +
                                            (pLab.a - proja) ** 2 +
                                            (pLab.b - projb) ** 2
                                    );

                                    if (dist < bestDist) {
                                        bestDist = dist;
                                        targetHeight = seg.hStart + t * (seg.hEnd - seg.hStart);
                                    }
                                }

                                // Clamp to model bounds (continuous, no grid snap)
                                targetHeight = Math.max(
                                    minModelH,
                                    Math.min(maxModelH, targetHeight)
                                );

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
                            layout = buildRegionStackLayout({
                                plan: regionStackPlan,
                                labels: labelGrid,
                                orientation,
                                carrierThickness,
                            });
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
                            layout = buildFlatPaintLayout({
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
                            });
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
                        }
                    } else {
                        // Build each layer once; smooth meshing does not run overhang repair passes.
                        const layerBuildOrder = Array.from(
                            { length: colorOrder.length },
                            (_, layerIndex) => layerIndex
                        );
                        const builtLayerMeshes: Array<THREE.Mesh | undefined> = new Array(
                            colorOrder.length
                        );

                        for (
                            let buildLayerIndex = 0;
                            buildLayerIndex < layerBuildOrder.length;
                            buildLayerIndex++
                        ) {
                            const i = layerBuildOrder[buildLayerIndex];
                            if (token !== buildTokenRef.current) return;

                            const swatchIdx = colorOrder[i];
                            if (!swatches[swatchIdx]) continue;
                            const colorHex = swatches[swatchIdx].hex;
                            const filamentColorHex = filamentSwatches?.[swatchIdx]?.hex ?? colorHex;
                            const thickness =
                                i === 0
                                    ? Math.max(
                                          colorSliceHeights[swatchIdx] || 0,
                                          slicerFirstLayerHeight
                                      )
                                    : colorSliceHeights[swatchIdx] || 0;
                            if (thickness <= 0.0001) continue;

                            const topZ = i === 0 ? cumulativeHeights[0] : cumulativeHeights[i];
                            const baseZ = i === 0 ? 0 : cumulativeHeights[i - 1];

                            // Identify active pixels for this layer using precomputed height map
                            const activePixels = new Uint8Array(boxW * boxH);
                            let activeCount = 0;

                            for (let y = 0; y < boxH; y++) {
                                for (let x = 0; x < boxW; x++) {
                                    const mapIdx = y * boxW + x;
                                    const pixelHeight = pixelHeightMap[mapIdx];

                                    if (
                                        pixelHeight > 0 &&
                                        pixelHeight >= topZ - LAYER_ACTIVATION_EPSILON
                                    ) {
                                        activePixels[(boxH - 1 - y) * boxW + x] = 1;
                                        activeCount++;
                                    }
                                }

                                pushLayerDetail(
                                    buildLayerIndex,
                                    'Selecting active pixels',
                                    progressInSpan(0, 0.35, (y + 1) / boxH)
                                );

                                if (performance.now() - lastYield > YIELD_MS) {
                                    await new Promise((r) => requestAnimationFrame(r));
                                    if (token !== buildTokenRef.current) return;
                                    lastYield = performance.now();
                                }
                            }

                            if (activeCount === 0) continue;

                            // Generate mesh for this layer
                            const generatedMesh = await (
                                buildSmoothMeshing ? generateSmoothMesh : generateGreedyMesh
                            )(activePixels, boxW, boxH, thickness, baseZ, pixelSize, heightScale, {
                                yieldIntervalMs: 8,
                                strength: buildSmoothMeshingStrength,
                                onProgress: meshProgressReporter(buildLayerIndex),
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
                            pushLayerDetail(buildLayerIndex, 'Preparing preview geometry', 0.96);
                            const mat = new THREE.MeshStandardMaterial({
                                color: colorHex,
                                side: THREE.FrontSide,
                                metalness: 0,
                                roughness: 0.7,
                                flatShading: true,
                            });

                            const mesh = new THREE.Mesh(geom, mat);
                            // Store layer Z range for preview slider
                            mesh.userData.baseZ = baseZ;
                            mesh.userData.topZ = topZ;
                            // Preview-only color-mode toggle (never read by export).
                            mesh.userData.kromacutPreviewVirtualHex = colorHex;
                            mesh.userData.kromacutPreviewFilamentHex = filamentColorHex;
                            builtLayerMeshes[i] = mesh;
                            pushLayerDetail(buildLayerIndex, 'Layer mesh complete', 1);

                            if (performance.now() - lastYield > YIELD_MS) {
                                await new Promise((r) => requestAnimationFrame(r));
                                if (token !== buildTokenRef.current) return;
                                lastYield = performance.now();
                            }
                        }

                        for (const mesh of builtLayerMeshes) {
                            if (mesh) {
                                modelGroup.add(mesh);
                            }
                        }
                    }
                } else {
                    // === STANDARD MODE ===
                    // Prepare layers
                    const cumulativeHeights: number[] = [];
                    let running = 0;
                    colorOrder.forEach((fi, pos) => {
                        const h = colorSliceHeights[fi] || 0;
                        const eff = pos === 0 ? Math.max(h, slicerFirstLayerHeight) : h;
                        running += eff;
                        cumulativeHeights[pos] = running;
                    });

                    const layerIndexBySwatch = new Int32Array(swatches.length);
                    layerIndexBySwatch.fill(-1);
                    colorOrder.forEach((swatchIdx, pos) => {
                        if (swatchIdx >= 0 && swatchIdx < layerIndexBySwatch.length) {
                            layerIndexBySwatch[swatchIdx] = pos;
                        }
                    });

                    // Precompute each pixel's swatch layer position once.
                    // This avoids re-running nearest-color matching for every layer.
                    const pixelLayerPos = new Int16Array(boxW * boxH);
                    pixelLayerPos.fill(-1);

                    for (let y = 0; y < boxH; y++) {
                        const py = minY + y;
                        const rowOffset = py * fullW;
                        const flippedRowOffset = (boxH - 1 - y) * boxW;

                        for (let x = 0; x < boxW; x++) {
                            const px = minX + x;
                            const idx = (rowOffset + px) * 4;
                            const a = data[idx + 3];
                            if (a === 0) continue;

                            const sIdx = nearestSwatchIndex(
                                data[idx],
                                data[idx + 1],
                                data[idx + 2]
                            );
                            if (sIdx === -1) continue;

                            const layerPos = layerIndexBySwatch[sIdx];
                            pixelLayerPos[flippedRowOffset + x] = layerPos;
                        }

                        pushScanDetail('Reading image color layers', (y + 1) / boxH);
                        pushProgress(layeredBuildScanProgress(y, boxH, colorOrder.length));
                        if (performance.now() - lastYield > YIELD_MS) {
                            await new Promise((r) => requestAnimationFrame(r));
                            if (token !== buildTokenRef.current) return;
                            lastYield = performance.now();
                        }
                    }

                    // Build each layer once; smooth meshing does not run overhang repair passes.
                    const layerBuildOrder = Array.from(
                        { length: colorOrder.length },
                        (_, layerIndex) => layerIndex
                    );
                    const builtLayerMeshes: Array<THREE.Mesh | undefined> = new Array(
                        colorOrder.length
                    );

                    for (
                        let buildLayerIndex = 0;
                        buildLayerIndex < layerBuildOrder.length;
                        buildLayerIndex++
                    ) {
                        const i = layerBuildOrder[buildLayerIndex];
                        if (token !== buildTokenRef.current) return;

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
                        if (thickness <= 0.0001) continue; // Skip empty layers

                        const baseZ = i === 0 ? 0 : cumulativeHeights[i - 1];
                        const topZ = baseZ + thickness * heightScale;

                        // Identify active pixels for this layer
                        // Pixel is active if its color index maps to a layer >= i
                        const activePixels = new Uint8Array(boxW * boxH);
                        let activeCount = 0;

                        for (let y = 0; y < boxH; y++) {
                            const rowOffset = y * boxW;
                            for (let x = 0; x < boxW; x++) {
                                const mapIdx = rowOffset + x;
                                if (pixelLayerPos[mapIdx] >= i) {
                                    activePixels[mapIdx] = 1;
                                    activeCount++;
                                }
                            }
                            pushLayerDetail(
                                buildLayerIndex,
                                'Selecting active pixels',
                                progressInSpan(0, 0.35, (y + 1) / boxH)
                            );
                            if (performance.now() - lastYield > YIELD_MS) {
                                await new Promise((r) => requestAnimationFrame(r));
                                if (token !== buildTokenRef.current) return;
                                lastYield = performance.now();
                            }
                        }

                        if (activeCount === 0) continue;

                        // Generate Optimized Greedy Mesh
                        const generatedMesh = await (
                            buildSmoothMeshing ? generateSmoothMesh : generateGreedyMesh
                        )(activePixels, boxW, boxH, thickness, baseZ, pixelSize, heightScale, {
                            yieldIntervalMs: 8,
                            strength: buildSmoothMeshingStrength,
                            onProgress: meshProgressReporter(buildLayerIndex),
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
                        pushLayerDetail(buildLayerIndex, 'Preparing preview geometry', 0.96);
                        const mat = new THREE.MeshStandardMaterial({
                            color: colorHex,
                            side: THREE.FrontSide,
                            metalness: 0,
                            roughness: 0.7,
                            flatShading: true,
                        });

                        // Note: generateGreedyMesh returns world-space coordinates (scaled by pixelSize/heightScale)
                        // so we do not need to apply scale/position to the mesh itself.
                        const mesh = new THREE.Mesh(geom, mat);
                        // Store layer Z range for preview slider
                        mesh.userData.baseZ = baseZ;
                        mesh.userData.topZ = topZ;
                        builtLayerMeshes[i] = mesh;
                        pushLayerDetail(buildLayerIndex, 'Layer mesh complete', 1);

                        if (performance.now() - lastYield > YIELD_MS) {
                            await new Promise((r) => requestAnimationFrame(r));
                            if (token !== buildTokenRef.current) return;
                            lastYield = performance.now();
                        }
                    }

                    for (const mesh of builtLayerMeshes) {
                        if (mesh) {
                            modelGroup.add(mesh);
                        }
                    }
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
                    settings: {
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
                    },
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
                        void (async () => {
                            if (pixelColumns) await buildPixelGeometry(img, bbox, imgd);
                        })().then(resolve, reject);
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
                clearWireframeOverlay();
                modelGroup.traverse((object) => {
                    if (!(object instanceof THREE.Mesh)) return;
                    object.geometry.dispose();
                    const materials = Array.isArray(object.material)
                        ? object.material
                        : [object.material];
                    materials.forEach((material) => material.dispose());
                });
                modelGroup.clear();
                clearLastMeshRef(modelGroup);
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
        baseSliceHeight,
        layerHeight,
        slicerFirstLayerHeight,
        colorSliceHeights,
        colorOrder,
        swatches,
        filamentSwatches,
        pixelSize,
        heightScale,
        stepped,
        pixelColumns,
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
        frameModel,
        materialRef,
        modelGroupRef,
        requestRender,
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
                                    max={slabLayout ? flatPreviewHeights.length - 1 : maxModelHeight}
                                    step={slabLayout ? 1 : 0.01}
                                    minStepsBetweenThumbs={0}
                                    className="relative flex h-4 w-full touch-none select-none items-center"
                                    data-testid="layer-preview-range"
                                >
                                    <SliderPrimitive.Track
                                        ref={previewTrackRef}
                                        className="relative h-1.5 w-full grow rounded-full bg-primary/15"
                                    >
                                        <div className="absolute inset-0 overflow-hidden rounded-full border border-border/40">
                                            {layerPreviewSegments.map((segment, idx) => {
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
                                                        key={`${segment.color}-${idx}-${segment.startHeight}`}
                                                        data-testid="layer-preview-filament-segment"
                                                        className="absolute inset-y-0 cursor-help transition-[filter] hover:brightness-110"
                                                        style={{
                                                            left: sliderCenterPercentCss(left),
                                                            width: sliderSpanPercentCss(
                                                                left,
                                                                right
                                                            ),
                                                            backgroundColor: segment.color,
                                                            filter: 'grayscale(1)',
                                                            opacity: 0.45,
                                                        }}
                                                        title={t(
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
                                                        )}
                                                        onPointerEnter={(event) =>
                                                            updateHoveredSegment(segment, event)
                                                        }
                                                        onPointerMove={(event) =>
                                                            updateHoveredSegment(segment, event)
                                                        }
                                                        onPointerLeave={() =>
                                                            setHoveredSegment(null)
                                                        }
                                                    />
                                                );
                                            })}
                                            <div
                                                className="pointer-events-none absolute inset-0"
                                                style={{ clipPath: previewSelectionClip }}
                                            >
                                                {layerPreviewSegments.map((segment, idx) => {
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
                                                            key={`visible-${segment.color}-${idx}-${segment.startHeight}`}
                                                            className="absolute inset-y-0"
                                                            style={{
                                                                left: sliderCenterPercentCss(left),
                                                                width: sliderSpanPercentCss(
                                                                    left,
                                                                    right
                                                                ),
                                                                backgroundColor: segment.color,
                                                            }}
                                                        />
                                                    );
                                                })}
                                            </div>
                                        </div>
                                        {layerPreviewSegments.slice(1).map((segment, idx) => {
                                            const left = heightToPercent(
                                                segment.startHeight,
                                                maxModelHeight
                                            );
                                            return (
                                                <div
                                                    key={`marker-${segment.color}-${idx}-${segment.startHeight}`}
                                                    className="pointer-events-none absolute top-1/2 h-3.5 w-px -translate-y-1/2 bg-foreground/30"
                                                    style={{ left: sliderCenterPercentCss(left) }}
                                                >
                                                    <span
                                                        className="absolute left-1/2 top-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-background shadow-sm"
                                                        style={{
                                                            backgroundColor: segment.color,
                                                            filter: 'grayscale(1)',
                                                            opacity: 0.55,
                                                        }}
                                                    />
                                                </div>
                                            );
                                        })}
                                        <div
                                            className="pointer-events-none absolute inset-0"
                                            style={{ clipPath: previewSelectionClip }}
                                        >
                                            {layerPreviewSegments.slice(1).map((segment, idx) => {
                                                const left = heightToPercent(
                                                    segment.startHeight,
                                                    maxModelHeight
                                                );
                                                return (
                                                    <div
                                                        key={`visible-marker-${segment.color}-${idx}-${segment.startHeight}`}
                                                        className="absolute top-1/2 h-3.5 w-px -translate-y-1/2 bg-foreground/40"
                                                        style={{
                                                            left: sliderCenterPercentCss(left),
                                                        }}
                                                    >
                                                        <span
                                                            className="absolute left-1/2 top-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-background shadow-sm"
                                                            style={{
                                                                backgroundColor: segment.color,
                                                            }}
                                                        />
                                                    </div>
                                                );
                                            })}
                                        </div>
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
