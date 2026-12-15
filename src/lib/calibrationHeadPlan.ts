/**
 * Head-load planning for calibration prints on multi-head printers.
 *
 * A calibration print is described as a list of *phases*: consecutive layer
 * ranges with the set of filaments every layer in that range needs at once.
 * The planner loads the printer's heads, and adds a manual reload pause only
 * where the next phase needs a filament that is not on any head. At each load
 * point it covers as many upcoming phases as fit on the heads (the fewest
 * pauses), keeps every filament already loaded on its head, and fills spare
 * heads with filaments needed later so the next pause reloads fewer heads.
 *
 * Pure and deterministic, with no React or Three.js dependency.
 */

import type { CalibrationPrintOptions } from './generateCalibrationPrint.ts';

export interface HeadLoadPhase {
    /** First printer layer of the phase, 1-based. */
    startLayer: number;
    /** Filaments every layer of the phase needs at the same time. */
    filamentIds: readonly string[];
}

export interface HeadLoadEvent {
    /** 0 for the loads before printing, otherwise the 1-based layer the pause precedes. */
    startLayer: number;
    /** Filament on each head after this event, head 1 first. '' marks an empty head. */
    loads: string[];
    /** Heads whose filament changes at this event. All false before printing. */
    changed: boolean[];
}

export interface HeadLoadPlan {
    heads: number;
    events: HeadLoadEvent[];
    /** For each phase, the 1-based head that prints each of its filaments. */
    phaseHeads: Map<string, number>[];
}

export class HeadCapacityError extends Error {
    constructor(heads: number, needed: number) {
        super(`A single layer needs ${needed} filaments, but the printer has ${heads} heads`);
        this.name = 'HeadCapacityError';
    }
}

function distinct(ids: readonly string[]): string[] {
    return [...new Set(ids.filter((id) => id !== ''))];
}

/** Plan head loads and reload pauses for phases ordered by start layer. */
export function planHeadLoads(phases: readonly HeadLoadPhase[], heads: number): HeadLoadPlan {
    if (!Number.isInteger(heads) || heads < 1) {
        throw new RangeError(`Head count must be a positive integer, got ${heads}`);
    }
    const sets = phases.map((phase) => distinct(phase.filamentIds));
    for (const set of sets) {
        if (set.length > heads) throw new HeadCapacityError(heads, set.length);
    }
    for (let index = 1; index < phases.length; index++) {
        if (phases[index].startLayer <= phases[index - 1].startLayer) {
            throw new RangeError('Phases must be in strictly increasing layer order');
        }
    }

    const loads: string[] = new Array(heads).fill('');
    const events: HeadLoadEvent[] = [];
    const phaseHeads: Map<string, number>[] = [];

    let phaseIndex = 0;
    while (phaseIndex < phases.length) {
        // Cover as many consecutive phases as fit on the heads together.
        const needed = [...sets[phaseIndex]];
        let reach = phaseIndex + 1;
        while (reach < phases.length) {
            const union = distinct([...needed, ...sets[reach]]);
            if (union.length > heads) break;
            needed.splice(0, needed.length, ...union);
            reach++;
        }

        // Upcoming filaments beyond the covered phases, in order of first use.
        const upcoming = distinct(sets.slice(reach).flat()).filter((id) => !needed.includes(id));
        const nextUse = (id: string): number => {
            const found = sets.findIndex((set, index) => index >= reach && set.includes(id));
            return found < 0 ? Number.MAX_VALUE : found;
        };

        const before = [...loads];
        const isFirst = events.length === 0;
        const missing = needed.filter((id) => !loads.includes(id));
        for (const id of missing) {
            // Free a head that holds nothing needed now: empty heads first, then
            // the filament used furthest in the future, then the lowest head.
            let best = -1;
            let bestScore = -Infinity;
            for (let head = 0; head < heads; head++) {
                const current = loads[head];
                if (current !== '' && needed.includes(current)) continue;
                const score = current === '' ? Infinity : nextUse(current);
                if (score > bestScore) {
                    best = head;
                    bestScore = score;
                }
            }
            loads[best] = id;
        }
        // Spare empty heads take filaments needed later, so the next pause
        // reloads fewer heads.
        for (const id of upcoming) {
            if (loads.includes(id)) continue;
            const empty = loads.indexOf('');
            if (empty < 0) break;
            loads[empty] = id;
        }

        events.push({
            startLayer: isFirst ? 0 : phases[phaseIndex].startLayer,
            loads: [...loads],
            changed: loads.map((id, head) => !isFirst && id !== before[head]),
        });
        for (let covered = phaseIndex; covered < reach; covered++) {
            phaseHeads.push(new Map(sets[covered].map((id) => [id, loads.indexOf(id) + 1])));
        }
        phaseIndex = reach;
    }

    return { heads, events, phaseHeads };
}

/** Number of reload pauses in a plan (every event after the initial load). */
export function headPauseCount(plan: Pick<HeadLoadPlan, 'events'>): number {
    return Math.max(0, plan.events.length - 1);
}

/** Pause markers for the 3MF: one per reload, tinted with the first newly loaded filament. */
export function headPauseLayers(
    plan: Pick<HeadLoadPlan, 'events'>,
    colorOf: (filamentId: string) => string | undefined
): { layer: number; color?: string }[] {
    return plan.events.slice(1).map((event) => {
        const head = event.changed.indexOf(true);
        return {
            layer: event.startLayer,
            color: head >= 0 ? colorOf(event.loads[head]) : undefined,
        };
    });
}

/** The part of a Hiding Distance tile that matters for head planning. */
export interface HeadPlannedTile {
    filamentId: string;
    baseFilamentId: string;
}

export interface CalibrationTileBatch<T extends HeadPlannedTile> {
    tiles: T[];
    plan: HeadLoadPlan;
}

/** First printer layer of the wedge: the layer right above the base. */
export function calibrationWedgeStartLayer(
    options: Pick<CalibrationPrintOptions, 'baseLayers'>
): number {
    // Matches calibrationBaseHeight: the base is baseLayers printer layers tall.
    return Number.isFinite(options.baseLayers) && options.baseLayers > 0
        ? Math.round(options.baseLayers) + 1
        : 1;
}

/**
 * Plan one Hiding Distance plate: bases first, then the wedge colors from the
 * layer above the base. Needs a pause only when bases and wedge colors don't
 * all fit on the heads together.
 */
export function planCalibrationTileHeads(
    tiles: readonly HeadPlannedTile[],
    heads: number,
    options: Pick<CalibrationPrintOptions, 'baseLayers'>
): HeadLoadPlan {
    const bases = distinct(tiles.map((tile) => tile.baseFilamentId));
    const wedges = distinct(tiles.map((tile) => tile.filamentId));
    const wedgeStart = calibrationWedgeStartLayer(options);
    const phases: HeadLoadPhase[] =
        wedgeStart > 1
            ? [
                  { startLayer: 1, filamentIds: bases },
                  { startLayer: wedgeStart, filamentIds: wedges },
              ]
            : [{ startLayer: 1, filamentIds: wedges }];
    return planHeadLoads(phases, heads);
}

/**
 * Split Hiding Distance tiles into plates that each fit on the heads, with at
 * most one reload pause (at the top of the base). Tiles keep their order and
 * go into the first plate with room for their base and wedge filament.
 */
export function batchCalibrationTiles<T extends HeadPlannedTile>(
    tiles: readonly T[],
    heads: number,
    options: Pick<CalibrationPrintOptions, 'baseLayers'>
): CalibrationTileBatch<T>[] {
    if (!Number.isInteger(heads) || heads < 1) {
        throw new RangeError(`Head count must be a positive integer, got ${heads}`);
    }
    const groups: { tiles: T[]; bases: Set<string>; wedges: Set<string> }[] = [];
    for (const tile of tiles) {
        const fits = (group: (typeof groups)[number]) => {
            const bases = new Set(group.bases).add(tile.baseFilamentId);
            const wedges = new Set(group.wedges).add(tile.filamentId);
            return bases.size <= heads && wedges.size <= heads;
        };
        let group = groups.find(fits);
        if (!group) {
            group = { tiles: [], bases: new Set(), wedges: new Set() };
            groups.push(group);
        }
        group.tiles.push(tile);
        group.bases.add(tile.baseFilamentId);
        group.wedges.add(tile.filamentId);
    }
    return groups.map((group) => ({
        tiles: group.tiles,
        plan: planCalibrationTileHeads(group.tiles, heads, options),
    }));
}

/**
 * Plan heads for a stack that prints one filament per layer (Palette Proof).
 * `layerFilamentIds[i]` is the filament of printer layer i + 1.
 */
export function planSequentialStackHeads(
    layerFilamentIds: readonly string[],
    heads: number
): HeadLoadPlan {
    const phases: HeadLoadPhase[] = [];
    layerFilamentIds.forEach((id, index) => {
        if (index > 0 && id === layerFilamentIds[index - 1]) return;
        phases.push({ startLayer: index + 1, filamentIds: [id] });
    });
    return planHeadLoads(phases, heads);
}

/** Head (1-based) that prints a given layer of a sequential stack plan. */
export function sequentialLayerHead(
    plan: HeadLoadPlan,
    layerFilamentIds: readonly string[],
    layerIndex: number
): number {
    let phase = -1;
    for (let index = 0; index <= layerIndex; index++) {
        if (index === 0 || layerFilamentIds[index] !== layerFilamentIds[index - 1]) phase++;
    }
    const head = plan.phaseHeads[phase]?.get(layerFilamentIds[layerIndex]);
    if (head === undefined) throw new RangeError(`No head planned for layer ${layerIndex + 1}`);
    return head;
}
