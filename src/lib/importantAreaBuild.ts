import type { ImportantAreaMatch, ThreeDControlsStateShape } from '../types/index.ts';
import { hexToRgb, rgbToHex } from './autoPaint.ts';
import {
    importantAreaError,
    stackColorError,
    type ImportantAreaTargets,
} from './autoPaintInputs.ts';
import { deltaE2000, type Rgb } from './colorDifference.ts';
import { getMultiHeadRoutingPlan, routingColorTopLayers } from './multiHeadBuild.ts';

/** Smallest gain in the marked area, in mean CIEDE2000, that lets the marks change the build. */
const MIN_GAIN = 0.01;

const rgbOf = (hex: string): Rgb => {
    const { r, g, b } = hexToRgb(hex);
    return [r, g, b];
};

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
    const shared = stackColorError(build.autoPaintResult);
    return importantAreaError(colors, (hex) => {
        const printed = heads.get(hex)?.[tops.get(hex) ?? -1];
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
        after && (!before || (after.marked ?? Infinity) < (before.marked ?? Infinity) - MIN_GAIN);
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
