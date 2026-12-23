import type { ImportantAreaMatch, ThreeDControlsStateShape } from '../types/index.ts';
import { hexToRgb, rgbToHex } from './autoPaint.ts';
import { importantAreaError, type ImportantAreaTargets } from './autoPaintInputs.ts';
import { deltaE2000, type Rgb } from './colorDifference.ts';
import { getMultiHeadRoutingPlan, routingColorTopLayers } from './multiHeadBuild.ts';

/** Smallest gain in the marked area, in mean CIEDE2000, that lets the marks change the build. */
const MIN_GAIN = 0.01;

const rgbOf = (hex: string): Rgb => {
    const { r, g, b } = hexToRgb(hex);
    return [r, g, b];
};

const isRouted = (build: ThreeDControlsStateShape) =>
    !!build.regionStackPlan || !!getMultiHeadRoutingPlan(build);

/** Predicted error of a complete build, in the marked area and in the rest of the picture. */
function areaErrorOf(
    build: ThreeDControlsStateShape,
    colors: ImportantAreaTargets['colors']
): ImportantAreaMatch['after'] {
    const byHex = <T>(values: Iterable<readonly [string, T]> | undefined) =>
        new Map([...(values ?? [])].map(([hex, value]) => [rgbToHex(hexToRgb(hex)), value]));
    const mappings = byHex(
        build.autoPaintResult?.finalStack?.targetMappings.map(
            (mapping) => [mapping.targetColor.hex, mapping] as const
        )
    );
    const regions = byHex(
        build.regionStackPlan?.stacks.map((stack) => [stack.targetHex, stack.deltaE] as const)
    );
    const plan = getMultiHeadRoutingPlan(build);
    const tops = byHex(plan && routingColorTopLayers(build, plan));
    const heads = byHex(plan?.perColorLayerColors);
    return importantAreaError(colors, (hex) => {
        const region = regions.get(hex);
        if (region !== undefined) return region;
        const printed = heads.get(hex)?.[tops.get(hex) ?? -1];
        if (printed) return deltaE2000(rgbOf(hex), rgbOf(printed));
        const mapping = mappings.get(hex);
        return (
            mapping &&
            deltaE2000([...mapping.targetColor.rgb] as Rgb, [...mapping.predictedColor.rgb] as Rgb)
        );
    });
}

/**
 * The build to print when part of the image is marked: `marked`, planned with the marks' weight,
 * or `usual`, planned as if nothing were marked. Per-region stacks and Multi-head print other
 * colors than the shared stack predicts, so only complete builds show which one brings the marked
 * area closer. The build's Auto-paint result then reports what it prints there.
 */
export function importantAreaBuild(
    marked: ThreeDControlsStateShape,
    usual: ThreeDControlsStateShape | undefined,
    colors: ImportantAreaTargets['colors']
): ThreeDControlsStateShape {
    const after = areaErrorOf(marked, colors);
    const before = usual && areaErrorOf(usual, colors);
    // Without Enhanced color matching a build that falls back to the shared stack goes by
    // brightness, so it doesn't print the colors it predicts and never replaces a routed one.
    const keepUsual =
        !!usual &&
        ((!marked.enhancedColorMatch && isRouted(usual) && !isRouted(marked)) ||
            !((after.marked ?? Infinity) < (before!.marked ?? Infinity) - MIN_GAIN));
    const build = keepUsual ? usual : marked;
    return {
        ...build,
        autoPaintResult: build.autoPaintResult && {
            ...build.autoPaintResult,
            importantArea: { ...(before && { before }), after: keepUsual ? before! : after },
        },
    };
}
