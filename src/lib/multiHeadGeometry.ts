import type * as THREE from 'three';
import type { MultiHeadRoutingPlan, SmoothMeshingStrength } from '../types/index.ts';
import type { ModelMeshPart } from '../types/modelMesh.ts';
import { modelPartMesh } from './modelPartMesh.ts';
import type { MeshData, MeshProgress, MeshYieldOptions } from './meshing.ts';
import { createFlatPaintMesher } from './flatPaintMeshing.ts';
import { expandShortHex } from './colorUtils.ts';
import { FILLER_PART_NAME } from './flatPaint.ts';
import { LAYER_ACTIVATION_EPSILON } from './layerActivation.ts';
import { resolveNozzleIndex } from './multiHeadBuild.ts';
import { translate } from './i18n.ts';
import { messageCode } from './messageCode.ts';
import { yieldToEventLoop } from './yield.ts';

const LAYER_MESH_COMPLETE = messageCode('printing:runtime.layerMeshComplete');

export { createMultiHeadTargetHeightCache } from './multiHeadColorHeights.ts';

interface MultiHeadGeometryOptions extends MeshYieldOptions {
    plan: MultiHeadRoutingPlan;
    data: Uint8ClampedArray;
    imageWidth: number;
    minX: number;
    minY: number;
    width: number;
    height: number;
    /** Crop-local image rows, before flipping Y for Three.js. */
    pixelHeights: Float32Array;
    pixelSize: number;
    heightScale: number;
    strength: SmoothMeshingStrength;
    isCurrent?: () => boolean;
    onLayerProgress?: (layer: number, progress: MeshProgress) => void;
    /**
     * Per color, the stack layer where its filler ends (exclusive): hidden
     * material printed in the filler filament (#275).
     */
    fillerLayers?: Readonly<Record<string, number>>;
    /** First layer the filler prints; layers below it are the base layer (#95). */
    fillerStartLayer?: number;
}

/**
 * The most colors one palette can have (several palettes checked at once can leave more in a
 * picture). Up to it, every color has its own parts. A picture above it is mostly a photo nobody
 * reduced and can make hundreds of thousands of parts, too many to build or slice, so its colors
 * with equal stacks share them: it builds like the same picture with one color per stack.
 */
export const MAX_COLORS_WITH_OWN_PARTS = 4096;

interface ColorRegion {
    /** Its color, or one of its colors: all of them give the same layers. */
    hex: string;
    topLayer: number;
    pixels: number[];
    geometry?: MeshData;
}

interface MultiHeadPartInfo {
    layerIndex: number;
    activePixelCount: number;
    metrics?: MeshData['metrics'];
    /** Hidden material printed in the filler filament. */
    filler?: boolean;
}

export interface MultiHeadModelPart extends MultiHeadPartInfo {
    part: ModelMeshPart;
}

export interface MultiHeadMeshPart extends MultiHeadPartInfo {
    mesh: THREE.Mesh;
}

/** {@link generateMultiHeadParts} as three.js meshes. */
export async function* generateMultiHeadMeshes(
    options: MultiHeadGeometryOptions
): AsyncGenerator<MultiHeadMeshPart> {
    for await (const { part, ...info } of generateMultiHeadParts(options)) {
        yield { mesh: modelPartMesh(part), ...info };
    }
}

/** What a color prints and shows up to a top layer: each layer's filament, preview color and filler. */
function stackName(
    {
        plan,
        fillerLayers,
        fillerStartLayer = 0,
    }: Pick<MultiHeadGeometryOptions, 'plan' | 'fillerLayers' | 'fillerStartLayer'>,
    hex: string,
    topLayer: number
): string {
    const layerCount = topLayer + 1;
    const fillerEnd = Math.min(layerCount, fillerLayers?.[hex] ?? 0);
    return [
        topLayer,
        fillerEnd > fillerStartLayer ? fillerEnd : 0,
        plan.colorLayerFilaments.get(hex)?.slice(0, layerCount),
        plan.perColorLayerColors.get(hex)?.slice(0, layerCount),
    ].join('/');
}

/**
 * Partition the image into stable color/height footprints (stack footprints for
 * pictures with many colors, see {@link MAX_COLORS_WITH_OWN_PARTS}), and extrude each
 * on every occupied printer layer using its color's actual filament path. One XY
 * tessellation is shared by ALL regions and layers, including diagonal repairs,
 * so both smoothed and grid-aligned material boundaries remain joined.
 */
export async function* generateMultiHeadParts(
    options: MultiHeadGeometryOptions
): AsyncGenerator<MultiHeadModelPart> {
    const {
        plan,
        data,
        imageWidth,
        minX,
        minY,
        width,
        height,
        pixelHeights,
        pixelSize,
        heightScale,
        strength,
    } = options;
    const onYield = options.onYield ?? yieldToEventLoop;
    const isCurrent = options.isCurrent ?? (() => true);
    let lastYield = performance.now();
    const maybeYield = async () => {
        if (performance.now() - lastYield < (options.yieldIntervalMs ?? 8)) return;
        await onYield();
        lastYield = performance.now();
    };
    const invalidPlan = () => new Error(translate('printing:multiHead.invalidPlan'));
    const heights: number[] = [];
    let top = 0;
    for (const index of plan.patchedSliceData.colorOrder) {
        top += plan.patchedSliceData.colorSliceHeights[index];
        heights.push(top);
    }
    const palette = new Map<number, string>();
    for (const hex of plan.colorLayerFilaments.keys()) {
        palette.set(parseInt(hex.replace('#', ''), 16), hex);
    }
    const labels = new Uint32Array(width * height);
    const regions: ColorRegion[] = [];
    const regionByKey = new Map<string, number>();
    const shareStacks = plan.colorLayerFilaments.size > MAX_COLORS_WITH_OWN_PARTS;
    const regionByStack = new Map<string, number>();
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const source = ((minY + y) * imageWidth + minX + x) * 4;
            const pixelHeight = pixelHeights[y * width + x];
            if (!data[source + 3] || pixelHeight <= 0) continue;
            const hex = palette.get(
                (data[source] << 16) | (data[source + 1] << 8) | data[source + 2]
            );
            if (!hex) throw invalidPlan();
            // Binary search retains exactly the same layer activation tolerance
            // as the ordinary layered builder, without scanning the whole stack.
            let low = 0;
            let high = heights.length;
            while (low < high) {
                const mid = (low + high) >>> 1;
                if (heights[mid] <= pixelHeight + LAYER_ACTIVATION_EPSILON) low = mid + 1;
                else high = mid;
            }
            const topLayer = low - 1;
            if (topLayer < 0) throw invalidPlan();
            const key = `${hex}/${topLayer}`;
            let regionIndex = regionByKey.get(key);
            if (regionIndex === undefined) {
                const stack = shareStacks ? stackName(options, hex, topLayer) : key;
                regionIndex = regionByStack.get(stack);
                if (regionIndex === undefined) {
                    regionIndex = regions.length;
                    regionByStack.set(stack, regionIndex);
                    regions.push({ hex, topLayer, pixels: [] });
                }
                regionByKey.set(key, regionIndex);
            }
            const pixel = (height - 1 - y) * width + x;
            labels[pixel] = regionIndex + 1;
            regions[regionIndex].pixels.push(pixel);
            if (x % 1024 === 0) await maybeYield();
        }
        await maybeYield();
        if (!isCurrent()) return;
    }
    const meshMask = await createFlatPaintMesher(labels, width, height, pixelSize, strength, {
        yieldIntervalMs: options.yieldIntervalMs,
        onYield,
    });
    if (!isCurrent()) return;
    // One mask, set and cleared per region, and each region visits only its
    // own pixels: a photo with thousands of color regions, near together or
    // scattered, no longer allocates and scans the whole image per region (#191).
    const mask = new Uint8Array(labels.length);
    for (let layerIndex = 0; layerIndex < heights.length; layerIndex++) {
        const baseZ = layerIndex === 0 ? 0 : heights[layerIndex - 1];
        const topZ = heights[layerIndex];
        const activeRegions = regions.filter((region) => region.topLayer >= layerIndex);
        for (let regionIndex = 0; regionIndex < activeRegions.length; regionIndex++) {
            const region = activeRegions[regionIndex];
            if (!isCurrent()) return;
            const filamentIndex = plan.colorLayerFilaments.get(region.hex)?.[layerIndex];
            const previewHex = plan.perColorLayerColors.get(region.hex)?.[layerIndex];
            const filament =
                filamentIndex === undefined ? undefined : plan.filaments[filamentIndex];
            const nozzleIndex =
                filamentIndex === undefined
                    ? undefined
                    : resolveNozzleIndex(plan, filamentIndex, layerIndex);
            if (!filament || !previewHex || nozzleIndex === undefined) throw invalidPlan();
            if (!region.geometry) {
                for (let i = 0; i < region.pixels.length; i++) {
                    mask[region.pixels[i]] = 1;
                    if (i % 4096 === 0) await maybeYield();
                }
                if (!isCurrent()) return;
                // Pixels were collected a source row at a time, top-down, and
                // the mask counts rows bottom-up: reverse the row runs to list
                // the cells in ascending order, without a sort.
                const cells = new Int32Array(region.pixels.length);
                let listed = 0;
                for (let end = region.pixels.length; end > 0; ) {
                    const row = Math.floor(region.pixels[end - 1] / width);
                    let start = end - 1;
                    while (start > 0 && Math.floor(region.pixels[start - 1] / width) === row)
                        start--;
                    for (let i = start; i < end; i++) cells[listed++] = region.pixels[i];
                    end = start;
                    await maybeYield();
                }
                if (!isCurrent()) return;
                region.geometry = await meshMask(mask, {
                    cells,
                    yieldIntervalMs: options.yieldIntervalMs,
                    onYield,
                    onProgress: (progress) =>
                        options.onLayerProgress?.(layerIndex, {
                            ...progress,
                            progress:
                                (regionIndex + progress.progress * 0.9) / activeRegions.length,
                        }),
                });
                for (let i = 0; i < region.pixels.length; i++) mask[region.pixels[i]] = 0;
            }
            if (!isCurrent()) return;
            const { positions: unitPositions, indices, metrics } = region.geometry;
            const positions = new Float32Array(unitPositions.length);
            for (let i = 0; i < positions.length; i += 3) {
                positions[i] = unitPositions[i];
                positions[i + 1] = unitPositions[i + 1];
                positions[i + 2] = (unitPositions[i + 2] === 0 ? baseZ : topZ) * heightScale;
                if (i % 6144 === 0) await maybeYield();
            }
            if (!isCurrent()) return;
            const filler =
                layerIndex >= (options.fillerStartLayer ?? 0) &&
                layerIndex < (options.fillerLayers?.[region.hex] ?? 0);
            // Export writes this shared tessellation as-is, so the 3MF keeps
            // the preview's smoothing and each region's physical filament.
            const part: ModelMeshPart = {
                positions,
                indices,
                material: { color: previewHex, roughness: 0.7 },
                userData: {
                    baseZ,
                    topZ,
                    nozzleIndex,
                    kromacutFilamentHex: filament.color,
                    kromacutPreviewVirtualHex: previewHex,
                    kromacutPreviewFilamentHex: filament.color,
                    // Name the 3MF part like its Head Schedule entry: 1-based print
                    // layer, head, and the filament name (hex when it has none).
                    kromacutPartName: `Layer ${layerIndex + 1} · Head ${nozzleIndex} · ${
                        filler ? FILLER_PART_NAME : filament.name || expandShortHex(filament.color)
                    }`,
                },
            };
            yield {
                part,
                layerIndex,
                activePixelCount: region.pixels.length,
                metrics,
                ...(filler ? { filler } : {}),
            };
            options.onLayerProgress?.(layerIndex, {
                phase: 'walls',
                label: LAYER_MESH_COMPLETE,
                progress: (regionIndex + 1) / activeRegions.length,
            });
            await maybeYield();
        }
    }
}
