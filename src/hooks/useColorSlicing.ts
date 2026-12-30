import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Swatch, ThreeDControlsStateShape } from '../types';
import { printableFirstLayerHeight } from '../lib/colorSliceHeight';
import { printedSwatches } from '../lib/imageSwatches';
import {
    isResetSliceState,
    luminanceSliceOrder,
    reconcileColorSlices,
    reorderSliceHeights,
    resetSliceHeights,
    sortedSliceOrder,
    type SliceSort,
    snapDisplayedSliceHeights,
    uniformSliceHeights,
} from '../lib/colorSliceReconciliation';

interface UseColorSlicingOptions {
    swatches: Swatch[] | null;
    layerHeight: number;
    slicerFirstLayerHeight: number;
    persisted?: ThreeDControlsStateShape | null;
    /** Each new value forgets the heights and order kept for colors that come back. */
    forget?: number;
}

export function useColorSlicing({
    swatches,
    layerHeight,
    slicerFirstLayerHeight,
    persisted,
    forget = 0,
}: UseColorSlicingOptions) {
    const filtered = useMemo(() => printedSwatches(swatches ?? []), [swatches]);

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

    const forgottenRef = useRef(forget);
    const forgetPendingRef = useRef(false);
    useEffect(() => {
        if (forgottenRef.current === forget) return;
        forgottenRef.current = forget;
        forgetPendingRef.current = true;
    }, [forget]);

    // Initialize or resize per-color slice heights and preserve ordering when swatches change.
    useEffect(() => {
        if (filtered.length === 0) return;
        if (forgetPendingRef.current) {
            forgetPendingRef.current = false;
            prevFilteredRef.current = null;
            prevHeightsRef.current = [];
            prevOrderRef.current = [];
        }

        const {
            order: nextOrder,
            heights: nextHeights,
            layerResetApplied,
            firstLayerResetApplied,
        } = reconcileColorSlices({
            filtered,
            previousFiltered: prevFilteredRef.current || [],
            previousHeights: prevHeightsRef.current || [],
            previousOrder: prevOrderRef.current || [],
            layerHeight: layerHeightRef.current,
            firstLayerHeight: firstLayerHeightRef.current,
            pendingLayerReset: pendingLayerResetRef.current,
            pendingFirstLayerReset: pendingFirstLayerResetRef.current,
        });
        if (layerResetApplied) pendingLayerResetRef.current = false;
        if (firstLayerResetApplied) pendingFirstLayerResetRef.current = false;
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

        const indices = luminanceSliceOrder(filtered);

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

    const sortColors = useCallback(
        (sort: SliceSort) => {
            const from = displayOrderRef.current;
            const order = sortedSliceOrder(filtered, sort);
            setColorOrder(order);
            prevOrderRef.current = order.slice();
            setColorSliceHeights((prev) =>
                reorderSliceHeights(prev, from, order, layerHeight, slicerFirstLayerHeight)
            );
        },
        [filtered, layerHeight, slicerFirstLayerHeight]
    );

    const setAllLayers = useCallback(
        (layers: number) =>
            setColorSliceHeights((prev) =>
                uniformSliceHeights(
                    prev,
                    displayOrderRef.current,
                    layers,
                    layerHeight,
                    slicerFirstLayerHeight
                )
            ),
        [layerHeight, slicerFirstLayerHeight]
    );

    // Ensure the currently-first color in display order cannot be below the slicer first layer height
    // AND all colors stay aligned with valid layer boundaries.
    useEffect(() => {
        // A swatch change schedules new heights in the reconciliation effect.
        // Do not overwrite that update by normalizing this render's old height array.
        if (colorSliceHeights === reconciledHeightsRef.current) return;
        if (displayOrder.length === 0) return;

        // Snap the latest heights, not this render's: a print-setting reset may already be queued.
        setColorSliceHeights((prev) =>
            snapDisplayedSliceHeights(prev, displayOrder, layerHeight, slicerFirstLayerHeight)
        );
    }, [filtered, displayOrder, colorSliceHeights, layerHeight, slicerFirstLayerHeight]);

    // Sorting a photo's thousands of colors is slow, so only a new palette does it.
    const resetOrder = useMemo(() => luminanceSliceOrder(filtered), [filtered]);

    // Check if the current state already matches what reset would produce
    const isResetState = useMemo(
        () =>
            isResetSliceState(
                resetOrder,
                displayOrder,
                colorSliceHeights,
                layerHeight,
                slicerFirstLayerHeight
            ),
        [resetOrder, displayOrder, colorSliceHeights, layerHeight, slicerFirstLayerHeight]
    );

    return {
        filtered,
        colorSliceHeights,
        colorOrder,
        displayOrder,
        onRowChange,
        handleResetHeights,
        resetHeightsToValues,
        handleColorOrderChange,
        sortColors,
        setAllLayers,
        isResetState,
    };
}
