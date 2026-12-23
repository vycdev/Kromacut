import type { BuildSettings } from '../types/index.ts';
import { sameArea, type ImportantArea } from './importantArea.ts';
import { rebuildSettings } from './keptResults.ts';
import { SETTING_LABELS, type SettingLabelKey } from './settingLabels.ts';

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

/** What a build was made from, to compare with what the next one would be. */
export interface BuildInputs {
    settings: BuildSettings;
    /** Fingerprint of the pixels read, after any speck cleanup. */
    pixels: string | undefined;
    importantArea?: ImportantArea | null;
}

/** Something that can make a built Auto-paint model outdated. */
export type BuildChange = SettingLabelKey | 'image';

/**
 * What changed since an Auto-paint model was built, in panel order. Empty when that cannot be
 * told, as after a Manual build.
 */
export function buildChanges(built: BuildInputs, current: BuildInputs): BuildChange[] {
    if (built.settings.paintMode !== current.settings.paintMode) return [];
    const marked = !!built.importantArea || !!current.importantArea;
    const changes: BuildChange[] = rebuildSettings(built.settings, current.settings).filter(
        (key): key is SettingLabelKey =>
            key in SETTING_LABELS && (key !== 'importantAreaStrength' || marked)
    );
    if (
        !changes.includes('importantAreaStrength') &&
        !sameArea(built.importantArea, current.importantArea)
    ) {
        changes.push('importantAreaStrength');
    }
    // The cleanup reads these, so they can change the pixels of the same image.
    const cleanup = ['omitAtRiskPixels', 'ditherLineWidth', 'pixelSize'] as const;
    if (built.pixels !== current.pixels && !cleanup.some((key) => changes.includes(key))) {
        changes.unshift('image');
    }
    return changes;
}

/** Whether two lists of manual heights or color positions are the same. */
export function sameNumbers(a: readonly number[], b: readonly number[]): boolean {
    return a.length === b.length && a.every((value, index) => value === b[index]);
}
