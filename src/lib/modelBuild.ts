/**
 * Builds the printable model from an image and a built color stack, as the 3D preview shows it
 * and the STL and 3MF exports write it. React-free, so the 3D view, its mesh worker and the
 * command-line tool share one geometry path: relief layers, Auto-paint height maps, Flat Paint
 * and per-region slabs, and multi-head routed layers. {@link buildModelParts} makes plain
 * buffers; {@link buildModelMeshes} wraps them in three.js meshes.
 */
import type * as THREE from 'three';
import type { ExportLayerData, ExportMesh, ModelMeshPart } from '../types/modelMesh.ts';
import type {
    FillerSummary,
    MessageCode,
    MultiHeadRoutingPlan,
    RegionStackPlan,
    SmoothMeshingStrength,
} from '../types/index.ts';
import type { FinalPrintableStackSnapshot } from '../types/appearance.ts';
import { createHeightProjector, getLuminance } from './colorHeight.ts';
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
import { createMultiHeadTargetHeightCache, generateMultiHeadParts } from './multiHeadGeometry.ts';
import { translate } from './i18n.ts';
import { messageCode } from './messageCode.ts';
import { quantizeHeightMap } from './heightDithering.ts';
import { srgbChannelsToLab } from './colorDifference.ts';
import { parseHexRgb } from './colorSpace.ts';
import {
    buildFlatPaintLayout,
    heightMapToFlatPaintLayerCounts,
    heightMapToLayerCounts,
    layoutFilamentColumns,
    orientFlatPaintLayerCounts,
} from './flatPaint.ts';
import type { BuildExportMeshes, LoadExportGeometry } from './exportObjectModel.ts';
import { modelPartMesh } from './modelPartMesh.ts';
import {
    createFinalStackTargetHeightCache,
    mapTargetsToPrintablePalette,
    type WeightedLab,
} from './autoPaint.ts';
import { clampProgress, layeredBuildScanProgress, progressInSpan } from './progress.ts';
import { printableFirstLayerHeight, snapToPrintableGridRaw } from './colorSliceHeight.ts';
import { normalizeHexColor } from './colorUtils.ts';
import { summarizeLayoutFiller, type FillerModel } from './fillerFilament.ts';
import { baseLayerCount, standardMappingCeiling, standardMappingFloor } from './baseLayer.ts';
import { yieldToEventLoop } from './yield.ts';

export interface ModelBuildSwatch {
    hex: string;
    a: number;
}

/** Everything a build reads besides the pixels. Mirrors the 3D view's props. */
export interface ModelBuildSettings {
    layerHeight: number;
    /** Requested first layer; the build uses the printable first layer (#195). */
    slicerFirstLayerHeight: number;
    colorSliceHeights: number[];
    colorOrder: number[];
    swatches: ModelBuildSwatch[];
    filamentSwatches?: ModelBuildSwatch[];
    pixelSize: number;
    heightScale?: number;
    smoothMeshingStrength?: SmoothMeshingStrength;
    autoPaintEnabled?: boolean;
    autoPaintTotalHeight?: number;
    autoPaintFinalStack?: FinalPrintableStackSnapshot;
    multiHeadPlan?: MultiHeadRoutingPlan;
    enhancedColorMatch?: boolean;
    preserveSeparation?: boolean;
    separationMaxDeltaE?: number;
    heightDithering?: boolean;
    ditherLineWidth?: number;
    flatPaint?: boolean;
    flatPaintFaceUp?: boolean;
    regionStackPlan?: RegionStackPlan;
    /** Filler filament for hidden Auto-paint material (#275). */
    filler?: FillerModel;
}

export interface ModelBuildImage {
    data: Uint8ClampedArray;
    width: number;
    height: number;
}

/** The opaque pixels' bounding box; the model covers only this crop. */
export interface ModelBuildBounds {
    minX: number;
    minY: number;
    boxW: number;
    boxH: number;
}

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

// Convert hex color to RGB tuple; unreadable colors read as black.
function hexToRGB(hex: string): [number, number, number] {
    return parseHexRgb(hex) ?? [0, 0, 0];
}

// Nearest-color match with small cache to avoid exact equality issues
function buildNearestSwatchFinder(swatches: ModelBuildSwatch[]) {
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
        enhancedColorMatch = false,
        preserveSeparation = false,
        separationMaxDeltaE,
        heightDithering = false,
        ditherLineWidth = 0.42,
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
    const addPart = (part: ModelMeshPart) => {
        parts.push(part);
        callbacks.onPart?.(part);
    };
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
        const builtLayerParts: Array<ModelMeshPart | undefined> = new Array(colorOrder.length);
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

            const activePixels = new Uint8Array(boxW * boxH);
            let activeCount = 0;
            for (let y = 0; y < boxH; y++) {
                activeCount += fillActiveMask(i, topZ, activePixels, y);
                pushLayerDetail(i, SELECTING_PIXELS, progressInSpan(0, 0.35, (y + 1) / boxH));
                if (performance.now() - lastYield > YIELD_MS) {
                    await yieldFrame();
                    if (!isCurrent()) return false;
                    lastYield = performance.now();
                }
            }
            if (activeCount === 0) continue;

            const generatedMesh = await (
                buildSmoothMeshing ? generateSmoothMesh : generateGreedyMesh
            )(activePixels, boxW, boxH, thickness, baseZ, pixelSize, heightScale, {
                yieldIntervalMs: 8,
                ...meshYield,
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
        for (const part of builtLayerParts) {
            if (part) addPart(part);
        }
        return true;
    };

    if (autoPaintEnabled && autoPaintTotalHeight && autoPaintTotalHeight > 0) {
        // === AUTO-PAINT MODE ===
        const pixelHeightMap = new Float32Array(boxW * boxH);
        const minimumSurfaceHeight =
            autoPaintFinalStack?.palette.find((entry) => entry.surfaceEligible !== false)?.height ??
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
                    const key = (data[source] << 16) | (data[source + 1] << 8) | data[source + 2];
                    const height = targets.get(key);
                    if (height === undefined)
                        throw new Error(translate('printing:multiHead.invalidPlan'));
                    pixelHeightMap[y * boxW + x] = height;
                }
                pushScanDetail(MAPPING_COLORS, (y + 1) / boxH);
                if (performance.now() - lastYield > YIELD_MS) {
                    await yieldFrame();
                    if (!isCurrent()) return null;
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
                ? new Map<number, { lab: { L: number; a: number; b: number }; weight: number }>()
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
                        const key = ((pr0 & 0xff) << 16) | ((pg0 & 0xff) << 8) | (pb0 & 0xff);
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
                        autoPaintFinalStack?.settings.separationMaxDeltaE ?? separationMaxDeltaE,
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
                    const cacheKey = ((pr & 0xff) << 16) | ((pg & 0xff) << 8) | (pb & 0xff);
                    const cached = colorHeightCache.get(cacheKey);
                    if (cached !== undefined) {
                        pixelHeightMap[mapIdx] = cached;
                        continue;
                    }

                    const targetHeight = projectHeight(pr, pg, pb);
                    pixelHeightMap[mapIdx] = targetHeight;
                    colorHeightCache.set(cacheKey, targetHeight);
                }
                pushScanDetail(MAPPING_COLORS, (py - minY + 1) / boxH);
                onProgress(layeredBuildScanProgress(py - minY, boxH, colorOrder.length));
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
                        const lum = getLuminance(data[idx], data[idx + 1], data[idx + 2]);
                        minLum = Math.min(minLum, lum);
                        maxLum = Math.max(maxLum, lum);
                    }
                }
            }
            if (maxLum <= minLum) maxLum = minLum + 0.001;
            // A base layer (#95) can be lighter than the colors over it.
            const luminanceFloor = standardMappingFloor(autoPaintFinalStack);
            const luminanceCeiling = standardMappingCeiling(
                autoPaintFinalStack,
                luminanceFloor,
                autoPaintTotalHeight
            );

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
                        colorSliceHeights[colorOrder[0]] || slicerFirstLayerHeight,
                        luminanceFloor
                    );
                    let pixelHeight =
                        firstLayerH + normalizedLum * (luminanceCeiling - firstLayerH);

                    // Snap to layer height grid. This path has always clamped only the minimum
                    // and never rounded to 8 decimals; both are kept so geometry is unchanged.
                    if (layerHeight > 0) {
                        pixelHeight = snapToPrintableGridRaw(
                            pixelHeight,
                            layerHeight,
                            slicerFirstLayerHeight,
                            minimumSurfaceHeight,
                            Infinity
                        );
                    }

                    pixelHeightMap[mapIdx] = pixelHeight;
                }
                pushScanDetail(MAPPING_LUMINANCE, (py - minY + 1) / boxH);
                onProgress(layeredBuildScanProgress(py - minY, boxH, colorOrder.length));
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
            const flatMeshCache = new WeakMap<Uint8Array, Promise<MeshData>>();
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

            // The preview keeps one part per class for its colors.
            // Export meshes each filament as one stepped solid:
            // touching shells make slicers trace walls.
            const exportParts = layout.parts;
            const exportGrid = labelGrid;
            const exportStrength = buildSmoothMeshingStrength;
            const exportHeightScale = heightScale;
            // Timers keep yielding while the window is hidden. Each
            // yield can wait for a preview frame, so yield rarely.
            const exportYield = callbacks.exportYield ?? {
                yieldIntervalMs: 100,
                onYield: yieldToEventLoop,
            };
            const buildExportMeshes: ModelPartsResult['buildExportMeshes'] = async (onProgress) => {
                const meshSolid = await createFlatPaintSolidMesher(
                    exportGrid,
                    boxW,
                    boxH,
                    pixelSize,
                    exportStrength,
                    exportYield
                );
                const columns = layoutFilamentColumns(exportParts, boxW * boxH);
                const levels = columns.heights.map((height) => height * exportHeightScale);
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
            exportMeshes = buildExportMeshes;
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
                (_layerIndex, topZ, activePixels, y) => {
                    let count = 0;
                    const flippedRow = (boxH - 1 - y) * boxW;
                    for (let x = 0; x < boxW; x++) {
                        const pixelHeight = pixelHeightMap[y * boxW + x];
                        if (pixelHeight > 0 && pixelHeight >= topZ - LAYER_ACTIVATION_EPSILON) {
                            activePixels[flippedRow + x] = 1;
                            count++;
                        }
                    }
                    return count;
                },
                { attachPreviewHexes: true, scaleTopZ: false }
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
