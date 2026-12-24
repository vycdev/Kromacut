import type { BuildSettings } from '../types/index.ts';
import { effectiveBaseFilamentId } from './baseLayer.ts';
import { DEFAULT_BUILD_SETTINGS, DETAIL_KEYS, detailModeOf } from './buildSettings.ts';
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

/** Flat Paint keeps Multi-head from running; an opened project can have both on. */
const routesHeads = ({ multiHeadMode, flatPaint }: BuildSettings) => multiHeadMode && !flatPaint;
/** Whether each color gets its own route, planned with and without the important area. */
const routesColors = (settings: BuildSettings) => settings.regionStacks || routesHeads(settings);

/**
 * The settings with those that change nothing beside the others set to a fixed value, so changing
 * them alone leaves a build as it is.
 */
function inEffect(settings: BuildSettings, ownStacks: boolean): BuildSettings {
    const headsRoute = routesHeads(settings);
    // Color separation, a region's own stack and matching by brightness leave no heights to dither.
    const dithers =
        settings.heightDithering &&
        !settings.preserveSeparation &&
        !(ownStacks && settings.regionStacks) &&
        (settings.enhancedColorMatch || headsRoute);
    return {
        ...settings,
        // A base that left the profile is None.
        baseFilamentId: effectiveBaseFilamentId(settings.baseFilamentId, settings.filaments),
        multiHeadMode: headsRoute,
        heightDithering: dithers,
        // It sizes the dither dots, and tells which specks are too thin to print.
        ditherLineWidth: dithers || settings.omitAtRiskPixels ? settings.ditherLineWidth : 0,
        // Without enhanced matching the filaments are sorted by brightness, not searched.
        ...(!settings.enhancedColorMatch && {
            optimizerAlgorithm: DEFAULT_BUILD_SETTINGS.optimizerAlgorithm,
            optimizerSeed: undefined,
            maxRepeatedSwaps: 0,
            ...(!settings.preserveSeparation && { failOnSeparationError: true }),
            // Colors that are routed still weigh the important area.
            ...(!settings.regionStacks && !headsRoute && { importantAreaStrength: 0 }),
        }),
    };
}

/** The settings that matter to a build and differ, in panel order. */
const changedSettings = (built: BuildSettings, current: BuildSettings, ownStacks: boolean) =>
    rebuildSettings(inEffect(built, ownStacks), inEffect(current, ownStacks));

/** Whether a build asked for with `built` settings would come out the same with `current` ones. */
export function sameBuildRequest(
    built: BuildSettings,
    current: BuildSettings,
    /** The build has Per-region stacks, not the shared stack they can fall back to. */
    ownStacks = false
): boolean {
    const changed = changedSettings(built, current, ownStacks);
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
    return !routesColors(current) || built.importantAreaStrength === current.importantAreaStrength;
}

/** Fingerprints of the stacks Auto-paint planned for a build. */
export interface PlannedStacks {
    stack: string | undefined;
    /** The one planned without the important area; undefined when nothing is marked or it failed. */
    plain: string | undefined;
}

/** Whether a build with these settings would choose from the stacks it was made from. */
export function samePlannedStacks(
    built: PlannedStacks,
    current: PlannedStacks,
    settings: BuildSettings
): boolean {
    return (
        built.stack !== undefined &&
        built.stack === current.stack &&
        (!routesColors(settings) || built.plain === current.plain)
    );
}

/** Something that can make a built Auto-paint model outdated. */
export type BuildChange = SettingLabelKey | 'calibration';

/** What a build was asked for, to compare with what the next one would be. */
export interface BuildInputs {
    settings: BuildSettings;
    /** Fingerprint of the profile's finished Palette Proof and Stack Matrix results. */
    calibration: string | undefined;
    /** The filler that prints: null for Auto, and for a filament that changes nothing. */
    fillerId: string | null;
}

/**
 * What changed since an Auto-paint model was built, in panel order. Empty when that cannot be
 * told, as after a Manual build. A new image has no built model, so it is never the reason.
 */
export function buildChanges(
    built: BuildInputs,
    current: BuildInputs,
    {
        marked = false,
        ownStacks = false,
    }: {
        /** The image has an important area, without which its strength does nothing. */
        marked?: boolean;
        /** As in `sameBuildRequest`. */
        ownStacks?: boolean;
    } = {}
): BuildChange[] {
    const [before, after] = [built.settings, current.settings];
    if (before.paintMode !== after.paintMode) return [];
    const unmatched = before.enhancedColorMatch ? after : before;
    // Without enhanced matching the panel has no Detail, which then changes along with it.
    const detailFollows =
        before.enhancedColorMatch !== after.enhancedColorMatch &&
        detailModeOf(unmatched) === 'closest';
    // A setting that only takes effect because of another change is not one itself.
    const edited = rebuildSettings(before, after);
    const changes: BuildChange[] = changedSettings(before, after, ownStacks).filter(
        (key): key is SettingLabelKey =>
            key in SETTING_LABELS &&
            edited.includes(key) &&
            (key !== 'importantAreaStrength' || marked) &&
            (key !== 'fillerFilamentId' || built.fillerId !== current.fillerId) &&
            !(detailFollows && DETAIL_KEYS.has(key))
    );
    if (built.calibration !== current.calibration) changes.push('calibration');
    return changes;
}

/** Whether two lists of manual heights or color positions are the same. */
export function sameNumbers(a: readonly number[], b: readonly number[]): boolean {
    return a.length === b.length && a.every((value, index) => value === b[index]);
}
