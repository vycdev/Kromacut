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
    const indices = filtered.map((_, i) => i);
    indices.sort((a, b) => hexLuminance(filtered[a].hex) - hexLuminance(filtered[b].hex));
    return indices;
}

/** Whether order and heights already match what Reset heights would produce. */
export function isResetSliceState(
    filtered: readonly SwatchIdentity[],
    displayOrder: readonly number[],
    heights: readonly number[],
    layerHeight: number,
    firstLayerHeight: number
): boolean {
    if (filtered.length === 0) return true;
    const lumOrder = luminanceSliceOrder(filtered);
    if (displayOrder.length !== lumOrder.length) return false;
    for (let i = 0; i < lumOrder.length; i++) {
        if (displayOrder[i] !== lumOrder[i]) return false;
    }
    for (let idx = 0; idx < lumOrder.length; idx++) {
        const fi = lumOrder[idx];
        const expected =
            idx === 0 ? printableFirstLayerHeight(layerHeight, firstLayerHeight) : layerHeight;
        const actual = heights[fi] ?? layerHeight;
        if (Math.abs(actual - expected) > 1e-6) return false;
    }
    return true;
}
