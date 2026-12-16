import { useTranslation } from 'react-i18next';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CollapsibleCard, DirtyDot, ResetButton } from '@/components/CollapsibleCard';
import ThreeDColorRow from './ThreeDColorRow';
import { Sortable, SortableContent, SortableOverlay } from '@/components/ui/sortable';
import { Button } from '@/components/ui/button';
import { Check, Loader2 } from 'lucide-react';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import {
    createMultiHeadAnalysisCache,
    multiHeadBuildSnapshot,
    singleHeadBuildSnapshot,
} from '../lib/multiHeadBuild';
import {
    autoPaintResultMatchesSliceGrid,
    autoPaintToSliceHeights,
    normalizeSeparationMaxDeltaE,
} from '../lib/autoPaint';
import {
    arePrintSettingsDefault,
    loadPrintSettingsFromStorage,
    savePrintSettingsToStorage,
    type PrintSettings,
    DEFAULT_PRINT_SETTINGS,
    DEFAULT_EFFECTIVE_LINE_WIDTH,
} from '../lib/printSettingsStorage';
import { useFilaments } from '../hooks/useFilaments';
import { useProfileManager } from '../hooks/useProfileManager';
import { useColorSlicing } from '../hooks/useColorSlicing';
import { useSwapPlan } from '../hooks/useSwapPlan';
import { useAutoPaintWorker } from '../hooks/useAutoPaintWorker';
import { usePrintableFeatureSimulation } from '../hooks/usePrintableFeatureSimulation';
import { useMultiHeadWorker } from '../hooks/useMultiHeadWorker';
import { useRegionStacksWorker } from '../hooks/useRegionStacksWorker';
import { normalizeMaxFilamentsPerLayer } from '../lib/regionStacks';
import {
    applyFillerToBuild,
    effectiveFillerFilamentId,
    resolveFillerChoice,
} from '../lib/fillerFilament';
import { baseLayerCount, describeBaseLayer, effectiveBaseFilamentId } from '../lib/baseLayer';
import { faceDownBaseExtraThickness } from '../lib/flatPaint';
import type {
    AutoPaintRepeatLimit,
    AutoPaintTransitionOpacity,
    FillerResult,
    FillerSummary,
    InstructionFiller,
    RegionStackPlan,
    Swatch,
    SmoothMeshingStrength,
    ThreeDControlsStateShape,
} from '../types';
import PrintSettingsCard from './PrintSettingsCard';
import PrintInstructions from './PrintInstructions';
import AutoPaintTab from './AutoPaintTab';
import AutoPaintResults, { type ResultOpenSections } from './AutoPaintResults';
import { RESULTS_SEPARATION_ID } from '../lib/previewPane';
import { scrollToTopWithin } from '../lib/scrollWithin';
import { resultPredictionBasis } from '../lib/autoPaintResultSummary';
import type { CalibrationSurface } from './FilamentCalibrationDialog';
import type { ImageDimensions } from '../hooks/useSwatches';
import { concealPrintableFeatureBuffers } from '../lib/printableFeatures.ts';
import {
    createBuildRevision,
    shouldApplyInitialProfileFilaments,
} from '../lib/threeDWorkLifecycle';
import type { DesktopFileRequest } from '../lib/desktopFileInbox';
import { printableFirstLayerHeight } from '../lib/colorSliceHeight';
import { DesktopProfileImport } from './DesktopProfileImport';

// Re-export types for backward compatibility
export type { Filament, ThreeDControlsStateShape } from '../types';

interface ThreeDControlsProps {
    /** Whether the 3D workspace is visible and may run expensive background work. */
    active?: boolean;
    swatches: Swatch[] | null;
    imageSrc: string | null;
    imageCanvas: HTMLCanvasElement | null;
    imageDimensions: ImageDimensions | null;
    /** Snapshot of the settings used for the model currently built in the preview/export pane. */
    builtState?: ThreeDControlsStateShape | null;
    /** Whether the model currently built in the preview/export pane is a Flat Paint slab. */
    builtFlatPaint?: boolean;
    /** What the built model's filler does, as the preview reported it. */
    builtFillerSummary?: FillerSummary | null;
    onChange?: (state: ThreeDControlsStateShape) => void;
    /**
     * Called whenever non-build settings change so the parent can keep
     * its snapshot current without triggering a 3D rebuild.
     */
    onSettingsChange?: (partial: Partial<ThreeDControlsStateShape>) => void;
    /**
     * Persisted state from a previous mount used to hydrate this component
     * when the user switches away from 3D mode and comes back later.
     */
    persisted?: ThreeDControlsStateShape | null;
    projectPrintSettings?: PrintSettings;
    /** Whether `persisted.filaments` belongs to an authoritative saved or in-session workspace. */
    hasAutoPaintWorkingState?: boolean;
    desktopProfileFile?: DesktopFileRequest | null;
    onDesktopFileFinished?: (id: number) => void;
    calibrationDialogOpen: boolean;
    onCalibrationDialogOpenChange: (open: boolean) => void;
    profileSaveNewOpen: boolean;
    onProfileSaveNewOpenChange: (open: boolean) => void;
    profileRenameOpen: boolean;
    onProfileRenameOpenChange: (open: boolean) => void;
    onFilamentEditingChange: (editing: boolean) => void;
    /** Element in the right pane where the Auto-paint Results report renders. */
    resultsContainer?: HTMLElement | null;
    /** Reports whether Results exist and whether the built model predates them. */
    onAutoPaintStatusChange?: (status: AutoPaintPaneStatus) => void;
    /** Incremented by the right pane's Rebuild action. */
    rebuildRequest?: number;
    /** Switches the right pane to the Auto-paint Results report. */
    onShowResults?: () => void;
}

/** Auto-paint state the right pane needs for its 3D model / Results switch. */
export interface AutoPaintPaneStatus {
    /** Auto-paint is the selected paint mode. */
    autoPaintActive: boolean;
    /** Auto-paint is active and has a result, or is computing one. */
    available: boolean;
    /** The built model predates the current Auto-paint result. */
    modelOutdated: boolean;
    /** Rebuild can start now. */
    canRebuild: boolean;
}

export default function ThreeDControls({
    active = true,
    swatches,
    imageSrc,
    imageCanvas,
    imageDimensions,
    builtState = null,
    builtFlatPaint = false,
    builtFillerSummary = null,
    onChange,
    onSettingsChange,
    persisted,
    projectPrintSettings,
    hasAutoPaintWorkingState = false,
    desktopProfileFile = null,
    onDesktopFileFinished,
    calibrationDialogOpen,
    onCalibrationDialogOpenChange,
    profileSaveNewOpen,
    onProfileSaveNewOpenChange,
    profileRenameOpen,
    onProfileRenameOpenChange,
    onFilamentEditingChange,
    resultsContainer = null,
    onAutoPaintStatusChange,
    rebuildRequest = 0,
    onShowResults,
}: ThreeDControlsProps) {
    const { t } = useTranslation('printing');
    // --- Filaments ---
    const {
        filaments,
        setFilaments,
        addFilament,
        addFilamentWithProps,
        removeFilament: removeProfileFilament,
        updateFilament,
    } = useFilaments({
        initial: persisted?.filaments?.length ? persisted.filaments : undefined,
    });

    // --- Filler for hidden material (#275); null is Auto ---
    const [fillerFilamentId, setFillerFilamentId] = useState<string | null>(
        persisted?.fillerFilamentId ?? null
    );
    // --- Fixed base layer under the Auto-paint stack (#95); null is None ---
    const [baseFilamentId, setBaseFilamentId] = useState<string | null>(
        persisted?.baseFilamentId ?? null
    );
    // A deleted filler falls back to Auto, a deleted base to None.
    const removeFilament = useCallback(
        (id: string) => {
            removeProfileFilament(id);
            setFillerFilamentId((current) => (current === id ? null : current));
            setBaseFilamentId((current) => (current === id ? null : current));
        },
        [removeProfileFilament]
    );
    const effectiveFillerId = effectiveFillerFilamentId(fillerFilamentId, filaments);
    const effectiveBaseId = effectiveBaseFilamentId(baseFilamentId, filaments);

    // --- Profiles ---
    const profileManager = useProfileManager({
        filaments,
        setFilaments,
        showSaveNewPopover: profileSaveNewOpen,
        setShowSaveNewPopover: onProfileSaveNewOpenChange,
        showRenamePopover: profileRenameOpen,
        setShowRenamePopover: onProfileRenameOpenChange,
    });
    const [profileReady, setProfileReady] = useState(false);
    const editingFilaments = useRef(new Set<string>());
    const handleFilamentEditingChange = useCallback(
        (id: string, editing: boolean) => {
            if (editingFilaments.current.has(id) === editing) return;
            if (editing) editingFilaments.current.add(id);
            else editingFilaments.current.delete(id);
            onFilamentEditingChange(editingFilaments.current.size > 0);
        },
        [onFilamentEditingChange]
    );
    useEffect(() => () => onFilamentEditingChange(false), [onFilamentEditingChange]);

    // Apply initial filaments from profile if available (one-time)
    const [appliedProfileInit] = useState(() => {
        if (
            profileManager.initialFilaments &&
            shouldApplyInitialProfileFilaments(
                hasAutoPaintWorkingState,
                profileManager.initialFilaments.length
            )
        ) {
            return profileManager.initialFilaments;
        }
        return null;
    });
    useEffect(() => {
        if (appliedProfileInit) {
            setFilaments(appliedProfileInit);
        }
        setProfileReady(true);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const initialPaintMode = persisted?.paintMode ?? 'autopaint';
    const initialFlatPaint = persisted?.flatPaint ?? false;

    // --- Print Settings ---
    const [initialPrintSettings] = useState(() => {
        if (projectPrintSettings) return projectPrintSettings;
        const stored = loadPrintSettingsFromStorage();
        const storedSmoothMeshingStrength =
            stored?.smoothMeshingStrength ??
            persisted?.smoothMeshingStrength ??
            DEFAULT_PRINT_SETTINGS.smoothMeshingStrength;
        return {
            layerHeight:
                stored?.layerHeight ?? persisted?.layerHeight ?? DEFAULT_PRINT_SETTINGS.layerHeight,
            slicerFirstLayerHeight:
                stored?.slicerFirstLayerHeight ??
                persisted?.slicerFirstLayerHeight ??
                DEFAULT_PRINT_SETTINGS.slicerFirstLayerHeight,
            pixelSize:
                stored?.pixelSize ?? persisted?.pixelSize ?? DEFAULT_PRINT_SETTINGS.pixelSize,
            smoothMeshingStrength: storedSmoothMeshingStrength,
        };
    });

    const [layerHeight, setLayerHeight] = useState<number>(initialPrintSettings.layerHeight);
    const [slicerFirstLayerHeight, setSlicerFirstLayerHeight] = useState<number>(
        initialPrintSettings.slicerFirstLayerHeight
    );
    const [pixelSize, setPixelSize] = useState<number>(initialPrintSettings.pixelSize);
    const [smoothMeshingStrength, setSmoothMeshingStrength] = useState<SmoothMeshingStrength>(
        initialPrintSettings.smoothMeshingStrength
    );
    const calibrationLayerHeight =
        persisted?.calibrationLayerHeight ?? initialPrintSettings.layerHeight;
    const [paintMode, setPaintMode] = useState<'manual' | 'autopaint'>(initialPaintMode);
    const [autoPaintMaxHeight, setAutoPaintMaxHeight] = useState<number | undefined>(
        persisted?.autoPaintMaxHeight
    );
    const [enhancedColorMatch, setEnhancedColorMatch] = useState(
        persisted?.enhancedColorMatch ?? false
    );
    const initialPreserveSeparation = persisted?.preserveSeparation ?? false;
    const [preserveSeparation, setPreserveSeparation] = useState(initialPreserveSeparation);
    const [separationMaxDeltaE, setSeparationMaxDeltaE] = useState(() =>
        normalizeSeparationMaxDeltaE(persisted?.separationMaxDeltaE)
    );
    const [failOnSeparationError, setFailOnSeparationError] = useState(
        persisted?.failOnSeparationError !== false
    );
    const [maxRepeatedSwaps, setMaxRepeatedSwaps] = useState<AutoPaintRepeatLimit>(
        persisted?.maxRepeatedSwaps ?? (persisted?.allowRepeatedSwaps ? 4 : 0)
    );
    const [transitionOpacity, setTransitionOpacity] = useState<AutoPaintTransitionOpacity>(
        persisted?.transitionOpacity ?? 0.9
    );
    const [heightDithering, setHeightDithering] = useState(
        initialPreserveSeparation ? false : (persisted?.heightDithering ?? false)
    );
    const [ditherLineWidth, setDitherLineWidth] = useState(
        persisted?.ditherLineWidth ?? DEFAULT_EFFECTIVE_LINE_WIDTH
    );
    const [omitAtRiskPixels, setOmitAtRiskPixels] = useState(persisted?.omitAtRiskPixels ?? false);
    const [flatPaint, setFlatPaint] = useState(initialFlatPaint);
    const [flatPaintFaceUp, setFlatPaintFaceUp] = useState(persisted?.flatPaintFaceUp ?? false);
    // Settings saved with Multi-head on load with Per-region stacks off, as
    // the toggles allow.
    const [regionStacks, setRegionStacks] = useState(
        persisted?.regionStacks === true && persisted?.multiHeadMode !== true
    );
    const [regionStacksMaxFilaments, setRegionStacksMaxFilaments] = useState(() =>
        normalizeMaxFilamentsPerLayer(persisted?.regionStacksMaxFilaments)
    );
    const [regionStacksNotice, setRegionStacksNotice] = useState(false);
    // The result whose Per-region stacks plan failed, so a newer result is not assumed to fail too.
    const [regionStacksFallbackFor, setRegionStacksFallbackFor] = useState<string | undefined>();

    // --- Optimizer Options ---
    const [optimizerAlgorithm, setOptimizerAlgorithm] = useState<
        'fast' | 'balanced' | 'thorough' | 'deep' | 'exact'
    >(persisted?.optimizerAlgorithm ?? 'balanced');
    const [optimizerSeed, setOptimizerSeed] = useState<number | undefined>(
        persisted?.optimizerSeed
    );
    const [regionWeightingMode, setRegionWeightingMode] = useState<'uniform' | 'center' | 'edge'>(
        persisted?.regionWeightingMode ?? 'uniform'
    );

    // --- Multi-head mode ---
    const [multiHeadMode, setMultiHeadMode] = useState(persisted?.multiHeadMode ?? false);
    const [multiHeadCount, setMultiHeadCount] = useState(persisted?.multiHeadCount ?? 4);
    const [multiHeadSearchDepth, setMultiHeadSearchDepth] = useState<
        'fast' | 'balanced' | 'thorough'
    >(persisted?.multiHeadSearchDepth ?? 'balanced');
    const [multiHeadColorMode, setMultiHeadColorMode] = useState<'luminance' | 'color'>(
        persisted?.multiHeadColorMode ?? 'luminance'
    );
    // Store translation keys so fallback notices follow the current UI language.
    const [multiHeadNotice, setMultiHeadNotice] = useState<{
        key: 'multiHead.noLayoutFallback' | 'multiHead.analysisFailedFallback';
        heads: number;
    }>();

    const handleEnhancedColorMatchChange = useCallback((v: boolean) => {
        setEnhancedColorMatch(v);
        if (!v) {
            setPreserveSeparation(false);
            setHeightDithering(false);
        }
    }, []);

    const handlePreserveSeparationChange = useCallback((enabled: boolean) => {
        setPreserveSeparation(enabled);
        if (enabled) {
            setHeightDithering(false);
        }
    }, []);

    const handleHeightDitheringChange = useCallback((enabled: boolean) => {
        setHeightDithering(enabled);
        if (enabled) {
            setPreserveSeparation(false);
        }
    }, []);

    const flatPaintActive = paintMode === 'autopaint' && flatPaint;

    // Flat Paint and Multi-head mode are mutually exclusive: the Flat Paint
    // geometry path ignores multi-head nozzle assignments, so a schedule built
    // for the stepped stack would misassign heads on export. Enabling either
    // turns the other off.
    const handleFlatPaintChange = useCallback((enabled: boolean) => {
        setFlatPaint(enabled);
        if (enabled) {
            setMultiHeadMode(false);
        }
    }, []);

    const handleMultiHeadModeChange = useCallback((enabled: boolean) => {
        setMultiHeadMode(enabled);
        setMultiHeadNotice(undefined);
        if (enabled) {
            setFlatPaint(false);
            setRegionStacks(false);
        }
    }, []);

    // Per-region stacks replace the shared sequence that multi-head routes
    // through, so the two modes are mutually exclusive. Preserve color
    // separation still applies: the planner keeps separated colors apart.
    const handleRegionStacksChange = useCallback((enabled: boolean) => {
        setRegionStacks(enabled);
        setRegionStacksNotice(false);
        if (enabled) {
            setMultiHeadMode(false);
            setMultiHeadNotice(undefined);
        }
    }, []);

    const workingSettings = useMemo(
        () => ({
            paintMode,
            filaments,
            autoPaintMaxHeight,
            calibrationLayerHeight,
            enhancedColorMatch,
            preserveSeparation,
            separationMaxDeltaE,
            failOnSeparationError,
            maxRepeatedSwaps,
            transitionOpacity,
            heightDithering,
            ditherLineWidth,
            omitAtRiskPixels,
            flatPaint,
            flatPaintFaceUp,
            regionStacks,
            regionStacksMaxFilaments,
            optimizerAlgorithm,
            optimizerSeed,
            regionWeightingMode,
            layerHeight,
            slicerFirstLayerHeight,
            pixelSize,
            smoothMeshingStrength,
            multiHeadMode,
            multiHeadCount,
            multiHeadSearchDepth,
            multiHeadColorMode,
            fillerFilamentId,
            baseFilamentId,
        }),
        [
            paintMode,
            filaments,
            autoPaintMaxHeight,
            calibrationLayerHeight,
            enhancedColorMatch,
            preserveSeparation,
            separationMaxDeltaE,
            failOnSeparationError,
            maxRepeatedSwaps,
            transitionOpacity,
            heightDithering,
            ditherLineWidth,
            omitAtRiskPixels,
            flatPaint,
            flatPaintFaceUp,
            regionStacks,
            regionStacksMaxFilaments,
            optimizerAlgorithm,
            optimizerSeed,
            regionWeightingMode,
            layerHeight,
            slicerFirstLayerHeight,
            pixelSize,
            smoothMeshingStrength,
            multiHeadMode,
            multiHeadCount,
            multiHeadSearchDepth,
            multiHeadColorMode,
            fillerFilamentId,
            baseFilamentId,
        ]
    );

    // Sync non-build settings to parent so persisted stays current across mode switches
    useEffect(() => {
        onSettingsChange?.(workingSettings);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [workingSettings]);

    useEffect(() => {
        if (projectPrintSettings) return;
        savePrintSettingsToStorage({
            layerHeight,
            slicerFirstLayerHeight,
            pixelSize,
            smoothMeshingStrength,
        });
    }, [
        layerHeight,
        slicerFirstLayerHeight,
        pixelSize,
        smoothMeshingStrength,
        projectPrintSettings,
    ]);

    // --- Color Slicing ---
    const {
        filtered,
        colorSliceHeights,
        colorOrder,
        displayOrder,
        onRowChange,
        handleResetHeights,
        resetHeightsToValues,
        handleColorOrderChange,
        isResetState,
    } = useColorSlicing({
        swatches,
        layerHeight,
        slicerFirstLayerHeight,
        persisted,
    });

    const handleResetPrintSettings = useCallback(() => {
        setLayerHeight(DEFAULT_PRINT_SETTINGS.layerHeight);
        setSlicerFirstLayerHeight(DEFAULT_PRINT_SETTINGS.slicerFirstLayerHeight);
        setPixelSize(DEFAULT_PRINT_SETTINGS.pixelSize);
        setSmoothMeshingStrength(DEFAULT_PRINT_SETTINGS.smoothMeshingStrength);
        setDitherLineWidth(DEFAULT_EFFECTIVE_LINE_WIDTH);
        resetHeightsToValues(
            DEFAULT_PRINT_SETTINGS.layerHeight,
            DEFAULT_PRINT_SETTINGS.slicerFirstLayerHeight
        );
    }, [resetHeightsToValues]);

    // --- Printable-feature simulation (shared by scoring, preview, and geometry) ---
    const {
        simulation: printableFeatureSimulation,
        printableSwatches,
        isComputing: isPrintableFeatureComputing,
        error: printableFeatureError,
    } = usePrintableFeatureSimulation({
        active,
        enabled: paintMode === 'autopaint' && filaments.length > 0 && filtered.length > 0,
        imageSrc,
        imageCanvas,
        sourceSwatches: filtered,
        pixelSizeMm: pixelSize,
        lineWidthMm: ditherLineWidth,
        omitAtRiskPixels,
    });

    // --- Auto-paint (runs in Web Worker to avoid blocking the UI) ---
    const {
        autoPaintResult,
        imageSwatches: autoPaintImageSwatches,
        isComputing: isOptimizerComputing,
        progress: optimizerProgress,
        error: optimizerError,
        needsSearchGuidance,
        targetColorCount,
        isAwaitingStart,
        isCancelled: isAutoPaintCancelled,
        start: startAutoPaint,
        cancel: cancelAutoPaint,
    } = useAutoPaintWorker({
        active,
        paintMode,
        filaments,
        filtered: printableFeatureSimulation ? printableSwatches : [],
        layerHeight,
        slicerFirstLayerHeight,
        autoPaintMaxHeight,
        enhancedColorMatch,
        preserveSeparation,
        separationMaxDeltaE,
        failOnSeparationError,
        maxRepeatedSwaps,
        transitionOpacity,
        optimizerAlgorithm,
        optimizerSeed,
        regionWeightingMode,
        baseFilamentId: effectiveBaseId,
        appearance: profileManager.appearance,
    });
    const isAutoPaintComputing = isPrintableFeatureComputing || isOptimizerComputing;
    const autoPaintProgress = isPrintableFeatureComputing ? 0 : optimizerProgress;
    const autoPaintError = printableFeatureError ?? optimizerError;
    const autoPaintProgressPercent = Math.round(Math.max(0, Math.min(1, autoPaintProgress)) * 100);

    // --- Multi-head analysis (runs in Web Worker to avoid blocking the UI) ---
    const {
        isComputing: isMultiHeadComputing,
        run: runMultiHead,
        cancel: cancelMultiHead,
    } = useMultiHeadWorker();
    const {
        isComputing: isRegionStacksComputing,
        run: runRegionStacks,
        cancel: cancelRegionStacks,
    } = useRegionStacksWorker();
    const [buildRevision] = useState(createBuildRevision);
    const [multiHeadAnalysisCache] = useState(() =>
        createMultiHeadAnalysisCache<NonNullable<Awaited<ReturnType<typeof runMultiHead>>>>()
    );
    // Invalidate at commit time, before a worker continuation can publish a
    // snapshot for a previous image. Cleanup also guards component unmounts.
    useLayoutEffect(
        () => () => {
            buildRevision.invalidate();
            cancelMultiHead();
            cancelRegionStacks();
        },
        [imageSrc, buildRevision, cancelMultiHead, cancelRegionStacks]
    );

    const autoPaintSliceData = useMemo(() => {
        if (!autoPaintResult) return undefined;
        if (
            !autoPaintResultMatchesSliceGrid(autoPaintResult, layerHeight, slicerFirstLayerHeight)
        ) {
            return undefined;
        }
        return autoPaintToSliceHeights(autoPaintResult, layerHeight, slicerFirstLayerHeight);
    }, [autoPaintResult, layerHeight, slicerFirstLayerHeight]);

    const modelSizeEstimate = useMemo(() => {
        if (!imageDimensions) return null;
        if (paintMode === 'autopaint' && !autoPaintSliceData) return null;
        const widthPx = imageDimensions.opaqueWidth || imageDimensions.width;
        const heightPx = imageDimensions.opaqueHeight || imageDimensions.height;
        const estimateOrder =
            paintMode === 'autopaint' && autoPaintSliceData
                ? autoPaintSliceData.colorOrder
                : colorOrder;
        const estimateHeights =
            paintMode === 'autopaint' && autoPaintSliceData
                ? autoPaintSliceData.colorSliceHeights
                : colorSliceHeights;
        const activeFlatLayerCount = estimateOrder.filter(
            (swatchIndex) => (estimateHeights[swatchIndex] ?? 0) > 0
        ).length;
        const depth =
            flatPaintActive && paintMode === 'autopaint'
                ? flatPaintFaceUp
                    ? activeFlatLayerCount > 0
                        ? Math.max(slicerFirstLayerHeight, layerHeight) +
                          Math.max(0, activeFlatLayerCount - 1) * layerHeight
                        : 0
                    : Math.max(slicerFirstLayerHeight, layerHeight) +
                      activeFlatLayerCount * layerHeight +
                      (baseLayerCount(autoPaintResult?.finalStack) > 0
                          ? faceDownBaseExtraThickness(
                                Math.max(slicerFirstLayerHeight, layerHeight),
                                layerHeight
                            )
                          : 0)
                : estimateOrder.reduce((total, swatchIndex, position) => {
                      const height = estimateHeights[swatchIndex] ?? 0;
                      return (
                          total +
                          (position === 0 ? Math.max(height, slicerFirstLayerHeight) : height)
                      );
                  }, 0);

        return {
            width: widthPx * pixelSize,
            height: heightPx * pixelSize,
            depth,
        };
    }, [
        autoPaintResult,
        autoPaintSliceData,
        colorOrder,
        colorSliceHeights,
        imageDimensions,
        flatPaintActive,
        flatPaintFaceUp,
        layerHeight,
        paintMode,
        pixelSize,
        slicerFirstLayerHeight,
    ]);

    const instructionPaintMode = builtState?.paintMode ?? paintMode;
    const instructionAutoPaintResult = builtState?.autoPaintResult ?? autoPaintResult;
    const instructionColorOrder = builtState?.colorOrder ?? colorOrder;
    const instructionColorSliceHeights = builtState?.colorSliceHeights ?? colorSliceHeights;
    const instructionFiltered = builtState?.filteredSwatches ?? filtered;
    const instructionLayerHeight = builtState?.layerHeight ?? layerHeight;
    // The plan and instructions name the first layer the model is built on (#195).
    const instructionSlicerFirstLayerHeight = printableFirstLayerHeight(
        instructionLayerHeight,
        builtState?.slicerFirstLayerHeight ?? slicerFirstLayerHeight
    );
    const instructionFlatPaint = builtState ? builtFlatPaint : flatPaintActive;
    const instructionMultiHeadMode = builtState
        ? !!builtState.multiHeadMode && instructionPaintMode === 'autopaint'
        : multiHeadMode && paintMode === 'autopaint';
    const instructionRegionStacks = builtState
        ? !!builtState.regionStackPlan && instructionPaintMode === 'autopaint'
        : regionStacks && !multiHeadMode && paintMode === 'autopaint';
    const instructionFlatPaintFaceUp = builtState
        ? !!builtState.flatPaintFaceUp
        : flatPaintActive && flatPaintFaceUp;
    const instructionColorCount =
        instructionPaintMode === 'autopaint'
            ? (instructionAutoPaintResult?.layers.length ?? 0)
            : instructionColorOrder.length;
    const instructionAvailable =
        instructionPaintMode === 'manual' || instructionAutoPaintResult !== undefined;
    const isInstructionOverLimit = instructionColorCount > 64;
    // Before anything is built, a missing Auto-paint result is not an error unless Auto-paint
    // reported one: there may be no filaments yet, or it is still waiting to run.
    const autoPaintInstructionsPending = !instructionAvailable && !builtState && !autoPaintError;

    // The built model's filler, with what it does once the preview reports it.
    const instructionBaseLayer = useMemo(
        () =>
            instructionPaintMode === 'autopaint'
                ? describeBaseLayer(
                      instructionAutoPaintResult?.finalStack,
                      builtState?.filaments ?? filaments
                  )
                : undefined,
        [instructionPaintMode, instructionAutoPaintResult, builtState, filaments]
    );
    const instructionFiller: InstructionFiller | undefined =
        builtState?.paintMode === 'autopaint' && builtState.builtFiller
            ? {
                  ...builtState.builtFiller,
                  summary:
                      builtFillerSummary?.filamentId === builtState.builtFiller.filamentId
                          ? builtFillerSummary
                          : undefined,
              }
            : undefined;
    // The filler a build would apply: null for Auto, and for the stack's own
    // foundation filament, which prints the same model as Auto.
    const resolvedFillerId =
        resolveFillerChoice(effectiveFillerId, filaments, autoPaintResult?.finalStack)
            ?.filamentId ?? null;
    const builtFillerId =
        builtState?.paintMode === 'autopaint' ? (builtState.builtFiller?.filamentId ?? null) : null;
    // The result line describes the built model when it uses the chosen filler.
    const fillerResult: FillerResult | undefined = !resolvedFillerId
        ? undefined
        : builtState?.paintMode !== 'autopaint' || builtFillerId !== resolvedFillerId
          ? { status: 'pending' }
          : instructionFiller?.summary
            ? { status: 'built', summary: instructionFiller.summary }
            : { status: 'pending' };

    // --- Swap Plan ---
    const { swapPlan, multiHeadPlan, copied, copyToClipboard } = useSwapPlan({
        colorOrder: instructionColorOrder,
        colorSliceHeights: instructionColorSliceHeights,
        filtered: instructionFiltered,
        layerHeight: instructionLayerHeight,
        slicerFirstLayerHeight: instructionSlicerFirstLayerHeight,
        paintMode: instructionPaintMode,
        autoPaintResult: instructionAutoPaintResult,
        multiHeadWindows: builtState?.multiHeadMode ? builtState.multiHeadWindows : undefined,
        patchedTransitionZones: builtState?.multiHeadMode
            ? builtState.patchedTransitionZones
            : undefined,
        nozzleAssignments: builtState?.multiHeadMode ? builtState.nozzleAssignments : undefined,
        windowRunFilaments: builtState?.multiHeadMode ? builtState.windowRunFilaments : undefined,
        nonWindowedRanges: builtState?.multiHeadMode ? builtState.nonWindowedRanges : undefined,
        filaments: builtState?.filaments ?? filaments,
        multiHeadMode: instructionMultiHeadMode,
        flatPaint: instructionFlatPaint,
        flatPaintFaceUp: instructionFlatPaintFaceUp,
        regionStacks: instructionRegionStacks,
        smoothMeshingStrength: builtState?.smoothMeshingStrength ?? smoothMeshingStrength,
        filler: instructionFiller,
        baseLayer: instructionBaseLayer,
    });

    // --- Apply handler ---
    const handleApply = useCallback(async () => {
        if (!onChange || !imageCanvas) return;
        const isCurrentBuild = buildRevision.begin();
        const {
            ditherLineWidth,
            filaments,
            flatPaint,
            heightDithering,
            layerHeight,
            multiHeadColorMode,
            multiHeadCount,
            multiHeadMode,
            multiHeadSearchDepth,
            paintMode,
            pixelSize,
            preserveSeparation,
            regionStacks,
            regionStacksMaxFilaments,
            slicerFirstLayerHeight,
        } = workingSettings;

        setMultiHeadNotice(undefined);
        setRegionStacksNotice(false);

        // Multi-head runs only when its mode is on, Flat Paint is off (the two
        // are mutually exclusive), and there is an auto-paint result to reorder.
        const multiHeadRequested =
            multiHeadMode && !flatPaint && paintMode === 'autopaint' && !!autoPaintResult;

        let activeResult = null;
        if (multiHeadRequested && autoPaintResult) {
            const dithered = heightDithering && !preserveSeparation;
            // The filler only changes head assignment, so a rebuild for a new
            // filler with the same analysis inputs reuses the last analysis.
            // Any other rebuild runs the analysis again.
            const analysisKey = [
                autoPaintResult,
                filaments,
                autoPaintImageSwatches,
                layerHeight,
                slicerFirstLayerHeight,
                multiHeadCount,
                multiHeadSearchDepth,
                multiHeadColorMode,
                dithered,
                dithered ? printableFeatureSimulation : undefined,
                dithered ? pixelSize : undefined,
                dithered ? ditherLineWidth : undefined,
            ];
            const cached = multiHeadAnalysisCache.take(analysisKey, resolvedFillerId);
            if (cached) {
                activeResult = cached;
            } else {
                // Retain Auto-paint's regional priorities, including zero-weight
                // colors whose physical regions still need filament assignments.
                activeResult = await runMultiHead({
                    filaments,
                    autoPaintResult,
                    imageSwatches: autoPaintImageSwatches,
                    layerHeight,
                    firstLayerHeight: slicerFirstLayerHeight,
                    n: multiHeadCount,
                    searchDepth: multiHeadSearchDepth,
                    colorMode: multiHeadColorMode,
                    heightDithering: dithered,
                    ditherContext:
                        dithered && printableFeatureSimulation
                            ? {
                                  pixels: printableFeatureSimulation,
                                  pixelSize,
                                  ditherLineWidth,
                              }
                            : undefined,
                });
                if (!isCurrentBuild()) return;
                multiHeadAnalysisCache.store(analysisKey, resolvedFillerId, activeResult);
            }
        }

        const regionStacksRequested =
            regionStacks && !multiHeadRequested && paintMode === 'autopaint' && !!autoPaintResult;
        let regionStackPlan: RegionStackPlan | null = null;
        if (regionStacksRequested && autoPaintResult) {
            regionStackPlan = await runRegionStacks({
                result: { finalStack: autoPaintResult.finalStack },
                filaments,
                alignment: flatPaint ? 'top' : 'bottom',
                maxFilamentsPerLayer: regionStacksMaxFilaments,
                imageSwatches: autoPaintImageSwatches,
                pixelCount: printableFeatureSimulation
                    ? printableFeatureSimulation.width * printableFeatureSimulation.height
                    : undefined,
            });
            if (!isCurrentBuild()) return;
            if (!regionStackPlan) {
                setRegionStacksNotice(true);
                setRegionStacksFallbackFor(autoPaintResult.finalStack?.fingerprint);
            }
        }

        if (paintMode === 'autopaint') {
            // Auto-paint is a hard mode boundary. A missing or rejected result
            // must never fall through to the unrelated manual color heights.
            if (
                isAutoPaintComputing ||
                autoPaintError ||
                !printableFeatureSimulation ||
                !autoPaintSliceData ||
                !autoPaintResult
            ) {
                return;
            }
            const routed = multiHeadBuildSnapshot(
                {
                    ...workingSettings,
                    colorSliceHeights: autoPaintSliceData.colorSliceHeights,
                    colorOrder: autoPaintSliceData.colorOrder,
                    filteredSwatches: autoPaintSliceData.virtualSwatches,
                    regionStackPlan: regionStackPlan ?? undefined,
                    autoPaintResult,
                    autoPaintSwatches: autoPaintSliceData.virtualSwatches,
                    autoPaintFilamentSwatches: autoPaintSliceData.filamentSwatches,
                    printableFeaturePixels: concealPrintableFeatureBuffers({
                        width: printableFeatureSimulation.width,
                        height: printableFeatureSimulation.height,
                        data: printableFeatureSimulation.data,
                        fingerprint: printableFeatureSimulation.fingerprint,
                    }),
                },
                activeResult
            );
            // The filler relabels hidden material; it never changes the stack.
            const snapshot = applyFillerToBuild(routed);
            if (multiHeadRequested && !snapshot.multiHeadMode) {
                setMultiHeadNotice({
                    key: activeResult
                        ? 'multiHead.noLayoutFallback'
                        : 'multiHead.analysisFailedFallback',
                    heads: multiHeadCount,
                });
            }
            onChange(snapshot);
            return;
        }

        onChange(
            applyFillerToBuild(
                singleHeadBuildSnapshot({
                    ...workingSettings,
                    colorSliceHeights,
                    colorOrder,
                    filteredSwatches: filtered,
                })
            )
        );
    }, [
        onChange,
        imageCanvas,
        buildRevision,
        workingSettings,
        multiHeadAnalysisCache,
        resolvedFillerId,
        colorSliceHeights,
        colorOrder,
        filtered,
        autoPaintImageSwatches,
        autoPaintResult,
        autoPaintSliceData,
        printableFeatureSimulation,
        autoPaintError,
        isAutoPaintComputing,
        runMultiHead,
        runRegionStacks,
    ]);

    const autoPaintBuildUnavailable =
        paintMode === 'autopaint' &&
        (!!autoPaintError ||
            !printableFeatureSimulation ||
            !autoPaintResult ||
            !autoPaintSliceData);
    // Auto-paint without filaments cannot build, even while an earlier result is cleared.
    const autoPaintNeedsFilaments = paintMode === 'autopaint' && filaments.length === 0;
    const buildDisabled =
        !imageCanvas ||
        autoPaintNeedsFilaments ||
        isAutoPaintComputing ||
        isMultiHeadComputing ||
        isRegionStacksComputing ||
        (autoPaintBuildUnavailable && !isAwaitingStart) ||
        (paintMode === 'autopaint' &&
            isAwaitingStart &&
            (!printableFeatureSimulation || filaments.length === 0));

    // --- Right pane: Results report, outdated model, and Rebuild ---
    // Snapshots restored from older sessions or test fixtures may lack a final stack.
    const builtResultFingerprint =
        builtState?.paintMode === 'autopaint'
            ? builtState.autoPaintResult?.finalStack?.fingerprint
            : undefined;
    const currentResultFingerprint = autoPaintResult?.finalStack?.fingerprint;
    const paneStatus: AutoPaintPaneStatus = {
        autoPaintActive: paintMode === 'autopaint',
        available: paintMode === 'autopaint' && (!!autoPaintResult || isAutoPaintComputing),
        // A new filler needs a rebuild, but not a new Auto-paint result. Picking
        // the foundation filament prints the same model as Auto, so it does not.
        modelOutdated:
            paintMode === 'autopaint' &&
            !!autoPaintResult &&
            !!builtState &&
            (builtResultFingerprint === undefined ||
                builtResultFingerprint !== currentResultFingerprint ||
                builtFillerId !== resolvedFillerId),
        canRebuild: !buildDisabled && !(paintMode === 'autopaint' && isAwaitingStart),
    };
    useEffect(() => {
        onAutoPaintStatusChange?.({
            autoPaintActive: paneStatus.autoPaintActive,
            available: paneStatus.available,
            modelOutdated: paneStatus.modelOutdated,
            canRebuild: paneStatus.canRebuild,
        });
    }, [
        onAutoPaintStatusChange,
        paneStatus.autoPaintActive,
        paneStatus.available,
        paneStatus.modelOutdated,
        paneStatus.canRebuild,
    ]);

    const handledRebuildRequestRef = useRef(rebuildRequest);
    useEffect(() => {
        if (rebuildRequest === handledRebuildRequestRef.current) return;
        handledRebuildRequestRef.current = rebuildRequest;
        if (paneStatus.canRebuild) void handleApply();
    }, [rebuildRequest, paneStatus.canRebuild, handleApply]);

    const [calibrationInitialSurface, setCalibrationInitialSurface] = useState<
        CalibrationSurface | undefined
    >(undefined);
    // Filament preselected when a row's status menu asks to calibrate it.
    const [calibrationInitialFilamentId, setCalibrationInitialFilamentId] = useState<
        string | undefined
    >(undefined);
    const handleCalibrationDialogOpenChange = useCallback(
        (open: boolean) => {
            // The sidebar's Calibrate button opens on the default tab.
            if (open) {
                setCalibrationInitialSurface(undefined);
                setCalibrationInitialFilamentId(undefined);
            }
            onCalibrationDialogOpenChange(open);
        },
        [onCalibrationDialogOpenChange]
    );
    const openFilamentCalibration = useCallback(
        (filamentId: string) => {
            setCalibrationInitialSurface(undefined);
            setCalibrationInitialFilamentId(filamentId);
            onCalibrationDialogOpenChange(true);
        },
        [onCalibrationDialogOpenChange]
    );
    const openPaletteProof = useCallback(() => {
        setCalibrationInitialSurface('palette-proof');
        setCalibrationInitialFilamentId(undefined);
        onCalibrationDialogOpenChange(true);
    }, [onCalibrationDialogOpenChange]);

    // The report remounts while Auto-paint recomputes; keep its open sections here.
    const [resultsOpenSections, setResultsOpenSections] = useState<ResultOpenSections>({
        zones: false,
        details: false,
    });
    // Routed builds and brightness mapping can print other recipes than the listed matches.
    const predictionBasis = resultPredictionBasis({
        enhancedColorMatch,
        multiHeadActive: multiHeadMode && !flatPaint,
        // A failed plan for this result falls back to the shared sequence.
        regionStacks:
            regionStacks &&
            !(regionStacksNotice && regionStacksFallbackFor === currentResultFingerprint),
    });

    // Auto-paint's separation summary links to the full breakdown under Results > Details.
    const [separationDetailsRequest, setSeparationDetailsRequest] = useState(0);
    const showSeparationDetails = useCallback(() => {
        setResultsOpenSections((sections) =>
            sections.details ? sections : { ...sections, details: true }
        );
        setSeparationDetailsRequest((n) => n + 1);
        onShowResults?.();
    }, [onShowResults]);
    useEffect(() => {
        if (separationDetailsRequest === 0) return;
        const target = document.getElementById(RESULTS_SEPARATION_ID);
        if (!target) return;
        // Only the Results pane may scroll; scrollIntoView would also shift the app layout.
        scrollToTopWithin(target);
        target.focus({ preventScroll: true });
    }, [separationDetailsRequest]);

    const resultsPortal =
        resultsContainer && paneStatus.available
            ? createPortal(
                  autoPaintResult ? (
                      <AutoPaintResults
                          result={autoPaintResult}
                          physicalLayerCount={autoPaintSliceData?.virtualSwatches.length}
                          autoPaintMaxHeight={autoPaintMaxHeight}
                          filaments={filaments}
                          imageSwatches={printableSwatches}
                          addFilamentWithProps={addFilamentWithProps}
                          onOpenPaletteProof={openPaletteProof}
                          predictionBasis={predictionBasis}
                          openSections={resultsOpenSections}
                          onOpenSectionsChange={setResultsOpenSections}
                      />
                  ) : (
                      <div
                          className="flex h-full items-center justify-center gap-2 text-sm text-muted-foreground"
                          role="status"
                          data-testid="autopaint-results-computing"
                      >
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                          {t('threeDControls.computing', {
                              percentage: autoPaintProgressPercent,
                          })}
                      </div>
                  ),
                  resultsContainer
              )
            : null;

    return (
        <div className="space-y-4">
            {resultsPortal}
            {profileReady && onDesktopFileFinished && (
                <DesktopProfileImport
                    file={desktopProfileFile}
                    hasUnsavedChanges={
                        profileManager.isDirty ||
                        (!profileManager.activeProfileId && filaments.length > 0)
                    }
                    importText={profileManager.importText}
                    onImported={() => setPaintMode('autopaint')}
                    onFinished={onDesktopFileFinished}
                />
            )}
            {/* Apply button. It stays in view while the settings scroll, except on a short screen,
            where it would cover most of the room left for them. */}
            <div className="sticky [@media(max-height:560px)]:static -top-4 z-20 -mx-4 -mt-4 px-4 pt-4 pb-2 bg-card border-b border-border flex flex-col gap-2">
                <Button
                    onClick={
                        paintMode === 'autopaint' && isAwaitingStart ? startAutoPaint : handleApply
                    }
                    data-testid="build-3d-model"
                    disabled={buildDisabled}
                    className="w-full bg-primary hover:bg-primary/90 text-primary-foreground font-semibold transition-all duration-200 shadow-md hover:shadow-lg active:scale-95 gap-1.5 disabled:opacity-60"
                >
                    {isAutoPaintComputing || isMultiHeadComputing || isRegionStacksComputing ? (
                        <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>
                                {t('threeDControls.computing', {
                                    percentage: autoPaintProgressPercent,
                                })}
                            </span>
                        </>
                    ) : autoPaintNeedsFilaments && imageCanvas && !autoPaintError ? (
                        <span>{t('threeDControls.addFilamentsToBuild')}</span>
                    ) : paintMode === 'autopaint' && isAwaitingStart ? (
                        <span>{t('threeDControls.runAutoPaint')}</span>
                    ) : autoPaintBuildUnavailable ? (
                        <span>
                            {autoPaintError
                                ? t('threeDControls.autoPaintFailed')
                                : t('threeDControls.waitingForAutoPaint')}
                        </span>
                    ) : (
                        <>
                            <Check className="w-4 h-4" />
                            <span>{t('threeDControls.build3DModel')}</span>
                        </>
                    )}
                </Button>
                {isOptimizerComputing && (
                    <Button
                        variant="outline"
                        onClick={cancelAutoPaint}
                        data-testid="cancel-auto-paint"
                        className="w-full h-auto min-h-9 whitespace-normal"
                    >
                        {t('threeDControls.cancelAutoPaint')}
                    </Button>
                )}
            </div>

            {paintMode === 'autopaint' && needsSearchGuidance && (
                <div
                    role="status"
                    data-testid="auto-paint-search-guidance"
                    className="rounded-md border border-amber-500/50 bg-amber-500/10 p-3 space-y-2 text-xs"
                >
                    <p>
                        {t('threeDControls.highTargetCount', {
                            colors: targetColorCount,
                        })}
                    </p>
                    <p>{t('threeDControls.highTargetGuidance')}</p>
                    <Button
                        variant="outline"
                        size="sm"
                        className="h-auto min-h-8 whitespace-normal"
                        onClick={() => {
                            setOptimizerAlgorithm('fast');
                            setTransitionOpacity(0.8);
                            setMaxRepeatedSwaps(0);
                        }}
                    >
                        {t('threeDControls.useFastCompact')}
                    </Button>
                </div>
            )}
            {paintMode === 'autopaint' && isAutoPaintCancelled && (
                <p role="status" className="text-xs text-muted-foreground">
                    {t('threeDControls.autoPaintCancelled')}
                </p>
            )}

            {/* Printing Parameters Card */}
            <PrintSettingsCard
                layerHeight={layerHeight}
                slicerFirstLayerHeight={slicerFirstLayerHeight}
                pixelSize={pixelSize}
                effectiveLineWidth={ditherLineWidth}
                modelSizeEstimate={modelSizeEstimate}
                smoothMeshingStrength={smoothMeshingStrength}
                onLayerHeightChange={setLayerHeight}
                onSlicerFirstLayerHeightChange={setSlicerFirstLayerHeight}
                onPixelSizeChange={setPixelSize}
                onEffectiveLineWidthChange={setDitherLineWidth}
                onSmoothMeshingStrengthChange={setSmoothMeshingStrength}
                onReset={handleResetPrintSettings}
                allDefault={
                    ditherLineWidth === DEFAULT_EFFECTIVE_LINE_WIDTH &&
                    arePrintSettingsDefault({
                        layerHeight,
                        slicerFirstLayerHeight,
                        pixelSize,
                        smoothMeshingStrength,
                    })
                }
            />

            {/* Paint Mode Tabs */}
            <Tabs
                value={paintMode}
                onValueChange={(v) => setPaintMode(v as 'manual' | 'autopaint')}
            >
                <TabsList className="w-full">
                    <TabsTrigger value="autopaint" className="flex-1">
                        {t('threeDControls.autoPaint')}
                    </TabsTrigger>
                    <TabsTrigger value="manual" className="flex-1">
                        {t('threeDControls.manual')}
                    </TabsTrigger>
                </TabsList>

                {/* Auto-paint Tab */}
                <AutoPaintTab
                    onFilamentEditingChange={handleFilamentEditingChange}
                    calibrationDialogOpen={calibrationDialogOpen}
                    calibrationInitialSurface={calibrationInitialSurface}
                    calibrationInitialFilamentId={calibrationInitialFilamentId}
                    onCalibrationDialogOpenChange={handleCalibrationDialogOpenChange}
                    onCalibrateFilament={openFilamentCalibration}
                    filaments={filaments}
                    addFilament={addFilament}
                    removeFilament={removeFilament}
                    updateFilament={updateFilament}
                    profileManager={profileManager}
                    autoPaintMaxHeight={autoPaintMaxHeight}
                    setAutoPaintMaxHeight={setAutoPaintMaxHeight}
                    autoPaintResult={autoPaintResult}
                    isComputing={isAutoPaintComputing}
                    progress={autoPaintProgress}
                    error={autoPaintError}
                    printableFeatureSimulation={printableFeatureSimulation}
                    printableFeatureIsComputing={isPrintableFeatureComputing}
                    printLayerHeight={layerHeight}
                    calibrationLayerHeight={calibrationLayerHeight}
                    firstLayerHeight={slicerFirstLayerHeight}
                    filteredCount={printableSwatches.length}
                    paletteProofImageCanvas={imageCanvas}
                    enhancedColorMatch={enhancedColorMatch}
                    setEnhancedColorMatch={handleEnhancedColorMatchChange}
                    preserveSeparation={preserveSeparation}
                    setPreserveSeparation={handlePreserveSeparationChange}
                    separationMaxDeltaE={separationMaxDeltaE}
                    setSeparationMaxDeltaE={setSeparationMaxDeltaE}
                    failOnSeparationError={failOnSeparationError}
                    setFailOnSeparationError={setFailOnSeparationError}
                    maxRepeatedSwaps={maxRepeatedSwaps}
                    setMaxRepeatedSwaps={setMaxRepeatedSwaps}
                    transitionOpacity={transitionOpacity}
                    setTransitionOpacity={setTransitionOpacity}
                    heightDithering={heightDithering}
                    setHeightDithering={handleHeightDitheringChange}
                    omitAtRiskPixels={omitAtRiskPixels}
                    setOmitAtRiskPixels={setOmitAtRiskPixels}
                    flatPaint={flatPaint}
                    setFlatPaint={handleFlatPaintChange}
                    flatPaintFaceUp={flatPaintFaceUp}
                    setFlatPaintFaceUp={setFlatPaintFaceUp}
                    regionStacks={regionStacks}
                    setRegionStacks={handleRegionStacksChange}
                    regionStacksMaxFilaments={regionStacksMaxFilaments}
                    setRegionStacksMaxFilaments={setRegionStacksMaxFilaments}
                    regionStacksNotice={
                        regionStacksNotice ? t('autoPaintTab.regionStacksFallback') : undefined
                    }
                    optimizerAlgorithm={optimizerAlgorithm}
                    setOptimizerAlgorithm={setOptimizerAlgorithm}
                    optimizerSeed={optimizerSeed}
                    setOptimizerSeed={setOptimizerSeed}
                    regionWeightingMode={regionWeightingMode}
                    setRegionWeightingMode={setRegionWeightingMode}
                    multiHeadMode={multiHeadMode}
                    setMultiHeadMode={handleMultiHeadModeChange}
                    multiHeadCount={multiHeadCount}
                    setMultiHeadCount={setMultiHeadCount}
                    multiHeadSearchDepth={multiHeadSearchDepth}
                    setMultiHeadSearchDepth={setMultiHeadSearchDepth}
                    multiHeadColorMode={multiHeadColorMode}
                    setMultiHeadColorMode={setMultiHeadColorMode}
                    fillerFilamentId={effectiveFillerId}
                    setFillerFilamentId={setFillerFilamentId}
                    baseFilamentId={effectiveBaseId}
                    setBaseFilamentId={setBaseFilamentId}
                    fillerResult={fillerResult}
                    onShowSeparationDetails={onShowResults ? showSeparationDetails : undefined}
                    multiHeadNotice={
                        multiHeadNotice
                            ? t(multiHeadNotice.key, { heads: multiHeadNotice.heads })
                            : undefined
                    }
                />

                {/* Manual Tab */}
                <TabsContent value="manual" forceMount className="data-[state=inactive]:hidden">
                    <CollapsibleCard
                        id="color-slice-heights"
                        title={t('threeDControls.colorSliceHeights')}
                        subtitle={t('threeDControls.dragToReorderAdjustSlidersToCustomize')}
                        headingLevel={4}
                        collapsedSummary={
                            !isResetState ? (
                                <DirtyDot title={t('threeDControls.colorHeightsOrOrderModified')} />
                            ) : undefined
                        }
                        actions={
                            <>
                                <ResetButton
                                    onClick={handleResetHeights}
                                    disabled={isResetState}
                                    title={t('threeDControls.resetAllHeightsAndSortByLuminance')}
                                    ariaLabel={t('threeDControls.resetAllHeightsAndSorting')}
                                />
                                <span className="px-2 py-1 rounded-full bg-primary/10 text-primary text-xs font-semibold">
                                    {t('threeDControls.colorCount', { count: filtered.length })}
                                </span>
                            </>
                        }
                    >
                        <Sortable
                            value={displayOrder.map(String)}
                            onValueChange={handleColorOrderChange}
                        >
                            <SortableContent asChild>
                                <div className="space-y-2">
                                    {displayOrder.length > 256 ? (
                                        <div className="p-4 bg-destructive/10 border border-destructive/20 rounded-md text-sm text-destructive-foreground">
                                            <p className="font-semibold mb-2">
                                                {t('threeDControls.tooManyColors', {
                                                    count: displayOrder.length,
                                                })}
                                            </p>
                                            <p>
                                                {t(
                                                    'threeDControls.theImageHasMoreThan64UniqueColorsPlease'
                                                )}
                                            </p>
                                        </div>
                                    ) : (
                                        displayOrder.map((fi, idx) => {
                                            const s = filtered[fi];
                                            const val = colorSliceHeights[fi] ?? layerHeight;
                                            const isFirst = idx === 0;
                                            const minForRow = isFirst
                                                ? Math.max(layerHeight, slicerFirstLayerHeight)
                                                : layerHeight;
                                            return (
                                                <ThreeDColorRow
                                                    key={`${s.hex}-${fi}`}
                                                    fi={fi}
                                                    hex={s.hex}
                                                    value={val}
                                                    layerHeight={layerHeight}
                                                    minHeight={minForRow}
                                                    onChange={onRowChange}
                                                />
                                            );
                                        })
                                    )}
                                </div>
                            </SortableContent>
                            <SortableOverlay>
                                <div className="rounded-lg bg-primary/10 h-11" />
                            </SortableOverlay>
                        </Sortable>
                    </CollapsibleCard>
                </TabsContent>
            </Tabs>

            {/* Print Instructions */}
            {instructionAvailable ? (
                <PrintInstructions
                    swapPlan={swapPlan}
                    multiHeadPlan={multiHeadPlan}
                    multiHeadMode={instructionMultiHeadMode}
                    layerHeight={instructionLayerHeight}
                    slicerFirstLayerHeight={instructionSlicerFirstLayerHeight}
                    copied={copied}
                    onCopy={copyToClipboard}
                    tooManyColors={isInstructionOverLimit}
                    colorCount={instructionColorCount}
                    flatPaint={instructionFlatPaint}
                    flatPaintFaceUp={instructionFlatPaintFaceUp}
                    regionStacks={instructionRegionStacks}
                    smoothMeshingStrength={
                        builtState?.smoothMeshingStrength ?? smoothMeshingStrength
                    }
                    filler={instructionFiller}
                    baseLayer={instructionBaseLayer}
                />
            ) : (
                <CollapsibleCard
                    id="print-instructions"
                    title={t('threeDControls.printInstructions')}
                    subtitle={
                        autoPaintInstructionsPending
                            ? t('threeDControls.noAutoPaintResultYet')
                            : t('threeDControls.noValidAutoPaintModel')
                    }
                    headingLevel={4}
                    className="mt-6"
                >
                    {autoPaintInstructionsPending ? (
                        <p
                            data-testid="print-instructions-pending"
                            className="rounded-lg border border-border bg-muted/30 p-3 text-xs text-muted-foreground"
                        >
                            {t('threeDControls.printInstructionsAppearOnceAutoPaintFindsAStack')}
                        </p>
                    ) : (
                        <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
                            {t('threeDControls.autoPaintDidNotProduceAValidStackResolve')}
                        </div>
                    )}
                </CollapsibleCard>
            )}
        </div>
    );
}
