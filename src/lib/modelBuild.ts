/**
 * Builds the printable model from an image and a built color stack, as the 3D preview shows it
 * and the STL and 3MF exports write it. React-free, so the 3D view, its mesh worker and the
 * command-line tool share one geometry path: relief layers, Auto-paint height maps, Flat Paint
 * and per-region slabs, and multi-head routed layers. {@link buildModelParts} makes plain
 * buffers; {@link buildModelMeshes} wraps them in three.js meshes.
 */
import type * as THREE from 'three';
import type { ExportLayerData, ExportMesh, ModelMeshPart } from '../types/modelMesh.ts';
import type { ModelBuildBounds, ModelBuildImage, ModelBuildSettings } from '../types/modelBuild.ts';
import type { FillerSummary, MessageCode, SmoothMeshingStrength } from '../types/index.ts';
import { buildRegionStackLayout, regionStackLabels } from './regionStacks.ts';
import {
    generateGreedyMesh,
    generateSmoothMesh,
    type MeshData,
    type MeshMetrics,
    type MeshProgress,
    type MeshYieldOptions,
} from './meshing.ts';
import { LAYER_ACTIVATION_EPSILON } from './layerActivation.ts';
import { createFlatPaintMesher, createFlatPaintSolidMesher } from './flatPaintMeshing.ts';
import { generateMultiHeadParts } from './multiHeadGeometry.ts';
import { messageCode } from './messageCode.ts';
import {
    buildFlatPaintLayout,
    heightMapToFlatPaintLayerCounts,
    heightMapToLayerCounts,
    layoutFilamentColumns,
    orientFlatPaintLayerCounts,
    type FlatPaintPart,
} from './flatPaint.ts';
import type { BuildExportMeshes, LoadExportGeometry } from './exportObjectModel.ts';
import { modelPartMesh } from './modelPartMesh.ts';
import { autoPaintPixelHeights, buildNearestSwatchFinder, stackLayerTops } from './pixelColumns.ts';
import { clampProgress, layeredBuildScanProgress, progressInSpan } from './progress.ts';
import { printableFirstLayerHeight } from './colorSliceHeight.ts';
import { normalizeHexColor } from './colorUtils.ts';
import { summarizeLayoutFiller } from './fillerFilament.ts';
import { baseLayerCount } from './baseLayer.ts';
import { yieldToEventLoop } from './yield.ts';

export type {
    ModelBuildBounds,
    ModelBuildImage,
    ModelBuildSettings,
    ModelBuildSwatch,
} from '../types/modelBuild.ts';

export interface ModelBuildStep {
    stepLabel: MessageCode;
    stepIndex: number;
    stepCount: number;
    stepProgress: number;
}

/** The build's own step labels; meshers report theirs (see `MeshProgress`). */
const MAPPING_COLORS = messageCode('printing:runtime.mappingImageColors');
const MAPPING_LUMINANCE = messageCode('printing:runtime.mappingImageLuminance');
const READING_LAYERS = messageCode('printing:runtime.readingImageLayers');
const SELECTING_PIXELS = messageCode('printing:runtime.selectingPixels');
const PREPARING_PREVIEW = messageCode('printing:runtime.preparingPreview');
const LAYER_MESH_COMPLETE = messageCode('printing:runtime.layerMeshComplete');
const PART_MESH_COMPLETE = messageCode('printing:runtime.partMeshComplete');

export interface ModelLayerBuildMetrics {
    layerIndex: number;
    swatchIndex: number;
    activePixelCount: number;
    vertexCount: number;
    triangleCount: number;
    metrics?: MeshMetrics;
}

export interface ModelPartsCallbacks {
    /** False once a newer build replaced this one; the build then stops and returns null. */
    isCurrent?: () => boolean;
    /** Lets the host breathe between row scans; the 3D view waits for a frame. */
    yieldFrame?: () => Promise<void>;
    /** Overrides how meshers yield; the command line passes no yields at all. */
    meshYield?: MeshYieldOptions;
    /** How slab exports yield while they mesh each filament's solid. */
    exportYield?: MeshYieldOptions;
    onStep?: (step: ModelBuildStep) => void;
    onProgress?: (progress: number) => void;
    /** Receives each finished part in the order the 3D view adds it to the scene. */
    onPart?: (part: ModelMeshPart) => void;
}

export interface ModelBuildCallbacks extends Omit<ModelPartsCallbacks, 'onPart'> {
    /** Receives each finished mesh in the order the 3D view adds it to the scene. */
    onMesh?: (mesh: THREE.Mesh) => void;
}

interface ModelBuildSummary {
    /** Total slab height for Flat Paint and per-region stacks. */
    slabHeight?: number;
    layerMetrics: ModelLayerBuildMetrics[];
    /** What the built filler does, or null when the build has none. */
    fillerSummary: FillerSummary | null;
}

export interface ModelPartsResult extends ModelBuildSummary {
    /** Every part, or none when `onPart` took them: together they can take gigabytes. */
    parts: ModelMeshPart[];
    /** Slab layouts export merged per-filament solids instead of the preview parts. */
    buildExportMeshes?: (onProgress?: (fraction: number) => void) => Promise<ExportMesh[]>;
}

export interface ModelBuildResult extends ModelBuildSummary {
    meshes: THREE.Mesh[];
    /** Slab layouts export merged per-filament solids instead of the preview parts. */
    buildExportMeshes?: BuildExportMeshes;
}

/** Slab and multi-head builds put several filaments on one layer, which STL cannot carry. */
export function modelStlUnavailable(
    settings: Pick<ModelBuildSettings, 'flatPaint' | 'multiHeadPlan' | 'regionStackPlan'>
): boolean {
    return !!settings.flatPaint || !!settings.multiHeadPlan || !!settings.regionStackPlan;
}

/** The bounding box of pixels with any alpha, or the whole image when none is opaque. */
export function opaqueBounds(image: ModelBuildImage): ModelBuildBounds {
    const { data, width: w, height: h } = image;
    let minX = w,
        minY = h,
        maxX = 0,
        maxY = 0;
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const a = data[(y * w + x) * 4 + 3];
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
    return { minX, minY, boxW: maxX - minX + 1, boxH: maxY - minY + 1 };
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

/** Where a layer's vertices sit, as its mesh stores them. */
function layerZRange(baseZ: number, thickness: number, heightScale: number) {
    const bottom = baseZ * heightScale;
    return { bottom: Math.fround(bottom), top: Math.fround(bottom + thickness * heightScale) };
}

type LayerZRange = ReturnType<typeof layerZRange>;

/**
 * The mesh a layer gets when its outline is the one below: every vertex of a layer is on its
 * bottom or on its top, and nothing else in the mesh depends on the height. The index array is
 * shared.
 */
function restackLayerMesh(mesh: MeshData, from: LayerZRange, to: LayerZRange): MeshData {
    const startedAt = performance.now();
    const positions = mesh.positions.slice();
    for (let i = 2; i < positions.length; i += 3) {
        positions[i] = positions[i] === from.top ? to.top : to.bottom;
    }
    return {
        positions,
        indices: mesh.indices,
        metrics: mesh.metrics && {
            ...mesh.metrics,
            elapsedMs: performance.now() - startedAt,
        },
    };
}

/**
 * Makes the 3MF export solids of a slab layout. The preview keeps one part per class for its
 * colors; the export meshes each filament as one stepped solid, because touching shells make
 * slicers trace walls.
 *
 * The result lives as long as the model does. It stands outside {@link buildModelParts} because
 * a function made in there would keep everything the build made, every preview part included.
 */
function slabExportMeshes(slab: {
    parts: FlatPaintPart[];
    grid: Uint16Array;
    width: number;
    height: number;
    pixelSize: number;
    heightScale: number;
    strength: SmoothMeshingStrength;
    exportYield: MeshYieldOptions;
}): NonNullable<ModelPartsResult['buildExportMeshes']> {
    const { parts, grid, width, height, pixelSize, heightScale, strength, exportYield } = slab;
    return async (onProgress) => {
        const meshSolid = await createFlatPaintSolidMesher(
            grid,
            width,
            height,
            pixelSize,
            strength,
            exportYield
        );
        const columns = layoutFilamentColumns(parts, width * height);
        const levels = columns.heights.map((level) => level * heightScale);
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
        return columns.filaments.map((filament): ExportMesh => {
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
                        onProgress: (progress) => onMeshProgress?.(progress.progress),
                    }
                );
                if (--unmade === 0) shared = undefined;
                return data;
            };
            return {
                exportGroup: filament.exportGroup || undefined,
                filamentHex: filament.filamentHex || undefined,
                materialKey: filament.exportGroup || undefined,
                partName: filament.partName || undefined,
                // Self-contacts keep a vertex per side.
                preserveVertexIndices: true,
                loadGeometry,
            };
        });
    };
}

/**
 * Build the model's meshes, one three.js mesh per color layer (relief) or per slab part. Returns
 * null when `isCurrent` turns false part-way. Errors (such as an invalid multi-head plan) throw.
 */
export async function buildModelMeshes(
    image: ModelBuildImage,
    bounds: ModelBuildBounds,
    settings: ModelBuildSettings,
    callbacks: ModelBuildCallbacks = {}
): Promise<ModelBuildResult | null> {
    const { onMesh, ...partCallbacks } = callbacks;
    const meshes: THREE.Mesh[] = [];
    const built = await buildModelParts(image, bounds, settings, {
        ...partCallbacks,
        onPart: (part) => {
            const mesh = modelPartMesh(part);
            meshes.push(mesh);
            onMesh?.(mesh);
        },
    });
    if (!built) return null;
    return {
        meshes,
        buildExportMeshes: built.buildExportMeshes,
        slabHeight: built.slabHeight,
        layerMetrics: built.layerMetrics,
        fillerSummary: built.fillerSummary,
    };
}

/**
 * Build the model as plain parts, one per color layer (relief) or per slab part. Returns null
 * when `isCurrent` turns false part-way. Errors (such as an invalid multi-head plan) throw.
 */
export async function buildModelParts(
    image: ModelBuildImage,
    bounds: ModelBuildBounds,
    settings: ModelBuildSettings,
    callbacks: ModelPartsCallbacks = {}
): Promise<ModelPartsResult | null> {
    const {
        layerHeight,
        colorSliceHeights,
        colorOrder,
        swatches,
        filamentSwatches,
        pixelSize,
        heightScale = 1,
        autoPaintEnabled = false,
        autoPaintTotalHeight,
        autoPaintFinalStack,
        multiHeadPlan,
        flatPaint = false,
        flatPaintFaceUp = false,
        regionStackPlan,
        filler,
    } = settings;
    const slicerFirstLayerHeight = printableFirstLayerHeight(
        layerHeight,
        settings.slicerFirstLayerHeight
    );
    const buildSmoothMeshingStrength = settings.smoothMeshingStrength ?? 'none';
    const buildSmoothMeshing = buildSmoothMeshingStrength !== 'none';
    const isCurrent = callbacks.isCurrent ?? (() => true);
    const yieldFrame = callbacks.yieldFrame ?? yieldToEventLoop;
    const meshYield = callbacks.meshYield;
    const onStep = callbacks.onStep ?? (() => undefined);
    const onProgress = callbacks.onProgress ?? (() => undefined);
    const parts: ModelMeshPart[] = [];
    const addPart = callbacks.onPart ?? ((part: ModelMeshPart) => void parts.push(part));
    let exportMeshes: ModelPartsResult['buildExportMeshes'];
    let fillerSummary: FillerSummary | null = null;

    const nearestSwatchIndex = buildNearestSwatchFinder(swatches);
    if (!isCurrent()) return null;
    const { data } = image;
    const fullW = image.width;
    const { minX, minY, boxW, boxH } = bounds;

    const YIELD_MS = 12;
    let lastYield = performance.now();
    const meshBuildMetrics: ModelLayerBuildMetrics[] = [];
    let slabHeight: number | undefined;
    const buildStepCount = Math.max(1, colorOrder.length + 1);
    const pushScanDetail = (label: MessageCode, progress: number) => {
        onStep({
            stepLabel: label,
            stepIndex: 1,
            stepCount: buildStepCount,
            stepProgress: progress,
        });
    };
    const pushLayerDetail = (buildLayerIndex: number, label: MessageCode, progress: number) => {
        const stepProgress = clampProgress(progress);
        onStep({
            stepLabel: messageCode('printing:runtime.layerProgress', {
                layer: buildLayerIndex + 1,
                total: colorOrder.length,
                label,
            }),
            stepIndex: Math.min(buildStepCount, buildLayerIndex + 2),
            stepCount: buildStepCount,
            stepProgress,
        });
        onProgress(
            progressInSpan((buildLayerIndex + 1) / buildStepCount, 1 / buildStepCount, stepProgress)
        );
    };
    const meshProgressReporter = (buildLayerIndex: number) => (progress: MeshProgress) => {
        pushLayerDetail(
            buildLayerIndex,
            progress.label,
            progressInSpan(0.35, 0.55, progress.progress)
        );
    };

    const cumulativeHeights = stackLayerTops(settings);

    /**
     * One mesh per color layer. A layer prints the pixels whose column reaches it: those whose
     * value in `columns` is at least `reach(layerIndex, topZ)`.
     */
    const buildReliefLayerMeshes = async (
        columns: Float32Array | Int16Array,
        reach: (layerIndex: number, topZ: number) => number,
        options: { attachPreviewHexes: boolean; scaleTopZ: boolean; rowsTopDown: boolean }
    ) => {
        const builtLayerParts: Array<ModelMeshPart | undefined> = new Array(colorOrder.length);
        // The last outline. Many Auto-paint layers have no column ending between them, so they
        // print the same pixels: those reuse the mask and mesh and only move to their own height.
        let outline:
            | {
                  threshold: number;
                  /** The shortest column in it. */
                  lowest: number;
                  activePixels: Uint8Array;
                  activeCount: number;
                  mesh?: { data: MeshData; z: LayerZRange };
              }
            | undefined;
        for (let i = 0; i < colorOrder.length; i++) {
            if (!isCurrent()) return false;
            const swatchIdx = colorOrder[i];
            if (!swatches[swatchIdx]) continue;
            const colorHex = swatches[swatchIdx].hex;
            const thickness =
                i === 0
                    ? Math.max(colorSliceHeights[swatchIdx] || 0, slicerFirstLayerHeight)
                    : colorSliceHeights[swatchIdx] || 0;
            if (thickness <= 0.0001) continue;

            const baseZ = i === 0 ? 0 : cumulativeHeights[i - 1];
            const topZ = options.scaleTopZ ? baseZ + thickness * heightScale : cumulativeHeights[i];

            const threshold = reach(i, topZ);
            if (!outline || !(threshold >= outline.threshold && threshold <= outline.lowest)) {
                const activePixels = new Uint8Array(boxW * boxH);
                let activeCount = 0;
                let lowest = Infinity;
                for (let y = 0; y < boxH; y++) {
                    const rowOffset = y * boxW;
                    const maskOffset = options.rowsTopDown ? (boxH - 1 - y) * boxW : rowOffset;
                    for (let x = 0; x < boxW; x++) {
                        const column = columns[rowOffset + x];
                        if (column >= threshold) {
                            activePixels[maskOffset + x] = 1;
                            activeCount++;
                            if (column < lowest) lowest = column;
                        }
                    }
                    pushLayerDetail(i, SELECTING_PIXELS, progressInSpan(0, 0.35, (y + 1) / boxH));
                    if (performance.now() - lastYield > YIELD_MS) {
                        await yieldFrame();
                        if (!isCurrent()) return false;
                        lastYield = performance.now();
                    }
                }
                outline = { threshold, lowest, activePixels, activeCount };
            }
            const { activePixels, activeCount } = outline;
            if (activeCount === 0) continue;

            const z = layerZRange(baseZ, thickness, heightScale);
            // A layer too thin for its stored heights to differ cannot tell its top from its bottom.
            const generatedMesh: MeshData =
                outline.mesh && outline.mesh.z.top !== outline.mesh.z.bottom
                    ? restackLayerMesh(outline.mesh.data, outline.mesh.z, z)
                    : await (buildSmoothMeshing ? generateSmoothMesh : generateGreedyMesh)(
                          activePixels,
                          boxW,
                          boxH,
                          thickness,
                          baseZ,
                          pixelSize,
                          heightScale,
                          {
                              yieldIntervalMs: 8,
                              ...meshYield,
                              strength: buildSmoothMeshingStrength,
                              onProgress: meshProgressReporter(i),
                          }
                      );
            outline.mesh = { data: generatedMesh, z };
            meshBuildMetrics.push({
                layerIndex: i,
                swatchIndex: swatchIdx,
                activePixelCount: activeCount,
                vertexCount: generatedMesh.positions.length / 3,
                triangleCount: generatedMesh.indices.length / 3,
                metrics: generatedMesh.metrics,
            });

            const exportLayer: ExportLayerData = {
                activePixels,
                width: boxW,
                height: boxH,
                pixelSize,
                topZ: (baseZ + thickness) * heightScale,
                baseZ: baseZ * heightScale,
                compactHeightfield: !buildSmoothMeshing,
                smoothReliefStrength: buildSmoothMeshing ? buildSmoothMeshingStrength : undefined,
            };
            pushLayerDetail(i, PREPARING_PREVIEW, 0.96);
            builtLayerParts[i] = {
                positions: generatedMesh.positions,
                indices: generatedMesh.indices,
                exportLayer,
                material: { color: colorHex, roughness: 0.7 },
                userData: {
                    baseZ,
                    topZ,
                    ...(options.attachPreviewHexes
                        ? {
                              kromacutPreviewVirtualHex: colorHex,
                              kromacutPreviewFilamentHex:
                                  filamentSwatches?.[swatchIdx]?.hex ?? colorHex,
                          }
                        : {}),
                },
            };
            pushLayerDetail(i, LAYER_MESH_COMPLETE, 1);

            if (performance.now() - lastYield > YIELD_MS) {
                await yieldFrame();
                if (!isCurrent()) return false;
                lastYield = performance.now();
            }
        }
        for (const [i, part] of builtLayerParts.entries()) {
            // The part can go once it is handed over.
            builtLayerParts[i] = undefined;
            if (part) addPart(part);
        }
        return true;
    };

    if (autoPaintEnabled && autoPaintTotalHeight && autoPaintTotalHeight > 0) {
        // === AUTO-PAINT MODE ===
        const pixelHeightMap = await autoPaintPixelHeights(
            image,
            bounds,
            settings,
            cumulativeHeights,
            {
                onRow: (mapping, row) => {
                    pushScanDetail(
                        mapping === 'luminance' ? MAPPING_LUMINANCE : MAPPING_COLORS,
                        (row + 1) / boxH
                    );
                    if (mapping !== 'heads')
                        onProgress(layeredBuildScanProgress(row, boxH, colorOrder.length));
                },
                yieldIfDue: async () => {
                    if (performance.now() - lastYield <= YIELD_MS) return true;
                    await yieldFrame();
                    if (!isCurrent()) return false;
                    lastYield = performance.now();
                    return true;
                },
            }
        );
        if (!pixelHeightMap) return null;

        if (flatPaint || regionStackPlan) {
            // === SLAB LAYOUTS: several filaments side by side per layer ===
            // Flat Paint face-down reverses and mirrors each color stack
            // under a clear carrier. Face-up keeps the normal stack order,
            // does not mirror it, and fills beneath shorter columns.
            // Per-region stacks give each target color its own stack,
            // in relief or in either Flat Paint orientation.
            const flatPaintOrientation = flatPaintFaceUp ? 'face-up' : 'face-down';
            // A base layer (#95) stays the outer face of the slab.
            const baseLayer = baseLayerCount(autoPaintFinalStack) > 0;
            const carrierThickness = printableFirstLayerHeight(layerHeight, slicerFirstLayerHeight);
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
                        baseLayer,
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
                labelGrid = orientFlatPaintLayerCounts(rawCounts, boxW, boxH, flatPaintOrientation);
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
                                (filamentSwatches?.[swatchIdx] ?? swatches[swatchIdx])?.hex ??
                                '#888888'
                        ),
                        layerFilamentIds: autoPaintFinalStack
                            ? colorOrder.map(
                                  (swatchIdx) =>
                                      autoPaintFinalStack.layers[swatchIdx]?.filamentId ?? ''
                              )
                            : undefined,
                        filler: withFiller ? filler : undefined,
                        baseLayer,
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
            slabHeight = layout.totalHeight;
            const scanSpanEnd = 1 / (colorOrder.length + 1);
            const pushPartDetail = (partIndex: number, label: MessageCode, progress: number) => {
                const stepProgress = clampProgress(progress);
                const partParams = { part: partIndex + 1, total: partCount, label };
                onStep({
                    stepLabel: regionStackPlan
                        ? messageCode('printing:runtime.regionStackPartProgress', partParams)
                        : messageCode('printing:runtime.flatPaintPartProgress', partParams),
                    stepIndex: Math.min(partCount + 1, partIndex + 2),
                    stepCount: partCount + 1,
                    stepProgress,
                });
                onProgress(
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
                buildSmoothMeshingStrength,
                meshYield
            );
            if (!isCurrent()) return null;
            const flatMeshCache = new Map<Uint8Array, Promise<MeshData>>();
            const lastPartOf = new Map(layout.parts.map((part, index) => [part.mask, index]));
            const partIdxForProgress = (part: (typeof layout.parts)[number]) =>
                layout.parts.indexOf(part);
            const getFlatMaskMesh = (part: (typeof layout.parts)[number]) => {
                const cached = flatMeshCache.get(part.mask);
                if (cached) return cached;

                const promise = meshFlatMask(part.mask, {
                    yieldIntervalMs: 8,
                    ...meshYield,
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
                if (!isCurrent()) return null;
                if (part.activeCount === 0) continue;

                // Reuse the shared XY tessellation at each slab Z range.
                const generatedMesh = remapMeshZRange(
                    await getFlatMaskMesh(part),
                    part.baseZ,
                    part.topZ,
                    heightScale
                );
                if (lastPartOf.get(part.mask) === partIdx) flatMeshCache.delete(part.mask);
                meshBuildMetrics.push({
                    layerIndex: partIdx,
                    swatchIndex: part.classIndex,
                    activePixelCount: part.activeCount,
                    vertexCount: generatedMesh.positions.length / 3,
                    triangleCount: generatedMesh.indices.length / 3,
                    metrics: generatedMesh.metrics,
                });

                const isCarrier = part.kind === 'carrier';
                addPart({
                    positions: generatedMesh.positions,
                    indices: generatedMesh.indices,
                    exportLayer: {
                        activePixels: part.mask,
                        width: boxW,
                        height: boxH,
                        pixelSize,
                        topZ: part.topZ * heightScale,
                        compactHeightfield: false,
                    },
                    material: {
                        color: part.previewHex,
                        roughness: isCarrier ? 0.3 : 0.7,
                        transparent: isCarrier,
                        opacity: isCarrier ? 0.3 : 1,
                    },
                    userData: {
                        // Slab Z range for the preview slider
                        baseZ: part.baseZ,
                        topZ: part.topZ,
                        kromacutFlatPaintHeightScale: heightScale,
                        // Export metadata: one 3MF object per physical filament
                        kromacutExportGroup: part.exportGroup,
                        kromacutFilamentHex: part.filamentHex,
                        kromacutMaterialKey: part.exportGroup,
                        kromacutPartName: part.partName,
                        // Preview-only color-mode toggle (never read by export).
                        kromacutPreviewVirtualHex: part.previewHex,
                        kromacutPreviewFilamentHex: part.filamentHex,
                    },
                });
                pushPartDetail(partIdx, PART_MESH_COMPLETE, 1);

                if (performance.now() - lastYield > YIELD_MS) {
                    await yieldFrame();
                    if (!isCurrent()) return null;
                    lastYield = performance.now();
                }
            }

            exportMeshes = slabExportMeshes({
                parts: layout.parts,
                grid: labelGrid,
                width: boxW,
                height: boxH,
                pixelSize,
                heightScale,
                strength: buildSmoothMeshingStrength,
                // Timers keep yielding while the window is hidden. Each
                // yield can wait for a preview frame, so yield rarely.
                exportYield: callbacks.exportYield ?? {
                    yieldIntervalMs: 100,
                    onYield: yieldToEventLoop,
                },
            });
        } else if (multiHeadPlan) {
            let fillerVolume = 0;
            let totalVolume = 0;
            let fillerAlsoVisible = false;
            for await (const part of generateMultiHeadParts({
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
                yieldIntervalMs: meshYield?.yieldIntervalMs ?? 8,
                onYield: meshYield?.onYield ?? yieldFrame,
                isCurrent,
                onLayerProgress: (layer, progress) =>
                    pushLayerDetail(layer, progress.label, progress.progress),
                fillerLayers: filler?.colorLayers,
                fillerStartLayer: filler?.startLayer,
            })) {
                if (!isCurrent()) return null;
                addPart(part.part);
                meshBuildMetrics.push({
                    layerIndex: part.layerIndex,
                    swatchIndex: part.layerIndex,
                    activePixelCount: part.activePixelCount,
                    vertexCount: part.part.positions.length / 3,
                    triangleCount: part.part.indices.length / 3,
                    metrics: part.metrics,
                });
                if (filler) {
                    const volume =
                        part.activePixelCount *
                        (part.part.userData.topZ - part.part.userData.baseZ);
                    totalVolume += volume;
                    if (part.filler) fillerVolume += volume;
                    else if (
                        normalizeHexColor(part.part.userData.kromacutFilamentHex, '') === filler.hex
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
                // A base layer (#95) stays below the filler.
                const startLayer = Math.min(filler.startLayer ?? 0, cumulativeHeights.length);
                const sharedLayers = Math.min(
                    filler.sharedLayers ?? 0,
                    cumulativeHeights.length - startLayer
                );
                const fillerBottom = startLayer > 0 ? cumulativeHeights[startLayer - 1] : 0;
                const fillerTop =
                    sharedLayers > 0 ? cumulativeHeights[startLayer + sharedLayers - 1] : 0;
                let fillerVolume = 0;
                let totalVolume = 0;
                for (const height of pixelHeightMap) {
                    if (!(height > 0)) continue;
                    totalVolume += height;
                    fillerVolume += Math.max(0, Math.min(height, fillerTop) - fillerBottom);
                }
                fillerSummary = {
                    filamentId: filler.filamentId,
                    share: totalVolume > 0 ? fillerVolume / totalVolume : 0,
                    // Absorbed runs or a filler that is also the next
                    // filament can make this 0 or negative.
                    swapDelta: sharedLayers > 0 ? (filler.swapDelta ?? 0) : 0,
                    alsoVisible: !!autoPaintFinalStack?.layers.some(
                        (layer, index) =>
                            (index < startLayer || index >= startLayer + sharedLayers) &&
                            layer.filamentId === filler.filamentId
                    ),
                    sharedSwap: true,
                };
            }
            const ok = await buildReliefLayerMeshes(
                pixelHeightMap,
                // Above 0, the height of transparent pixels.
                (_layerIndex, topZ) => Math.max(topZ - LAYER_ACTIVATION_EPSILON, Number.MIN_VALUE),
                { attachPreviewHexes: true, scaleTopZ: false, rowsTopDown: true }
            );
            if (!ok) return null;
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

                const sIdx = nearestSwatchIndex(data[idx], data[idx + 1], data[idx + 2]);
                if (sIdx === -1) continue;

                pixelLayerPos[flippedRowOffset + x] = layerIndexBySwatch[sIdx];
            }

            pushScanDetail(READING_LAYERS, (y + 1) / boxH);
            onProgress(layeredBuildScanProgress(y, boxH, colorOrder.length));
            if (performance.now() - lastYield > YIELD_MS) {
                await yieldFrame();
                if (!isCurrent()) return null;
                lastYield = performance.now();
            }
        }

        const ok = await buildReliefLayerMeshes(pixelLayerPos, (layerIndex) => layerIndex, {
            attachPreviewHexes: false,
            scaleTopZ: true,
            rowsTopDown: false,
        });
        if (!ok) return null;
    }

    if (!isCurrent()) return null;
    return {
        parts,
        buildExportMeshes: exportMeshes,
        slabHeight,
        layerMetrics: meshBuildMetrics,
        fillerSummary,
    };
}
