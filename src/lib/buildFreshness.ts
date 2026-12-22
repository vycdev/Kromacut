import type { BuildSettings } from '../types/index.ts';
import { fingerprintAppearanceFilaments } from './appearanceProfile.ts';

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
        (current.paintMode !== 'autopaint' || AUTO_PAINT_KEYS.every(same))
    );
}

/** Something that can make a built Auto-paint model outdated. */
export type BuildChange =
    | Exclude<keyof BuildSettings, 'paintMode' | 'calibrationLayerHeight'>
    | 'image';

/** Every setting an Auto-paint build reads, with the setting that switches it on, if any. */
const AUTO_PAINT_CHANGES: Record<Exclude<BuildChange, 'image'>, keyof BuildSettings | null> = {
    layerHeight: null,
    slicerFirstLayerHeight: null,
    pixelSize: null,
    filaments: null,
    baseFilamentId: null,
    fillerFilamentId: null,
    autoPaintMaxHeight: null,
    enhancedColorMatch: null,
    maxRepeatedSwaps: 'enhancedColorMatch',
    preserveSeparation: 'enhancedColorMatch',
    separationMaxDeltaE: 'preserveSeparation',
    failOnSeparationError: 'preserveSeparation',
    heightDithering: 'enhancedColorMatch',
    omitAtRiskPixels: null,
    ditherLineWidth: null,
    flatPaint: null,
    flatPaintFaceUp: 'flatPaint',
    regionStacks: null,
    regionStacksMaxFilaments: 'regionStacks',
    multiHeadMode: null,
    multiHeadCount: 'multiHeadMode',
    multiHeadSearchDepth: 'multiHeadMode',
    multiHeadColorMode: 'multiHeadMode',
    optimizerAlgorithm: 'enhancedColorMatch',
    optimizerSeed: 'enhancedColorMatch',
    regionWeightingMode: 'enhancedColorMatch',
    transitionOpacity: null,
    smoothMeshingStrength: null,
};

/**
 * What changed since an Auto-paint model was built, most basic first. Empty when the settings
 * cannot tell, as after a Manual build.
 */
export function buildChanges(
    built: BuildSettings,
    current: BuildSettings,
    /** Whether both results read the same pixels, after any speck cleanup. */
    samePixels: boolean
): BuildChange[] {
    if (built.paintMode !== current.paintMode) return [];
    const changes: BuildChange[] = [];
    for (const [key, parent] of Object.entries(AUTO_PAINT_CHANGES) as Array<
        [Exclude<BuildChange, 'image'>, keyof BuildSettings | null]
    >) {
        if (parent && !current[parent]) continue;
        const same =
            key === 'filaments'
                ? fingerprintAppearanceFilaments(built.filaments) ===
                  fingerprintAppearanceFilaments(current.filaments)
                : built[key] === current[key];
        if (!same) changes.push(key);
    }
    // The cleanup reads these, so they can change the pixels of the same image.
    const cleanup = ['omitAtRiskPixels', 'ditherLineWidth', 'pixelSize'] as const;
    if (!samePixels && !cleanup.some((key) => changes.includes(key))) changes.unshift('image');
    return changes;
}

/** Whether two lists of manual heights or color positions are the same. */
export function sameNumbers(a: readonly number[], b: readonly number[]): boolean {
    return a.length === b.length && a.every((value, index) => value === b[index]);
}
