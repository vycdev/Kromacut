import { useCallback, useEffect, useRef, useState } from 'react';
import type { MessageCode, ThreeDControlsStateShape } from '../types';
import { messageCode } from '../lib/messageCode.ts';

const LAYER_WARNING_THRESHOLD = 64;
const PIXEL_WARNING_THRESHOLD = 2500000;
const FLAT_PAINT_LAYER_WARNING_THRESHOLD = 32;

interface BuildWarning {
    warnings: MessageCode[];
    pendingState: ThreeDControlsStateShape;
}

interface UseBuildWarningOptions {
    imageSrc?: string | null;
    imageCanvas?: HTMLCanvasElement | null;
}

const INITIAL_THREE_D_STATE: ThreeDControlsStateShape = {
    layerHeight: 0.12,
    slicerFirstLayerHeight: 0.2,
    colorSliceHeights: [],
    colorOrder: [],
    filteredSwatches: [],
    pixelSize: 0.1,
    filaments: [],
    paintMode: 'autopaint',
};

export function createInitialThreeDState(
    initialState?: Partial<ThreeDControlsStateShape> | null
): ThreeDControlsStateShape {
    return {
        ...INITIAL_THREE_D_STATE,
        ...(initialState ?? {}),
    };
}

function clearLastBuiltMeshRef() {
    if (typeof window === 'undefined') return;
    (window as unknown as { __KROMACUT_LAST_MESH?: unknown }).__KROMACUT_LAST_MESH = undefined;
}

export function useBuildWarning({ imageSrc, imageCanvas }: UseBuildWarningOptions) {
    const [buildWarning, setBuildWarning] = useState<BuildWarning | null>(null);
    const [isBuildStarting, setIsBuildStarting] = useState(false);
    const pendingBuildFrameRef = useRef<number | null>(null);
    /**
     * The last build request applied, kept after the built model is cleared: the manual color
     * heights it carries restore the 3D controls when they remount.
     */
    const [lastBuildRequest, setLastBuildRequest] = useState<ThreeDControlsStateShape | null>(null);
    const [threeDBuildSignal, setThreeDBuildSignal] = useState(0);
    const [builtThreeDState, setBuiltThreeDState] = useState<ThreeDControlsStateShape | null>(null);
    const builtStateRef = useRef(builtThreeDState);
    builtStateRef.current = builtThreeDState;
    /** The settings of the finished model on screen, which a canceled build goes back to. */
    const [shownState, setShownState] = useState<ThreeDControlsStateShape | null>(null);
    const builtFlatPaint =
        builtThreeDState?.paintMode === 'autopaint' && !!builtThreeDState.flatPaint;

    // Reset the built model on history changes. Warning dimensions come from
    // the shared snapshot, without another image decode or a stale completion.
    useEffect(() => {
        if (pendingBuildFrameRef.current !== null) {
            window.cancelAnimationFrame(pendingBuildFrameRef.current);
            pendingBuildFrameRef.current = null;
        }
        setIsBuildStarting(false);
        setBuiltThreeDState(null);
        setShownState(null);
        clearLastBuiltMeshRef();
    }, [imageSrc]);

    // Apply state without warning (used after user confirms, or when no warning needed)
    const applyThreeDState = useCallback((s: ThreeDControlsStateShape) => {
        // A built snapshot can describe an older request or disable routing after
        // fallback. The current settings stay in the settings store, while preview/export retain s.
        setLastBuildRequest(s);
        // The previous mesh stays in the scene until ThreeDView starts the new build.
        // Export must not pair it with the settings published here.
        clearLastBuiltMeshRef();
        setBuiltThreeDState({
            ...s,
            colorSliceHeights: [...s.colorSliceHeights],
            colorOrder: [...s.colorOrder],
            filteredSwatches: [...s.filteredSwatches],
            filaments: [...s.filaments],
            autoPaintSwatches: s.autoPaintSwatches ? [...s.autoPaintSwatches] : undefined,
            autoPaintFilamentSwatches: s.autoPaintFilamentSwatches
                ? [...s.autoPaintFilamentSwatches]
                : undefined,
        });
        setThreeDBuildSignal((n) => n + 1);
    }, []);

    const scheduleThreeDState = useCallback(
        (state: ThreeDControlsStateShape) => {
            if (pendingBuildFrameRef.current !== null) {
                window.cancelAnimationFrame(pendingBuildFrameRef.current);
            }

            setBuildWarning(null);
            setIsBuildStarting(true);
            // Let React close the warning and paint the preparation overlay before
            // applying the complete build snapshot. A second frame prevents the
            // snapshot render from sharing the overlay's first paint.
            pendingBuildFrameRef.current = window.requestAnimationFrame(() => {
                pendingBuildFrameRef.current = window.requestAnimationFrame(() => {
                    pendingBuildFrameRef.current = null;
                    applyThreeDState(state);
                });
            });
        },
        [applyThreeDState]
    );

    useEffect(
        () => () => {
            if (pendingBuildFrameRef.current !== null) {
                window.cancelAnimationFrame(pendingBuildFrameRef.current);
            }
        },
        []
    );

    // Stable handler that checks for warnings before applying
    const handleThreeDStateChange = useCallback(
        (s: ThreeDControlsStateShape) => {
            const warnings: MessageCode[] = [];

            // Per-region stacks print only as many layers as their tallest stack.
            const layerCount = s.regionStackPlan?.layerCount ?? s.colorOrder?.length ?? 0;
            if (layerCount > LAYER_WARNING_THRESHOLD) {
                warnings.push(messageCode('messages:performance.layers', { count: layerCount }));
            }

            if (imageCanvas) {
                const totalPixels = imageCanvas.width * imageCanvas.height;
                if (totalPixels > PIXEL_WARNING_THRESHOLD) {
                    warnings.push(
                        messageCode('messages:performance.resolution', {
                            width: imageCanvas.width,
                            height: imageCanvas.height,
                            thousands: (totalPixels / 1000).toFixed(0),
                        })
                    );
                }
            }

            if (
                s.paintMode === 'autopaint' &&
                s.flatPaint &&
                layerCount > FLAT_PAINT_LAYER_WARNING_THRESHOLD
            ) {
                warnings.push(messageCode('messages:performance.flatPaint', { count: layerCount }));
            }

            // Per-region stacks label whole regions, so height dithering never applies.
            if (
                s.paintMode === 'autopaint' &&
                s.flatPaint &&
                s.heightDithering &&
                !s.regionStackPlan
            ) {
                warnings.push(messageCode('messages:performance.dithering'));
            }

            if (warnings.length > 0) {
                setBuildWarning({ warnings, pendingState: s });
            } else {
                scheduleThreeDState(s);
            }
        },
        [imageCanvas, scheduleThreeDState]
    );

    const confirmBuild = useCallback(() => {
        if (buildWarning) {
            scheduleThreeDState(buildWarning.pendingState);
        }
    }, [buildWarning, scheduleThreeDState]);

    const cancelBuild = useCallback(() => {
        setBuildWarning(null);
    }, []);

    const markBuildStarted = useCallback(() => {
        // An older build can start while a newer request is still preparing.
        if (pendingBuildFrameRef.current !== null) return;
        setIsBuildStarting(false);
    }, []);

    const markModelShown = useCallback(() => {
        setShownState(builtStateRef.current);
    }, []);

    /** After a canceled build: the settings of the model it left on screen, or none. */
    const restoreShownState = useCallback(
        (modelKept: boolean) => {
            setBuiltThreeDState(modelKept ? shownState : null);
            // A newer request can still be preparing.
            if (pendingBuildFrameRef.current === null) setIsBuildStarting(false);
        },
        [shownState]
    );

    /** Forgets the built model and the last build request, as an opened project starts fresh. */
    const resetBuild = useCallback(() => {
        if (pendingBuildFrameRef.current !== null) {
            window.cancelAnimationFrame(pendingBuildFrameRef.current);
            pendingBuildFrameRef.current = null;
        }
        setLastBuildRequest(null);
        setBuildWarning(null);
        setIsBuildStarting(false);
        setBuiltThreeDState(null);
        setShownState(null);
        clearLastBuiltMeshRef();
    }, []);

    return {
        lastBuildRequest,
        resetBuild,
        threeDBuildSignal,
        builtThreeDState,
        /** Whether the model with those settings is finished, and not still building. */
        builtModelShown: builtThreeDState !== null && builtThreeDState === shownState,
        builtFlatPaint,
        buildWarning,
        isBuildStarting,
        handleThreeDStateChange,
        confirmBuild,
        cancelBuild,
        markBuildStarted,
        markModelShown,
        restoreShownState,
    };
}
