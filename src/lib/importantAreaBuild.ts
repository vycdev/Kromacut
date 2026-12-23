import type { ImportantAreaMatch, ThreeDControlsStateShape } from '../types/index.ts';
import { hexToRgb, rgbToHex } from './autoPaint.ts';
import {
    IMPORTANT_AREA_MIN_GAIN,
    importantAreaError,
    stackColorError,
    type ImportantAreaTargets,
} from './autoPaintInputs.ts';
import { deltaE2000, type Rgb } from './colorDifference.ts';
import { linearChannelToSrgb, srgbChannelToLinear } from './colorSpace.ts';
import { getMultiHeadRoutingPlan, routingColorTopLayers } from './multiHeadBuild.ts';

const rgbOf = (hex: string): Rgb => {
    const { r, g, b } = hexToRgb(hex);
    return [r, g, b];
};

/** What a routed color prints as, by how many of its pixels end at each layer, averaged as light. */
function averagePrinted(layerColors: string[], pixels: number[]): Rgb {
    const sum = [0, 0, 0];
    let total = 0;
    pixels.forEach((count, layer) => {
        if (!count) return;
        total += count;
        rgbOf(layerColors[layer]).forEach((v, c) => (sum[c] += count * srgbChannelToLinear(v)));
    });
    return sum.map((v) => linearChannelToSrgb(v / total)) as Rgb;
}

/**
 * Predicted error of a complete build, in the marked area and in the rest of the picture.
 * Undefined for a shared stack without Enhanced color matching: brightness picks its layers, so it
 * doesn't print the colors it predicts, and marks change nothing in it.
 */
function areaErrorOf(
    build: ThreeDControlsStateShape,
    colors: ImportantAreaTargets['colors']
): ImportantAreaMatch['after'] | undefined {
    const plan = getMultiHeadRoutingPlan(build);
    if (!build.autoPaintResult || !(build.enhancedColorMatch || build.regionStackPlan || plan))
        return undefined;
    const byHex = <T>(values: Iterable<readonly [string, T]> | undefined) =>
        new Map([...(values ?? [])].map(([hex, value]) => [rgbToHex(hexToRgb(hex)), value]));
    const regions = byHex(
        build.regionStackPlan?.stacks.map((stack) => [stack.targetHex, stack.deltaE] as const)
    );
    const tops = byHex(plan && routingColorTopLayers(build, plan));
    const heads = byHex(plan?.perColorLayerColors);
    const dithered = byHex(build.colorPrintLayerPixels);
    const shared = stackColorError(build.autoPaintResult);
    return importantAreaError(colors, (hex) => {
        const layerColors = heads.get(hex);
        const pixels = dithered.get(hex);
        if (layerColors && pixels?.some(Boolean))
            return deltaE2000(rgbOf(hex), averagePrinted(layerColors, pixels));
        const printed = layerColors?.[tops.get(hex) ?? -1];
        if (printed) return deltaE2000(rgbOf(hex), rgbOf(printed));
        return regions.get(hex) ?? shared(hex);
    });
}

/**
 * The build to print when part of the image is marked: `marked`, planned with the marks' weight,
 * or `usual`, planned as if nothing were marked. Per-region stacks and Multi-head print other
 * colors than the shared stack predicts, so only complete builds show which one brings the marked
 * area closer. The build's Auto-paint result then reports what it prints there, or nothing when
 * the marks can't change it.
 */
export function importantAreaBuild(
    marked: ThreeDControlsStateShape,
    usual: ThreeDControlsStateShape | undefined,
    colors: ImportantAreaTargets['colors']
): ThreeDControlsStateShape {
    const after = areaErrorOf(marked, colors);
    const before = usual && areaErrorOf(usual, colors);
    const closer =
        after &&
        (!before ||
            // Dithered layers are only counted in a routed build, so it can't be compared with a
            // shared stack.
            (!marked.colorPrintLayerPixels === !usual?.colorPrintLayerPixels &&
                (after.marked ?? Infinity) <
                    (before.marked ?? Infinity) - IMPORTANT_AREA_MIN_GAIN));
    const build = closer || !usual ? marked : usual;
    const printed = build === marked ? after : before;
    return {
        ...build,
        autoPaintResult: build.autoPaintResult && {
            ...build.autoPaintResult,
            importantArea: printed && { ...(before && { before }), after: printed },
        },
    };
}
