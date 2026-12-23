import type { BuildSettings } from '../types/index.ts';

/**
 * Settings that shape a build beside the Auto-paint result. The result's fingerprint covers the
 * rest, such as the filaments and the optimizer, and the filler is compared once resolved.
 */
const SHARED_KEYS = [
    'paintMode',
    'layerHeight',
    'slicerFirstLayerHeight',
    'pixelSize',
    'smoothMeshingStrength',
] as const satisfies readonly (keyof BuildSettings)[];
const AUTO_PAINT_KEYS = [
    'baseFilamentId',
    'ditherLineWidth',
    'enhancedColorMatch',
    'flatPaint',
    'flatPaintFaceUp',
    'heightDithering',
    'multiHeadColorMode',
    'multiHeadCount',
    'multiHeadMode',
    'multiHeadSearchDepth',
    'omitAtRiskPixels',
    'preserveSeparation',
    'regionStacks',
    'regionStacksMaxFilaments',
    'separationMaxDeltaE',
] as const satisfies readonly (keyof BuildSettings)[];

/** Whether a build asked for with `built` settings would come out the same with `current` ones. */
export function sameBuildRequest(built: BuildSettings, current: BuildSettings): boolean {
    const same = (key: keyof BuildSettings) => built[key] === current[key];
    return (
        SHARED_KEYS.every(same) &&
        (current.paintMode !== 'autopaint' ||
            (AUTO_PAINT_KEYS.every(same) && sameRoutedWeight(built, current)))
    );
}

/**
 * Whether a build gave the important area the same weight. Per-region stacks and Multi-head route
 * by it even when the shared stack, and so its fingerprint, is unchanged.
 */
export function sameRoutedWeight(built: BuildSettings, current: BuildSettings): boolean {
    return (
        !(current.regionStacks || current.multiHeadMode) ||
        built.importantAreaStrength === current.importantAreaStrength
    );
}

/** Whether two lists of manual heights or color positions are the same. */
export function sameNumbers(a: readonly number[], b: readonly number[]): boolean {
    return a.length === b.length && a.every((value, index) => value === b[index]);
}
