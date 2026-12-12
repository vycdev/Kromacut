import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Swatch, ThreeDControlsStateShape } from '../types';
import { hexLuminance } from '../lib/colorUtils';
import { reconcileColorOrder } from '../lib/colorOrder';
import {
    printableFirstLayerHeight,
    reconcileColorSliceHeight,
    snapColorSliceHeight,
} from '../lib/colorSliceHeight';

/** Reset the colors in `order` to their minimums: one first layer for the first, one layer after. */
function resetSliceHeights(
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

export interface UseColorSlicingOptions {
    swatches: Swatch[] | null;
    layerHeight: number;
    slicerFirstLayerHeight: number;
    persisted?: ThreeDControlsStateShape | null;
}

export function useColorSlicing({
    swatches,
    layerHeight,
    slicerFirstLayerHeight,
    persisted,
}: UseColorSlicingOptions) {
    // derive non-transparent swatches once per render and memoize
    const filtered = useMemo(() => {
        return swatches ? swatches.filter((s) => s.a !== 0) : [];
    }, [swatches]);

    const [colorSliceHeights, setColorSliceHeights] = useState<number[]>(
        persisted?.colorSliceHeights?.slice() ?? []
    );

    // ordering state: indices into `filtered` that control displayed order.
    const [colorOrder, setColorOrder] = useState<number[]>(persisted?.colorOrder?.slice() ?? []);
    const prevFilteredRef = useRef<Swatch[] | null>(
        persisted?.filteredSwatches ? persisted.filteredSwatches.slice() : null
    );
    const prevHeightsRef = useRef<number[]>(
        persisted?.colorSliceHeights ? persisted.colorSliceHeights.slice() : []
    );
    const prevOrderRef = useRef<number[]>(
        persisted?.colorOrder ? persisted.colorOrder.slice() : []
    );
    const prevLayerHeightRef = useRef<number | null>(null);
    const prevSlicerFirstLayerHeightRef = useRef<number | null>(null);
    const displayOrderRef = useRef<number[]>([]);
    const layerHeightRef = useRef<number>(layerHeight);
    const firstLayerHeightRef = useRef<number>(slicerFirstLayerHeight);
    const colorSliceHeightsRef = useRef<number[]>(colorSliceHeights);
    // The heights array the last reconciliation replaced. It and its render's order belong to the
    // previous palette, so effects must not sync or normalize it, even when StrictMode replays them.
    const reconciledHeightsRef = useRef<number[] | null>(null);
    // Set when the layer or first-layer height changes while no colors are shown, e.g. with no image.
    const pendingLayerResetRef = useRef<boolean>(false);
    const pendingFirstLayerResetRef = useRef<boolean>(false);

    // guard so we only emit immediately after hydration if needed
    const hydratedRef = useRef<boolean>(false);
    useEffect(() => {
        if (persisted && !hydratedRef.current) {
            hydratedRef.current = true;
        }
    }, [persisted]);

    // When layer height changes, reset color slice heights to the new layer height
    useEffect(() => {
        if (prevLayerHeightRef.current !== null && prevLayerHeightRef.current !== layerHeight) {
            // Layer height changed: reset all color heights to new layer height.
            // Without displayed colors, apply the reset when reconciliation restores them.
            const noColors = displayOrderRef.current.length === 0;
            pendingLayerResetRef.current = noColors;
            if (!noColors) {
                const order = displayOrderRef.current;
                const firstLayerHeight = firstLayerHeightRef.current;
                setColorSliceHeights((prev) =>
                    resetSliceHeights(prev, order, layerHeight, firstLayerHeight)
                );
            }
        }
        prevLayerHeightRef.current = layerHeight;
    }, [layerHeight]);

    // When slicerFirstLayerHeight changes, update the first color's slice height to match the new minimum
    useEffect(() => {
        if (
            prevSlicerFirstLayerHeightRef.current !== null &&
            prevSlicerFirstLayerHeightRef.current !== slicerFirstLayerHeight
        ) {
            // Without displayed colors, apply the reset when reconciliation restores them.
            const noColors = displayOrderRef.current.length === 0;
            pendingFirstLayerResetRef.current = noColors;
            if (!noColors) {
                const firstIdx = displayOrderRef.current[0];
                const newMin = printableFirstLayerHeight(
                    layerHeightRef.current,
                    slicerFirstLayerHeight
                );
                setColorSliceHeights((prev) => {
                    const next = prev.slice();
                    next[firstIdx] = Number(newMin.toFixed(8));
                    return next;
                });
            }
        }
        prevSlicerFirstLayerHeightRef.current = slicerFirstLayerHeight;
    }, [slicerFirstLayerHeight]);

    // Preserve slider edits as well as the heights from the last reconciliation.
    useEffect(() => {
        if (colorSliceHeights === reconciledHeightsRef.current) return;
        prevHeightsRef.current = colorSliceHeights.slice();
    }, [colorSliceHeights]);

    // Initialize or resize per-color slice heights and preserve ordering when swatches change.
    useEffect(() => {
        if (filtered.length === 0) return;

        const prevFiltered = prevFilteredRef.current || [];
        const prevHeights = prevHeightsRef.current || [];
        const prevOrder = prevOrderRef.current || [];

        // Map prior heights by (hex,a) signature for quick lookup.
        const heightMap = new Map<string, number>();
        for (let i = 0; i < prevFiltered.length; i++) {
            const pf = prevFiltered[i];
            const key = pf.hex + ':' + pf.a;
            const prevHeight = prevHeights[i];
            if (typeof prevHeight === 'number' && isFinite(prevHeight) && prevHeight >= 0) {
                heightMap.set(key, prevHeight);
            }
        }

        const nextOrder = reconcileColorOrder(filtered, prevFiltered, prevOrder);
        let nextHeights = filtered.map((s, index) =>
            reconcileColorSliceHeight(
                heightMap.get(s.hex + ':' + s.a),
                layerHeightRef.current,
                firstLayerHeightRef.current,
                index === nextOrder[0]
            )
        );
        if (pendingLayerResetRef.current && nextOrder.length > 0) {
            pendingLayerResetRef.current = false;
            nextHeights = resetSliceHeights(
                nextHeights,
                nextOrder,
                layerHeightRef.current,
                firstLayerHeightRef.current
            );
        }
        if (pendingFirstLayerResetRef.current && nextOrder.length > 0) {
            pendingFirstLayerResetRef.current = false;
            nextHeights[nextOrder[0]] = Number(
                printableFirstLayerHeight(
                    layerHeightRef.current,
                    firstLayerHeightRef.current
                ).toFixed(8)
            );
        }
        setColorSliceHeights(nextHeights);

        setColorOrder(nextOrder);

        prevFilteredRef.current = filtered.slice();
        prevHeightsRef.current = nextHeights.slice();
        reconciledHeightsRef.current = colorSliceHeightsRef.current;
        prevOrderRef.current = nextOrder.slice();
    }, [filtered]);

    const displayOrder = useMemo(() => {
        return colorOrder.length === filtered.length ? colorOrder : filtered.map((_, i) => i);
    }, [colorOrder, filtered]);

    // Keep refs in sync so effects can read latest values without stale closures
    displayOrderRef.current = displayOrder;
    layerHeightRef.current = layerHeight;
    firstLayerHeightRef.current = slicerFirstLayerHeight;
    colorSliceHeightsRef.current = colorSliceHeights;

    const onRowChange = useCallback((idx: number, v: number) => {
        setColorSliceHeights((prev) => {
            const next = prev.slice();
            next[idx] = v;
            return next;
        });
    }, []);

    const handleResetHeights = useCallback(() => {
        if (filtered.length === 0) return;

        const indices = filtered.map((_, i) => i);
        indices.sort((a, b) => hexLuminance(filtered[a].hex) - hexLuminance(filtered[b].hex));

        const nextHeights = [...colorSliceHeights];
        indices.forEach((fi, idx) => {
            if (idx === 0) {
                nextHeights[fi] = printableFirstLayerHeight(layerHeight, slicerFirstLayerHeight);
            } else {
                nextHeights[fi] = layerHeight;
            }
        });

        setColorOrder(indices);
        prevOrderRef.current = indices.slice();
        setColorSliceHeights(nextHeights);
    }, [filtered, colorSliceHeights, layerHeight, slicerFirstLayerHeight]);

    // Synchronously reset colorSliceHeights to given layerHeight/firstLayerHeight
    // without relying on effects - used when print settings are reset to defaults
    const resetHeightsToValues = useCallback(
        (newLayerHeight: number, newFirstLayerHeight: number) => {
            if (filtered.length === 0) return;
            const order = displayOrderRef.current;
            setColorSliceHeights((prev) =>
                resetSliceHeights(prev, order, newLayerHeight, newFirstLayerHeight)
            );
        },
        [filtered]
    );

    const handleColorOrderChange = useCallback((newOrder: string[]) => {
        const newColorOrder = newOrder.map((v) => Number(v));
        setColorOrder(newColorOrder);
        prevOrderRef.current = newColorOrder.slice();
    }, []);

    // Ensure the currently-first color in display order cannot be below the slicer first layer height
    // AND all colors stay aligned with valid layer boundaries.
    useEffect(() => {
        // A swatch change schedules new heights in the reconciliation effect.
        // Do not overwrite that update by normalizing this render's old height array.
        if (colorSliceHeights === reconciledHeightsRef.current) return;
        if (displayOrder.length === 0) return;

        // Snap the latest heights, not this render's: a print-setting reset may already be queued.
        setColorSliceHeights((prev) => {
            let changed = false;
            const next = prev.slice();

            displayOrder.forEach((fi, idx) => {
                const current = next[fi];
                if (typeof current !== 'number' || !isFinite(current)) return;

                const snapped = snapColorSliceHeight(
                    current,
                    layerHeight,
                    slicerFirstLayerHeight,
                    idx === 0
                );
                if (Math.abs(current - snapped) > 1e-6) {
                    next[fi] = snapped;
                    changed = true;
                }
            });

            return changed ? next : prev;
        });
    }, [filtered, displayOrder, colorSliceHeights, layerHeight, slicerFirstLayerHeight]);

    // Check if the current state already matches what reset would produce
    const isResetState = useMemo(() => {
        if (filtered.length === 0) return true;
        // compute the luminance-sorted order
        const lumOrder = filtered.map((_, i) => i);
        lumOrder.sort((a, b) => hexLuminance(filtered[a].hex) - hexLuminance(filtered[b].hex));
        // compare order
        if (displayOrder.length !== lumOrder.length) return false;
        for (let i = 0; i < lumOrder.length; i++) {
            if (displayOrder[i] !== lumOrder[i]) return false;
        }
        // compare heights
        for (let idx = 0; idx < lumOrder.length; idx++) {
            const fi = lumOrder[idx];
            const expected =
                idx === 0
                    ? printableFirstLayerHeight(layerHeight, slicerFirstLayerHeight)
                    : layerHeight;
            const actual = colorSliceHeights[fi] ?? layerHeight;
            if (Math.abs(actual - expected) > 1e-6) return false;
        }
        return true;
    }, [filtered, displayOrder, colorSliceHeights, layerHeight, slicerFirstLayerHeight]);

    return {
        filtered,
        colorSliceHeights,
        colorOrder,
        displayOrder,
        onRowChange,
        handleResetHeights,
        resetHeightsToValues,
        handleColorOrderChange,
        isResetState,
    };
}
