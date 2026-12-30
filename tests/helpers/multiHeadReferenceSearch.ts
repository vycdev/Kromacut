/**
 * The multi-head window search as it was before the order tree: every order simulated layer by
 * layer. Slow and simple, kept only so tests can check that `sweepWindowOrders` and the
 * shortlist reranking still choose exactly the same orders.
 */

import type {
    AppearanceEffectiveOpticsModelV1,
    AppearanceRankModelV1,
} from '../../src/types/appearance.ts';
import { deltaELab, hexToRgb, rgbToHex, rgbToLab, type RGB } from '../../src/lib/autoPaint.ts';
import {
    appendColorStackLayer,
    assignedLayer,
    correctedStackColor,
    startColorStack,
    toAppearanceLayer,
    type PrinterLayer,
    type WindowFilament,
} from '../../src/lib/multiHeadAnalysis.ts';
import { APPEARANCE_SHORTLIST_SIZE } from '../../src/lib/multiHeadAnalysisColorFirst.ts';
import { windowComboIndices } from '../../src/lib/multiHeadOrders.ts';
import { deltaE2000Lab, type Lab } from '../../src/lib/colorDifference.ts';

export interface ColorFirstPixel {
    targetRgb: RGB;
    layerIdx: number;
    actualErr: number;
    count: number;
    targets?: { lab: Lab; count: number }[];
}

interface Run {
    filamentIdx: number;
    startLayerIdx: number;
    endLayerIdx: number;
}

/** Stable top-k: first visited wins ties, including the current order. */
class AppearanceShortlist {
    entries: { entry: number[]; error: number }[] = [];
    private readonly visibleRuns: number;

    constructor(visibleRuns: number) {
        this.visibleRuns = visibleRuns;
    }

    add(entry: number[], error: number): void {
        const last = this.entries[this.entries.length - 1];
        if (this.entries.length >= APPEARANCE_SHORTLIST_SIZE && error >= last.error) return;
        // Orders differing only above the scored surface are the same candidate.
        // Sampled broad scans may also visit the very same order twice.
        if (
            this.entries.some((candidate) => {
                for (let r = 0; r < this.visibleRuns; r++)
                    if (entry[r] !== candidate.entry[r]) return false;
                return true;
            })
        )
            return;
        const at = this.entries.findIndex((candidate) => error < candidate.error);
        this.entries.splice(at < 0 ? this.entries.length : at, 0, { entry, error });
        if (this.entries.length > APPEARANCE_SHORTLIST_SIZE) this.entries.pop();
    }
}

function fullModelError(pixel: ColorFirstPixel, color: RGB): number {
    // Preview and the gain gate publish uint8 colors, including uncorrected ones.
    const lab = rgbToLab(hexToRgb(rgbToHex(color)));
    if (!pixel.targets?.length || pixel.count <= 0)
        return deltaE2000Lab(rgbToLab(pixel.targetRgb), lab);
    return (
        pixel.targets.reduce(
            (sum, target) => sum + deltaE2000Lab(target.lab, lab) * target.count,
            0
        ) / pixel.count
    );
}

/** Evaluate only shortlisted physical prefixes; never called from the broad sweep. */
function appearanceErrors(
    layers: PrinterLayer[],
    pixels: ColorFirstPixel[],
    model: AppearanceRankModelV1,
    windowRuns: Run[] = [],
    windowFilaments: WindowFilament[] = [],
    entry: number[] = []
): number[] {
    const errors = new Array<number>(pixels.length).fill(0);
    const atLayer = new Map<number, number[]>();
    let lastLayer = 0;
    for (let p = 0; p < pixels.length; p++) {
        const layer = pixels[p].layerIdx;
        lastLayer = Math.max(lastLayer, layer);
        const bucket = atLayer.get(layer);
        if (bucket) bucket.push(p);
        else atLayer.set(layer, [p]);
    }
    const state = startColorStack(layers[0]);
    const prefix = [];
    let r = 0;
    for (let i = 0; i <= lastLayer; i++) {
        while (r < windowRuns.length && i > windowRuns[r].endLayerIdx) r++;
        const run = windowRuns[r];
        const layer =
            run && i >= run.startLayerIdx
                ? assignedLayer(layers[i], windowFilaments[entry[r]], entry[r])
                : layers[i];
        if (i > 0) appendColorStackLayer(state, layer, model.effectiveOptics);
        prefix.push(toAppearanceLayer(layer));
        const bucket = atLayer.get(i);
        if (!bucket) continue;
        const color = correctedStackColor(state.color, model, prefix);
        for (const p of bucket) errors[p] = fullModelError(pixels[p], color);
    }
    return errors;
}

/** Full-model per-group choices, always retaining the current realized path. */
function rerankAssignments(
    shortlists: AppearanceShortlist[],
    layers: PrinterLayer[],
    pixels: ColorFirstPixel[],
    appearanceModel: AppearanceRankModelV1,
    windowRuns: Run[],
    windowFilaments: WindowFilament[],
    currentEntry?: number[]
): { errors: number[]; assignments: (number[] | null)[] } {
    const errors = new Array<number>(pixels.length).fill(Infinity);
    const assignments: (number[] | null)[] = new Array(pixels.length).fill(null);
    for (let p = 0; p < pixels.length; p++) {
        if (pixels[p].layerIdx < windowRuns[0].startLayerIdx) continue;
        const score = (entry: number[]) =>
            appearanceErrors(
                layers,
                [pixels[p]],
                appearanceModel,
                windowRuns,
                windowFilaments,
                entry
            )[0];
        if (currentEntry) {
            errors[p] = score(currentEntry);
            assignments[p] = currentEntry.slice();
        }
        for (const candidate of shortlists[p].entries) {
            const error = score(candidate.entry);
            if (error < errors[p]) {
                errors[p] = error;
                assignments[p] = candidate.entry;
            }
        }
    }
    return { errors, assignments };
}

/**
 * Simulate all K^N filament combinations for a run-based window, finding the
 * optimal slot assignment for every color in a single pass per combination.
 *
 * Loop order: K^N combinations (outer) × colors (inner, updated at their layer).
 * Each combination is simulated once, advancing layer-by-layer through the window
 * and above. Every color's running minimum is updated the moment the simulation
 * reaches its target layerIdx — no per-color restart from baseColor.
 *
 * With appearanceModel, rerank a bounded cheap shortlist per group with the full
 * model and weighted member CIEDE2000. Otherwise return the cheap CIE76 optimum.
 * Returns direct slot assignments and the frequency-weighted errorFactor.
 */
export function computeColorOptimalAssignments(
    windowRuns: Run[],
    wEnd: number,
    layers: PrinterLayer[],
    baseColor: RGB,
    windowFilaments: WindowFilament[],
    pixels: ColorFirstPixel[],
    /** Max K^N combos to evaluate; above this the scan samples deterministically. */
    comboBudget: number = Infinity,
    /** The window's current slot assignment, always included when sampling. */
    currentEntry?: number[],
    model?: AppearanceEffectiveOpticsModelV1,
    appearanceModel?: AppearanceRankModelV1
): { errorFactor: number; affectedCount: number; assignments: (number[] | null)[] } {
    const K = windowFilaments.length;
    const N = windowRuns.length;
    const wStart = windowRuns[0].startLayerIdx;

    // Index pixels by layerIdx for O(1) lookup during the simulation sweep.
    const pixelsAtLayer = new Map<number, number[]>();
    const minErr = new Float64Array(pixels.length).fill(Infinity);
    const assignments: (number[] | null)[] = new Array(pixels.length).fill(null);
    const shortlists = pixels.map(
        (pixel) =>
            new AppearanceShortlist(
                windowRuns.filter((run) => run.startLayerIdx <= pixel.layerIdx).length
            )
    );
    // Precompute each target's Lab once; the K^N × layers loop below reuses it
    // instead of re-running rgbToLab on the fixed target every combination.
    const targetLab = pixels.map((p) => rgbToLab(p.targetRgb));
    let totalActualError = 0;
    let affectedCount = 0;
    let maxAffectedLayer = wStart - 1;

    for (let pxIdx = 0; pxIdx < pixels.length; pxIdx++) {
        const px = pixels[pxIdx];
        if (px.layerIdx < wStart) continue;
        if (currentEntry) {
            minErr[pxIdx] = appearanceModel ? Infinity : px.actualErr;
            assignments[pxIdx] = currentEntry.slice();
        }
        affectedCount += px.count;
        totalActualError += px.actualErr * px.count;
        if (px.layerIdx > maxAffectedLayer) maxAffectedLayer = px.layerIdx;
        const bucket = pixelsAtLayer.get(px.layerIdx);
        if (bucket) bucket.push(pxIdx);
        else pixelsAtLayer.set(px.layerIdx, [pxIdx]);
    }

    const prefix = startColorStack(layers[0]);
    for (let i = 1; i < wStart; i++) appendColorStackLayer(prefix, layers[i], model);
    prefix.color = baseColor;

    for (const combo of windowComboIndices(K, N, comboBudget, currentEntry)) {
        // Decode combo to slot assignments (base-K digits).
        const entry: number[] = new Array(N);
        let v = combo;
        for (let j = 0; j < N; j++) {
            entry[j] = v % K;
            v = Math.floor(v / K);
        }

        // Single incremental simulation through the window runs.
        const state = { ...prefix };
        for (let r = 0; r < N; r++) {
            const run = windowRuns[r];
            const filament = windowFilaments[entry[r]];
            for (let i = run.startLayerIdx; i <= run.endLayerIdx; i++) {
                appendColorStackLayer(state, assignedLayer(layers[i], filament, entry[r]), model);
                const bucket = pixelsAtLayer.get(i);
                if (bucket) {
                    const cLab = rgbToLab(state.color);
                    for (const pxIdx of bucket) {
                        const err = deltaELab(targetLab[pxIdx], cLab);
                        if (appearanceModel) shortlists[pxIdx].add(entry, err);
                        if (err < minErr[pxIdx]) {
                            minErr[pxIdx] = err;
                            assignments[pxIdx] = entry.slice();
                        }
                    }
                }
            }
        }

        // Continue above the window for colors whose layerIdx > wEnd.
        for (let i = wEnd + 1; i <= maxAffectedLayer; i++) {
            appendColorStackLayer(state, layers[i], model);
            const bucket = pixelsAtLayer.get(i);
            if (bucket) {
                const cLab = rgbToLab(state.color);
                for (const pxIdx of bucket) {
                    const err = deltaELab(targetLab[pxIdx], cLab);
                    if (appearanceModel) shortlists[pxIdx].add(entry, err);
                    if (err < minErr[pxIdx]) {
                        minErr[pxIdx] = err;
                        assignments[pxIdx] = entry.slice();
                    }
                }
            }
        }
    }

    if (appearanceModel) {
        const ranked = rerankAssignments(
            shortlists,
            layers,
            pixels,
            appearanceModel,
            windowRuns,
            windowFilaments,
            currentEntry
        );
        for (let p = 0; p < pixels.length; p++) {
            if (pixels[p].layerIdx < wStart) continue;
            minErr[p] = ranked.errors[p];
            assignments[p] = ranked.assignments[p];
        }
    }

    let totalMinError = 0;
    for (let pxIdx = 0; pxIdx < pixels.length; pxIdx++) {
        if (minErr[pxIdx] < Infinity) totalMinError += minErr[pxIdx] * pixels[pxIdx].count;
    }

    return { errorFactor: totalActualError - totalMinError, affectedCount, assignments };
}

/**
 * Nominate shared and per-group orders in one cheap sweep. Full-model reranking
 * chooses a shared context for later windows, while the independent regional
 * opportunities determine whether this window is worth routing.
 */
export function findWindowCandidate(
    windowRuns: Run[],
    wEnd: number,
    layers: PrinterLayer[],
    baseColor: RGB,
    windowFilaments: WindowFilament[],
    pixels: ColorFirstPixel[],
    /** Max K^N combos to evaluate; above this the scan samples deterministically. */
    comboBudget: number,
    /** The window's current slot assignment, always included when sampling. */
    currentEntry: number[],
    model: AppearanceEffectiveOpticsModelV1,
    appearanceModel: AppearanceRankModelV1
): {
    entry: number[];
    errorFactor: number;
    affectedCount: number;
    regional: ReturnType<typeof rerankAssignments>;
    /** What the broad sweep nominated, for tests that compare it directly. */
    nominated: {
        shared: AppearanceShortlist['entries'];
        regional: AppearanceShortlist['entries'][];
    };
} {
    const K = windowFilaments.length;
    const N = windowRuns.length;
    const wStart = windowRuns[0].startLayerIdx;

    const pixelsAtLayer = new Map<number, number[]>();
    let totalActualError = 0;
    let affectedCount = 0;
    let maxAffectedLayer = wStart - 1;

    for (let pxIdx = 0; pxIdx < pixels.length; pxIdx++) {
        const px = pixels[pxIdx];
        if (px.layerIdx < wStart) continue;
        affectedCount += px.count;
        totalActualError += px.actualErr * px.count;
        if (px.layerIdx > maxAffectedLayer) maxAffectedLayer = px.layerIdx;
        const bucket = pixelsAtLayer.get(px.layerIdx);
        if (bucket) bucket.push(pxIdx);
        else pixelsAtLayer.set(px.layerIdx, [pxIdx]);
    }

    // Precompute each target's Lab once (see computeColorOptimalAssignments).
    const targetLab = pixels.map((p) => rgbToLab(p.targetRgb));

    const prefix = startColorStack(layers[0]);
    for (let i = 1; i < wStart; i++) appendColorStackLayer(prefix, layers[i], model);
    prefix.color = baseColor;

    const shortlist = new AppearanceShortlist(
        windowRuns.filter((run) => run.startLayerIdx <= maxAffectedLayer).length
    );
    const regionalShortlists = pixels.map(
        (pixel) =>
            new AppearanceShortlist(
                windowRuns.filter((run) => run.startLayerIdx <= pixel.layerIdx).length
            )
    );

    for (const combo of windowComboIndices(K, N, comboBudget, currentEntry)) {
        const entry: number[] = new Array(N);
        let v = combo;
        for (let j = 0; j < N; j++) {
            entry[j] = v % K;
            v = Math.floor(v / K);
        }

        let comboError = 0;
        const state = { ...prefix };

        for (let r = 0; r < N; r++) {
            const run = windowRuns[r];
            const filament = windowFilaments[entry[r]];
            for (let i = run.startLayerIdx; i <= run.endLayerIdx; i++) {
                appendColorStackLayer(state, assignedLayer(layers[i], filament, entry[r]), model);
                const bucket = pixelsAtLayer.get(i);
                if (bucket) {
                    const cLab = rgbToLab(state.color);
                    for (const pxIdx of bucket) {
                        const error = deltaELab(targetLab[pxIdx], cLab);
                        comboError += error * pixels[pxIdx].count;
                        regionalShortlists[pxIdx].add(entry, error);
                    }
                }
            }
        }
        for (let i = wEnd + 1; i <= maxAffectedLayer; i++) {
            appendColorStackLayer(state, layers[i], model);
            const bucket = pixelsAtLayer.get(i);
            if (bucket) {
                const cLab = rgbToLab(state.color);
                for (const pxIdx of bucket) {
                    const error = deltaELab(targetLab[pxIdx], cLab);
                    comboError += error * pixels[pxIdx].count;
                    regionalShortlists[pxIdx].add(entry, error);
                }
            }
        }

        shortlist.add(entry, comboError);
    }

    const score = (entry: number[]) =>
        appearanceErrors(
            layers,
            pixels,
            appearanceModel,
            windowRuns,
            windowFilaments,
            entry
        ).reduce(
            (sum, error, p) => sum + (pixels[p].layerIdx >= wStart ? error * pixels[p].count : 0),
            0
        );
    let bestEntry = currentEntry.slice();
    let bestError = score(bestEntry);
    for (const candidate of shortlist.entries) {
        const error = score(candidate.entry);
        if (error < bestError) {
            bestError = error;
            bestEntry = candidate.entry;
        }
    }
    // Windows route regions independently. A useful window need not improve
    // one global ordering; rank its realizable per-region opportunities.
    const regional = rerankAssignments(
        regionalShortlists,
        layers,
        pixels,
        appearanceModel,
        windowRuns,
        windowFilaments,
        currentEntry
    );
    bestError = regional.errors.reduce(
        (sum, error, p) => sum + (pixels[p].layerIdx >= wStart ? error * pixels[p].count : 0),
        0
    );

    return {
        entry: bestEntry,
        errorFactor: Math.max(0, totalActualError - bestError),
        affectedCount,
        regional,
        nominated: {
            shared: shortlist.entries,
            regional: regionalShortlists.map((list) => list.entries),
        },
    };
}
