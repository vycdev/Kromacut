/**
 * Kept results: builds the user set aside to compare with later ones. A kept result holds the
 * settings that made it, a small picture of what it prints and its numbers, never the model;
 * choosing it builds the model again from the settings. React-free.
 */
import type {
    BuildSettings,
    Filament,
    FillerSummary,
    ThreeDControlsStateShape,
} from '../types/index.ts';
import type { BuiltPictureSummary } from './builtPicture.ts';
import { BUILD_SETTING_KEYS } from './buildSettings.ts';
import { toHex6 } from './colorUtils.ts';
import { applyLibraryEdits, findLibraryFilament, type LibraryFilament } from './filamentLibrary.ts';
import { stableHash32 } from './fingerprint.ts';
import { faceDownBaseExtraThickness } from './flatPaint.ts';
import type { MultiHeadScheduleEvent } from './multiHeadSchedule.ts';
import { samePrintProfile } from './printProfile.ts';
import {
    instructionHeadSchedule,
    instructionSwapPlan,
    printInstructionSettingsFromState,
} from './printInstructionSettings.ts';

/** Most results kept at once. */
export const MAX_KEPT_RESULTS = 4;
/** Longest side of a kept picture; larger ones are scaled down. */
export const KEPT_PICTURE_MAX_SIDE = 1024;

export interface KeptResultStats {
    /** Printed-area average CIEDE2000 against the 2D image; null when nothing prints. */
    averageDeltaE: number | null;
    /** The part of the image that prints nothing, 0–1. */
    unprintedShare: number;
    /** Height of the built model, which can be lower than the planned stack. */
    heightMm: number;
    /** Filament changes by hand; null when the printer changes filaments within layers. */
    swaps: number | null;
    filaments: { color: string; name?: string }[];
}

export interface KeptResult {
    id: string;
    /** Every setting the build was asked for. */
    settings: BuildSettings;
    /** The filament profile selected for the build; its calibration shapes the plan too. */
    profileId: string | null;
    /** Checksum of the 2D image it was built from (`pixelChecksum`). */
    imageChecksum: string;
    /** An important area counted in the plan; the marks themselves stay with the image. */
    marked?: true;
    /** `builtPlanFingerprint` of the build, to check a rebuild against. */
    planFingerprint: string;
    picture: { png: Blob; width: number; height: number };
    stats: KeptResultStats;
}

/** Settings to build with, and the filament profile selected with them. */
export type RestorePoint = Pick<KeptResult, 'settings' | 'profileId'>;

/** Asks the 3D panel to put settings back and build once Auto-paint has a plan for them. */
export interface RestoreRequest extends RestorePoint {
    id: number;
}

/** The size a kept picture is stored at. */
export function keptPictureSize(width: number, height: number): { width: number; height: number } {
    const scale = Math.min(1, KEPT_PICTURE_MAX_SIDE / Math.max(width, height));
    return {
        width: Math.max(1, Math.round(width * scale)),
        height: Math.max(1, Math.round(height * scale)),
    };
}

/** Names the plan a model was built from, also when its routing fell back to the shared stack. */
export function builtPlanFingerprint(state: ThreeDControlsStateShape): string {
    const plan = state.autoPaintResult?.finalStack?.fingerprint ?? '';
    const asked = state.requestedSettings;
    const multiHead = !!asked?.multiHeadMode && !asked.flatPaint;
    const fellBack = multiHead
        ? !state.multiHeadMode
        : !!asked?.regionStacks && !state.regionStackPlan;
    if (fellBack) return `${plan}:shared`;
    // An important area can change the routing on top of the same shared stack, unless the build
    // planned without it was kept.
    const area = state.autoPaintResult?.importantArea;
    if (!area || area.before?.marked === area.after.marked) return plan;
    const routes =
        state.regionStackPlan?.stacks.map(({ targetHex, runs }) => [
            targetHex,
            runs.map(({ filamentId, layerCount }) => [filamentId, layerCount]),
        ]) ??
        (state.multiHeadMode && state.colorLayerFilaments && [...state.colorLayerFilaments]);
    return routes ? `${plan}:${stableHash32(JSON.stringify(routes)).toString(16)}` : plan;
}

/** Filaments that print in the lowest `layerCount` layers, in the working list's order. */
function builtFilaments(
    state: ThreeDControlsStateShape,
    heads: MultiHeadScheduleEvent[] | null,
    layerCount: number,
    fillerSummary?: FillerSummary | null
): Filament[] {
    const used = new Set<string>();
    if (state.regionStackPlan) {
        for (const stack of state.regionStackPlan.stacks) {
            for (const run of stack.runs) used.add(run.filamentId);
        }
    } else if (heads) {
        for (const { startLayer, nozzles } of heads) {
            if (startLayer > layerCount) continue;
            for (const nozzle of nozzles) if (!nozzle.empty) used.add(nozzle.filamentId);
        }
    } else {
        // A shared-sequence filler prints whole layers in place of their filament.
        const { startLayer = 0, sharedLayers = 0 } = state.builtFiller ?? {};
        const layers = state.autoPaintResult?.finalStack?.layers ?? [];
        layers.slice(0, layerCount).forEach((layer, index) => {
            if (index < startLayer || index >= startLayer + sharedLayers) {
                used.add(layer.filamentId);
            }
        });
    }
    // In slabs the filler can also replace all of a filament.
    const printed = fillerSummary?.printedHexes?.map((hex) => toHex6(hex));
    // A chosen filler can have nothing to fill.
    const fillerId = fillerSummary?.share !== 0 ? state.builtFiller?.filamentId : undefined;
    return state.filaments.filter(
        ({ id, color }) =>
            id === fillerId || (used.has(id) && (!printed || printed.includes(toHex6(color))))
    );
}

/** The numbers a built Auto-paint state is compared by. */
export function keptResultStats(
    state: ThreeDControlsStateShape,
    picture: Pick<BuiltPictureSummary, 'averageDeltaE' | 'unprintedShare'>,
    heightMm: number,
    fillerSummary?: FillerSummary | null
): KeptResultStats {
    const settings = printInstructionSettingsFromState(state, fillerSummary);
    const heads = instructionHeadSchedule(settings);
    // Layers of the plan above the built model print nothing, so their swaps never happen.
    const { layerHeight, slicerFirstLayerHeight: firstLayer } = settings;
    const aboveFirst = (heightMm - firstLayer) / layerHeight;
    // Face-down, the first layer is the clear carrier, and a base layer at the back is thicker.
    const layerCount =
        settings.flatPaint && !settings.flatPaintFaceUp
            ? Math.round(
                  aboveFirst -
                      (settings.baseLayer
                          ? faceDownBaseExtraThickness(firstLayer, layerHeight) / layerHeight
                          : 0)
              )
            : 1 + Math.round(aboveFirst);
    let swaps: number | null = null;
    if (!settings.flatPaint && !settings.regionStacks) {
        swaps = heads
            ? heads.reduce(
                  (sum, event) =>
                      sum +
                      (event.isPrePrint || event.startLayer > layerCount ? 0 : event.swapCount),
                  0
              )
            : instructionSwapPlan(settings).filter(
                  (entry) => entry.type === 'swap' && entry.layer <= layerCount
              ).length;
    }
    return {
        averageDeltaE: picture.averageDeltaE,
        unprintedShare: picture.unprintedShare,
        heightMm,
        swaps,
        filaments: builtFilaments(state, heads, layerCount, fillerSummary).map(
            ({ color, name }) => ({
                color,
                ...(name ? { name } : {}),
            })
        ),
    };
}

/**
 * Options that do nothing until a setting they belong to is on. `failOnSeparationError` is not one:
 * it is always part of the automatic seed.
 */
const DEPENDS_ON: Partial<Record<keyof BuildSettings, readonly (keyof BuildSettings)[]>> = {
    separationMaxDeltaE: ['preserveSeparation'],
    flatPaintFaceUp: ['flatPaint'],
    regionStacksMaxFilaments: ['regionStacks'],
    multiHeadCount: ['multiHeadMode'],
    multiHeadSearchDepth: ['multiHeadMode'],
    multiHeadColorMode: ['multiHeadMode'],
    // It sizes the dither dots, and tells which specks are too thin to print.
    ditherLineWidth: ['heightDithering', 'omitAtRiskPixels'],
};
/** The calibration wedge's own layer height never reaches a build. */
const NOT_BUILT = new Set<keyof BuildSettings>(['calibrationLayerHeight']);

/** Whether two filaments are the same; a project of an older version has its colors in capitals. */
export function sameFilament(a: Filament, b: Filament): boolean {
    const values = (filament: Filament) => [
        filament.id,
        toHex6(filament.color) ?? filament.color,
        filament.td,
        filament.name ?? '',
        filament.brand ?? '',
        filament.calibration ?? null,
    ];
    return a === b || JSON.stringify(values(a)) === JSON.stringify(values(b));
}

/** Whether two filaments print the same; a name or brand changes no plan and no model. */
export const printsSame = (a: Filament, b: Filament) =>
    a === b || sameFilament({ ...a, name: '', brand: '' }, { ...b, name: '', brand: '' });

/** Settings that only change the downloaded file, never the model. */
const DOWNLOAD_ONLY = new Set<keyof BuildSettings>(['printProfile', 'filamentSwaps']);

/** The settings a build is downloaded with: its own, and `current` ones that only change the file. */
export function downloadSettings(built: BuildSettings, current: BuildSettings): BuildSettings {
    const { printProfile, filamentSwaps } = current;
    return { ...built, printProfile, filamentSwaps };
}

/** The settings a model built with `built` has to be built again for, in panel order. */
export function rebuildSettings(
    built: BuildSettings,
    current: BuildSettings
): (keyof BuildSettings)[] {
    return differentBuildSettings(built, current, printsSame).filter(
        (key) => !DOWNLOAD_ONLY.has(key)
    );
}

/** Whether a model built with `built` has to be built again for `current`. */
export function needsRebuild(built: BuildSettings, current: BuildSettings): boolean {
    return rebuildSettings(built, current).length > 0;
}

/**
 * A library to follow edits from (`followLibraryEdits`), with the entries `now` has gained. A
 * filament from an opened project can get its entry, and then a new name, after a build.
 */
export function withNewEntries(
    before: readonly LibraryFilament[],
    now: readonly LibraryFilament[]
): readonly LibraryFilament[] {
    const added = now.filter(
        (entry) => !before.some(({ id }) => id === entry.id) && !findLibraryFilament(before, entry)
    );
    return added.length ? [...before, ...added] : before;
}

/**
 * Settings after edits turned the filament library from `before` into `after`: names, brands and
 * slicer settings follow their entries, as they do in the panel. A recolored entry is another
 * filament here, because the new color would give another plan. Returns `settings` itself when
 * nothing changes.
 */
export function followLibraryEdits(
    settings: BuildSettings,
    before: readonly LibraryFilament[],
    after: readonly LibraryFilament[]
): BuildSettings {
    if (before === after) return settings;
    const colors = new Map(before.map(({ id, color }) => [id, toHex6(color)]));
    const sameColor = after.filter(({ id, color }) => colors.get(id) === toHex6(color));
    const filaments = applyLibraryEdits(settings.filaments, before, sameColor);
    return filaments === settings.filaments ? settings : { ...settings, filaments };
}

/** `followLibraryEdits` for a kept result, whose list of printed filaments has names too. */
export function followLibraryEditsInResult(
    result: KeptResult,
    before: readonly LibraryFilament[],
    after: readonly LibraryFilament[]
): KeptResult {
    const settings = followLibraryEdits(result.settings, before, after);
    if (settings === result.settings) return result;
    const filaments = result.stats.filaments.map((listed) => {
        const index = result.settings.filaments.findIndex(
            ({ color, name }) =>
                (name || undefined) === listed.name && toHex6(color) === toHex6(listed.color)
        );
        const name = index < 0 ? listed.name : settings.filaments[index].name;
        return { color: listed.color, ...(name ? { name } : {}) };
    });
    return { ...result, settings, stats: { ...result.stats, filaments } };
}

/** Settings that make two builds different, in panel order. */
export function differentBuildSettings(
    a: BuildSettings,
    b: BuildSettings,
    same: (a: Filament, b: Filament) => boolean = sameFilament
): (keyof BuildSettings)[] {
    return BUILD_SETTING_KEYS.filter((key) => {
        if (NOT_BUILT.has(key)) return false;
        if (DEPENDS_ON[key]?.every((parent) => !a[parent] && !b[parent])) return false;
        if (key === 'printProfile') return !samePrintProfile(a.printProfile, b.printProfile);
        return key === 'filaments'
            ? a.filaments.length !== b.filaments.length ||
                  a.filaments.some((filament, index) => !same(filament, b.filaments[index]))
            : !Object.is(a[key], b[key]);
    });
}

/** Whether a build is the model of this kept result. */
export function isKeptBuild(
    kept: Pick<KeptResult, 'settings' | 'planFingerprint' | 'imageChecksum' | 'marked'>,
    built: Pick<KeptResult, 'settings' | 'planFingerprint' | 'imageChecksum' | 'marked'>
): boolean {
    // The strength does nothing without an important area.
    const { importantAreaStrength } = kept.marked || built.marked ? built.settings : kept.settings;
    return (
        kept.imageChecksum === built.imageChecksum &&
        kept.planFingerprint === built.planFingerprint &&
        !needsRebuild(kept.settings, { ...built.settings, importantAreaStrength })
    );
}
