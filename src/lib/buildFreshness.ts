import type { BuildSettings, ImportantAreaMatch } from '../types/index.ts';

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
            (AUTO_PAINT_KEYS.every(same) &&
                // These route by the marked area's weight even when the shared stack is unchanged.
                (!(current.regionStacks || current.multiHeadMode) ||
                    same('importantAreaStrength'))))
    );
}

/**
 * Whether a build routed for the same important area. The shared stack can stay the same while
 * Per-region stacks and Multi-head route colors by the marks, which its fingerprint doesn't show;
 * another area gives another match.
 */
export function sameRoutedArea(
    settings: Pick<BuildSettings, 'regionStacks' | 'multiHeadMode'>,
    built: ImportantAreaMatch | undefined,
    current: ImportantAreaMatch | undefined
): boolean {
    return (
        !(settings.regionStacks || settings.multiHeadMode) ||
        JSON.stringify(built) === JSON.stringify(current)
    );
}

/** Whether two lists of manual heights or color positions are the same. */
export function sameNumbers(a: readonly number[], b: readonly number[]): boolean {
    return a.length === b.length && a.every((value, index) => value === b[index]);
}
