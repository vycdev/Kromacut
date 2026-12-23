/**
 * Filler filament for hidden material in Auto-paint builds (#275).
 *
 * Material deep inside a printed column can be invisible: the layers above it
 * already hide it. A column's bottom layers, and the foundation backing a
 * Flat Paint slab adds under shorter columns, can then print in any filament
 * the user picks. Material counts as hidden when putting the filler's color
 * under it moves the column's predicted color by at most FILLER_MAX_DELTA_E
 * (CIEDE2000). The check runs per column with the same optics model Auto-paint
 * used, so a thin dark foundation over a light filler is never called hidden.
 *
 * The filler never changes the stack Auto-paint chose. It only relabels which
 * physical filament prints hidden layers:
 * - Shared swap sequence: the bottom layers hidden under every column start
 *   the print in the filler, then swap to the foundation.
 * - Flat Paint and per-region stacks: each class's hidden layers, and backing
 *   that passes the check, print in the filler (see buildStackLayout).
 * - Multi-head: each color's hidden layers print in the filler, on a spare
 *   head when one is free, otherwise on a head whose filament those layers do
 *   not need, with a swap checkpoint after the filler range.
 *
 * A fixed base layer (#95) always keeps its filament: the filler then starts
 * on the first layer above it, and only the layers above the base decide what
 * is hidden.
 *
 * Everything here is deterministic and React-free.
 */

import type {
    BuiltFiller,
    Filament,
    FillerChoice,
    FillerSummary,
    MultiHeadRangeAssignment,
    MultiHeadRoutingPlan,
    ThreeDControlsStateShape,
} from '../types/index.ts';
import type {
    AppearanceEffectiveOpticsModelV1,
    FinalPrintableStackSnapshot,
} from '../types/appearance.ts';
import { baseLayerCount } from './baseLayer.ts';
import { deltaE2000 } from './colorDifference.ts';
import { normalizeHexColor } from './colorUtils.ts';
import {
    createPriorEffectiveOpticsModel,
    predictEffectiveAutoPaintColor,
    predictEffectiveRecipeColor,
} from './effectiveOptics.ts';
import type { FlatPaintLayout } from './flatPaint.ts';
import { FLAT_PAINT_CARRIER_GROUP } from './flatPaint.ts';
import type { WindowResult } from './multiHeadAnalysis.ts';
import {
    getMultiHeadRoutingPlan,
    routingColorBottomLayers,
    routingColorTopLayers,
} from './multiHeadBuild.ts';
import { buildMultiHeadSchedule } from './multiHeadSchedule.ts';
import { estimateRegionStackToolChanges } from './regionStacks.ts';

/** Largest CIEDE2000 shift the filler may cause in any column's predicted color. */
export const FILLER_MAX_DELTA_E = 1;
export { FILLER_PART_NAME } from './flatPaint.ts';
export type { BuiltFiller, FillerChoice, FillerSummary };

/** One printed stack layer, bottom-up, at its printed thickness in mm. */
export interface FillerLayer {
    filamentId: string;
    thickness: number;
}

/**
 * A stored filler setting as saved data: a filament ID, or null for Auto.
 * Whether the ID is still in the profile is checked where it is used.
 */
export function normalizeFillerFilamentId(value: unknown): string | null {
    // Kept whole, as filament IDs are, so a long ID never matches another filament.
    return typeof value === 'string' && value ? value : null;
}

/** The stored filler ID when the profile still has it; Auto (null) otherwise. */
export function effectiveFillerFilamentId(
    fillerFilamentId: string | null | undefined,
    filaments: readonly Pick<Filament, 'id'>[]
): string | null {
    if (typeof fillerFilamentId !== 'string' || !fillerFilamentId) return null;
    return filaments.some((filament) => filament.id === fillerFilamentId) ? fillerFilamentId : null;
}

/**
 * The filler a build applies, or null for Auto. Picking the stack's own
 * foundation filament (the first layer above any base layer) is the same as
 * Auto.
 */
export function resolveFillerChoice(
    fillerFilamentId: string | null | undefined,
    filaments: readonly Filament[],
    finalStack:
        | (Pick<FinalPrintableStackSnapshot, 'layers'> &
              Partial<Pick<FinalPrintableStackSnapshot, 'settings'>>)
        | undefined
): FillerChoice | null {
    const id = effectiveFillerFilamentId(fillerFilamentId, filaments);
    const start = baseLayerCount(finalStack);
    if (!id || !finalStack || finalStack.layers.length <= start) return null;
    if (finalStack.layers[start].filamentId === id) return null;
    const filament = filaments.find((entry) => entry.id === id)!;
    const hex = normalizeHexColor(filament.color, '');
    if (!hex) return null;
    return { filamentId: id, hex, name: filament.name?.trim() || hex };
}

/**
 * The optics model Auto-paint predicted with. An empty fitted model falls
 * back to the prior model, as per-region planning does; so does a fitted model
 * that cannot predict the filler, so both colors come from one model.
 */
function fillerOpticsModel(
    finalStack: Pick<FinalPrintableStackSnapshot, 'appearanceModel'>,
    filaments: readonly Filament[],
    fillerFilamentId: string
): AppearanceEffectiveOpticsModelV1 {
    const fitted = finalStack.appearanceModel.effectiveOptics;
    if (fitted?.filaments.length && predictEffectiveRecipeColor(fitted, fillerFilamentId, [])) {
        return fitted;
    }
    return createPriorEffectiveOpticsModel([...filaments]);
}

/**
 * How many bottom layers of a column the filler can print: -1 when even a
 * filler backing under the column shows, otherwise 0 to layers.length - 1.
 * The top layer always stays. Hiding stops at the first layer that fails, so
 * every filler layer sits below every visible one.
 *
 * A column that starts with `baseLayers` fixed base layers (#95) keeps them:
 * the count is of layers above the base, and the reference is the column's
 * real color, base included. The filler then sits between the base and the
 * rest, as thick as the layers it replaces plus `backingThickness`, the slab
 * backing it also prints there.
 */
export function hiddenFillerLayers(
    optics: AppearanceEffectiveOpticsModelV1,
    fillerFilamentId: string,
    layers: readonly FillerLayer[],
    maxDeltaE: number = FILLER_MAX_DELTA_E,
    baseLayers = 0,
    backingThickness = 0
): number {
    if (layers.length <= baseLayers) return -1;
    const original = predictEffectiveAutoPaintColor(optics, layers);
    if (!original) return -1;
    let hidden = -1;
    let fillerThickness = Math.max(0, backingThickness);
    for (let n = 0; baseLayers + n < layers.length; n++) {
        if (n > 0) fillerThickness += layers[baseLayers + n - 1].thickness;
        const above = layers.slice(baseLayers + n);
        const color =
            baseLayers > 0
                ? predictEffectiveAutoPaintColor(optics, [
                      ...layers.slice(0, baseLayers),
                      { filamentId: fillerFilamentId, thickness: fillerThickness },
                      ...above,
                  ])
                : predictEffectiveRecipeColor(optics, fillerFilamentId, above);
        if (!color || deltaE2000(original, color) > maxDeltaE) break;
        hidden = n;
    }
    return hidden;
}

/**
 * Counts a column's hidden layers (see hiddenFillerLayers). Slab layouts pass
 * the backing the filler also prints between a base and the column.
 */
export type HiddenLayerCounter = (
    layers: readonly FillerLayer[],
    backingThickness?: number
) => number;

/**
 * hiddenFillerLayers for one filler and model, cached per column. Columns
 * start with `baseLayers` base layers, which the count leaves out.
 */
export function createHiddenLayerCounter(
    optics: AppearanceEffectiveOpticsModelV1,
    fillerFilamentId: string,
    baseLayers = 0
): HiddenLayerCounter {
    const cache = new Map<string, number>();
    return (layers, backingThickness = 0) => {
        // Imported filament IDs may contain any character.
        const key = JSON.stringify([
            backingThickness,
            layers.map((layer) => [layer.filamentId, layer.thickness]),
        ]);
        let hidden = cache.get(key);
        if (hidden === undefined) {
            hidden = hiddenFillerLayers(
                optics,
                fillerFilamentId,
                layers,
                FILLER_MAX_DELTA_E,
                baseLayers,
                backingThickness
            );
            cache.set(key, hidden);
        }
        return hidden;
    };
}

/** A filler ready for layout planning: its choice and hidden-layer counter. */
export interface FillerModel extends BuiltFiller {
    hiddenLayers: HiddenLayerCounter;
    /** The optics the counter uses, so a worker can make the same counter. */
    optics?: AppearanceEffectiveOpticsModelV1;
}

export function createFillerModel(
    filler: BuiltFiller,
    finalStack: Pick<FinalPrintableStackSnapshot, 'appearanceModel'>,
    filaments: readonly Filament[]
): FillerModel {
    const optics = fillerOpticsModel(finalStack, filaments, filler.filamentId);
    return fillerModelFromOptics(filler, optics);
}

/** A filler model from its choice and optics, as {@link createFillerModel} makes it. */
export function fillerModelFromOptics(
    filler: BuiltFiller,
    optics: AppearanceEffectiveOpticsModelV1
): FillerModel {
    return {
        ...filler,
        hiddenLayers: createHiddenLayerCounter(optics, filler.filamentId, filler.startLayer),
        optics,
    };
}

/**
 * Shared swap sequence: bottom layers the filler can print under every column,
 * counted from the first layer above any base layer. Any surface-eligible
 * prefix of the stack may be a column, so the shortest one decides; that is
 * usually the bare foundation, which shows, so this is usually 0. A column of
 * only the base has nothing for the filler to print, so it does not limit it.
 */
export function sharedFillerLayers(
    finalStack: {
        settings?: { baseFilamentId?: string };
        layers: readonly { filamentId: string; thickness: number; surfaceEligible?: boolean }[];
    },
    hiddenLayers: HiddenLayerCounter
): number {
    const start = baseLayerCount(finalStack);
    const layers = finalStack.layers.map((layer) => ({
        filamentId: layer.filamentId,
        thickness: layer.thickness,
    }));
    let shared = Infinity;
    for (let top = start; top < layers.length && shared > 0; top++) {
        if (finalStack.layers[top].surfaceEligible === false) continue;
        shared = Math.min(shared, Math.max(0, hiddenLayers(layers.slice(0, top + 1))));
    }
    return Number.isFinite(shared) ? shared : 0;
}

/** Physical filament sets of a slab layout, one per printed layer, bottom-up. */
function layoutLayerFilaments(
    layout: Pick<FlatPaintLayout, 'parts'>,
    layerHeight: number
): Set<string>[] {
    const active = layout.parts.filter((part) => part.activeCount > 0 && part.topZ > part.baseZ);
    const heights = [...new Set(active.flatMap((part) => [part.baseZ, part.topZ]))].sort(
        (a, b) => a - b
    );
    const sets: Set<string>[] = [];
    for (let i = 0; i + 1 < heights.length; i++) {
        const base = heights[i];
        const top = heights[i + 1];
        const set = new Set<string>();
        for (const part of active) {
            if (part.baseZ <= base + 1e-9 && part.topZ >= top - 1e-9) set.add(part.exportGroup);
        }
        if (set.size === 0) continue;
        const layers = layerHeight > 0 ? Math.max(1, Math.round((top - base) / layerHeight)) : 1;
        for (let n = 0; n < layers; n++) sets.push(set);
    }
    return sets;
}

/** Compare slab layouts planned with and without the filler. */
export function summarizeLayoutFiller(
    filamentId: string,
    withFiller: Pick<FlatPaintLayout, 'parts'>,
    withoutFiller: Pick<FlatPaintLayout, 'parts'>,
    layerHeight: number,
    peakLimit?: number
): FillerSummary {
    let filled = 0;
    let total = 0;
    let fillerGroup: string | undefined;
    const printedHexes = new Set<string>();
    for (const part of withFiller.parts) {
        if (part.exportGroup === FLAT_PAINT_CARRIER_GROUP || part.kind === 'carrier') continue;
        const volume = part.activeCount * Math.max(0, part.topZ - part.baseZ);
        total += volume;
        if (part.filler) {
            filled += volume;
            fillerGroup = part.exportGroup;
        } else if (volume > 0) printedHexes.add(part.filamentHex);
    }
    const alsoVisible =
        fillerGroup !== undefined &&
        withFiller.parts.some((part) => !part.filler && part.exportGroup === fillerGroup);
    const after = layoutLayerFilaments(withFiller, layerHeight);
    const before = layoutLayerFilaments(withoutFiller, layerHeight);
    const peak = Math.max(0, ...after.map((set) => set.size));
    return {
        filamentId,
        share: total > 0 ? filled / total : 0,
        toolChangeDelta:
            estimateRegionStackToolChanges(after) - estimateRegionStackToolChanges(before),
        ...(peakLimit !== undefined && peak > peakLimit ? { peakFilaments: peak, peakLimit } : {}),
        printedHexes: [...printedHexes],
        alsoVisible,
    };
}

/** Whole percent for display; a non-zero share never shows as 0%. */
export function fillerSharePercent(share: number): number {
    if (!(share > 0)) return 0;
    return Math.max(1, Math.min(100, Math.round(share * 100)));
}

/**
 * The translation key for a built filler that prints nothing: nothing was
 * hidden, or hidden material kept its filament because no head was free.
 */
export function fillerEmptyKey(summary: Pick<FillerSummary, 'noFreeHead'>) {
    return summary.noFreeHead
        ? ('autoPaintTab.fillerNoFreeHead' as const)
        : ('autoPaintTab.fillerNothingHidden' as const);
}

/**
 * The Print Instructions line that says where the filler loads. Multi-head
 * parts are per layer and head, so the Head Schedule names it there; Flat
 * Paint and per-region stacks merge it into one object per filament.
 */
export function fillerLoadKey(filler: Pick<InstructionFillerLike, 'colorLayers' | 'summary'>) {
    if (filler.summary?.multiHead || filler.colorLayers !== undefined) {
        return 'printInstructions.fillerHeadSchedule' as const;
    }
    return filler.summary?.alsoVisible
        ? ('printInstructions.fillerAlsoVisible' as const)
        : ('printInstructions.fillerLoad' as const);
}

interface InstructionFillerLike {
    colorLayers?: Record<string, number>;
    summary?: Pick<FillerSummary, 'multiHead' | 'alsoVisible'>;
}

/** Signed count for the result line, with a true minus sign. */
export function formatFillerDelta(delta: number): string {
    if (delta > 0) return `+${delta}`;
    if (delta < 0) return `−${-delta}`;
    return '0';
}

// ---------------------------------------------------------------------------
// Multi-head
// ---------------------------------------------------------------------------

interface Phase {
    kind: 'window' | 'range';
    start: number;
    end: number;
    /** Window phases. */
    window?: WindowResult;
    runs?: string[];
    assignment?: number[];
    /** Range phases. */
    nozzleFilaments?: string[];
}

function phasesOf(plan: MultiHeadRoutingPlan): Phase[] {
    const phases: Phase[] = [
        ...plan.multiHeadWindows.map((window, index): Phase => ({
            kind: 'window',
            start: window.windowStart,
            end: window.windowEnd,
            window,
            runs: [...(plan.windowRunFilaments[index] ?? [])],
            assignment: [...(plan.nozzleAssignments[index] ?? [])],
        })),
        ...plan.nonWindowedRanges.map((range): Phase => ({
            kind: 'range',
            start: range.rangeStart,
            end: range.rangeEnd,
            nozzleFilaments: [...range.nozzleFilaments],
        })),
    ];
    return phases.sort((a, b) => a.start - b.start);
}

function splitPhases(phases: Phase[], at: number): Phase[] {
    return phases.flatMap((phase) => {
        if (!(phase.start < at && at <= phase.end)) return [phase];
        const lower: Phase = { ...phase, end: at - 1 };
        const upper: Phase = {
            ...phase,
            start: at,
            runs: phase.runs && [...phase.runs],
            assignment: phase.assignment && [...phase.assignment],
            nozzleFilaments: phase.nozzleFilaments && [...phase.nozzleFilaments],
        };
        return [lower, upper];
    });
}

/** Filament loaded on each head during a phase; '' for a free head. */
function phaseLoads(phase: Phase): string[] {
    if (phase.kind === 'range') return phase.nozzleFilaments!;
    return phase.assignment!.map((slot) => (slot >= 0 ? (phase.runs![slot] ?? '') : ''));
}

function loadFiller(phase: Phase, head: number, fillerId: string) {
    if (phase.kind === 'range') {
        phase.nozzleFilaments![head] = fillerId;
        return;
    }
    let slot = phase.runs!.indexOf(fillerId);
    if (slot < 0) {
        slot = phase.runs!.length;
        phase.runs!.push(fillerId);
    }
    phase.assignment![head] = slot;
}

function routedLayerFilaments(
    plan: Pick<MultiHeadRoutingPlan, 'colorLayerFilaments' | 'filaments'>,
    tops: Map<string, number>,
    layerCount: number
): Set<string>[] {
    const sets = Array.from({ length: layerCount }, () => new Set<string>());
    for (const [hex, path] of plan.colorLayerFilaments) {
        const top = tops.get(hex) ?? -1;
        for (let layer = 0; layer <= top && layer < layerCount; layer++) {
            const id = plan.filaments[path[layer]]?.id;
            if (id) sets[layer].add(id);
        }
    }
    return sets;
}

function scheduledSwaps(plan: MultiHeadRoutingPlan): number {
    return (buildMultiHeadSchedule(plan) ?? []).reduce(
        (sum, event) => sum + (event.isPrePrint ? 0 : event.swapCount),
        0
    );
}

/**
 * Print each color's hidden bottom layers in the filler and give the filler a
 * head in every layer that needs it. A spare head is used first; otherwise a
 * head whose filament those layers no longer need takes the filler, and the
 * schedule swaps it back after the filler range. Layers with no head to spare
 * keep their filament. The routed stacks and analysis are unchanged.
 *
 * Returns the state unchanged when the plan is not a valid routed build, the
 * filler is not loaded in the profile, or nothing is hidden. `noFreeHead`
 * marks hidden material that kept its filament because no head was free.
 */
export function applyMultiHeadFiller(
    state: ThreeDControlsStateShape,
    filler: FillerChoice & Pick<BuiltFiller, 'startLayer'>,
    hiddenLayers: HiddenLayerCounter
): { state: ThreeDControlsStateShape; filler: BuiltFiller } {
    // Layers below `skip` are the base layer (#95): they keep their filament,
    // and only the layers above them decide what is hidden.
    const skip = Math.max(0, filler.startLayer ?? 0);
    const unchanged = (noFreeHead = false) => ({
        state,
        filler: {
            ...filler,
            colorLayers: {},
            swapDelta: 0,
            toolChangeDelta: 0,
            ...(noFreeHead ? { noFreeHead } : {}),
        },
    });
    const plan = getMultiHeadRoutingPlan(state);
    if (!plan) return unchanged();
    const fillerIndex = plan.filaments.findIndex((entry) => entry.id === filler.filamentId);
    if (fillerIndex < 0) return unchanged();
    const thicknesses = plan.patchedSliceData.colorOrder.map(
        (index) => plan.patchedSliceData.colorSliceHeights[index]
    );
    const layerCount = thicknesses.length;
    const tops = routingColorTopLayers(state, plan);
    const bottoms = routingColorBottomLayers(state, tops);

    // Hidden bottom layers per color, as the layer where the filler ends
    // (exclusive). Dithered pixels of a color can print up to any layer from
    // its lowest to its highest, so every column in that range must pass, or a
    // lower pixel would show the filler. Base-only columns hide nothing.
    const hidden = new Map<string, number>();
    for (const [hex, path] of plan.colorLayerFilaments) {
        const top = tops.get(hex) ?? -1;
        if (top < skip) continue;
        let count = Infinity;
        for (let t = Math.max(skip, bottoms.get(hex) ?? 0); t <= top && count > 0; t++) {
            const layers = path.slice(0, t + 1).map((filamentIndex, layer) => ({
                filamentId: plan.filaments[filamentIndex]?.id ?? '',
                thickness: thicknesses[layer],
            }));
            count = Math.min(count, hiddenLayers(layers), t - skip);
        }
        if (count > 0) hidden.set(hex, skip + count);
    }
    const inFiller = (layer: number, end: number) => layer >= skip && layer < end;

    const fillerId = filler.filamentId;
    const neededIn = (phase: Phase, limits: Map<string, number>) => {
        const needed = new Set<string>();
        for (const [hex, path] of plan.colorLayerFilaments) {
            const top = tops.get(hex) ?? -1;
            const n = limits.get(hex) ?? 0;
            for (let layer = phase.start; layer <= Math.min(phase.end, top); layer++) {
                needed.add(inFiller(layer, n) ? fillerId : (plan.filaments[path[layer]]?.id ?? ''));
            }
        }
        return needed;
    };

    // Shrink the filler range until every phase below it has a head for it.
    let limits = new Map(hidden);
    let phases: Phase[] = [];
    let noFreeHead = false;
    for (;;) {
        const range = Math.max(0, ...limits.values());
        if (range <= skip) return unchanged(noFreeHead);
        phases = splitPhases(phasesOf(plan), range);
        let blockedAt: number | undefined;
        let fillerHead = -1;
        for (const [index, phase] of phases.entries()) {
            if (phase.start >= range) continue;
            const needed = neededIn(phase, limits);
            if (!needed.has(fillerId)) continue;
            const loads = phaseLoads(phase);
            if (loads.includes(fillerId)) {
                fillerHead = loads.indexOf(fillerId);
                continue;
            }
            // Keep the filler on the head it is already on; otherwise prefer
            // a head that is free now and stays free next, so no swap follows.
            const next = phases[index + 1] ? phaseLoads(phases[index + 1]) : [];
            const freeNext = (head: number) => !next[head] || next[head] === fillerId;
            const rank = (head: number) =>
                head === fillerHead ? 0 : (loads[head] ? 2 : 0) + (freeNext(head) ? 1 : 2);
            let head = -1;
            for (let candidate = 0; candidate < loads.length; candidate++) {
                if (loads[candidate] && needed.has(loads[candidate])) continue;
                if (head < 0 || rank(candidate) < rank(head)) head = candidate;
            }
            if (head < 0) {
                blockedAt = phase.start;
                break;
            }
            loadFiller(phase, head, fillerId);
            fillerHead = head;
        }
        if (blockedAt === undefined) break;
        noFreeHead = true;
        const cap = blockedAt;
        limits = new Map([...limits].map(([hex, n]): [string, number] => [hex, Math.min(n, cap)]));
        for (const [hex, n] of limits) if (n <= skip) limits.delete(hex);
    }

    const colorLayerFilaments = new Map(
        [...plan.colorLayerFilaments].map(([hex, path]) => {
            const n = limits.get(hex) ?? 0;
            return [hex, path.map((index, layer) => (inFiller(layer, n) ? fillerIndex : index))];
        })
    );
    const perColorLayerColors = new Map(
        [...plan.perColorLayerColors].map(([hex, colors]) => {
            const n = limits.get(hex) ?? 0;
            return [hex, colors.map((color, layer) => (inFiller(layer, n) ? filler.hex : color))];
        })
    );
    const windowPhases = phases.filter((phase) => phase.kind === 'window');
    const multiHeadWindows = windowPhases.map((phase) => {
        const bottom = thicknesses.slice(0, phase.start).reduce((sum, h) => sum + h, 0);
        const top =
            bottom + thicknesses.slice(phase.start, phase.end + 1).reduce((s, h) => s + h, 0);
        return {
            ...phase.window!,
            windowStart: phase.start,
            windowEnd: phase.end,
            windowBottomZ: bottom,
            windowTopZ: top,
        };
    });
    const nonWindowedRanges: MultiHeadRangeAssignment[] = phases
        .filter((phase) => phase.kind === 'range')
        .map((phase) => ({
            rangeStart: phase.start,
            rangeEnd: phase.end,
            nozzleFilaments: phase.nozzleFilaments!,
        }));
    const next: ThreeDControlsStateShape = {
        ...state,
        colorLayerFilaments,
        perColorLayerColors,
        multiHeadWindows,
        windowRunFilaments: windowPhases.map((phase) => phase.runs!),
        nozzleAssignments: windowPhases.map((phase) => phase.assignment!),
        nonWindowedRanges,
    };
    const nextPlan = getMultiHeadRoutingPlan(next);
    if (!nextPlan) return unchanged();
    const colorLayers = Object.fromEntries(limits);
    return {
        state: next,
        filler: {
            ...filler,
            colorLayers,
            ...(noFreeHead ? { noFreeHead } : {}),
            swapDelta: scheduledSwaps(nextPlan) - scheduledSwaps(plan),
            toolChangeDelta:
                estimateRegionStackToolChanges(routedLayerFilaments(nextPlan, tops, layerCount)) -
                estimateRegionStackToolChanges(routedLayerFilaments(plan, tops, layerCount)),
        },
    };
}

// ---------------------------------------------------------------------------
// Builds
// ---------------------------------------------------------------------------

/**
 * Apply the chosen filler to an Auto-paint build snapshot. The snapshot keeps
 * the effective filler ID, so a later change marks the model outdated.
 *
 * - Shared swap sequence: the bottom layers hidden under every column print
 *   in the filler; their swatches take the filler's color.
 * - Flat Paint and per-region stacks: the preview plans the filler per class
 *   (see buildStackLayout), so the snapshot only names it.
 * - Multi-head: see applyMultiHeadFiller.
 */
export function applyFillerToBuild(state: ThreeDControlsStateShape): ThreeDControlsStateShape {
    const fillerFilamentId = effectiveFillerFilamentId(state.fillerFilamentId, state.filaments);
    const base: ThreeDControlsStateShape = {
        ...state,
        fillerFilamentId,
        builtFiller: undefined,
    };
    const finalStack = state.autoPaintResult?.finalStack;
    if (state.paintMode !== 'autopaint' || !finalStack) return base;
    const choice = resolveFillerChoice(fillerFilamentId, state.filaments, finalStack);
    if (!choice) return base;
    // A base layer (#95) keeps its filament; the filler starts above it.
    const startLayer = baseLayerCount(finalStack);
    const optics = fillerOpticsModel(finalStack, state.filaments, choice.filamentId);
    const counter = createHiddenLayerCounter(optics, choice.filamentId, startLayer);
    const started = startLayer > 0 ? { ...choice, startLayer } : choice;

    if (state.multiHeadMode) {
        const applied = applyMultiHeadFiller(base, started, counter);
        return { ...applied.state, builtFiller: applied.filler };
    }
    if (state.flatPaint || state.regionStackPlan) return { ...base, builtFiller: started };

    const sharedLayers = sharedFillerLayers(finalStack, counter);
    if (sharedLayers === 0) {
        return { ...base, builtFiller: { ...started, sharedLayers, swapDelta: 0 } };
    }
    const fillerBottom = startLayer > 0 ? (finalStack.layers[startLayer - 1]?.endHeight ?? 0) : 0;
    const fillerTop = finalStack.layers[startLayer + sharedLayers - 1]?.endHeight ?? 0;
    const swapDelta = state.autoPaintResult?.layers
        ? sharedFillerSwapDelta(
              state.autoPaintResult.layers,
              fillerTop,
              choice.hex,
              fillerBottom,
              choice.filamentId
          )
        : 0;
    const relabel = (swatches: ThreeDControlsStateShape['filteredSwatches'] | undefined) => {
        if (!swatches) return swatches;
        const next = [...swatches];
        for (const index of state.colorOrder.slice(startLayer, startLayer + sharedLayers)) {
            if (next[index]) next[index] = { ...next[index], hex: choice.hex, a: 255 };
        }
        return next;
    };
    return {
        ...base,
        filteredSwatches: relabel(state.filteredSwatches)!,
        autoPaintSwatches: relabel(state.autoPaintSwatches),
        autoPaintFilamentSwatches: relabel(state.autoPaintFilamentSwatches),
        builtFiller: { ...started, sharedLayers, swapDelta },
    };
}

/**
 * Shared swap sequence instructions: start with the filler and swap to the
 * stack's own filament where the filler range ends. Runs entirely inside the
 * range drop out; the stack itself is unchanged. With a base layer (#95) the
 * print starts on the base and swaps to the filler at `fillerBottom`.
 */
export function sharedFillerSwapLayers<
    T extends {
        filamentId?: string;
        filamentColor: string;
        startHeight: number;
        endHeight: number;
    },
>(
    layers: readonly T[],
    fillerTop: number,
    fillerHex: string,
    fillerBottom = 0,
    fillerId?: string
): Array<Pick<T, 'filamentId' | 'filamentColor' | 'startHeight' | 'endHeight'>> {
    if (!(fillerTop > fillerBottom + 1e-9) || layers.length === 0) return layers.slice();
    const clip = (from: number, to: number) =>
        layers
            .filter((layer) => layer.endHeight > from + 1e-9 && layer.startHeight < to - 1e-9)
            .map((layer) => ({
                ...(layer.filamentId === undefined ? {} : { filamentId: layer.filamentId }),
                filamentColor: layer.filamentColor,
                startHeight: Math.max(layer.startHeight, from),
                endHeight: Math.min(layer.endHeight, to),
            }));
    const below = clip(0, fillerBottom);
    const rest = clip(fillerTop, Infinity);
    const plan: ReturnType<typeof clip> = [];
    for (const layer of [
        ...below,
        {
            ...(fillerId === undefined ? {} : { filamentId: fillerId }),
            filamentColor: fillerHex,
            startHeight: fillerBottom,
            endHeight: fillerTop,
        },
        ...rest,
    ]) {
        const last = plan[plan.length - 1];
        // A filler that is also the next filament needs no swap there. Another filament does,
        // even in the same color.
        const same =
            last?.filamentId === undefined || layer.filamentId === undefined
                ? last?.filamentColor.toUpperCase() === layer.filamentColor.toUpperCase()
                : last.filamentId === layer.filamentId;
        if (last && same) {
            last.endHeight = layer.endHeight;
        } else plan.push(layer);
    }
    return plan;
}

/**
 * Change in swaps the shared swap filler makes: one more step at the bottom,
 * minus the runs it absorbs, minus one when it is also the next filament.
 */
export function sharedFillerSwapDelta(
    layers: readonly {
        filamentId?: string;
        filamentColor: string;
        startHeight: number;
        endHeight: number;
    }[],
    fillerTop: number,
    fillerHex: string,
    fillerBottom = 0,
    fillerId?: string
): number {
    return (
        sharedFillerSwapLayers(layers, fillerTop, fillerHex, fillerBottom, fillerId).length -
        layers.length
    );
}
