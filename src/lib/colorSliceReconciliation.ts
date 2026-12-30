/**
 * The per-color height rules behind `useColorSlicing`, kept React-free so they can be tested:
 * carrying heights across a palette change, resetting to minimums, and keeping every color on
 * the printable layer grid.
 */
import type { Swatch } from '../types';
import { reconcileColorOrder } from './colorOrder.ts';
import {
    MAX_COLOR_SLICE_HEIGHT,
    printableFirstLayerHeight,
    printLayerStartingAt,
    reconcileColorSliceHeight,
    snapColorSliceHeight,
} from './colorSliceHeight.ts';
import { hexLuminance } from './colorUtils.ts';

type SwatchIdentity = Pick<Swatch, 'hex' | 'a'>;

/** Reset the colors in `order` to their minimums: one first layer for the first, one layer after. */
export function resetSliceHeights(
    heights: number[],
    order: number[],
    layerHeight: number,
    firstLayerHeight: number
): number[] {
    const next = heights.slice();
    order.forEach((fi, idx) => {
        next[fi] = Number(
            (idx === 0
                ? printableFirstLayerHeight(layerHeight, firstLayerHeight)
                : layerHeight
            ).toFixed(8)
        );
    });
    return next;
}

/** Printed layers of each color in `order`. The first color's first layer counts as one. */
export function sliceLayerCounts(
    heights: readonly number[],
    order: readonly number[],
    layerHeight: number,
    firstLayerHeight: number
): number[] {
    return order.map((fi, idx) => {
        const height = heights[fi] ?? layerHeight;
        return (
            printLayerStartingAt(height, layerHeight, idx === 0 ? firstLayerHeight : layerHeight) -
            1
        );
    });
}

/** The most layers every color can have within the height limit. */
export function maxSliceLayers(layerHeight: number, firstLayerHeight: number): number {
    if (!(layerHeight > 0)) return 1;
    // The epsilon keeps an exact limit, such as 125 × 0.08 mm, as snapColorSliceHeight does.
    const above = MAX_COLOR_SLICE_HEIGHT - printableFirstLayerHeight(layerHeight, firstLayerHeight);
    return Math.max(1, 1 + Math.floor(above / layerHeight + 1e-9));
}

/** Give every color in `order` the same number of printed layers. */
export function uniformSliceHeights(
    heights: number[],
    order: readonly number[],
    layers: number,
    layerHeight: number,
    firstLayerHeight: number
): number[] {
    const next = heights.slice();
    order.forEach((fi, idx) => {
        const base =
            idx === 0 ? printableFirstLayerHeight(layerHeight, firstLayerHeight) : layerHeight;
        next[fi] = snapColorSliceHeight(
            base + (layers - 1) * layerHeight,
            layerHeight,
            firstLayerHeight,
            idx === 0
        );
    });
    return next;
}

export interface SliceReconciliationInput {
    filtered: readonly SwatchIdentity[];
    previousFiltered: readonly SwatchIdentity[];
    previousHeights: readonly number[];
    previousOrder: readonly number[];
    layerHeight: number;
    firstLayerHeight: number;
    /** The layer height changed while no colors were shown: reset every color to its minimum. */
    pendingLayerReset: boolean;
    /** The first-layer height changed while no colors were shown: reset the first color. */
    pendingFirstLayerReset: boolean;
}

/**
 * Carry heights and order across a palette change. A color keeps its height when the same
 * `hex:alpha` existed before (snapped to the current grid); new colors start at one layer.
 * Pending resets apply only when there is at least one color to reset.
 */
export function reconcileColorSlices(input: SliceReconciliationInput): {
    order: number[];
    heights: number[];
    layerResetApplied: boolean;
    firstLayerResetApplied: boolean;
} {
    const { filtered, previousFiltered, previousHeights, layerHeight, firstLayerHeight } = input;
    // Map prior heights by (hex,a) signature for quick lookup.
    const heightMap = new Map<string, number>();
    for (let i = 0; i < previousFiltered.length; i++) {
        const pf = previousFiltered[i];
        const key = pf.hex + ':' + pf.a;
        const prevHeight = previousHeights[i];
        if (typeof prevHeight === 'number' && isFinite(prevHeight) && prevHeight >= 0) {
            heightMap.set(key, prevHeight);
        }
    }

    const order = reconcileColorOrder(filtered, previousFiltered, input.previousOrder);
    let heights = filtered.map((s, index) =>
        reconcileColorSliceHeight(
            heightMap.get(s.hex + ':' + s.a),
            layerHeight,
            firstLayerHeight,
            index === order[0]
        )
    );
    const layerResetApplied = input.pendingLayerReset && order.length > 0;
    if (layerResetApplied) {
        heights = resetSliceHeights(heights, order, layerHeight, firstLayerHeight);
    }
    const firstLayerResetApplied = input.pendingFirstLayerReset && order.length > 0;
    if (firstLayerResetApplied) {
        heights[order[0]] = Number(
            printableFirstLayerHeight(layerHeight, firstLayerHeight).toFixed(8)
        );
    }
    return { order, heights, layerResetApplied, firstLayerResetApplied };
}

/**
 * Snap the displayed colors onto the layer grid, the first one onto the first-layer grid.
 * Returns `heights` itself when nothing moved, so a React state update can bail out.
 */
export function snapDisplayedSliceHeights(
    heights: number[],
    displayOrder: readonly number[],
    layerHeight: number,
    firstLayerHeight: number
): number[] {
    let changed = false;
    const next = heights.slice();

    displayOrder.forEach((fi, idx) => {
        const current = next[fi];
        if (typeof current !== 'number' || !isFinite(current)) return;

        const snapped = snapColorSliceHeight(current, layerHeight, firstLayerHeight, idx === 0);
        if (Math.abs(current - snapped) > 1e-6) {
            next[fi] = snapped;
            changed = true;
        }
    });

    return changed ? next : heights;
}

/** Indices of `filtered` from dark to light: the order Reset heights restores. */
export function luminanceSliceOrder(filtered: readonly SwatchIdentity[]): number[] {
    const luminance = Float64Array.from(filtered, (swatch) => hexLuminance(swatch.hex));
    const indices = filtered.map((_, i) => i);
    indices.sort((a, b) => luminance[a] - luminance[b]);
    return indices;
}

/** The orders the sort menu offers, first printed color first. */
export type SliceSort = 'darkFirst' | 'lightFirst' | 'mostUsed';

/** Indices of `filtered` in the order `sort` prints them. Equal colors keep their dark-first order. */
export function sortedSliceOrder(
    filtered: readonly Pick<Swatch, 'hex' | 'a' | 'count'>[],
    sort: SliceSort
): number[] {
    const order = luminanceSliceOrder(filtered);
    if (sort === 'lightFirst') return order.reverse();
    if (sort === 'mostUsed') {
        order.sort((a, b) => (filtered[b].count ?? 0) - (filtered[a].count ?? 0));
    }
    return order;
}

/**
 * Heights for a new order that keep every color's number of layers. The first color holds the
 * first layer, which is often thicker, so the colors that enter and leave that place change
 * height. Snapping alone could give them a layer more, and sorting back would not undo it.
 */
export function reorderSliceHeights(
    heights: number[],
    fromOrder: readonly number[],
    toOrder: readonly number[],
    layerHeight: number,
    firstLayerHeight: number
): number[] {
    const [from, to] = [fromOrder[0], toOrder[0]];
    if (from === to || !(layerHeight > 0)) return heights;
    const next = heights.slice();
    const first = printableFirstLayerHeight(layerHeight, firstLayerHeight);
    if (from in next) {
        const layers = printLayerStartingAt(heights[from], layerHeight, first) - 1;
        next[from] = snapColorSliceHeight(
            layers * layerHeight,
            layerHeight,
            firstLayerHeight,
            false
        );
    }
    if (to in next) {
        const layers = Math.round(heights[to] / layerHeight);
        next[to] = snapColorSliceHeight(
            first + (layers - 1) * layerHeight,
            layerHeight,
            firstLayerHeight,
            true
        );
    }
    return next;
}

/** Whether order and heights already match what Reset heights would produce from `resetOrder`. */
export function isResetSliceState(
    resetOrder: readonly number[],
    displayOrder: readonly number[],
    heights: readonly number[],
    layerHeight: number,
    firstLayerHeight: number
): boolean {
    if (resetOrder.length === 0) return true;
    if (displayOrder.length !== resetOrder.length) return false;
    for (let i = 0; i < resetOrder.length; i++) {
        if (displayOrder[i] !== resetOrder[i]) return false;
    }
    for (let idx = 0; idx < resetOrder.length; idx++) {
        const fi = resetOrder[idx];
        const expected =
            idx === 0 ? printableFirstLayerHeight(layerHeight, firstLayerHeight) : layerHeight;
        const actual = heights[fi] ?? layerHeight;
        if (Math.abs(actual - expected) > 1e-6) return false;
    }
    return true;
}
