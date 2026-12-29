import { useTranslation } from 'react-i18next';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CollapsibleCard, DirtyDot, ResetButton } from '@/components/CollapsibleCard';
import ThreeDColorRow from './ThreeDColorRow';
import { SliceSortMenu } from './SliceSortMenu';
import { AllColorLayers } from './AllColorLayers';
import { Sortable, SortableContent, SortableOverlay } from '@/components/ui/sortable';
import { Button } from '@/components/ui/button';
import { Check, ImagePlus, Download, Loader2, RotateCw } from 'lucide-react';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import {
    createMultiHeadAnalysisCache,
    multiHeadBuildSnapshot,
    singleHeadBuildSnapshot,
} from '../lib/multiHeadBuild';
import { importantAreaBuild } from '../lib/importantAreaBuild';
import { autoPaintResultMatchesSliceGrid, autoPaintToSliceHeights } from '../lib/autoPaint';
import type { AutoPaintPlanRun } from '../lib/autoPaintInputs';
import { fingerprintCompletedAppearanceEvidence } from '../lib/appearanceProfile';
import { DEFAULT_BUILD_SETTINGS } from '../lib/buildSettings';
import {
    buildChanges,
    sameBuildRequest,
    sameNumbers,
    samePlannedStacks,
    type BuildChange,
} from '../lib/buildFreshness';
import { useBuildSettings } from '../hooks/useBuildSettings';
import { findLibraryFilament } from '../lib/filamentLibrary';
import { replacementOptions, type ReplacedFilaments } from '../lib/filamentReplacement';
import { ReplaceFilamentDialog, type AcceptedReplacement } from './ReplaceFilamentDialog';
import { useProfileManager } from '../hooks/useProfileManager';
import { useColorSlicing } from '../hooks/useColorSlicing';
import { useSwapPlan } from '../hooks/useSwapPlan';
import { useAutoPaintWorker } from '../hooks/useAutoPaintWorker';
import { usePrintableFeatureSimulation } from '../hooks/usePrintableFeatureSimulation';
import { useMultiHeadWorker } from '../hooks/useMultiHeadWorker';
import { useRegionStacksWorker } from '../hooks/useRegionStacksWorker';
import {
    applyFillerToBuild,
    effectiveFillerFilamentId,
    resolveFillerChoice,
} from '../lib/fillerFilament';
import type { ColorFirstResult } from '../lib/multiHeadAnalysisColorFirst';
import { baseLayerCount, effectiveBaseFilamentId } from '../lib/baseLayer';
import { modelDepth } from '../lib/modelDepth';
import { printableFirstLayerHeight } from '../lib/colorSliceHeight';
import type {
    Filament,
    FillerResult,
    FillerSummary,
    RegionStackPlan,
    Swatch,
    ThreeDControlsStateShape,
} from '../types';
import PrintSettingsCard from './PrintSettingsCard';
import PrintInstructions from './PrintInstructions';
import { FilamentUseBox } from './FilamentUseBox';
import type { FilamentVolume } from '../lib/filamentUse';
import AutoPaintTab from './AutoPaintTab';
import AutoPaintResults, { type ResultOpenSections } from './AutoPaintResults';
import { RESULTS_SEPARATION_ID } from '../lib/previewPane';
import { scrollToTopWithin } from '../lib/scrollWithin';
import { resultPredictionBasis } from '../lib/autoPaintResultSummary';
import type { CalibrationSurface } from './FilamentCalibrationDialog';
import type { ImageDimensions } from '../types/workspace';
import type { ImportantArea } from '../lib/importantArea';
import { concealPrintableFeatureBuffers } from '../lib/printableFeatures.ts';
import {
    createBuildRevision,
    shouldApplyInitialProfileFilaments,
} from '../lib/threeDWorkLifecycle';
import type { DesktopFileRequest } from '../lib/desktopFileInbox';
import { needsRebuild, type RestorePoint, type RestoreRequest } from '../lib/keptResults';
import { lastFilamentLibrary } from '../lib/profileManager';
import { printedTopHeight, printInstructionSettings } from '../lib/printInstructionSettings';
import { effectiveFilamentSwaps } from '../lib/swapPauses';
import { recommendedStrength } from '../lib/printProfile';
import { DesktopProfileImport } from './DesktopProfileImport';

// Re-export types for backward compatibility
export type { Filament, ThreeDControlsStateShape } from '../types';

interface ThreeDControlsProps {
    /** Whether the 3D workspace is visible and may run expensive background work. */
    active?: boolean;
    swatches: Swatch[] | null;
    /** The image is being scanned, and `swatches` is empty until then. */
    swatchesLoading: boolean;
    imageSrc: string | null;
    imageCanvas: HTMLCanvasElement | null;
    imageDimensions: ImageDimensions | null;
    /** The part of the image marked as important. */
    importantArea?: ImportantArea | null;
    /** Opens the 2D tool that marks the important area. */
    onMarkImportantArea?: () => void;
    /** Snapshot of the settings used for the model currently built in the preview/export pane. */
    builtState?: ThreeDControlsStateShape | null;
    /** What the built model's filler does, as the preview reported it. */
    builtFillerSummary?: FillerSummary | null;
    /** How much of each filament the built model takes, as the preview reported it. */
    builtFilamentVolumes?: FilamentVolume[] | null;
    onChange?: (state: ThreeDControlsStateShape) => void;
    /**
     * The last build request over the current settings. Its manual color heights and order
     * restore the Manual tab when the controls remount; the settings come from the store.
     */
    persisted?: ThreeDControlsStateShape | null;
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
    /** Settings to put back and build, from a kept result or its Undo. */
    restoreRequest?: RestoreRequest | null;
    /** Reports the settings a restore request is about to replace. */
    onRestoreStart?: (before: RestorePoint) => void;
    /** Switches the right pane to the Auto-paint Results report. */
    onShowResults?: () => void;
    /** Opens the image file picker. Without an image, the build button does this instead. */
    onChooseImage?: () => void;
    /** A finished model is on screen. */
    modelReady?: boolean;
    /** The model of `builtState` is finished, and not still building. */
    builtModelShown?: boolean;
    /** Downloads the built model as 3MF. */
    onDownload3mf?: () => void;
    /** An export is already running. */
    exporting?: boolean;
    /** Changes when Print Instructions should open and scroll into view. */
    instructionsRequest?: number;
    /** Shows the print up to a layer in the 3D view. */
    onShowLayer?: (layer: number) => void;
    /** Whether a requested build is still being analyzed, before the model builds. */
    onAnalyzingChange?: (analyzing: boolean) => void;
    /** Each new value makes the next image start with default color heights and order. */
    forgetColorHeights?: number;
}

const NO_CHANGES: readonly BuildChange[] = [];

/** Auto-paint state the right pane needs for its 3D model / Results switch. */
export interface AutoPaintPaneStatus {
    /** Auto-paint is the selected paint mode. */
    autoPaintActive: boolean;
    /** Auto-paint is active and has a result, or is computing one. */
    available: boolean;
    /** Auto-paint has a result. */
    hasResult: boolean;
    /** The built model predates the current Auto-paint result. */
    modelOutdated: boolean;
    /** What changed since that model was built, when the settings can tell. */
    outdatedBy: readonly BuildChange[];
    /** Rebuild can start now. */
    canRebuild: boolean;
}

export default function ThreeDControls({
    active = true,
    swatches,
    swatchesLoading,
    imageSrc,
    imageCanvas,
    imageDimensions,
    importantArea = null,
    onMarkImportantArea,
    builtState = null,
    builtFillerSummary = null,
    builtFilamentVolumes = null,
    onChange,
    persisted,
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
    restoreRequest = null,
    onRestoreStart,
    onShowResults,
    onChooseImage,
    modelReady = false,
    builtModelShown = false,
    onDownload3mf,
    exporting = false,
    instructionsRequest = 0,
    onShowLayer,
    onAnalyzingChange,
    forgetColorHeights = 0,
}: ThreeDControlsProps) {
    const { t } = useTranslation('printing');
    // --- Build settings, owned by the store App provides ---
    const { settings, actions, hasWorkingStateRef } = useBuildSettings();
    const {
        filaments,
        fillerFilamentId,
        baseFilamentId,
        layerHeight,
        slicerFirstLayerHeight,
        pixelSize,
        smoothMeshingStrength,
        printProfile,
        paintMode,
        autoPaintMaxHeight,
        enhancedColorMatch,
        keepShading,
        preserveSeparation,
        separationMaxDeltaE,
        failOnSeparationError,
        maxRepeatedSwaps,
        transitionOpacity,
        ditherLineWidth,
        omitAtRiskPixels,
        flatPaint,
        flatPaintFaceUp,
        regionStacks,
        optimizerAlgorithm,
        optimizerSeed,
        regionWeightingMode,
        importantAreaStrength,
        multiHeadMode,
    } = settings;
    const { setFilaments, followLibrary, addFilamentWithProps } = actions;
    const effectiveFillerId = effectiveFillerFilamentId(fillerFilamentId, filaments);
    const effectiveBaseId = effectiveBaseFilamentId(baseFilamentId, filaments);

    // --- Profiles ---
    const profileManager = useProfileManager({
        filaments,
        setFilaments,
        followLibrary,
        showSaveNewPopover: profileSaveNewOpen,
        setShowSaveNewPopover: onProfileSaveNewOpenChange,
        showRenamePopover: profileRenameOpen,
        setShowRenamePopover: onProfileRenameOpenChange,
    });
    const { activeProfileId, restoreActiveProfile } = profileManager;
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
                hasWorkingStateRef.current,
                profileManager.initialFilaments.length
            )
        ) {
            return profileManager.initialFilaments;
        }
        return null;
    });
    useEffect(() => {
        // From now on the working filaments are this session's, whatever a profile holds.
        hasWorkingStateRef.current = true;
        if (appliedProfileInit) {
            actions.loadStartupFilaments(appliedProfileInit);
        }
        setProfileReady(true);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const [regionStacksNotice, setRegionStacksNotice] = useState(false);
    // The result whose Per-region stacks plan failed, so a newer result is not assumed to fail too.
    const [regionStacksFallbackFor, setRegionStacksFallbackFor] = useState<string | undefined>();
    // Store translation keys so fallback notices follow the current UI language.
    const [multiHeadNotice, setMultiHeadNotice] = useState<{
        key: 'multiHead.noLayoutFallback' | 'multiHead.analysisFailedFallback';
        heads: number;
    }>();
    // A build's fallback notice describes the mode it ran in: switching Multi-head or Per-region
    // stacks clears it, and turning Per-region stacks on clears the Multi-head notice.
    const [noticeModes, setNoticeModes] = useState({ multiHeadMode, regionStacks });
    if (noticeModes.multiHeadMode !== multiHeadMode || noticeModes.regionStacks !== regionStacks) {
        if (noticeModes.multiHeadMode !== multiHeadMode) setMultiHeadNotice(undefined);
        if (noticeModes.regionStacks !== regionStacks) {
            setRegionStacksNotice(false);
            if (regionStacks) setMultiHeadNotice(undefined);
        }
        setNoticeModes({ multiHeadMode, regionStacks });
    }

    const flatPaintActive = paintMode === 'autopaint' && flatPaint;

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
        sortColors,
        setAllLayers,
        isResetState,
    } = useColorSlicing({
        swatches,
        layerHeight,
        slicerFirstLayerHeight,
        persisted,
        forget: forgetColorHeights,
    });

    const { resetPrintSettings } = actions;
    const handleResetPrintSettings = useCallback(() => {
        resetPrintSettings();
        resetHeightsToValues(
            DEFAULT_BUILD_SETTINGS.layerHeight,
            DEFAULT_BUILD_SETTINGS.slicerFirstLayerHeight
        );
    }, [resetPrintSettings, resetHeightsToValues]);

    // --- Printable-feature simulation (shared by scoring, preview, and geometry) ---
    const {
        simulation: printableFeatureSimulation,
        warnings: printableWarnings,
        printableSwatches,
        isComputing: isPrintableFeatureComputing,
        isSettled: isPrintableFeatureSettled,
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
        importantArea,
        measureShading: keepShading,
    });
    const shadingBorders = keepShading ? printableFeatureSimulation?.shadingBorders : undefined;

    // --- Auto-paint (runs in Web Worker to avoid blocking the UI) ---
    const {
        autoPaintResult,
        plainResult: plainAutoPaintResult,
        imageSwatches: autoPaintImageSwatches,
        importantAreaTargets,
        isComputing: isOptimizerComputing,
        isSettled: isAutoPaintSettled,
        progress: optimizerProgress,
        error: optimizerError,
        needsSearchGuidance,
        targetColorCount,
        isAwaitingStart,
        isCancelled: isAutoPaintCancelled,
        start: startAutoPaint,
        cancel: cancelAutoPaint,
        keyFor: autoPaintKeyFor,
        adopt: adoptAutoPaintResult,
    } = useAutoPaintWorker({
        active,
        paintMode,
        filaments,
        // Turning on Keep shading measures the image again first.
        filtered:
            printableFeatureSimulation && (!keepShading || shadingBorders) ? printableSwatches : [],
        layerHeight,
        slicerFirstLayerHeight,
        autoPaintMaxHeight,
        enhancedColorMatch,
        shadingBorders,
        preserveSeparation,
        separationMaxDeltaE,
        failOnSeparationError,
        maxRepeatedSwaps,
        transitionOpacity,
        optimizerAlgorithm,
        optimizerSeed,
        regionWeightingMode,
        importantAreaStrength,
        baseFilamentId: effectiveBaseId,
        appearance: profileManager.appearance,
    });
    const isAutoPaintComputing = isPrintableFeatureComputing || isOptimizerComputing;
    // The analysis starts one render after the image scan ends.
    const isImageAnalyzing =
        swatchesLoading ||
        isPrintableFeatureComputing ||
        (!!imageCanvas &&
            filtered.length > 0 &&
            !printableFeatureSimulation &&
            !printableFeatureError);
    const autoPaintProgress = isPrintableFeatureComputing ? 0 : optimizerProgress;
    const autoPaintError = printableFeatureError ?? optimizerError;
    const autoPaintProgressPercent = Math.round(Math.max(0, Math.min(1, autoPaintProgress)) * 100);

    // --- Replacing a filament with one the user owns (#452) ---
    const [replacingId, setReplacingId] = useState<string | null>(null);
    // The filament as it is now: another tab can rename or remove it while the dialog is open.
    const replacing = filaments.find(({ id }) => id === replacingId) ?? null;
    if (replacingId !== null && !replacing) setReplacingId(null);
    const openReplacement = useCallback((filament: Filament) => setReplacingId(filament.id), []);
    useEffect(
        () => handleFilamentEditingChange('replace', replacing !== null),
        [handleFilamentEditingChange, replacing]
    );
    const {
        profiles,
        library: { library },
    } = profileManager;
    const replacementChoices = useMemo(
        () =>
            replacing
                ? replacementOptions(
                      replacing,
                      library,
                      filaments,
                      profiles.find(({ id }) => id === activeProfileId)?.filaments ?? [],
                      profiles.map((profile) => profile.filaments)
                  )
                : [],
        [replacing, library, filaments, profiles, activeProfileId]
    );
    const autoPaintSearch = autoPaintResult && {
        result: autoPaintResult,
        plainResult: plainAutoPaintResult,
    };
    // Kept while the filaments are the ones the replacement left, so Undo never drops a later edit.
    const [replacement, setReplacement] = useState<{
        from: Filament;
        to: Filament;
        after: ReplacedFilaments;
        before: ReplacedFilaments;
        beforePlan?: { search: AutoPaintPlanRun; key: string };
        /** The replaced filament had a library entry. */
        owned: boolean;
    } | null>(null);
    const canUndoReplacement =
        !!replacement &&
        // Renamed or deleted in the library since, it would come back as an entry of its own.
        (!replacement.owned || !!findLibraryFilament(library, replacement.from)) &&
        replacement.after.filaments === filaments &&
        replacement.after.baseFilamentId === baseFilamentId &&
        replacement.after.fillerFilamentId === fillerFilamentId;
    const acceptReplacement = ({ settings: after, replacement: to, plan }: AcceptedReplacement) => {
        if (!replacing) return;
        setReplacement({
            from: replacing,
            to,
            after,
            before: { filaments, baseFilamentId, fillerFilamentId },
            owned: !!findLibraryFilament(library, replacing),
            beforePlan: autoPaintSearch && { search: autoPaintSearch, key: autoPaintKeyFor() },
        });
        // The plan the user saw becomes the plan in place; a new search could find another one.
        if (plan) adoptAutoPaintResult(plan.search, plan.key);
        actions.change(after);
        setReplacingId(null);
    };
    const undoReplacement = () => {
        if (!replacement) return;
        const { before, beforePlan } = replacement;
        // Other settings can have changed since, and then the old plan no longer fits them.
        const appearance = profileManager.appearanceFor(before.filaments);
        if (beforePlan && beforePlan.key === autoPaintKeyFor({ ...before, appearance })) {
            adoptAutoPaintResult(beforePlan.search, beforePlan.key);
        }
        actions.change(before);
        setReplacement(null);
    };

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
    const isBuildAnalyzing = isMultiHeadComputing || isRegionStacksComputing;
    useEffect(() => {
        onAnalyzingChange?.(isBuildAnalyzing);
        return () => onAnalyzingChange?.(false);
    }, [isBuildAnalyzing, onAnalyzingChange]);
    const [buildRevision] = useState(createBuildRevision);
    const [multiHeadAnalysisCache] = useState(() =>
        createMultiHeadAnalysisCache<Array<ColorFirstResult | null>>()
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
        const depth = modelDepth({
            colorOrder: estimateOrder,
            colorSliceHeights: estimateHeights,
            layerHeight,
            slicerFirstLayerHeight,
            flatPaint: flatPaintActive,
            flatPaintFaceUp,
            hasBaseLayer: baseLayerCount(autoPaintResult?.finalStack) > 0,
        });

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

    // What Print Instructions describe: the built model, or the working settings before a
    // build. The command line derives them with the same helper.
    const filamentSwaps = effectiveFilamentSwaps(settings);
    const instructionSettings = useMemo(
        () =>
            printInstructionSettings(
                builtState,
                {
                    paintMode,
                    autoPaintResult,
                    colorOrder,
                    colorSliceHeights,
                    filtered,
                    filaments,
                    layerHeight,
                    slicerFirstLayerHeight,
                    flatPaint: flatPaintActive,
                    flatPaintFaceUp,
                    regionStacks,
                    multiHeadMode,
                    smoothMeshingStrength,
                    filamentSwaps,
                    printProfile,
                },
                builtFillerSummary
            ),
        [
            builtState,
            builtFillerSummary,
            printProfile,
            paintMode,
            autoPaintResult,
            colorOrder,
            colorSliceHeights,
            filtered,
            filaments,
            layerHeight,
            slicerFirstLayerHeight,
            flatPaintActive,
            flatPaintFaceUp,
            regionStacks,
            multiHeadMode,
            smoothMeshingStrength,
            filamentSwaps,
        ]
    );
    const instructionPaintMode = instructionSettings.paintMode;
    const instructionAutoPaintResult = instructionSettings.autoPaintResult;
    const instructionColorOrder = instructionSettings.colorOrder;
    const instructionLayerHeight = instructionSettings.layerHeight;
    const instructionSlicerFirstLayerHeight = instructionSettings.slicerFirstLayerHeight;
    const instructionFlatPaint = !!instructionSettings.flatPaint;
    const instructionMultiHeadMode = !!instructionSettings.multiHeadMode;
    const instructionRegionStacks = !!instructionSettings.regionStacks;
    const instructionFlatPaintFaceUp = !!instructionSettings.flatPaintFaceUp;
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

    const instructionBaseLayer = instructionSettings.baseLayer;
    const instructionFiller = instructionSettings.filler;
    // The filler a build would apply: null for Auto, and for the stack's own
    // foundation filament, which prints the same model as Auto.
    const resolvedFillerId =
        resolveFillerChoice(
            effectiveFillerId,
            filaments,
            builtState?.requestedStackFingerprint !== undefined &&
                builtState.requestedStackFingerprint === autoPaintResult?.finalStack?.fingerprint
                ? builtState.autoPaintResult?.finalStack
                : autoPaintResult?.finalStack
        )?.filamentId ?? null;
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
    const { swapPlan, multiHeadPlan, copied, copyToClipboard } = useSwapPlan(instructionSettings);

    // The built plan and the model it prints. Rebuilding the same model keeps the ticks.
    const builtPlanKey = useMemo(
        () =>
            builtState
                ? JSON.stringify([
                      swapPlan,
                      {
                          ...builtState.requestedSettings,
                          filaments: undefined,
                          // These only change the downloaded file.
                          printProfile: undefined,
                          filamentSwaps: undefined,
                      },
                      builtState.layerHeight,
                      builtState.pixelSize,
                      builtState.colorOrder,
                      builtState.colorSliceHeights,
                      builtState.filteredSwatches.map(({ hex, count }) => [hex, count]),
                      builtState.printableFeaturePixels?.fingerprint,
                      builtState.autoPaintResult?.finalStack?.fingerprint,
                  ])
                : undefined,
        [builtState, swapPlan]
    );

    const calibration = fingerprintCompletedAppearanceEvidence(profileManager.appearance);
    // --- Apply handler ---
    const handleApply = useCallback(async () => {
        if (!onChange || !imageCanvas) return;
        const isCurrentBuild = buildRevision.begin();
        const requestedLibrary = lastFilamentLibrary();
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
        } = settings;

        setMultiHeadNotice(undefined);
        setRegionStacksNotice(false);

        // Multi-head runs only when its mode is on, Flat Paint is off (the two
        // are mutually exclusive), and there is an auto-paint result to reorder.
        const multiHeadRequested =
            multiHeadMode && !flatPaint && paintMode === 'autopaint' && !!autoPaintResult;

        const regionStacksRequested =
            regionStacks && !multiHeadRequested && paintMode === 'autopaint' && !!autoPaintResult;
        // Per-region stacks and Multi-head print other colors than the shared stack predicts, so
        // with an important area they are planned without the marks too, to keep the better build.
        const candidates = autoPaintResult
            ? [{ stack: autoPaintResult, swatches: autoPaintImageSwatches }]
            : [];
        if (
            importantAreaTargets &&
            plainAutoPaintResult &&
            (multiHeadRequested || regionStacksRequested)
        ) {
            candidates.push({
                stack: plainAutoPaintResult,
                swatches: importantAreaTargets.plainSwatches,
            });
        }

        let analyses: Array<ColorFirstResult | null> = [];
        if (multiHeadRequested) {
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
                dithered ? importantArea : undefined,
            ];
            const cached = multiHeadAnalysisCache.take(analysisKey, resolvedFillerId);
            if (cached) {
                analyses = cached;
            } else {
                for (const { stack, swatches } of candidates) {
                    // Retain Auto-paint's regional priorities, including zero-weight
                    // colors whose physical regions still need filament assignments.
                    const analysis = await runMultiHead({
                        filaments,
                        autoPaintResult: stack,
                        imageSwatches: swatches,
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
                                      importantArea,
                                  }
                                : undefined,
                    });
                    if (!isCurrentBuild()) return;
                    analyses.push(analysis);
                }
                multiHeadAnalysisCache.store(
                    analysisKey,
                    resolvedFillerId,
                    analyses.every(Boolean) ? analyses : null
                );
            }
        }

        const regionStackPlans: Array<RegionStackPlan | null> = [];
        if (regionStacksRequested) {
            for (const [index, { stack, swatches }] of candidates.entries()) {
                const plan = await runRegionStacks({
                    result: { finalStack: stack.finalStack },
                    filaments,
                    alignment: flatPaint ? 'top' : 'bottom',
                    maxFilamentsPerLayer: regionStacksMaxFilaments,
                    imageSwatches: swatches,
                    ...(importantAreaTargets && index === 0 && { weighBySwatches: true }),
                    pixelCount: printableFeatureSimulation
                        ? printableFeatureSimulation.width * printableFeatureSimulation.height
                        : undefined,
                });
                if (!isCurrentBuild()) return;
                regionStackPlans.push(plan);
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
            const builds: ThreeDControlsStateShape[] = [];
            for (const [index, { stack, swatches }] of candidates.entries()) {
                const sliceData =
                    stack === autoPaintResult
                        ? autoPaintSliceData
                        : autoPaintToSliceHeights(stack, layerHeight, slicerFirstLayerHeight);
                builds.push(
                    multiHeadBuildSnapshot(
                        {
                            ...settings,
                            colorSliceHeights: sliceData.colorSliceHeights,
                            colorOrder: sliceData.colorOrder,
                            filteredSwatches: sliceData.virtualSwatches,
                            regionStackPlan: regionStackPlans[index] ?? undefined,
                            autoPaintResult: stack,
                            autoPaintSwatches: sliceData.virtualSwatches,
                            autoPaintFilamentSwatches: sliceData.filamentSwatches,
                            printableFeaturePixels: concealPrintableFeatureBuffers({
                                width: printableFeatureSimulation.width,
                                height: printableFeatureSimulation.height,
                                data: printableFeatureSimulation.data,
                                fingerprint: printableFeatureSimulation.fingerprint,
                            }),
                        },
                        analyses[index] ?? null,
                        importantAreaTargets && index === 0 ? swatches : undefined
                    )
                );
            }
            const routed =
                importantAreaTargets && (multiHeadRequested || regionStacksRequested)
                    ? importantAreaBuild(builds[0], builds[1], importantAreaTargets.colors)
                    : builds[0];
            if (regionStacksRequested && !routed.regionStackPlan) {
                setRegionStacksNotice(true);
                setRegionStacksFallbackFor(autoPaintResult.finalStack?.fingerprint);
            }
            // The filler relabels hidden material; it never changes the stack.
            const snapshot = applyFillerToBuild(routed);
            if (multiHeadRequested && !snapshot.multiHeadMode) {
                setMultiHeadNotice({
                    key: analyses.some(Boolean)
                        ? 'multiHead.noLayoutFallback'
                        : 'multiHead.analysisFailedFallback',
                    heads: multiHeadCount,
                });
            }
            onChange({
                ...snapshot,
                printedTop: printedTopHeight(snapshot, autoPaintImageSwatches),
                requestedSettings: settings,
                requestedStackFingerprint: autoPaintResult.finalStack?.fingerprint,
                requestedPlainFingerprint: candidates[1]?.stack.finalStack?.fingerprint,
                requestedCalibration: calibration,
                requestedProfileId: activeProfileId,
                requestedLibrary,
            });
            return;
        }

        onChange({
            ...applyFillerToBuild(
                singleHeadBuildSnapshot({
                    ...settings,
                    colorSliceHeights,
                    colorOrder,
                    filteredSwatches: filtered,
                })
            ),
            requestedSettings: settings,
        });
    }, [
        onChange,
        imageCanvas,
        buildRevision,
        settings,
        activeProfileId,
        multiHeadAnalysisCache,
        resolvedFillerId,
        colorSliceHeights,
        colorOrder,
        filtered,
        autoPaintImageSwatches,
        calibration,
        importantArea,
        importantAreaTargets,
        autoPaintResult,
        plainAutoPaintResult,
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
    // Until there are filaments, the build button adds them: it opens Community profiles.
    const [communityOpen, setCommunityOpen] = useState(false);
    const addsFilaments = autoPaintNeedsFilaments && !!imageCanvas && !autoPaintError;
    // With no image there is nothing to build, so the button opens the image picker.
    const choosesImage = !imageSrc && !!onChooseImage;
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
            ? (builtState.requestedStackFingerprint ??
              builtState.autoPaintResult?.finalStack?.fingerprint)
            : undefined;
    const currentResultFingerprint = autoPaintResult?.finalStack?.fingerprint;
    const builtRequest = builtState?.requestedSettings;
    const ownStacks = !!builtState?.regionStackPlan;
    const sameRequest = !!builtRequest && sameBuildRequest(builtRequest, settings, ownStacks);
    // Picking the foundation filament as the filler prints the same model as Auto.
    const builtFromCurrentPlan =
        samePlannedStacks(
            { stack: builtResultFingerprint, plain: builtState?.requestedPlainFingerprint },
            {
                stack: currentResultFingerprint,
                plain: plainAutoPaintResult?.finalStack?.fingerprint,
            },
            settings
        ) && builtFillerId === resolvedFillerId;
    // Nothing changed since the build, so downloading it is the next step instead of building.
    const buildIsCurrent =
        !!builtState &&
        sameRequest &&
        (paintMode === 'autopaint'
            ? !isAwaitingStart && builtFromCurrentPlan
            : sameNumbers(builtState.colorSliceHeights, colorSliceHeights) &&
              sameNumbers(builtState.colorOrder, colorOrder));
    const downloadsModel = !!onDownload3mf && modelReady && !buildDisabled && buildIsCurrent;
    // Without a plan, the filler is the one the built plan would get.
    const nextFillerId = autoPaintResult
        ? resolvedFillerId
        : (resolveFillerChoice(
              effectiveFillerId,
              filaments,
              builtState?.autoPaintResult?.finalStack
          )?.filamentId ?? null);
    const changedSinceBuild = useMemo(
        () =>
            builtRequest
                ? buildChanges(
                      {
                          settings: builtRequest,
                          calibration: builtState?.requestedCalibration,
                          fillerId: builtFillerId,
                      },
                      { settings, calibration, fillerId: nextFillerId },
                      { marked: !!importantArea, ownStacks }
                  )
                : NO_CHANGES,
        [
            builtRequest,
            builtState?.requestedCalibration,
            builtFillerId,
            nextFillerId,
            settings,
            calibration,
            importantArea,
            ownStacks,
        ]
    );
    const modelOutdated =
        paintMode === 'autopaint' &&
        !!builtState &&
        // Without a plan, as while one is made or after it was canceled, the settings tell.
        (autoPaintResult
            ? !builtFromCurrentPlan || (!!builtRequest && !sameRequest)
            : builtState.paintMode !== 'autopaint' || changedSinceBuild.length > 0);
    const outdatedBy = modelOutdated ? changedSinceBuild : NO_CHANGES;
    const paneStatus: Omit<AutoPaintPaneStatus, 'outdatedBy'> = {
        autoPaintActive: paintMode === 'autopaint',
        available: paintMode === 'autopaint' && (!!autoPaintResult || isAutoPaintComputing),
        hasResult: !!autoPaintResult,
        modelOutdated,
        canRebuild: !buildDisabled && !(paintMode === 'autopaint' && isAwaitingStart),
    };
    useEffect(() => {
        onAutoPaintStatusChange?.({
            autoPaintActive: paneStatus.autoPaintActive,
            available: paneStatus.available,
            hasResult: paneStatus.hasResult,
            modelOutdated: paneStatus.modelOutdated,
            outdatedBy,
            canRebuild: paneStatus.canRebuild,
        });
    }, [
        onAutoPaintStatusChange,
        paneStatus.autoPaintActive,
        paneStatus.available,
        paneStatus.hasResult,
        paneStatus.modelOutdated,
        outdatedBy,
        paneStatus.canRebuild,
    ]);

    const handledRebuildRequestRef = useRef(rebuildRequest);
    useEffect(() => {
        if (rebuildRequest === handledRebuildRequestRef.current) return;
        handledRebuildRequestRef.current = rebuildRequest;
        if (paneStatus.canRebuild) void handleApply();
    }, [rebuildRequest, paneStatus.canRebuild, handleApply]);

    // A restore puts the settings and the profile back in one step, then builds once Auto-paint
    // has the plan for them. Another change to what is built, or cancelling Auto-paint, stops it.
    const [restoring, setRestoring] = useState<
        (RestoreRequest & { imageSrc: string | null }) | null
    >(null);
    const handledRestoreRef = useRef(restoreRequest?.id);
    const restoreStartedAutoPaintRef = useRef(false);
    useEffect(() => {
        if (!restoreRequest || restoreRequest.id === handledRestoreRef.current) return;
        handledRestoreRef.current = restoreRequest.id;
        restoreStartedAutoPaintRef.current = false;
        // A build still being analyzed is of the settings this replaces.
        buildRevision.invalidate();
        cancelMultiHead();
        cancelRegionStacks();
        onRestoreStart?.({ settings, profileId: activeProfileId });
        actions.replace(restoreRequest.settings);
        restoreActiveProfile(restoreRequest.profileId);
        setRestoring({ ...restoreRequest, imageSrc });
    }, [
        restoreRequest,
        imageSrc,
        onRestoreStart,
        settings,
        activeProfileId,
        actions,
        restoreActiveProfile,
        buildRevision,
        cancelMultiHead,
        cancelRegionStacks,
    ]);
    useEffect(() => {
        if (!restoring) return;
        // Another project or image withdraws the request.
        if (
            !restoreRequest ||
            needsRebuild(restoring.settings, settings) ||
            imageSrc !== restoring.imageSrc ||
            !imageCanvas
        ) {
            setRestoring(null);
            return;
        }
        if (!isPrintableFeatureSettled) return;
        if (isAwaitingStart) {
            if (restoreStartedAutoPaintRef.current && isAutoPaintCancelled) setRestoring(null);
            else if (printableFeatureSimulation) {
                restoreStartedAutoPaintRef.current = true;
                startAutoPaint();
            }
            return;
        }
        // It can also start on its own.
        if (isAutoPaintComputing) restoreStartedAutoPaintRef.current = true;
        if (autoPaintError && (printableFeatureError || isAutoPaintSettled)) {
            setRestoring(null);
            return;
        }
        if (!isAutoPaintSettled || !paneStatus.canRebuild) return;
        setRestoring(null);
        void handleApply();
    }, [
        restoring,
        restoreRequest,
        settings,
        imageSrc,
        imageCanvas,
        isPrintableFeatureSettled,
        isAwaitingStart,
        isAutoPaintCancelled,
        printableFeatureSimulation,
        printableFeatureError,
        startAutoPaint,
        isAutoPaintComputing,
        autoPaintError,
        isAutoPaintSettled,
        paneStatus.canRebuild,
        handleApply,
    ]);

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
        allColors: false,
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

    // Without Enhanced color matching the shared stack goes by brightness, so marks change nothing
    // there. A Multi-head build that found no layout prints that stack too, and has no match.
    const importantAreaIgnored = predictionBasis === 'brightness';
    const importantAreaMatch =
        predictionBasis === 'routed'
            ? buildIsCurrent
                ? builtState?.autoPaintResult?.importantArea
                : undefined
            : autoPaintResult?.importantArea;
    // The build may have kept the plan made without the marks; Results then describes that one.
    const keptBuild =
        importantAreaTargets && predictionBasis === 'routed' && buildIsCurrent ? builtState : null;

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
                          result={keptBuild?.autoPaintResult ?? autoPaintResult}
                          imageCanvas={imageCanvas}
                          printableImage={printableFeatureSimulation}
                          physicalLayerCount={
                              (keptBuild?.autoPaintSwatches ?? autoPaintSliceData?.virtualSwatches)
                                  ?.length
                          }
                          autoPaintMaxHeight={autoPaintMaxHeight}
                          filaments={filaments}
                          imageSwatches={printableSwatches}
                          addFilamentWithProps={addFilamentWithProps}
                          onOpenPaletteProof={openPaletteProof}
                          predictionBasis={predictionBasis}
                          importantArea={importantAreaMatch}
                          hasImportantArea={
                              !!importantAreaTargets &&
                              !importantAreaIgnored &&
                              (!!importantAreaMatch || !buildIsCurrent)
                          }
                          onEnableEnhancedMatching={() => actions.setEnhancedColorMatch(true)}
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
            {replacing && (
                <ReplaceFilamentDialog
                    target={replacing}
                    options={replacementChoices}
                    settings={settings}
                    appearanceFor={profileManager.appearanceFor}
                    imageCanvas={imageCanvas}
                    filtered={filtered}
                    importantArea={importantArea}
                    currentSearch={autoPaintSearch}
                    currentPending={isAutoPaintComputing}
                    isAnalyzing={isImageAnalyzing}
                    keyFor={autoPaintKeyFor}
                    largeSearchColors={needsSearchGuidance ? targetColorCount : null}
                    onAccept={acceptReplacement}
                    onClose={() => setReplacingId(null)}
                />
            )}
            {profileReady && onDesktopFileFinished && (
                <DesktopProfileImport
                    file={desktopProfileFile}
                    hasUnsavedChanges={
                        profileManager.isDirty ||
                        (!profileManager.activeProfileId && filaments.length > 0)
                    }
                    importText={profileManager.importText}
                    onImported={() => actions.setPaintMode('autopaint')}
                    onFinished={onDesktopFileFinished}
                />
            )}
            {/* Apply button. It stays in view while the settings scroll, except on a short screen,
            where it would cover most of the room left for them. */}
            <div
                data-sidebar-bar
                className="sticky [@media(max-height:560px)]:static -top-4 z-20 -mx-4 -mt-4 px-4 pt-4 pb-2 bg-sidebar border-b border-border flex flex-col gap-2"
            >
                <div className="flex gap-2">
                    <Button
                        variant={downloadsModel ? 'outline' : 'default'}
                        onClick={
                            choosesImage
                                ? onChooseImage
                                : addsFilaments
                                  ? () => setCommunityOpen(true)
                                  : paintMode === 'autopaint' && isAwaitingStart
                                    ? startAutoPaint
                                    : handleApply
                        }
                        data-testid="build-3d-model"
                        disabled={buildDisabled && !addsFilaments && !choosesImage}
                        className={
                            downloadsModel
                                ? 'shrink-0 gap-1.5 font-semibold'
                                : 'w-full bg-primary hover:bg-primary/90 text-primary-foreground font-semibold transition-all duration-200 shadow-md hover:shadow-lg active:scale-95 gap-1.5 disabled:opacity-60'
                        }
                    >
                        {downloadsModel ? (
                            <>
                                <RotateCw className="w-4 h-4" aria-hidden />
                                <span>{t('autoPaintResults.rebuild')}</span>
                            </>
                        ) : choosesImage ? (
                            <>
                                <ImagePlus className="w-4 h-4" />
                                <span>{t('workspace:startScreen.chooseImage')}</span>
                            </>
                        ) : isAutoPaintComputing ||
                          isMultiHeadComputing ||
                          isRegionStacksComputing ? (
                            <>
                                <Loader2 className="w-4 h-4 animate-spin" />
                                <span>
                                    {t('threeDControls.computing', {
                                        percentage: autoPaintProgressPercent,
                                    })}
                                </span>
                            </>
                        ) : addsFilaments ? (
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
                    {downloadsModel && (
                        <Button
                            onClick={onDownload3mf}
                            disabled={exporting}
                            data-testid="download-built-model"
                            className="min-w-0 flex-1 gap-1.5 font-semibold shadow-md transition-all duration-200 hover:shadow-lg active:scale-95"
                        >
                            <Download className="w-4 h-4" aria-hidden />
                            <span className="truncate">
                                {t('workspace:previewActions.download3mf')}
                            </span>
                        </Button>
                    )}
                </div>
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
                        onClick={() =>
                            actions.change({
                                optimizerAlgorithm: 'fast',
                                transitionOpacity: 0.8,
                                maxRepeatedSwaps: 0,
                            })
                        }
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
                // The 3D view shows the size of a built model.
                modelSizeEstimate={builtState ? null : modelSizeEstimate}
                onReset={handleResetPrintSettings}
            />

            {/* Paint Mode Tabs */}
            <Tabs
                value={paintMode}
                onValueChange={(v) => actions.setPaintMode(v as 'manual' | 'autopaint')}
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
                    onReplaceFilament={openReplacement}
                    replaced={canUndoReplacement ? replacement : null}
                    onUndoReplace={undoReplacement}
                    onDismissReplaced={() => setReplacement(null)}
                    profileManager={profileManager}
                    autoPaintResult={autoPaintResult}
                    isComputing={isAutoPaintComputing}
                    progress={autoPaintProgress}
                    error={autoPaintError}
                    printableFeatureSimulation={printableFeatureSimulation}
                    printableWarnings={printableWarnings}
                    printableFeatureIsComputing={isPrintableFeatureComputing}
                    filteredCount={printableSwatches.length}
                    hasImportantArea={!!importantArea}
                    importantAreaIgnored={importantAreaIgnored}
                    importantAreaEmpty={
                        !!importantArea && !!printableFeatureSimulation && !importantAreaTargets
                    }
                    onMarkImportantArea={onMarkImportantArea}
                    paletteProofImageCanvas={imageCanvas}
                    regionStacksNotice={
                        regionStacksNotice ? t('autoPaintTab.regionStacksFallback') : undefined
                    }
                    fillerResult={fillerResult}
                    onShowSeparationDetails={onShowResults ? showSeparationDetails : undefined}
                    multiHeadNotice={
                        multiHeadNotice
                            ? t(multiHeadNotice.key, { heads: multiHeadNotice.heads })
                            : undefined
                    }
                    communityOpen={communityOpen}
                    onCommunityOpenChange={setCommunityOpen}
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
                        {displayOrder.length > 1 && displayOrder.length <= 256 && (
                            <AllColorLayers
                                heights={colorSliceHeights}
                                order={displayOrder}
                                layerHeight={layerHeight}
                                firstLayerHeight={slicerFirstLayerHeight}
                                onChange={setAllLayers}
                            >
                                <SliceSortMenu onSort={sortColors} disabled={filtered.length < 2} />
                            </AllColorLayers>
                        )}
                        <Sortable
                            value={displayOrder.map(String)}
                            onValueChange={handleColorOrderChange}
                        >
                            <SortableContent asChild>
                                <div className="@container">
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
                                                ? printableFirstLayerHeight(
                                                      layerHeight,
                                                      slicerFirstLayerHeight
                                                  )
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
                    filaments={
                        instructionPaintMode === 'autopaint'
                            ? instructionSettings.filaments
                            : undefined
                    }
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
                    filamentUse={
                        builtFilamentVolumes?.length && !isInstructionOverLimit ? (
                            <FilamentUseBox
                                volumes={builtFilamentVolumes}
                                filaments={
                                    instructionPaintMode === 'autopaint'
                                        ? instructionSettings.filaments
                                        : undefined
                                }
                            />
                        ) : null
                    }
                    pausesInFile={instructionSettings.filamentSwaps === 'by-hand'}
                    strength={recommendedStrength(printProfile?.settings)}
                    builtPlanKey={builtPlanKey}
                    builtModelShown={builtModelShown}
                    openRequest={instructionsRequest}
                    onShowLayer={modelReady ? onShowLayer : undefined}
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
