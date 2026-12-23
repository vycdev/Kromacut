import type { BuildSettings } from '../types/index.ts';
import { DETAIL_KEYS, detailModeOf } from './buildSettings.ts';
import { rebuildSettings } from './keptResults.ts';
import { SETTING_LABELS, type SettingLabelKey } from './settingLabels.ts';

/**
 * Settings that shape a build beside the Auto-paint result. The result's fingerprint covers the
 * rest, such as the filaments and the optimizer, and the filler is compared once resolved.
 */
const SHARED_KEYS: readonly (keyof BuildSettings)[] = [
    'paintMode',
    'layerHeight',
    'slicerFirstLayerHeight',
    'pixelSize',
    'smoothMeshingStrength',
];
const AUTO_PAINT_KEYS: readonly (keyof BuildSettings)[] = [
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
];

/**
 * Whether a build asked for with `built` settings would come out the same with `current` ones. An
 * option of a mode that is off in both, such as Face up without Flat Paint, changes nothing.
 */
export function sameBuildRequest(built: BuildSettings, current: BuildSettings): boolean {
    const changed = rebuildSettings(built, current);
    const same = (key: keyof BuildSettings) => !changed.includes(key);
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
function sameRoutedWeight(built: BuildSettings, current: BuildSettings): boolean {
    return (
        !(current.regionStacks || current.multiHeadMode) ||
        built.importantAreaStrength === current.importantAreaStrength
    );
}

/** Something that can make a built Auto-paint model outdated. */
export type BuildChange = SettingLabelKey | 'calibration';

/** What a build was asked for, to compare with what the next one would be. */
export interface BuildInputs {
    settings: BuildSettings;
    /** Fingerprint of the profile's finished Palette Proof and Stack Matrix results. */
    calibration: string | undefined;
}

/**
 * What changed since an Auto-paint model was built, in panel order. Empty when that cannot be
 * told, as after a Manual build. A new image has no built model, so it is never the reason.
 */
export function buildChanges(
    built: BuildInputs,
    current: BuildInputs,
    /** The image has an important area, without which its strength does nothing. */
    marked: boolean
): BuildChange[] {
    const [before, after] = [built.settings, current.settings];
    if (before.paintMode !== after.paintMode) return [];
    const unmatched = before.enhancedColorMatch ? after : before;
    // Without enhanced matching the panel has no Detail, which then changes along with it.
    const detailFollows =
        before.enhancedColorMatch !== after.enhancedColorMatch &&
        detailModeOf(unmatched) === 'closest';
    const changes: BuildChange[] = rebuildSettings(before, after).filter(
        (key): key is SettingLabelKey =>
            key in SETTING_LABELS &&
            (key !== 'importantAreaStrength' || marked) &&
            !(detailFollows && DETAIL_KEYS.has(key))
    );
    if (built.calibration !== current.calibration) changes.push('calibration');
    return changes;
}

/** Whether two lists of manual heights or color positions are the same. */
export function sameNumbers(a: readonly number[], b: readonly number[]): boolean {
    return a.length === b.length && a.every((value, index) => value === b[index]);
}
