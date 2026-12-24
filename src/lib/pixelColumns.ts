/**
 * Which stack layers each pixel of a build prints: the mapping from image colors to column
 * heights. The model build meshes these columns and `builtPicture.ts` draws them, so a predicted
 * picture always shows what the build prints. React-free.
 */
import { createHeightProjector, getLuminance } from './colorHeight.ts';
import { createMultiHeadTargetHeightCache } from './multiHeadColorHeights.ts';
import { translate } from './i18n.ts';
import { quantizeHeightMap } from './heightDithering.ts';
import { srgbChannelsToLab } from './colorDifference.ts';
import { parseHexRgb } from './colorSpace.ts';
import {
    createFinalStackTargetHeightCache,
    mapTargetsToPrintablePalette,
    type WeightedLab,
} from './autoPaint.ts';
import { printableFirstLayerHeight, snapToPrintableGridRaw } from './colorSliceHeight.ts';
import { standardMappingCeiling, standardMappingFloor } from './baseLayer.ts';
import type {
    ModelBuildBounds,
    ModelBuildImage,
    ModelBuildSettings,
    ModelBuildSwatch,
} from '../types/modelBuild.ts';

/** How an Auto-paint build picks heights: routed heads, matched colors or brightness. */
export type PixelHeightMapping = 'heads' | 'colors' | 'luminance';

export interface PixelHeightCallbacks {
    /** After each mapped row of the crop. */
    onRow?: (mapping: PixelHeightMapping, row: number) => void;
    /** Lets the host breathe between rows; false stops the mapping, which then returns null. */
    yieldIfDue?: () => Promise<boolean>;
}

// Convert hex color to RGB tuple; unreadable colors read as black.
function hexToRGB(hex: string): [number, number, number] {
    return parseHexRgb(hex) ?? [0, 0, 0];
}

// Nearest-color match with small cache to avoid exact equality issues
export function buildNearestSwatchFinder(swatches: ModelBuildSwatch[]) {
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

/** The top height of each stack layer in mm, bottom-up; the first is a printable first layer. */
export function stackLayerTops(
    settings: Pick<
        ModelBuildSettings,
        'colorOrder' | 'colorSliceHeights' | 'layerHeight' | 'slicerFirstLayerHeight'
    >
): number[] {
    const firstLayerHeight = printableFirstLayerHeight(
        settings.layerHeight,
        settings.slicerFirstLayerHeight
    );
    const tops: number[] = [];
    let runningHeight = 0;
    settings.colorOrder.forEach((fi, pos) => {
        const h = settings.colorSliceHeights[fi] || 0;
        runningHeight += pos === 0 ? Math.max(h, firstLayerHeight) : h;
        tops[pos] = runningHeight;
    });
    return tops;
}

/**
 * Each crop pixel's Auto-paint column height in mm on the printable grid, image rows top-down; 0
 * where the image is transparent. Per-region stacks map colors to stacks instead, so they leave
 * every height at 0. Returns null when `yieldIfDue` stops it.
 */
export async function autoPaintPixelHeights(
    image: ModelBuildImage,
    bounds: ModelBuildBounds,
    settings: ModelBuildSettings,
    cumulativeHeights: number[],
    { onRow, yieldIfDue }: PixelHeightCallbacks = {}
): Promise<Float32Array | null> {
    const {
        layerHeight,
        colorSliceHeights,
        colorOrder,
        swatches,
        pixelSize,
        autoPaintTotalHeight = 0,
        autoPaintFinalStack,
        multiHeadPlan,
        enhancedColorMatch = false,
        preserveSeparation = false,
        separationMaxDeltaE,
        heightDithering = false,
        ditherLineWidth = 0.42,
        regionStackPlan,
    } = settings;
    const slicerFirstLayerHeight = printableFirstLayerHeight(
        layerHeight,
        settings.slicerFirstLayerHeight
    );
    const { data } = image;
    const fullW = image.width;
    const { minX, minY, boxW, boxH } = bounds;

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
            onRow?.('heads', y);
            if (yieldIfDue && !(await yieldIfDue())) return null;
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
            onRow?.('colors', py - minY);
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
                let pixelHeight = firstLayerH + normalizedLum * (luminanceCeiling - firstLayerH);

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
            onRow?.('luminance', py - minY);
        }
    }
    return pixelHeightMap;
}
