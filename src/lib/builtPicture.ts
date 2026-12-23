/**
 * The picture a build prints: every pixel in the predicted color of its visible top layer, from
 * the same columns the model build meshes. Shows a plan, applied or not, next to another one and
 * says how close it comes to the image. React-free.
 */
import { deltaE2000Lab } from './colorDifference.ts';
import {
    formatHexRgb,
    linearChannelToSrgb,
    parseHexRgb,
    srgbChannelToLinear,
    srgbChannelsToLab,
    type Rgb,
} from './colorSpace.ts';
import { heightMapToFlatPaintLayerCounts, heightMapToLayerCounts } from './flatPaint.ts';
import { repairBinaryCornerContacts } from './meshing.ts';
import { opaqueBounds, type ModelBuildImage, type ModelBuildSettings } from './modelBuild.ts';
import { autoPaintPixelHeights, buildNearestSwatchFinder, stackLayerTops } from './pixelColumns.ts';
import { regionStackClasses, regionStackLabels } from './regionStacks.ts';

/** Layers at or under this thickness get no mesh, so the layer below stays visible. */
const VISIBLE_LAYER_MIN_MM = 0.0001;

const pixelKey = (data: Uint8ClampedArray, offset: number) =>
    (data[offset] << 16) | (data[offset + 1] << 8) | data[offset + 2];

/**
 * How many layers up each relief column's visible top is, 0 for none. The mesher fills a pixel
 * where two regions of a layer touch only at a corner, so columns can end higher than planned.
 */
function reliefTopLayers(
    counts: Uint16Array,
    width: number,
    height: number,
    visibleLayers: boolean[]
): Uint16Array {
    const tops = new Uint16Array(counts.length);
    // The mesher's rows run bottom-up, which decides which pixel it fills.
    const meshIndex = (index: number) =>
        (height - 1 - Math.floor(index / width)) * width + (index % width);
    visibleLayers.forEach((visible, layer) => {
        if (!visible) return;
        const mask = new Uint8Array(counts.length);
        let active = false;
        for (let index = 0; index < counts.length; index++) {
            if (counts[index] <= layer) continue;
            mask[meshIndex(index)] = 1;
            active = true;
        }
        if (!active) return;
        const printed = repairBinaryCornerContacts(mask, width, height);
        for (let index = 0; index < counts.length; index++) {
            if (printed[meshIndex(index)]) tops[index] = layer + 1;
        }
    });
    return tops;
}

/**
 * Draw the build of `image`, which must be the pixels the model is built from. The result has the
 * image's size, is transparent where nothing prints, and shows the face people look at, so a
 * face-down Flat Paint is not mirrored. The filler never shows: it only prints hidden material.
 */
export async function renderBuiltPicture(
    image: ModelBuildImage,
    settings: ModelBuildSettings
): Promise<ModelBuildImage> {
    const { data, width, height } = image;
    const picture = new Uint8ClampedArray(data.length);
    const bounds = opaqueBounds(image);
    const { minX, minY, boxW, boxH } = bounds;
    /** Paints each crop pixel; `colorAt` returns nothing where nothing prints. */
    const paint = (colorAt: (cropIndex: number, offset: number) => Rgb | null | undefined) => {
        for (let y = 0; y < boxH; y++) {
            for (let x = 0; x < boxW; x++) {
                const offset = ((minY + y) * width + minX + x) * 4;
                const color = colorAt(y * boxW + x, offset);
                if (!color) continue;
                picture[offset] = color[0];
                picture[offset + 1] = color[1];
                picture[offset + 2] = color[2];
                picture[offset + 3] = 255;
            }
        }
        return { data: picture, width, height };
    };

    const { colorOrder, colorSliceHeights, swatches, multiHeadPlan, regionStackPlan } = settings;
    const swatchColors = swatches.map((swatch) => parseHexRgb(swatch.hex) ?? ([0, 0, 0] as Rgb));
    const layerTops = stackLayerTops(settings);
    const paintRelief = (counts: Uint16Array) => {
        const visible = colorOrder.map(
            (swatchIndex, layer) =>
                !!swatches[swatchIndex] &&
                (layer === 0 ? layerTops[0] : colorSliceHeights[swatchIndex] || 0) >
                    VISIBLE_LAYER_MIN_MM
        );
        const tops = reliefTopLayers(counts, boxW, boxH, visible);
        return paint((cropIndex) => swatchColors[colorOrder[tops[cropIndex] - 1]]);
    };

    if (!settings.autoPaintEnabled || !((settings.autoPaintTotalHeight ?? 0) > 0)) {
        const nearestSwatch = buildNearestSwatchFinder(swatches);
        const layerCountOf = new Map(
            colorOrder.map((swatchIndex, layer) => [swatchIndex, layer + 1])
        );
        const counts = new Uint16Array(boxW * boxH);
        for (let y = 0; y < boxH; y++) {
            for (let x = 0; x < boxW; x++) {
                const offset = ((minY + y) * width + minX + x) * 4;
                if (!data[offset + 3]) continue;
                const swatch = nearestSwatch(data[offset], data[offset + 1], data[offset + 2]);
                counts[y * boxW + x] = layerCountOf.get(swatch) ?? 0;
            }
        }
        return paintRelief(counts);
    }

    if (regionStackPlan) {
        const labels = regionStackLabels({
            plan: regionStackPlan,
            data,
            imageWidth: width,
            minX,
            minY,
            width: boxW,
            height: boxH,
        });
        const faces = regionStackClasses(regionStackPlan).representatives.map((index) =>
            parseHexRgb(regionStackPlan.stacks[index].predictedHex)
        );
        return paint((cropIndex) => faces[labels[cropIndex] - 1]);
    }

    const heights = await autoPaintPixelHeights(image, bounds, settings, layerTops);
    if (!heights) throw new Error('Built picture stopped');
    if (settings.flatPaint) {
        const counts = settings.flatPaintFaceUp
            ? heightMapToLayerCounts(heights, layerTops)
            : heightMapToFlatPaintLayerCounts(heights, layerTops, settings.layerHeight);
        return paint((cropIndex) => swatchColors[colorOrder[counts[cropIndex] - 1]]);
    }
    const counts = heightMapToLayerCounts(heights, layerTops);
    if (multiHeadPlan) {
        const layerColors = new Map(
            [...multiHeadPlan.perColorLayerColors].map(([hex, layers]) => [
                Number.parseInt(hex.replace('#', ''), 16),
                Array.from(layers, (layer) => parseHexRgb(layer)),
            ])
        );
        return paint(
            (cropIndex, offset) => layerColors.get(pixelKey(data, offset))?.[counts[cropIndex] - 1]
        );
    }
    return paintRelief(counts);
}

/** One color of the image and what the build prints for it. */
export interface BuiltPictureColor {
    targetHex: string;
    /** What it prints as; a dithered color is averaged as light. Null when none of it prints. */
    builtHex: string | null;
    /** CIEDE2000 between the two; null when none of it prints. */
    deltaE: number | null;
    /** Its part of the image's opaque pixels, 0–1. */
    share: number;
    /** The part of its own pixels that prints nothing, 0–1. */
    unprintedShare: number;
}

export interface BuiltPictureSummary {
    /** The image's most common colors, most common first. */
    colors: BuiltPictureColor[];
    /** Distinct colors in the image, which `colors` may cut short. */
    colorCount: number;
    /** Printed-area average CIEDE2000; null when nothing prints. */
    averageDeltaE: number | null;
    /** 95% of the printed area is at or below this CIEDE2000; null when nothing prints. */
    p95DeltaE: number | null;
    /** The part of the image's opaque pixels that prints nothing, 0–1. */
    unprintedShare: number;
}

/**
 * Compare a built picture with `image`: the 2D image as the user sees it, not the simulated
 * printable pixels, so plans with a different line width are judged against the same picture.
 */
export function summarizeBuiltPicture(
    image: ModelBuildImage,
    picture: ModelBuildImage,
    { maxColors = 256 }: { maxColors?: number } = {}
): BuiltPictureSummary {
    if (image.width !== picture.width || image.height !== picture.height)
        throw new Error('The built picture and the image differ in size');
    const totals = new Map<
        number,
        { pixels: number; printed: number; r: number; g: number; b: number }
    >();
    const linear = Float64Array.from({ length: 256 }, (_, value) => srgbChannelToLinear(value));
    let opaque = 0;
    let printed = 0;
    for (let offset = 0; offset < image.data.length; offset += 4) {
        if (!image.data[offset + 3]) continue;
        opaque++;
        const key = pixelKey(image.data, offset);
        let total = totals.get(key);
        if (!total) totals.set(key, (total = { pixels: 0, printed: 0, r: 0, g: 0, b: 0 }));
        total.pixels++;
        if (!picture.data[offset + 3]) continue;
        printed++;
        total.printed++;
        total.r += linear[picture.data[offset]];
        total.g += linear[picture.data[offset + 1]];
        total.b += linear[picture.data[offset + 2]];
    }

    const entries = [...totals].map(([key, total]) => {
        const target: Rgb = [key >> 16, (key >> 8) & 0xff, key & 0xff];
        const built = total.printed
            ? ([total.r, total.g, total.b].map((sum) =>
                  linearChannelToSrgb(sum / total.printed)
              ) as Rgb)
            : null;
        return {
            target,
            built,
            pixels: total.pixels,
            printed: total.printed,
            deltaE: built
                ? deltaE2000Lab(srgbChannelsToLab(...target), srgbChannelsToLab(...built))
                : null,
        };
    });

    let sum = 0;
    let covered = 0;
    let p95DeltaE: number | null = null;
    for (const entry of entries
        .filter((candidate) => candidate.printed > 0)
        .sort((a, b) => a.deltaE! - b.deltaE!)) {
        sum += entry.deltaE! * entry.printed;
        covered += entry.printed;
        if (p95DeltaE === null && covered >= printed * 0.95) p95DeltaE = entry.deltaE;
    }
    return {
        colors: entries
            .sort((a, b) => b.pixels - a.pixels)
            .slice(0, maxColors)
            .map((entry) => ({
                targetHex: formatHexRgb(...entry.target),
                builtHex: entry.built && formatHexRgb(...entry.built),
                deltaE: entry.deltaE,
                share: entry.pixels / opaque,
                unprintedShare: 1 - entry.printed / entry.pixels,
            })),
        colorCount: entries.length,
        averageDeltaE: printed ? sum / printed : null,
        p95DeltaE,
        unprintedShare: opaque ? 1 - printed / opaque : 0,
    };
}
