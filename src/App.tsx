import React, {
    lazy,
    Suspense,
    useCallback,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
    useTransition,
} from 'react';
import { useTranslation } from 'react-i18next';
import { referenceFilamentsFromPalettes } from './lib/filamentMatch';
import { translateMessage } from './lib/runtimeMessages';
import ThreeDControls, { type AutoPaintPaneStatus } from './components/ThreeDControls';
import ModelImageInset from './components/ModelImageInset';
import ModelOutdatedChip from './components/ModelOutdatedChip';
import CompareResults from './components/CompareResults';
import { KeepResultChip, RestoredResultChip } from './components/KeepResultChip';
import PreviewPaneSwitch from './components/PreviewPaneSwitch';
import { PREVIEW_PANE_IDS, PREVIEW_TAB_IDS, type PreviewPaneView } from './lib/previewPane';
import {
    type BuildSettings,
    type FillerSummary,
    type MessageCode,
    type PreviewColorMode,
    type PreviewRenderMode,
    type ProgressStep,
    type ReferenceFilament,
    type ShapeEdgeTool,
    type TouchUpTool,
} from './types';
import { messageCode, type MessageTranslator } from './lib/messageCode.ts';
import type { PictureOptions } from './lib/pictureOptions';
import { failureText } from './lib/failureMessage.ts';
import ThreeDView, { type ThreeDViewHandle } from './components/ThreeDView';
import ImageStartScreen from './components/ImageStartScreen';
// The Kromacut logo doubles as the start screen's sample image; sessions refer to it but never store its bytes.
import sampleImage from './assets/logo.png';
import CanvasPreview from './components/CanvasPreview';
import type { CanvasPreviewHandle } from './components/CanvasPreview';
import ThresholdPanel from './components/ThresholdPanel';
import { SwatchesPanel } from './components/SwatchesPanel';
import { ColorCleanupActions } from './components/ColorCleanupActions';
import { BorderToolOptions } from './components/BorderToolOptions';
import { RoundEdgesToolOptions } from './components/RoundEdgesToolOptions';
import { useColorCleanup } from './hooks/useColorCleanup';
import { useBorderTool } from './hooks/useBorderTool';
import { useRoundEdgesTool } from './hooks/useRoundEdgesTool';
import { sampleCanvasPixels, useEscapeKey } from './hooks/canvasTools';
import { autoLight } from './lib/autoLight';
import { AdjustmentsPanel } from './components/AdjustmentsPanel';
import { CanvasHistogram, type CanvasHistogramHandle } from './components/CanvasHistogram';
import { SidebarCardNav } from './components/SidebarCardNav';
import { DeditherPanel } from './components/DeditherPanel';
import { ToolsCard } from './components/ToolsCard';
import { NozzlePreviewPanel } from './components/NozzlePreviewPanel';
import { ImageResizePanel } from './components/ImageResizePanel';
import { ADJUSTMENT_DEFAULTS, isAllDefault } from './lib/applyAdjustments';
import { SLIDER_DEFS } from './lib/sliderDefs';
import ProjectMenu, { type ProjectMenuHandle } from './components/ProjectMenu';
import DropOverlay from './components/DropOverlay';
import { useMediaQuery } from './hooks/useMediaQuery';
import { noteProjectFilaments } from './lib/projectFilaments';
import { type ShelfSource, useProjectWorkspace } from './hooks/useProjectWorkspace';
import { useProjectHistory, type HistoryNotice } from './hooks/useProjectHistory';
import { useUnsavedProject } from './hooks/useUnsavedProject';
import { useKeptResults } from './hooks/useKeptResults';
import type { KeptResult } from './lib/keptResults';
import {
    grownCanvasFor,
    historyStepFor,
    importantAreaAt,
    isPendingStep,
    pendingStep,
    recordImportantArea,
    recordMarkStep,
} from './lib/historySteps';
import { createHistoryImageUrl, historyImageBlob } from './lib/historyImageBlobs';
import { areaForSize, type ImportantArea } from './lib/importantArea';
import {
    decodeProject,
    fitsProjectImage,
    readProjectState,
    type ProjectState,
} from './lib/projectFile';
import { UnsavedProjectDialog } from './components/UnsavedProjectDialog';
import { ChangedProjectDialog } from './components/ChangedProjectDialog';
import { useProjectFolder } from './hooks/useProjectFolder';
import { projectProblem, type ProjectProblem } from './lib/projectProblem';
import { ProjectsPage } from './components/ProjectsPage';
import { useHasProjects } from './hooks/useHasProjects';
import { savePrintSettingsToStorage, type PrintSettings } from './lib/printSettingsStorage';
import { useSwatches } from './hooks/useSwatches';
import { useSwatchInspector } from './hooks/useSwatchInspector';
import { useImageHistory } from './hooks/useImageHistory';
import {
    settleTouchUpsBeforeCapture,
    useImageEditingActions,
} from './hooks/useImageEditingActions';
import { useImageHistoryShortcuts } from './hooks/useImageHistoryShortcuts';
import { useCanvasShortcuts, ZOOM_STEP } from './hooks/useCanvasShortcuts';
import { historyStepName, historyTimeline, type HistoryStepName } from './lib/historyTimeline';
import {
    loadPhonePreviewHeight,
    phonePreviewCss,
    savePhonePreviewHeight,
} from './lib/phonePreviewHeight';
import { pixelGridPreference } from './lib/pixelGridPreference';
import {
    automaticBackground,
    loadCanvasBackground,
    saveCanvasBackground,
    type CanvasBackground,
} from './lib/canvasBackground';
import { histogramPreference } from './lib/histogramPreference';
import { BRUSH_SIZE, MARK_SIZE, TEXT_SIZE } from './lib/touchup';
import { DEFAULT_TEXT_STYLE } from './lib/textFonts';
import type { CropShape } from './lib/cropBox';
import type { ImageTurn } from './lib/turnImage';
import { useImageCanvas } from './hooks/useImageCanvas';
import { useImageSessionRecovery, type RecoverableProject } from './hooks/useImageSessionRecovery';
import { useImageImport, type ImageImportError } from './hooks/useImageImport';
import { useQuantize } from './hooks/useQuantize';
import { visiblePaletteGap, type AppliedPaletteGap } from './lib/paletteMapping';
import { selectedPaletteColors } from './lib/paletteSelection';
import { Header } from './components/Header';
import { ActionSearch } from './components/ActionSearch';
import { ModeTabs } from './components/ModeTabs';
import { PreviewActions } from './components/PreviewActions';
import { useImagePaste, usePreventFileNavigation, useWindowFileDrop } from './hooks/useDropzone';
import { kromacutDataFileKind } from './lib/imageFile';
import type { DesktopFileRequest } from './lib/desktopFileInbox';
import { exportBuiltModel3mf, exportBuiltModelStl } from './lib/modelExport';
import { followLibrary } from './lib/filamentLibrary';
import { export3mfOptionsFromState, modelBuildSettingsFromState } from './lib/headlessBuild';
import { effectiveFilamentSwaps } from './lib/swapPauses';
import { currentProfileSettings } from './lib/printProfile';
import {
    DEFAULT_EXPORT_STEP,
    useAppHandlers,
    type ExportProgressStep,
} from './hooks/useAppHandlers';
import { useProcessingState } from './hooks/useProcessingState';
import { createInitialThreeDState, useBuildWarning } from './hooks/useBuildWarning';
import { clampProgress } from './lib/progress';
import {
    scheduleAfterTwoAnimationFrames,
    type CancelDeferredWork,
} from './lib/threeDWorkLifecycle';
import PhonePreviewHandle from './components/PhonePreviewHandle';
import { SettingsNotSavedNote } from './components/SettingsNotSavedNote';
import { RemovedImageNote } from './components/RemovedImageNote';
import { ResizableSplitter } from './components/ResizableSplitter';
import { ControlsPanel } from './components/ControlsPanel';
import { usePaletteManager } from './hooks/usePaletteManager';
import { useFilamentMatch } from './hooks/useFilamentMatch';
import { useDesktopFileOpen } from './hooks/useDesktopFileOpen';
import { useSlicerChoice } from './hooks/useSlicerChoice';
import { useExportFocus } from './hooks/useExportFocus';
import { useTabTitle } from './hooks/useTabTitle';
import { DesktopFileDialog } from './components/DesktopFileDialog';
import { SlicerChooserDialog } from './components/SlicerChooserDialog';
import { UpdateChecker } from './components/UpdateChecker';
import { StarPrompt } from './components/StarPrompt';
import { AppNotificationCard } from './components/AppNotificationCard';
import { DownloadNote, type DownloadNoteContent } from './components/DownloadNote';
import { downloadSteps } from './lib/downloadSteps';
import type { FilamentVolume } from './lib/filamentUse';
import { cn } from './lib/utils';
import { useNotificationPreference } from './hooks/useAppNotifications';
import { claimStarPrompt } from './lib/starPrompt';
import ProgressOverlay from './components/ProgressOverlay';
import { defaultDocSlug } from './docs/defaultSlug';
import { loadCameraMode, saveCameraMode } from './lib/cameraPrefs';
import {
    loadPreviewColorMode,
    loadPreviewRenderMode,
    savePreviewColorMode,
    savePreviewRenderMode,
} from './lib/previewPrefs';
import type { ReliefScale } from './lib/reliefScale';
import { buildDocsPath, parseDocsLocation } from './lib/docs/navigation';
import { applyAppSeo } from './lib/seo';
import { takeHandedOverFile } from './lib/landingFile';
import { PROJECTS_HASH, appPath, isDocsRoute, markLaunched } from './lib/routes';
import { isTauri } from '@tauri-apps/api/core';
import { loadFilamentLibrary, prewarmAutoPaintProfiles } from './lib/profileManager';
import {
    AlertDialog,
    AlertDialogContent,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogAction,
    AlertDialogCancel,
} from './components/ui/alert-dialog';
import { Button } from './components/ui/button';
import { Loader, X } from 'lucide-react';
import { afterNextPaint, delay } from './lib/yield';
import { BuildSettingsContext, useBuildSettingsStore } from './hooks/useBuildSettings';
import { useLibraryEditsWithoutControls } from './hooks/useFilamentLibrary';
import { createBuildSettings } from './lib/buildSettings';
import { CornerClose } from './components/ui/corner-close';

// The guides, their diagrams and fonts load only when the docs open.
const DocsPage = lazy(() => import('./components/docs/DocsPage'));

/** The processing overlay's step; until a job reports one, the overlay shows the job itself. */
type ProcessingStepState = Omit<ProgressStep, 'label'> & { label?: MessageCode };
const PROCESSING_LABEL = messageCode('messages:progress.processing');
const WORKSPACE_PROGRESS = {
    title: messageCode('messages:progress.workspace'),
    stepLabel: messageCode('messages:progress.controls'),
};
const BUILD_START_PROGRESS = {
    title: messageCode('messages:progress.model'),
    stepLabel: messageCode('messages:progress.startBuild'),
};

function App(): React.ReactElement | null {
    const { t } = useTranslation('common');
    const toolPath = appPath(isTauri());
    const [starPromptOpen, setStarPromptOpen] = useState(false);
    // After an export the GitHub star question waits for the download note to close.
    const [starPromptDue, setStarPromptDue] = useState(false);
    const notifications = useNotificationPreference();

    const [finalColors, setFinalColors] = useState<number>(16);
    const [algorithm, setAlgorithm] = useState<string>('kmeans');
    // "Keep detail" for fixed palettes. Session state like Algorithm and Number of Colors.
    const [keepDetail, setKeepDetail] = useState(false);
    const [paletteGap, setPaletteGap] = useState<AppliedPaletteGap | null>(null);
    const SWATCH_CAP = 2 ** 10;
    const paletteManager = usePaletteManager();
    const {
        customPalettes,
        allPalettes,
        missingSuppliers,
        setSelectedPalette,
        selectedPaletteIds,
        restoreProjectPalettes,
        importText: importPaletteText,
        paletteSelectionGeneration,
    } = paletteManager;
    const [paletteEditorOpen, setPaletteEditorOpen] = useState(false);
    const [restoringProject, setRestoringProject] = useState(false);
    const projectRestoreLock = useRef(false);
    const [projectPrintSettings, setProjectPrintSettings] = useState<PrintSettings>();
    const [calibrationDialogOpen, setCalibrationDialogOpen] = useState(false);
    const [profileSaveNewOpen, setProfileSaveNewOpen] = useState(false);
    const [profileRenameOpen, setProfileRenameOpen] = useState(false);
    const [filamentEditing, setFilamentEditing] = useState(false);
    const [thresholdEditorOpen, setThresholdEditorOpen] = useState(false);
    const { file: openedDesktopFile, finish: finishOpenedDesktopFile } = useDesktopFileOpen();
    // A filament profile dropped on the window imports like one opened from the desktop. Its ID is
    // negative, so it never matches one of the desktop queue's.
    const [droppedProfile, setDroppedProfile] = useState<DesktopFileRequest | null>(null);
    const droppedProfiles = useRef(0);
    const queuedDesktopFile = openedDesktopFile ?? droppedProfile;
    const finishDesktopFile = useCallback(
        (id: number) => {
            if (id < 0) setDroppedProfile((file) => (file?.id === id ? null : file));
            else finishOpenedDesktopFile(id);
        },
        [finishOpenedDesktopFile]
    );
    const editorModalOpen =
        paletteEditorOpen ||
        calibrationDialogOpen ||
        profileSaveNewOpen ||
        profileRenameOpen ||
        filamentEditing ||
        thresholdEditorOpen;
    // OS file opens can arrive through an active editor. Keep the request queued
    // until its draft is saved or dismissed, before changing either workspace.
    const desktopFile = restoringProject || editorModalOpen ? null : queuedDesktopFile;
    const handledPaletteFile = useRef<number | null>(null);
    // When each OS palette open arrived, so one whose content lands after a project opens
    // imports without replacing the project's palette.
    const paletteFileArrivals = useRef(new Map<number, number>());
    if (
        queuedDesktopFile?.kind === 'palette' &&
        !paletteFileArrivals.current.has(queuedDesktopFile.id)
    ) {
        paletteFileArrivals.current.set(queuedDesktopFile.id, paletteSelectionGeneration());
    }
    const [failedPaletteFileId, setFailedPaletteFileId] = useState<number | null>(null);
    const [completedPaletteFileId, setCompletedPaletteFileId] = useState<number | null>(null);

    // The enabled colors of the checked palettes, combined: what an Apply maps to.
    const checkedPaletteColors = useMemo(
        () => selectedPaletteColors(selectedPaletteIds, allPalettes),
        [allPalettes, selectedPaletteIds]
    );
    // Keep the postprocess color count in sync with the checked palettes'
    // enabled colors. Edits, per-color toggles, clones, and imports all change
    // the count without a re-selection, so the picker callback alone is not
    // enough.
    // Back on Auto, a palette's count outside the field's 2 to 256 range comes back within it.
    useEffect(() => {
        if (missingSuppliers.length) return;
        if (checkedPaletteColors.length > 0) setFinalColors(checkedPaletteColors.length);
        else setFinalColors((n) => Math.min(256, Math.max(2, n)));
    }, [checkedPaletteColors, missingSuppliers]);
    const {
        importFile,
        isImporting,
        importError: imageImportError,
        dismissImportError,
        cancelPendingImport,
        importPending,
        importCommitted,
    } = useImageImport();
    const {
        imageSrc,
        setImage,
        restore: restoreImageHistory,
        replaceWorkspaceImage,
        workspaceEpoch,
        replaceHistoryEntries,
        removeHistoryEntries,
        clearCurrent,
        canRestoreRemoved,
        restoreRemoved,
        forgetRemoved,
        removedEntries,
        editCount,
        undo: undoImage,
        redo: redoImage,
        canUndo,
        canRedo,
        past,
        future,
    } = useImageHistory(null, cancelPendingImport);
    const {
        imageCanvas,
        imageCanvasLoading,
        prepareImageCanvas,
        adoptImportedFile,
        importedFileFor,
    } = useImageCanvas(imageSrc, past, future, removedEntries);
    // Marked parts of the image travel with its history, so Undo brings the last marks back.
    const historyArea = useMemo(
        () => (imageSrc ? importantAreaAt([...past, imageSrc]) : null),
        [past, imageSrc]
    );
    const importantArea = areaForSize(historyArea, imageCanvas);
    const projectHistory = useProjectHistory({
        imageSrc,
        past,
        future,
        importedFileFor,
        replaceHistoryEntries,
        removeHistoryEntries,
        undo: undoImage,
        redo: redoImage,
        appVersion: __APP_VERSION__,
    });
    const replayingHistory = projectHistory.replayProgress !== null;
    const recoverableProject = useRef<RecoverableProject>(null);
    const { recovering: recoveringImage, projectChanged } = useImageSessionRecovery({
        imageSrc,
        past,
        future,
        removed: removedEntries,
        starterSrc: sampleImage,
        initialSrc: null,
        restore: restoreImageHistory,
        prepareImageCanvas,
        adoptImportedFile,
        importedFileFor,
        importPending,
        importCommitted,
        project: recoverableProject,
    });
    const awaitingImage = !imageSrc && !recoveringImage;
    const needsImage = `space-y-4 transition-opacity ${awaitingImage ? 'opacity-50' : ''}`;
    const { swatches, swatchesLoading, imageDimensions, invalidate, immediateOverride } =
        useSwatches(imageCanvas, imageCanvasLoading);
    // For a new palette: the visible colors, most used first.
    const imageColorsByUse = useMemo(
        () => [
            ...new Set(
                swatches
                    .filter((swatch) => swatch.a > 0 && !swatch.isTransparent)
                    .sort((a, b) => b.count - a.count)
                    .map((swatch) => swatch.hex)
            ),
        ],
        [swatches]
    );
    // adjustments managed locally inside AdjustmentsPanel now
    const inputRef = useRef<HTMLInputElement | null>(null);
    const sidebarRef = useRef<HTMLDivElement | null>(null);
    const canvasPreviewRef = useRef<CanvasPreviewHandle | null>(null);
    const renderThreshold: CanvasPreviewHandle['renderThresholdImage'] = useCallback(
        (source, bands, output, signal) => {
            const canvas = canvasPreviewRef.current;
            if (!canvas) return Promise.reject(new Error('Image preview unavailable'));
            return canvas.renderThresholdImage(source, bands, output, signal);
        },
        []
    );
    const downloadMenuButtonRef = useRef<HTMLButtonElement | null>(null);
    // Buttons that load or remove the image disappear with the start screen or the image
    // tools, so focus moves on: to Choose image after Remove, to Choose file after a sample.
    const pickFileButtonRef = useRef<Pick<HTMLButtonElement, 'focus'> | null>(null);
    const focusToolsAfterLoadRef = useRef(false);
    // The start screen takes focus on first load and after Remove image.
    const [focusStartScreen, setFocusStartScreen] = useState(true);
    const exportOverlayRef = useRef<HTMLDivElement | null>(null);
    // The checker pattern shows by itself when the image has transparent parts, until another
    // background is chosen. Choosing what the image would get anyway follows the image again.
    const [backgroundChoice, setBackgroundChoice] = useState(loadCanvasBackground);
    const [hasTransparency, setHasTransparency] = useState(false);
    useEffect(() => {
        // Between edits the colors are counted again; the last answer holds until then.
        if (swatchesLoading || swatches.length === 0) return;
        setHasTransparency(swatches.some((swatch) => swatch.a < 255));
    }, [swatches, swatchesLoading]);
    const canvasBackground = backgroundChoice ?? automaticBackground(hasTransparency);
    const chooseBackground = (background: CanvasBackground) => {
        const choice = background === automaticBackground(hasTransparency) ? null : background;
        setBackgroundChoice(choice);
        saveCanvasBackground(choice);
    };
    const [pixelGrid, setPixelGrid] = useState(pixelGridPreference.get);
    useEffect(() => pixelGridPreference.subscribe(setPixelGrid), []);
    const [showHistogram, setShowHistogram] = useState(histogramPreference.get);
    useEffect(() => histogramPreference.subscribe(setShowHistogram), []);
    const histogramRef = useRef<CanvasHistogramHandle | null>(null);
    // Straight to the histogram: a slider step must not render the whole app.
    const followSliders = useCallback(
        (vals: Record<string, number>) => histogramRef.current?.follow(vals),
        []
    );
    const [isCropMode, setIsCropMode] = useState(false);
    const [cropShape, setCropShape] = useState<CropShape>('free');
    const [hasValidCropSelection, setHasValidCropSelection] = useState(false);
    // 2D touch-up tools are session-only; image changes still use shared history.
    const [touchUpTool, setTouchUpTool] = useState<TouchUpTool | null>(null);
    const [touchUpColor, setTouchUpColor] = useState('#000000');
    const [touchUpBrushSize, setTouchUpBrushSize] = useState(4);
    const [touchUpFillTolerance, setTouchUpFillTolerance] = useState(0);
    const [touchUpTextSize, setTouchUpTextSize] = useState(24);
    const [touchUpTextStyle, setTouchUpTextStyle] = useState(DEFAULT_TEXT_STYLE);
    const [markSize, setMarkSize] = useState<number>(MARK_SIZE.default);
    const [markErase, setMarkErase] = useState(false);
    const samplesMarkedRef = useRef(0);
    // The open shape-edge tool (Border or Round edges); never together with crop or a touch-up
    // tool.
    const [shapeEdgeTool, setShapeEdgeTool] = useState<ShapeEdgeTool | null>(null);
    const processing = useProcessingState();
    const {
        isQuantizing,
        isDedithering,
        isCleaningColors,
        processingLabel,
        processingProgress,
        setProcessingProgress,
        processingIndeterminate,
        setProcessingIndeterminate,
    } = processing;
    const [processingStep, setProcessingStep] = useState<ProcessingStepState>({
        stepIndex: 1,
        stepCount: 1,
    });
    const { applyQuantize: quantize } = useQuantize({
        algorithm,
        finalColors,
        selectedPaletteIds,
        customPalettes,
        keepDetail,
        onPaletteGap: setPaletteGap,
        imageSrc,
        setImage: (u, push = true) => {
            invalidate();
            setImage(u, push);
        },
        onImmediateSwatches: immediateOverride,
        onProgress: (value) => {
            setProcessingProgress(clampProgress(value));
        },
        onStepChange: setProcessingStep,
        onStage: (stage) => {
            if (stage === 'final') {
                setProcessingIndeterminate(false);
            }
        },
    });

    // persistent (committed) adjustments applied on redraw. Key/value map.
    const [adjustments, setAdjustments] = useState<Record<string, number>>(ADJUSTMENT_DEFAULTS);
    // epoch counter to force remount of AdjustmentsPanel when we bake & reset
    const [adjustmentsEpoch, setAdjustmentsEpoch] = useState(0);
    const adjustmentsEpochRef = useRef(adjustmentsEpoch);
    adjustmentsEpochRef.current = adjustmentsEpoch;
    // UI mode toggles (2D / 3D) - UI only for now
    const [mode, setMode] = useState<'2d' | '3d'>('2d');
    const showStartScreen = awaitingImage && mode === '2d';
    // The 3D model fills the workspace, with the settings hidden.
    const [modelFullScreen, setModelFullScreen] = useState(false);
    // So does the 2D image, until it is removed.
    const [canvasFullScreen, setCanvasFullScreen] = useState(false);
    if (canvasFullScreen && awaitingImage) setCanvasFullScreen(false);
    const threeDViewRef = useRef<ThreeDViewHandle | null>(null);
    const [hasMountedThreeDControls, setHasMountedThreeDControls] = useState(false);
    const [, startThreeDControlsTransition] = useTransition();
    const cancelThreeDMountRef = useRef<CancelDeferredWork | null>(null);
    // Set below, once the image actions exist.
    const leave2D = useRef<() => Promise<unknown> | null>(() => null);
    const modeRequest = useRef(0);
    const handleModeChange = useCallback(
        async (nextMode: '2d' | '3d') => {
            const request = ++modeRequest.current;
            // Asked again after each wait, as a tool can be opened meanwhile.
            for (let waiting; nextMode === '3d' && (waiting = leave2D.current()); ) {
                await waiting;
                if (request !== modeRequest.current) return;
            }
            setMode(nextMode);
            setModelFullScreen(false);
            setCanvasFullScreen(false);
            if (nextMode === '3d') setShapeEdgeTool(null);
            if (nextMode !== '3d') {
                cancelThreeDMountRef.current?.();
                cancelThreeDMountRef.current = null;
                return;
            }

            if (!hasMountedThreeDControls && !cancelThreeDMountRef.current) {
                cancelThreeDMountRef.current = scheduleAfterTwoAnimationFrames(() => {
                    cancelThreeDMountRef.current = null;
                    startThreeDControlsTransition(() => setHasMountedThreeDControls(true));
                });
            }
        },
        [hasMountedThreeDControls]
    );
    useEffect(
        () => () => {
            cancelThreeDMountRef.current?.();
            cancelThreeDMountRef.current = null;
        },
        []
    );
    useEffect(() => {
        let cancelled = false;
        const prewarm = () => {
            if (!cancelled) prewarmAutoPaintProfiles();
        };

        const idleWindow = window as unknown as {
            requestIdleCallback?: Window['requestIdleCallback'];
            cancelIdleCallback?: Window['cancelIdleCallback'];
        };
        if (idleWindow.requestIdleCallback && idleWindow.cancelIdleCallback) {
            const idleId = idleWindow.requestIdleCallback(prewarm);
            return () => {
                cancelled = true;
                idleWindow.cancelIdleCallback?.(idleId);
            };
        }

        const timerId = globalThis.setTimeout(prewarm, 250);
        return () => {
            cancelled = true;
            globalThis.clearTimeout(timerId);
        };
    }, []);
    const [docsOpen, setDocsOpen] = useState(() => isDocsRoute(window.location.pathname));
    // The Projects page covers the workspace the same way the guides do.
    const [projectsOpen, setProjectsOpen] = useState(
        () => !docsOpen && window.location.hash === PROJECTS_HASH
    );
    const workspaceCovered = docsOpen || projectsOpen;
    useEffect(() => {
        if (!desktopFile || desktopFile.content === null) return;
        setDocsOpen(false);
        setProjectsOpen(false);
        if (isDocsRoute(window.location.pathname) || window.location.hash === PROJECTS_HASH) {
            window.history.pushState(null, '', toolPath);
        }
        if (desktopFile.kind === 'profile') {
            handleModeChange('3d');
        } else if (handledPaletteFile.current !== desktopFile.id) {
            handledPaletteFile.current = desktopFile.id;
            handleModeChange('2d');
            try {
                if (
                    importPaletteText(
                        desktopFile.content,
                        true,
                        paletteFileArrivals.current.get(desktopFile.id)
                    )
                )
                    setCompletedPaletteFileId(desktopFile.id);
                else setFailedPaletteFileId(desktopFile.id);
            } catch (error) {
                console.error('Could not import the opened palette', error);
                setFailedPaletteFileId(desktopFile.id);
            }
        }
    }, [desktopFile, handleModeChange, importPaletteText, toolPath]);
    useEffect(() => {
        if (completedPaletteFileId !== null) finishDesktopFile(completedPaletteFileId);
    }, [completedPaletteFileId, finishDesktopFile]);
    const [isOrtho, setIsOrtho] = useState(loadCameraMode);
    // Right pane in 3D: the model or the Auto-paint Results report (#122).
    // The header is full on phones, so the project title sits above the controls there.
    const phone = useMediaQuery('(max-width: 639.98px)');
    const [phonePreviewHeight, setPhonePreviewHeight] = useState(loadPhonePreviewHeight);
    const changePhonePreviewHeight = (percent: number | null) => {
        setPhonePreviewHeight(percent);
        savePhonePreviewHeight(percent);
    };
    // On phones Results take the whole screen, so they open only when asked for.
    const [previewView, setPreviewView] = useState<PreviewPaneView>(phone ? 'model' : 'results');
    const [autoPaintPaneStatus, setAutoPaintPaneStatus] = useState<AutoPaintPaneStatus>({
        autoPaintActive: false,
        available: false,
        hasResult: false,
        modelOutdated: false,
        outdatedBy: [],
        canRebuild: false,
    });
    const [resultsHost, setResultsHost] = useState<HTMLDivElement | null>(null);
    const [rebuildRequest, setRebuildRequest] = useState(0);
    const [previewRenderMode, setPreviewRenderMode] =
        useState<PreviewRenderMode>(loadPreviewRenderMode);
    // Not remembered: a new visit shows the print as it is.
    const [reliefScale, setReliefScale] = useState<ReliefScale>(1);
    const [previewColorMode, setPreviewColorMode] =
        useState<PreviewColorMode>(loadPreviewColorMode);
    const [exportingSTL, setExportingSTL] = useState(false);
    const [exportProgress, setExportProgress] = useState(0); // 0..1
    const [exportStep, setExportStep] = useState<ExportProgressStep>(DEFAULT_EXPORT_STEP);
    // The build settings the 3D controls edit. While a project is open its settings are not saved
    // as defaults; print settings are saved once the 3D controls have mounted.
    const buildSettingsStore = useBuildSettingsStore({
        persistAutoPaint: !projectPrintSettings,
        persistPrintSettings: hasMountedThreeDControls && !projectPrintSettings,
    });
    const buildSettings = buildSettingsStore.settings;
    useLibraryEditsWithoutControls(
        hasMountedThreeDControls,
        buildSettings.filaments,
        buildSettingsStore.actions.followLibrary
    );

    // 3D printing shared state
    const {
        lastBuildRequest,
        resetBuild,
        threeDBuildSignal,
        builtThreeDState,
        builtModelShown,
        builtFlatPaint,
        buildWarning,
        isBuildStarting,
        handleThreeDStateChange,
        confirmBuild,
        cancelBuild,
        markBuildStarted,
        markModelShown,
        restoreShownState,
    } = useBuildWarning({ imageSrc, imageCanvas });
    // The current settings over the last build request, whose manual color heights restore the
    // 3D controls when they remount.
    const threeDState = useMemo(
        () => ({ ...createInitialThreeDState(lastBuildRequest), ...buildSettings }),
        [lastBuildRequest, buildSettings]
    );

    const [lastBuildSignal, setLastBuildSignal] = useState(threeDBuildSignal);
    if (threeDBuildSignal !== lastBuildSignal) {
        setLastBuildSignal(threeDBuildSignal);
        // Compare shows the new build next to the kept one, so it stays open.
        if (previewView !== 'compare') setPreviewView('model');
    }
    useEffect(() => {
        if (!imageSrc) return;
        if (focusToolsAfterLoadRef.current) {
            focusToolsAfterLoadRef.current = false;
            pickFileButtonRef.current?.focus({ preventScroll: true });
        }
    }, [imageSrc]);
    const requestRebuild = useCallback(() => setRebuildRequest((n) => n + 1), []);
    const showResults = useCallback(() => setPreviewView('results'), []);
    const showLayer = useCallback((layer: number) => {
        setPreviewView('model');
        threeDViewRef.current?.showToLayer(layer);
    }, []);
    const [isThreeDBuilding, setIsThreeDBuilding] = useState(false);
    // Multi-head and per-region stacks are analyzed before the model itself builds.
    const [buildAnalyzing, setBuildAnalyzing] = useState(false);
    /** Shows the build's progress over Compare, which covers the 3D view. */
    const [buildOverlayHost, setBuildOverlayHost] = useState<HTMLDivElement | null>(null);
    const [modelReady, setModelReady] = useState(false);
    const [modelHeightMm, setModelHeightMm] = useState(0);
    const handleModelReadyChange = useCallback(
        (ready: boolean, heightMm: number) => {
            setModelReady(ready);
            setModelHeightMm(heightMm);
            if (ready) markModelShown();
        },
        [markModelShown]
    );
    // While building, the preview actions are inert: the build overlays cover only the preview,
    // and never block keyboard or screen-reader access on their own.
    const threeDBuildBusy = isBuildStarting || isThreeDBuilding;
    const builtModelState = builtThreeDState ?? threeDState;
    const builtModelAutoPaint = builtModelState.paintMode === 'autopaint';
    const builtModelValid = !builtModelAutoPaint || builtModelState.autoPaintResult !== undefined;
    const finishedModel = modelReady && builtModelValid && !threeDBuildBusy;
    // The same mapping the command line uses (src/lib/headlessBuild.ts), so the preview, the
    // exports and `kromacut export` cannot drift apart.
    const builtModelSettings = useMemo(
        () => modelBuildSettingsFromState(builtModelState),
        [builtModelState]
    );
    const builtMultiHeadPlan = builtModelSettings.multiHeadPlan;
    const builtRegionStackPlan = builtModelSettings.regionStackPlan;
    // What the built model's filler does, reported by the preview when it builds.
    const [builtFillerSummary, setBuiltFillerSummary] = useState<FillerSummary | null>(null);
    const [builtFilamentVolumes, setBuiltFilamentVolumes] = useState<FilamentVolume[] | null>(null);
    const keptResults = useKeptResults({
        imageSrc,
        imageCanvas,
        settings: buildSettings,
        builtState: builtThreeDState,
        buildId: threeDBuildSignal,
        builtSettings: builtModelSettings,
        modelHeightMm: modelReady && !threeDBuildBusy ? modelHeightMm : null,
        fillerSummary: builtFillerSummary,
        comparing:
            mode === '3d' && autoPaintPaneStatus.autoPaintActive && previewView === 'compare',
    });
    const unsavedProject = useUnsavedProject(
        {
            imageSrc,
            past,
            future,
            adjustments,
            settings: buildSettings,
            kept: keptResults.kept,
            keeping: keptResults.keeping,
            startupFilaments: buildSettingsStore.startupFilaments,
        },
        editCount
    );
    const selectedKept = keptResults.selected;
    // Removing the last kept result closes Compare.
    if (previewView === 'compare' && !selectedKept) setPreviewView('model');
    // Open Results the first time they appear for an image in Auto-paint, and the model after
    // each build. Recomputing, or a cancelled or failed run, keeps the current view, so
    // inspecting an outdated model is never interrupted.
    const resultsKey = autoPaintPaneStatus.autoPaintActive ? (imageSrc ?? '') : null;
    const [resultsOpenedFor, setResultsOpenedFor] = useState<string | null>(null);
    if (resultsKey === null) {
        if (resultsOpenedFor !== null) setResultsOpenedFor(null);
    } else if (autoPaintPaneStatus.available && resultsOpenedFor !== resultsKey) {
        setResultsOpenedFor(resultsKey);
        // Not on phones, where full-height Results would hide the settings, nor over Compare.
        if (previewView !== 'compare' || !selectedKept) setPreviewView(phone ? 'model' : 'results');
    }
    const { restoreNote } = keptResults;
    const resultsAvailable = autoPaintPaneStatus.available;
    // Kept results, and Undo after using one, stay within reach when Auto-paint has no result.
    const previewSwitchShown =
        mode === '3d' &&
        (resultsAvailable ||
            (autoPaintPaneStatus.autoPaintActive && (!!selectedKept || !!restoreNote)));
    const resultsShown = previewSwitchShown && resultsAvailable && previewView === 'results';
    const compareShown = previewSwitchShown && previewView === 'compare' && !!selectedKept;
    /** Something other than the model fills the pane. */
    const reportShown = resultsShown || compareShown;
    const handleBuildCanceled = (modelKept: boolean) => {
        restoreShownState(modelKept);
        // Compare's Rebuild button is gone while it builds, so the focus goes to its tab.
        if (compareShown) document.getElementById(PREVIEW_TAB_IDS.compare)?.focus();
    };
    // Results and Compare have no full screen; leaving the model for them brings the settings back.
    if (reportShown && modelFullScreen) setModelFullScreen(false);
    // Only the preview shows: the image or model in full screen, or a report on a phone. Phones
    // keep the project title under it.
    const previewOnly =
        mode === '3d' ? modelFullScreen || (phone && reportShown) : canvasFullScreen;
    const applyKeptResult = (result: KeptResult) => {
        keptResults.apply(result);
        setPreviewView('model');
    };
    // The note after a 3MF download describes the built model, so another build closes it.
    const [downloadNote, setDownloadNote] = useState<DownloadNoteContent | null>(null);
    useEffect(() => setDownloadNote(null), [builtThreeDState]);
    const handleModelExported = useCallback(
        (downloaded3mf: string | null) => {
            setStarPromptDue(true);
            if (downloaded3mf === null) return;
            setDownloadNote({
                // The desktop save dialog gives a full path.
                fileName: downloaded3mf.split(/[\\/]/).pop() || downloaded3mf,
                steps: downloadSteps(builtModelState, builtFillerSummary),
                filaments: builtModelAutoPaint ? builtModelState.filaments : undefined,
            });
        },
        [builtModelState, builtModelAutoPaint, builtFillerSummary]
    );
    useEffect(() => {
        if (!starPromptDue || downloadNote !== null) return;
        setStarPromptDue(false);
        if (claimStarPrompt()) setStarPromptOpen(true);
    }, [starPromptDue, downloadNote]);
    const [instructionsRequest, setInstructionsRequest] = useState(0);
    const showInstructions = useCallback(() => {
        setDownloadNote(null);
        // The settings that hold them are hidden in full screen, and behind Results on phones.
        setModelFullScreen(false);
        if (phone) setPreviewView('model');
        setInstructionsRequest((n) => n + 1);
    }, [phone]);
    // A rebuild, or a build that fails, must not keep the last build's numbers.
    const handleBuildStarted = useCallback(() => {
        setBuiltFillerSummary(null);
        setBuiltFilamentVolumes(null);
        setModelReady(false);
        markBuildStarted();
    }, [markBuildStarted]);
    // The model's pane shows the error.
    const handleBuildFailed = useCallback(
        () => setPreviewView((view) => (view === 'compare' ? 'model' : view)),
        []
    );
    // These models are built from parts that only 3MF keeps apart.
    const builtModelStlUnavailable =
        builtFlatPaint || builtMultiHeadPlan !== undefined || builtRegionStackPlan !== undefined;

    // redraw when image changes
    useEffect(() => {
        canvasPreviewRef.current?.redraw();
    }, [imageSrc]);

    useEffect(() => {
        const syncDocsLocation = () => {
            const docs = isDocsRoute(window.location.pathname);
            setDocsOpen(docs);
            setProjectsOpen(!docs && window.location.hash === PROJECTS_HASH);
        };
        window.addEventListener('hashchange', syncDocsLocation);
        window.addEventListener('popstate', syncDocsLocation);
        return () => {
            window.removeEventListener('hashchange', syncDocsLocation);
            window.removeEventListener('popstate', syncDocsLocation);
        };
    }, []);

    useEffect(() => {
        if (!docsOpen) {
            markLaunched();
            applyAppSeo();
        }
    }, [docsOpen]);

    const backToApp = () => {
        setDocsOpen(false);
        setProjectsOpen(false);
        if (isDocsRoute(window.location.pathname) || window.location.hash === PROJECTS_HASH) {
            window.history.pushState(null, '', toolPath);
        }
    };

    const openProjects = () => {
        setProjectsOpen(true);
        if (window.location.hash !== PROJECTS_HASH) {
            window.history.pushState(null, '', `${toolPath}${PROJECTS_HASH}`);
        }
    };

    const openDocs = () => {
        setProjectsOpen(false);
        setDocsOpen(true);
        if (!parseDocsLocation(window.location)) {
            window.history.pushState(null, '', buildDocsPath(defaultDocSlug));
        }
    };

    const processingActive =
        isQuantizing || isDedithering || isCleaningColors || restoringProject || replayingHistory;
    // Opening a project and rebuilding its undo steps both hold the image.
    const replayingHistoryRef = projectHistory.replayingRef;
    const workspaceLock = useMemo(
        () => ({
            get current() {
                return projectRestoreLock.current || replayingHistoryRef.current;
            },
        }),
        [replayingHistoryRef]
    );
    // A swatch merge or recolor being saved holds the image-edit lock; controls that would start
    // another image edit wait for it, like during processing.
    const [swatchRemapping, setSwatchRemapping] = useState(false);
    // An opened project's print settings, for taking back Remove image.
    const removedPrintSettingsRef = useRef(projectPrintSettings);
    const imageActions = useImageEditingActions({
        imageSrc,
        workspaceLock,
        imageCanvasLoading,
        canvasPreviewRef,
        inputRef,
        importFile,
        cancelPendingImport,
        prepareImageCanvas,
        invalidate,
        setImage,
        startImage: (url) => {
            replaceWorkspaceImage(url);
            setHasTransparency(false);
            // A notice about the previous project's undo steps no longer applies.
            projectHistory.dismissNotice();
            keptResults.replaceAll([]);
            unsavedProject.markReplaced(url, 0, 0);
            project.startNewProject();
        },
        adjustments,
        clearCurrent: () => {
            clearCurrent(projectHistory.redoFromCurrent());
            // Without steps back to it the image is gone, and what was kept of it too.
            if (!past.length && !future.length) keptResults.setAside();
            removedPrintSettingsRef.current = projectPrintSettings;
        },
        restoreRemoved: () => {
            restoreRemoved();
            keptResults.putBack();
            setProjectPrintSettings(removedPrintSettingsRef.current);
        },
        resetTouchUp: () => {
            setTouchUpTool(null);
            setShapeEdgeTool(null);
        },
        setAdjustments,
        resetAdjustmentsPanel: () => setAdjustmentsEpoch((epoch) => epoch + 1),
        exitCrop: () => setIsCropMode(false),
        processing,
        setProcessingStep,
        quantize,
        // Leaving an opened project lets the settings in use save as defaults again. The settings
        // store saves print settings once the 3D controls have mounted; before, save the project's.
        onWorkspaceReplaced: () => {
            if (!projectPrintSettings) return;
            if (!hasMountedThreeDControls) savePrintSettingsToStorage(projectPrintSettings);
            setProjectPrintSettings(undefined);
        },
    });
    const [resizing, setResizing] = useState(false);
    const resizeImage: typeof imageActions.resizeCurrentImage = async (target, method) => {
        setResizing(true);
        try {
            await imageActions.resizeCurrentImage(target, method);
        } finally {
            setResizing(false);
        }
    };
    // Escape leaves crop like it closes the Border and Round edges tools.
    useEscapeKey(isCropMode, imageActions.cancelCrop);
    // An open tool closes first.
    useEscapeKey(
        canvasFullScreen && !docsOpen && !isCropMode && !touchUpTool && !shapeEdgeTool,
        () => {
            // So does the divider over the original.
            if (!canvasPreviewRef.current?.closeCompareDivider()) setCanvasFullScreen(false);
        }
    );
    const { handleFiles, applyQuantize } = imageActions;
    // A new image, the sample or New project starts a new project. With unsaved changes, it waits
    // until the user saves or discards them.
    type NewImage =
        | { kind: 'file'; file: File }
        | { kind: 'sample' }
        | { kind: 'empty' }
        | { kind: 'project'; source: ShelfSource };
    const [pendingNewImage, setPendingNewImage] = useState<NewImage | null>(null);
    const [savingBeforeNewImage, setSavingBeforeNewImage] = useState(false);
    // Counts New project, after which the 3D controls forget the last image's color heights.
    const [newProjects, setNewProjects] = useState(0);
    /** The project the Projects page is opening, and why the last one did not open. */
    const [openingProject, setOpeningProject] = useState<string | null>(null);
    const [openProblem, setOpenProblem] = useState<ProjectProblem | 'openError' | null>(null);
    // Back in the workspace, edits could follow, so leaving the page drops the project it was
    // still reading.
    const openRequest = useRef(0);
    const projectsShown = projectsOpen && !docsOpen;
    useEffect(() => {
        if (projectsShown) return;
        openRequest.current++;
        setOpeningProject(null);
    }, [projectsShown]);
    const openShelfProject = async ({ folder, entry }: ShelfSource) => {
        const request = ++openRequest.current;
        setOpenProblem(null);
        dismissFolderProblem();
        setOpeningProject(entry.name);
        try {
            // The list can be older than the file.
            const listed = await folder.shelf.list();
            const latest = listed.find(({ name }) => name === entry.name) ?? entry;
            const opened = await decodeProject(await folder.shelf.read(latest.name));
            if (request !== openRequest.current) return;
            await project.restore(
                opened,
                { folder, entry: latest },
                () => request !== openRequest.current
            );
            backToApp();
        } catch (error) {
            console.warn('Project could not be opened', error);
            if (request === openRequest.current) {
                setOpenProblem(projectProblem(error) ?? 'openError');
            }
        } finally {
            if (request === openRequest.current) setOpeningProject(null);
        }
    };
    const startNewImage = (next: NewImage) => {
        if (next.kind === 'project') {
            void openShelfProject(next.source);
            return;
        }
        backToApp();
        if (next.kind === 'file') {
            void handleFiles(next.file);
            return;
        }
        if (next.kind === 'empty') {
            if (!imageActions.startEmptyProject()) return;
            project.setName('');
            resetBuild();
            setNewProjects((n) => n + 1);
            setFocusStartScreen(true);
            handleModeChange('2d');
            return;
        }
        // A file still being checked wins over the sample.
        if (importPending()) return;
        focusToolsAfterLoadRef.current = true;
        imageActions.loadBundledImage(sampleImage);
    };
    // What the latest render offers, for work that resumes after brush strokes land.
    const settledRef = useRef<{
        imageReady: boolean;
        imageSrc: string | null;
        workspace: number;
        save: typeof project.save;
        requestNewImage: (next: NewImage) => void;
        jumpTo: (src: string) => void;
        step: (step: 'undo' | 'redo') => Promise<void> | false;
        clearImage: () => void;
    } | null>(null);
    /** Strokes or turns are still being made, or the image they made has yet to render. */
    const strokesLanding = () =>
        !!canvasPreviewRef.current?.hasPendingTouchUps?.() ||
        !!imageActions.waitingTurns() ||
        imageActions.pushUnrendered();
    /**
     * Lets brush strokes and turns still being saved land as steps first, also new ones, and
     * waits for the image they made; true when there were any, so the caller resumes from `settledRef`.
     */
    const settleTouchUps = async () => {
        const pendingPreview = () => {
            const preview = canvasPreviewRef.current;
            return preview?.hasPendingTouchUps?.() ? preview : null;
        };
        if (!strokesLanding()) return false;
        // A stroke still being drawn is waited for as long as it takes; the image is not.
        for (let wait = 0; wait < 300; ) {
            const preview = pendingPreview();
            const turns = imageActions.waitingTurns();
            if (preview) await settleTouchUpsBeforeCapture(preview);
            else if (turns) await turns;
            else if (!imageActions.pushUnrendered() && settledRef.current?.imageReady) break;
            else wait++;
            await delay(16);
        }
        return true;
    };
    /**
     * Leaving 2D ends Crop and unmounts the preview, so strokes, typed text and a crop still being
     * saved land first, and an edit that waits for them reads the image. Null when nothing does.
     */
    leave2D.current = () => {
        const crop = isCropMode ? imageActions.leaveCrop() : null;
        const preview = canvasPreviewRef.current;
        // Placed text would cancel an edit or import on its way, whose image drops the text anyway.
        if (!imageActions.isEditRunning() && !importPending()) preview?.finishTouchUps?.();
        const strokes = preview?.hasPendingTouchUps?.() ? settleTouchUps() : null;
        const waits = [
            crop,
            strokes,
            strokeSteps.current.waiting ? strokeSteps.current.chain : null,
            imageActions.waitingEditRead(),
            imageActions.waitingTurns(),
        ];
        return waits.some(Boolean) ? Promise.all(waits) : null;
    };
    const decideNewImage = (next: NewImage) => {
        if (unsavedProject.hasUnsavedChanges()) setPendingNewImage(next);
        else startNewImage(next);
    };
    const requestNewImage = async (next: NewImage) => {
        if (await settleTouchUps()) settledRef.current?.requestNewImage(next);
        else decideNewImage(next);
    };
    // The pixel size a 3D build would use now. The settings store holds the opened project's or
    // the saved print settings before the 3D controls first mount.
    const getPrintPixelSizeMm = () => buildSettings.pixelSize;
    const getProfileLineWidthMm = () =>
        buildSettings.printProfile?.settings.lineWidth === undefined
            ? undefined
            : buildSettings.ditherLineWidth;
    // Transparent margins are not printed, so the size covers the visible area, as in 3D.
    const printSizeMm = imageDimensions && {
        width: imageDimensions.opaqueWidth * buildSettings.pixelSize,
        height: imageDimensions.opaqueHeight * buildSettings.pixelSize,
    };
    const hasEmptyEdges =
        !!imageDimensions &&
        (imageDimensions.opaqueWidth < imageDimensions.width ||
            imageDimensions.opaqueHeight < imageDimensions.height);
    // Apply renders in the background; image edits wait until it lands.
    const imageEditBusy = processingActive || swatchRemapping || imageActions.editsPaused;
    // Undo, Redo or a turn waits for a brush stroke. New strokes and edits wait for it, or they
    // would build on the image it takes back.
    const [strokesPaused, setStrokesPaused] = useState(false);
    const newEditsBlocked = imageEditBusy || strokesPaused;
    // A fully transparent image has nothing to build; say so instead of a silent empty model.
    const noVisiblePixels =
        !!imageSrc &&
        !swatchesLoading &&
        swatches.length > 0 &&
        swatches.every((swatch) => swatch.a === 0);
    const imageToolDisabled = !imageSrc || isCropMode || newEditsBlocked || imageCanvasLoading;
    const projectFolder = useProjectFolder();
    const { dismissProblem: dismissFolderProblem } = projectFolder;
    // Problems of an earlier visit do not come back with the page, also by the Back button.
    useEffect(() => {
        setOpenProblem(null);
        dismissFolderProblem();
    }, [projectsShown, dismissFolderProblem]);
    const projectBlocked =
        imageEditBusy ||
        recoveringImage ||
        // Until then Save would download instead.
        projectFolder.loading ||
        threeDBuildBusy ||
        // A save would miss the result being kept.
        keptResults.keeping ||
        // Opening a project replaces the model an export is still writing.
        exportingSTL ||
        isImporting ||
        isCropMode ||
        editorModalOpen;
    const hasProjects = useHasProjects(projectFolder.folder, !imageSrc);
    const captureSettings = (): ProjectState => ({
        name: '',
        appVersion: __APP_VERSION__,
        adjustments,
        quantize: {
            algorithm,
            finalColors,
            keepDetail,
            paletteIds: selectedPaletteIds,
            palettes: customPalettes.filter((palette) => selectedPaletteIds.includes(palette.id)),
        },
        print: {
            layerHeight: buildSettings.layerHeight,
            slicerFirstLayerHeight: buildSettings.slicerFirstLayerHeight,
            pixelSize: buildSettings.pixelSize,
            smoothMeshingStrength: buildSettings.smoothMeshingStrength,
            filamentSwaps: buildSettings.filamentSwaps,
            printProfile: buildSettings.printProfile,
        },
        working3D: buildSettings,
    });
    /** Puts an opened project's settings in use, which leave the saved defaults alone. */
    const applyProjectSettings = (settings: ProjectState, openedSettings: BuildSettings) => {
        setAlgorithm(settings.quantize.algorithm);
        setFinalColors(settings.quantize.finalColors);
        setKeepDetail(settings.quantize.keepDetail);
        setAdjustments(settings.adjustments);
        setAdjustmentsEpoch((epoch) => epoch + 1);
        setProjectPrintSettings(settings.print);
        buildSettingsStore.actions.replace(openedSettings);
    };
    const project = useProjectWorkspace({
        blocked: projectBlocked,
        untitled: t('workspace:project.untitled'),
        imageCanvas,
        importantArea,
        folder: projectFolder.folder,
        captureSettings,
        captureKept: () => keptResults.kept,
        captureHistory: projectHistory.captureHistory,
        onSaveStart: unsavedProject.snapshot,
        onSaved: unsavedProject.markClean,
        cancelImport: cancelPendingImport,
        onRestoringChange: (restoring) => {
            projectRestoreLock.current = restoring;
            setRestoringProject(restoring);
        },
        commit: (settings, src, canvas, file, history, area, kept) => {
            const steps = projectHistory.adoptHistory(history, src);
            const openedSettings = createBuildSettings(settings.working3D ?? {}, settings.print);
            try {
                restoreProjectPalettes(settings.quantize.paletteIds, settings.quantize.palettes);
                setTouchUpTool(null);
                setShapeEdgeTool(null);
                setIsCropMode(false);
                setHasValidCropSelection(false);
                handleModeChange('2d');
                setPreviewView('model');
                setHasMountedThreeDControls(false);
                noteProjectFilaments([
                    ...openedSettings.filaments,
                    ...kept.flatMap((result) => result.settings.filaments),
                ]);
                applyProjectSettings(settings, openedSettings);
                resetBuild();
                // Without the placeholder file name, which would show in the history list.
                prepareImageCanvas(src, canvas, new Blob([file], { type: file.type }));
                invalidate();
            } catch (error) {
                steps.discard();
                throw error;
            }
            recordImportantArea(src, area);
            replaceWorkspaceImage(src, steps.past, steps.future);
            setHasTransparency(false);
            keptResults.replaceAll(kept);
            steps.commit();
            unsavedProject.markReplaced(
                src,
                steps.past.length,
                steps.future.length,
                openedSettings,
                settings.adjustments,
                kept
            );
        },
    });
    recoverableProject.current = {
        capture: () => ({
            name: project.name,
            // Outside an opened project, a reload finds the settings saved as defaults.
            unsaved: projectPrintSettings
                ? unsavedProject.hasUnsavedChanges()
                : unsavedProject.hasUnsavedImage(),
            opened: Boolean(projectPrintSettings),
            state: projectPrintSettings ? captureSettings() : { adjustments },
        }),
        restore: ({
            project: saved,
            imageSrc: src,
            past: undoSteps,
            future: redoSteps,
            edited,
        }) => {
            const state = readProjectState(saved?.state);
            let openedSettings: BuildSettings | undefined;
            if (saved?.opened) {
                openedSettings = createBuildSettings(state.working3D ?? {}, state.print);
                applyProjectSettings(state, openedSettings);
            } else {
                setAdjustments(state.adjustments);
                setAdjustmentsEpoch((epoch) => epoch + 1);
            }
            if (saved) project.setName(saved.name);
            // An edited image whose undo steps were not kept still has changes to save.
            if (saved ? saved.unsaved : edited || undoSteps > 0 || redoSteps > 0) {
                unsavedProject.markUnsaved();
            } else {
                unsavedProject.markReplaced(
                    src,
                    undoSteps,
                    redoSteps,
                    openedSettings,
                    state.adjustments
                );
            }
            if (saved?.opened) {
                restoreProjectPalettes(state.quantize.paletteIds, state.quantize.palettes);
            }
        },
    };
    useEffect(projectChanged, [
        projectChanged,
        recoveringImage,
        project.name,
        unsavedProject.unsaved,
        projectPrintSettings,
        adjustments,
        buildSettings,
        algorithm,
        finalColors,
        keepDetail,
        selectedPaletteIds,
        customPalettes,
    ]);
    const reportBuildPercent = useTabTitle({
        active: !docsOpen,
        name: project.name,
        building: threeDBuildBusy,
        modelReady,
    });
    useLayoutEffect(() => {
        settledRef.current = {
            imageReady: !imageSrc || !!imageCanvas,
            imageSrc,
            workspace: workspaceEpoch,
            save: project.save,
            requestNewImage: decideNewImage,
            jumpTo: (src) => {
                const undoIndex = past.lastIndexOf(src);
                const redoIndex = future.lastIndexOf(src);
                const offset =
                    undoIndex >= 0
                        ? undoIndex - past.length
                        : redoIndex >= 0
                          ? future.length - redoIndex
                          : 0;
                if (offset && imageActions.beginEdit()) void projectHistory.jump(offset);
            },
            step: (step) =>
                (step === 'undo' ? canUndo : canRedo) &&
                !!imageActions.beginEdit() &&
                projectHistory[step](),
            clearImage: () => {
                if (!imageSrc) return;
                // Opened while the strokes landed.
                if (isCropMode) imageActions.cancelCrop();
                imageActions.clearImage();
            },
        };
    });
    // Undo, Redo and turns that wait for strokes, or for each other, in the order asked for.
    const strokeSteps = useRef({ waiting: 0, chain: Promise.resolve() });
    const queueStep = (run: () => Promise<void>) => {
        const steps = strokeSteps.current;
        steps.waiting++;
        setStrokesPaused(true);
        steps.chain = steps.chain
            .then(run)
            .catch((error: unknown) => console.warn('History step failed', error))
            .finally(() => {
                if (--steps.waiting === 0) setStrokesPaused(false);
            });
    };
    /**
     * Undo or Redo. A stroke still being saved lands first, so Undo takes back that stroke and not
     * the step before it; new strokes wait meanwhile.
     */
    const stepInHistory = (step: 'undo' | 'redo') => {
        if (!strokeSteps.current.waiting && !strokesLanding()) {
            if (imageActions.beginEdit()) void projectHistory[step]();
            return;
        }
        const pauses = imageActions.editPauses();
        const before = settledRef.current;
        queueStep(async () => {
            const stroke = canvasPreviewRef.current?.hasPendingTouchUps?.();
            await settleTouchUps();
            const now = settledRef.current;
            // Another image was opened, or this one removed.
            if (!now?.imageSrc || now.workspace !== before?.workspace) return;
            // The newest stroke could not be saved, so it is already gone.
            if (step === 'undo' && stroke && canvasPreviewRef.current?.lastTouchUpFailed?.())
                return;
            // An edit started meanwhile works on the image the strokes left, so it goes first.
            if (pauses !== imageActions.editPauses() || (await now.step(step)) === false) return;
            // The next step, or a save, starts from the image this one brings back.
            for (let wait = 0; wait < 300; wait++) {
                await afterNextPaint();
                const shown = settledRef.current;
                if (shown?.imageSrc !== now.imageSrc && shown?.imageReady) return;
            }
        });
    };
    /** Like `settleTouchUps`, and also lets Undo and Redo steps that wait for strokes go first. */
    const settleSteps = async () => {
        const steps = strokeSteps.current;
        let waited = false;
        do {
            if (steps.waiting) waited = true;
            while (steps.waiting) await steps.chain;
            if (await settleTouchUps()) waited = true;
        } while (steps.waiting);
        return waited;
    };
    /** Removes the image, with every brush stroke made so far kept for taking that back. */
    const clearImage = async () => {
        canvasPreviewRef.current?.finishTouchUps?.();
        const workspace = settledRef.current?.workspace;
        if (!(await settleSteps())) imageActions.clearImage();
        else if (settledRef.current?.workspace === workspace) settledRef.current?.clearImage();
    };
    /** Goes to another step. Brush strokes still being saved land as steps of their own first. */
    const jumpInHistory = async (offset: number) => {
        const target = offset < 0 ? past.at(offset) : future.at(-offset);
        if (!offset || !target || imageActions.areEditsPaused()) return;
        const pauses = imageActions.editPauses();
        await settleSteps();
        // An edit started meanwhile works on the image the strokes left, so it goes first.
        if (pauses === imageActions.editPauses()) settledRef.current?.jumpTo(target);
    };
    /** Saves the project with every brush stroke, Undo and Redo made so far. */
    const saveProject = async (options?: { elsewhere?: boolean }) =>
        (await settleSteps()) && settledRef.current
            ? settledRef.current.save(options)
            : project.save(options);
    const closeShapeEdgeTool = useCallback(() => setShapeEdgeTool(null), []);
    const commonImageToolParams = {
        imageSrc,
        imageCanvas,
        blocked: mode !== '2d' || isCropMode || newEditsBlocked || imageCanvasLoading,
        hasPendingTouchUps: () => !!canvasPreviewRef.current?.hasPendingTouchUps?.(),
        beginProcessingEdit: imageActions.beginProcessingEdit,
        onWorkingChange: imageActions.onColorCleanupWorkingChange,
        onProgress: (value: number) => {
            const clamped = clampProgress(value);
            setProcessingProgress(clamped);
            setProcessingStep((step) => ({ ...step, stepProgress: clamped }));
        },
    };
    const commitImageUrl = (url: string) => {
        invalidate();
        setImage(url, true);
    };
    const commitCanvasToolImage = (url: string, canvas: HTMLCanvasElement) => {
        invalidate();
        prepareImageCanvas(url, canvas);
        setImage(url, true);
    };
    /** A mark is a history step of its own whose image is the one before it, pixel for pixel. */
    const commitImportantArea = (area: ImportantArea | null) => {
        if (!imageSrc || !imageCanvas || !imageActions.beginEdit()) return;
        const file = importedFileFor(imageSrc);
        const blob = file ?? historyImageBlob(imageSrc);
        // The bundled sample has no Blob; a fragment keeps its steps apart.
        const url = blob
            ? createHistoryImageUrl(blob)
            : `${imageSrc.split('#')[0]}#marks-${++samplesMarkedRef.current}`;
        recordMarkStep(url, imageSrc, area);
        prepareImageCanvas(url, imageCanvas, file);
        imageActions.pushImage(url);
        return url;
    };
    const colorCleanup = useColorCleanup({
        ...commonImageToolParams,
        swatches,
        swatchesLoading,
        commitImage: commitImageUrl,
    });
    const borderTool = useBorderTool({
        ...commonImageToolParams,
        active: shapeEdgeTool === 'border' && mode === '2d' && !!imageSrc,
        swatches,
        commitImage: commitCanvasToolImage,
        onClose: closeShapeEdgeTool,
    });
    const roundEdgesTool = useRoundEdgesTool({
        ...commonImageToolParams,
        active: shapeEdgeTool === 'round-edges' && mode === '2d' && !!imageSrc,
        commitImage: commitCanvasToolImage,
        onClose: closeShapeEdgeTool,
    });
    useImageHistoryShortcuts({
        undo: () => stepInHistory('undo'),
        redo: () => stepInHistory('redo'),
        // The steps check again once the strokes they wait for have landed.
        canUndo: () => canUndo || strokeSteps.current.waiting > 0 || strokesLanding(),
        canRedo: () => canRedo || strokeSteps.current.waiting > 0,
        disabled: mode !== '2d' || workspaceCovered || isCropMode || imageEditBusy,
    });

    // Every stroke counts the colors again; the last picks stay until that is done.
    const [toolColors, setToolColors] = useState<string[]>([]);
    if (!swatchesLoading && toolColors !== borderTool.chipColors)
        setToolColors(borderTool.chipColors);

    const turnImage = async (turn: ImageTurn) => {
        // Leaving Text places what was typed, so it turns with the image.
        if (touchUpTool === 'text') {
            setTouchUpTool(null);
            await afterNextPaint();
        }
        const turnNow = () => {
            canvasPreviewRef.current?.forgetLastStroke();
            imageActions.turnImage(turn);
        };
        // An Undo that still waits for a stroke must take back that stroke, not this turn.
        if (!strokeSteps.current.waiting) return turnNow();
        const workspace = settledRef.current?.workspace;
        queueStep(async () => {
            if (settledRef.current?.workspace !== workspace) return;
            turnNow();
            await settleTouchUps();
        });
    };
    const enterCrop = () => {
        if (!imageSrc || !imageActions.beginEdit()) return;
        setTouchUpTool(null);
        setShapeEdgeTool(null);
        setCropShape('free');
        setIsCropMode(true);
    };
    useCanvasShortcuts({
        enabled: mode === '2d' && !workspaceCovered && !!imageSrc,
        toolsEnabled: !isCropMode && !imageEditBusy,
        onTool: (tool) => {
            if (tool === 'crop') enterCrop();
            else if (tool !== touchUpTool) handleTouchUpToolChange(tool);
        },
        onFit: () => canvasPreviewRef.current?.fitView(),
        onZoomStep: (step) => canvasPreviewRef.current?.zoomBy(ZOOM_STEP ** step),
        onActualSize: () => canvasPreviewRef.current?.zoomTo(1),
        onSizeStep: (step) => {
            const clampTo =
                ({ min, max }: { min: number; max: number }) =>
                (size: number) =>
                    Math.min(max, Math.max(min, size + step));
            if (touchUpTool === 'brush' || touchUpTool === 'eraser')
                setTouchUpBrushSize(clampTo(BRUSH_SIZE));
            else if (touchUpTool === 'text') setTouchUpTextSize(clampTo(TEXT_SIZE));
            else if (touchUpTool === 'mark') setMarkSize(clampTo(MARK_SIZE));
        },
    });

    // The history list and the names Undo and Redo show.
    const openedAs = (src: string): HistoryStepName => {
        if (src === sampleImage) return { kind: 'sample' };
        const file = importedFileFor(src);
        if (!file) return { kind: 'start' };
        return file instanceof File && file.name
            ? { kind: 'opened', values: { name: file.name } }
            : { kind: 'openedImage' };
    };
    const historyRows = () => historyTimeline({ past, current: imageSrc, future, openedAs });
    /** The edit between two neighboring images, when it is known. */
    const editName = (src: string | null | undefined, previous: string | null | undefined) => {
        if (!src || !previous) return undefined;
        const { kind } = historyStepName(src, previous);
        return kind === 'edit' ? undefined : t(`workspace:history.action.${kind}`);
    };
    // The image history starts from, for the compare button. Only the preview reads it.
    const originalSrc = past[0];
    const originalImage = useMemo(() => {
        if (!originalSrc || isPendingStep(originalSrc) || !imageSrc) return null;
        const sequence = [...past, imageSrc];
        return {
            src: originalSrc,
            file: importedFileFor(originalSrc),
            steps: sequence
                .slice(1)
                .map(
                    (src, index) =>
                        grownCanvasFor(src) ??
                        pendingStep(src)?.step ??
                        historyStepFor(src, sequence[index])
                ),
        };
    }, [originalSrc, past, imageSrc, importedFileFor]);

    const historyNoticeMessage = (notice: HistoryNotice) => {
        if (notice.kind === 'unreadable')
            return t('workspace:history.unreadable', { steps: notice.count });
        if (notice.kind === 'failed') return t('workspace:history.failed', { steps: notice.count });
        return notice.version
            ? t('workspace:history.mismatch', { version: notice.version })
            : t('workspace:history.mismatchUnknown');
    };
    const imageImportErrorMessage = (error: ImageImportError) => {
        if (error.kind === 'notImage') return t('app.uploadImage');
        if (error.kind === 'unsupportedFormat') {
            return t('app.unsupportedFormat', { name: error.name, format: error.format });
        }
        if (error.kind === 'dataFile') {
            if (error.fileKind === 'project') return t('app.dataFileProject', { name: error.name });
            if (error.fileKind === 'profile') return t('app.dataFileProfile', { name: error.name });
            return t('app.dataFilePalette', { name: error.name });
        }
        if (error.kind === 'tooLarge') {
            const values = {
                name: error.name,
                width: error.width,
                height: error.height,
                maxSize: `${error.maxSquareSide}×${error.maxSquareSide}`,
            };
            return error.keptImage
                ? t('app.imageTooLarge', values)
                : t('app.imageTooLargeNoImage', values);
        }
        return error.keptImage
            ? t('app.imageDecodeFailed', { name: error.name })
            : t('app.imageDecodeFailedNoImage', { name: error.name });
    };

    // splitter & layout management preserved below

    // wheel/pan handled in CanvasPreview
    // startPan handled in CanvasPreview
    // resize observer handled by CanvasPreview; keep for layout redraw hook
    // Layout splitter state
    const layoutRef = useRef<HTMLDivElement | null>(null);

    const touchUpPaletteColors = useMemo(
        () =>
            Array.from(
                new Set(swatches.filter((swatch) => swatch.a !== 0).map((swatch) => swatch.hex))
            ),
        [swatches]
    );

    // Image colors highlight, merge preview, and pick-from-image, shared by the panel and canvas.
    const imageColorToolsAvailable =
        mode === '2d' &&
        !workspaceCovered &&
        !processingActive &&
        !imageActions.editsPaused &&
        !strokesPaused &&
        !isCropMode &&
        !!imageSrc;
    const swatchInspector = useSwatchInspector({
        swatches,
        imageCanvas,
        pixelCount: imageDimensions ? imageDimensions.width * imageDimensions.height : undefined,
        enabled: imageColorToolsAvailable,
        // Also while the colors are recounted after an edit: the popover can't show until then.
        busy: swatchRemapping || swatchesLoading,
    });
    // Closest reference filaments per image color, previewed on the canvas until applied.
    // Only the downloaded supplier palettes' colors matter: saving or editing another palette
    // keeps the same catalog, so the matcher's choices and notes stay as they are.
    const filamentCatalogKey = JSON.stringify(
        referenceFilamentsFromPalettes(paletteManager.customPalettes)
    );
    const filamentCatalog = useMemo(
        () => JSON.parse(filamentCatalogKey) as ReferenceFilament[],
        [filamentCatalogKey]
    );
    const filamentMatch = useFilamentMatch({
        catalog: filamentCatalog,
        imageCanvas,
        enabled: imageColorToolsAvailable,
        busy: swatchRemapping || swatchesLoading,
        previewPaused: !!(touchUpTool || shapeEdgeTool),
    });
    const swatchInspectorBusy =
        swatchInspector.pickActive || !!swatchInspector.selected || !!swatchInspector.group;
    const resetSwatchInspector = swatchInspector.reset;
    // Touch-up tools and Image colors picking both take left clicks on the canvas: one at a time.
    // So do the shape-edge tools, which also show their own preview on the canvas.
    useEffect(() => {
        if (!swatchInspectorBusy) return;
        setTouchUpTool(null);
        setShapeEdgeTool(null);
    }, [swatchInspectorBusy]);

    const handleTouchUpToolChange = (nextTool: TouchUpTool | null) => {
        if (!imageSrc || !imageActions.beginEdit()) return;
        if (nextTool) {
            resetSwatchInspector();
            setShapeEdgeTool(null);
        }
        if (nextTool === 'mark') setMarkErase(false);
        setTouchUpTool(nextTool);
    };
    const openMarkTool = () => {
        if (isCropMode) imageActions.cancelCrop();
        handleModeChange('2d');
        handleTouchUpToolChange('mark');
    };

    const handleShapeEdgeToolChange = (nextTool: ShapeEdgeTool | null) => {
        if (nextTool && (!imageSrc || !imageActions.beginEdit())) return;
        if (nextTool) {
            resetSwatchInspector();
            setTouchUpTool(null);
        }
        setShapeEdgeTool(nextTool);
    };

    const projectMenuRef = useRef<ProjectMenuHandle>(null);
    // A dropped project waits for whatever still holds the workspace, such as a leaving crop.
    const [droppedProject, setDroppedProject] = useState<File | null>(null);
    useEffect(() => {
        if (!droppedProject || projectBlocked) return;
        setDroppedProject(null);
        projectMenuRef.current?.openFile(droppedProject);
    }, [droppedProject, projectBlocked]);
    /** An image from outside the workspace; it opens in 2D, where import progress and errors show. */
    const openImageFile = (file: File) => {
        // Saving the current project, which the question offers, waits for crop to end.
        if (isCropMode) imageActions.cancelCrop();
        if (mode !== '2d') handleModeChange('2d');
        void requestNewImage({ kind: 'file', file });
    };
    const openDroppedFile = async (file: File) => {
        const kind = kromacutDataFileKind(file.name);
        if (kind !== 'project' && kind !== 'profile') return openImageFile(file);
        if (isCropMode) imageActions.cancelCrop();
        if (kind === 'project') return setDroppedProject(file);
        const id = -++droppedProfiles.current;
        const content = await file.text().catch(() => null);
        setDroppedProfile({ id, name: file.name, kind, content, error: null });
    };
    // Quantize and dedither commit their result through image history, which cancels a pending
    // import, and a build or export still reads the current image, so refuse files until they
    // finish rather than drop one silently.
    // Recovery brings back an image that a new one must ask about first.
    const filesEnabled =
        !workspaceCovered &&
        !recoveringImage &&
        !imageEditBusy &&
        !resizing &&
        !threeDBuildBusy &&
        !buildAnalyzing &&
        !exportingSTL;
    const fileDragOver = useWindowFileDrop({
        enabled: filesEnabled,
        onFile: (file) => void openDroppedFile(file),
    });
    useImagePaste({ enabled: filesEnabled, onFile: openImageFile });
    usePreventFileNavigation();
    // A file from the landing page opens like a dropped one, once the workspace can take it.
    useEffect(() => {
        const file = filesEnabled && takeHandedOverFile();
        if (file) void openDroppedFile(file);
    });
    const capturePicture = useCallback(
        (options: PictureOptions) => threeDViewRef.current?.capturePicture(options) ?? null,
        []
    );
    const {
        onExportImage,
        onCopyImage,
        onSavePicture,
        onExportStl,
        onExport3MF,
        onOpenInSlicer,
        onSwatchApply,
        onSwatchMerge,
        onApplyColorReplacements,
    } = useAppHandlers({
        beginExclusiveEdit: imageActions.beginProcessingEdit,
        endExclusiveEdit: imageActions.endProcessingEdit,
        canvasPreviewRef,
        capturePicture,
        imageSrc,
        invalidate,
        setImage,
        setExportingSTL,
        setExportProgress,
        setExportStep,
        exportingSTL,
        threeDBuildBusy,
        stlUnavailable: builtModelStlUnavailable,
        exportObjectToStlBlob: exportBuiltModelStl,
        exportObjectTo3MFBlob: (obj, onProgress, onZipProgress) =>
            exportBuiltModel3mf(obj, {
                ...export3mfOptionsFromState(
                    builtModelState,
                    effectiveFilamentSwaps(buildSettings),
                    builtThreeDState
                        ? followLibrary(
                              builtThreeDState.filaments,
                              keptResults.builtLibrary
                          )(loadFilamentLibrary())
                        : undefined
                ),
                printProfile:
                    buildSettings.printProfile &&
                    currentProfileSettings(buildSettings.printProfile.settings, buildSettings),
                onProgress,
                onZipProgress,
            }),
        onModelExported: handleModelExported,
        onSwatchRemapBusyChange: setSwatchRemapping,
    });
    const downloadNoteShown = downloadNote !== null && mode === '3d' && !workspaceCovered;
    const slicerChoice = useSlicerChoice(onOpenInSlicer);
    useExportFocus(exportingSTL, exportOverlayRef, downloadMenuButtonRef);

    // In 3D with Results, the actions join the view switch in a header row that wraps,
    // instead of floating over it.
    const modeTabs = <ModeTabs mode={mode} onChange={handleModeChange} />;
    const projectMenu = (
        <ProjectMenu
            ref={projectMenuRef}
            placement={phone ? 'sidebar' : 'header'}
            disabled={projectBlocked}
            shortcuts={!workspaceCovered}
            canSave={!!imageCanvas}
            unsaved={unsavedProject.unsaved}
            name={project.name}
            onNameChange={project.setName}
            onNew={() => void requestNewImage({ kind: 'empty' })}
            onOpenProjects={openProjects}
            onSave={saveProject}
            onRestore={project.restore}
            folder={projectFolder.folder?.shelf.label ?? null}
            onChooseFolder={projectFolder.choose}
        />
    );
    const previewActions = (
        <PreviewActions
            placement={previewSwitchShown ? 'inline' : 'overlay'}
            mode={mode}
            canUndo={canUndo && !imageEditBusy}
            canRedo={canRedo && !imageEditBusy}
            isCropMode={isCropMode}
            imageAvailable={!!imageSrc && !imageEditBusy}
            hasImage={!!imageSrc || recoveringImage}
            hasValidCropSelection={hasValidCropSelection && !strokesPaused}
            exportingSTL={exportingSTL}
            exportProgress={exportProgress}
            onUndo={() => stepInHistory('undo')}
            onRedo={() => stepInHistory('redo')}
            undoName={editName(imageSrc, past.at(-1))}
            redoName={editName(future.at(-1), imageSrc)}
            historyRows={historyRows}
            onHistoryJump={(offset) => void jumpInHistory(offset)}
            onEnterCrop={enterCrop}
            cropShape={cropShape}
            onCropShapeChange={setCropShape}
            onTurnImage={(turn) => void turnImage(turn)}
            onTrimCrop={
                hasEmptyEdges
                    ? () => {
                          // A fixed shape could cut into the visible pixels.
                          setCropShape('free');
                          canvasPreviewRef.current?.trimCropSelection();
                      }
                    : undefined
            }
            canvasBackground={canvasBackground}
            onSaveCrop={imageActions.saveCrop}
            onCancelCrop={imageActions.cancelCrop}
            onCanvasBackgroundChange={chooseBackground}
            showHistogram={showHistogram}
            onToggleHistogram={() => histogramPreference.save(!showHistogram)}
            onPickFile={() => inputRef.current?.click()}
            pickFileDisabled={imageEditBusy}
            onClear={() => {
                setFocusStartScreen(true);
                void clearImage();
            }}
            onExportImage={onExportImage}
            onCopyImage={onCopyImage}
            onExportStl={onExportStl}
            onExport3MF={onExport3MF}
            onOpenInSlicer={isTauri() ? slicerChoice.onOpenInSlicer : undefined}
            savedSlicerName={
                slicerChoice.preference?.kind === 'app'
                    ? slicerChoice.preference.app.name
                    : undefined
            }
            onChooseSlicer={slicerChoice.preference ? slicerChoice.onChooseSlicer : undefined}
            downloadMenuButtonRef={downloadMenuButtonRef}
            pickFileButtonRef={pickFileButtonRef}
            onSavePicture={onSavePicture}
            pictureDisabled={!modelReady || threeDBuildBusy}
            resultsShown={reportShown}
            stlUnavailable={builtModelStlUnavailable}
            modelExportDisabled={!builtModelValid || threeDBuildBusy}
            inert={mode === '3d' && threeDBuildBusy}
            isOrtho={isOrtho}
            previewRenderMode={previewRenderMode}
            onPreviewRenderModeChange={(next) => {
                setPreviewRenderMode(next);
                savePreviewRenderMode(next);
            }}
            reliefScale={reliefScale}
            onReliefScaleChange={setReliefScale}
            autoPaintEnabled={builtThreeDState !== null && builtModelAutoPaint}
            previewColorMode={previewColorMode}
            onPreviewColorModeChange={(next) => {
                setPreviewColorMode(next);
                savePreviewColorMode(next);
            }}
            touchUpTool={touchUpTool}
            onTouchUpToolChange={handleTouchUpToolChange}
            touchUpColor={touchUpColor}
            onTouchUpColorChange={setTouchUpColor}
            touchUpBrushSize={touchUpBrushSize}
            onTouchUpBrushSizeChange={setTouchUpBrushSize}
            touchUpFillTolerance={touchUpFillTolerance}
            onTouchUpFillToleranceChange={setTouchUpFillTolerance}
            touchUpTextSize={touchUpTextSize}
            onTouchUpTextSizeChange={setTouchUpTextSize}
            touchUpTextStyle={touchUpTextStyle}
            onTouchUpTextStyleChange={setTouchUpTextStyle}
            markSize={markSize}
            onMarkSizeChange={setMarkSize}
            markErase={markErase}
            onMarkEraseChange={setMarkErase}
            hasMarks={!!importantArea && !newEditsBlocked}
            onClearMarks={() => canvasPreviewRef.current?.clearImportantArea?.()}
            paletteColors={touchUpPaletteColors}
            mostUsedColors={toolColors}
            shapeEdgeTool={shapeEdgeTool}
            onShapeEdgeToolChange={handleShapeEdgeToolChange}
            shapeEdgeOptions={
                shapeEdgeTool === 'border' ? (
                    <BorderToolOptions
                        border={borderTool}
                        disabled={newEditsBlocked || imageCanvasLoading}
                        onCancel={closeShapeEdgeTool}
                    />
                ) : shapeEdgeTool === 'round-edges' ? (
                    <RoundEdgesToolOptions
                        round={roundEdgesTool}
                        disabled={newEditsBlocked || imageCanvasLoading}
                        onCancel={closeShapeEdgeTool}
                    />
                ) : null
            }
            onToggleCamera={() =>
                setIsOrtho((v) => {
                    const next = !v;
                    saveCameraMode(next);
                    return next;
                })
            }
        />
    );

    const modelOutdated = autoPaintPaneStatus.modelOutdated;
    const modelChips =
        mode === '3d' &&
        autoPaintPaneStatus.autoPaintActive &&
        (modelOutdated || restoreNote || keptResults.canKeep) ? (
            <div className="flex flex-wrap items-center gap-2">
                {modelOutdated && (
                    <ModelOutdatedChip
                        changes={autoPaintPaneStatus.outdatedBy}
                        hasResult={autoPaintPaneStatus.hasResult}
                        canRebuild={autoPaintPaneStatus.canRebuild}
                        onRebuild={requestRebuild}
                    />
                )}
                {restoreNote && (
                    <RestoredResultChip
                        planChanged={restoreNote.planChanged}
                        onUndo={keptResults.undoApply}
                    />
                )}
                {keptResults.canKeep && !(restoreNote && keptResults.currentKept) && (
                    <KeepResultChip
                        kept={!!keptResults.currentKept}
                        keeping={keptResults.keeping}
                        failed={keptResults.keepFailed}
                        full={keptResults.full}
                        onKeep={() => void keptResults.keep()}
                    />
                )}
            </div>
        ) : undefined;

    return (
        <BuildSettingsContext.Provider value={buildSettingsStore}>
            <div className="box-border text-inherit font-sans flex flex-col flex-1 min-w-0 max-w-full min-h-0 h-screen w-full">
                <Header
                    modeTabs={modeTabs}
                    saveProject={
                        imageCanvas && !projectBlocked
                            ? () => saveProject({ elsewhere: true })
                            : undefined
                    }
                    project={phone ? undefined : projectMenu}
                    notifications={notifications}
                    docsOpen={workspaceCovered}
                    onBackToApp={backToApp}
                    actionSearch={
                        <ActionSearch
                            has={{
                                image: !!imageSrc,
                                model: finishedModel,
                                view: mode === '2d' || finishedModel,
                                autoPaintModel: finishedModel && builtModelAutoPaint,
                                // Known only once the 3D controls are there.
                                results: mode === '2d' || autoPaintPaneStatus.available,
                                edit: originalImage !== null || !isAllDefault(adjustments),
                            }}
                            onShowWorkspace={(next = mode) => {
                                backToApp();
                                // The same mode keeps its full screen.
                                if (next !== mode) handleModeChange(next);
                            }}
                        />
                    }
                    onOpenDocs={openDocs}
                    projectFolder={projectFolder}
                    slicer={
                        isTauri()
                            ? {
                                  preference: slicerChoice.preference,
                                  onChange: slicerChoice.onChangeSavedSlicer,
                                  onForget: slicerChoice.onForgetSlicer,
                              }
                            : undefined
                    }
                />
                {projectsShown && !projectFolder.loading && (
                    <ProjectsPage
                        projectFolder={projectFolder}
                        saves={project.saves}
                        blocked={projectBlocked}
                        opening={openingProject}
                        openProblem={openProblem}
                        onDismissProblem={() => setOpenProblem(null)}
                        isOwnFile={project.isOwnFile}
                        onOpen={(source) => void requestNewImage({ kind: 'project', source })}
                        onOpenFile={() => {
                            backToApp();
                            projectMenuRef.current?.pickFile();
                        }}
                        onNew={() => void requestNewImage({ kind: 'empty' })}
                        onFileChanged={project.fileChanged}
                    />
                )}
                {docsOpen && (
                    <div className="flex flex-1 min-h-0 w-full">
                        <Suspense
                            fallback={
                                <main className="flex flex-1 flex-col items-center justify-center p-6">
                                    <p role="status">{t('public:docs.loading')}</p>
                                </main>
                            }
                        >
                            <DocsPage />
                        </Suspense>
                    </div>
                )}
                <div
                    className={`${workspaceCovered ? 'hidden' : 'flex'} flex-1 min-h-0 w-full`}
                    data-workspace-covered={workspaceCovered || undefined}
                    ref={layoutRef}
                >
                    <ResizableSplitter
                        defaultSize={30}
                        minSize={20}
                        maxSize={50}
                        // On phones the start card needs the room the hidden controls would keep.
                        className={
                            showStartScreen
                                ? 'max-sm:[&>:first-child]:min-h-0'
                                : phonePreviewHeight !== null
                                  ? 'max-sm:[&>:first-child]:min-h-40'
                                  : ''
                        }
                        secondOnly={previewOnly}
                    >
                        <aside className="h-full w-full bg-sidebar border-r border-border flex flex-col min-h-0">
                            {phone && projectMenu}
                            <div
                                className={cn(
                                    'space-y-2 border-b border-border px-4 py-1 sm:p-4 sm:pr-[25px] sm:pb-2',
                                    showStartScreen || previewOnly ? 'max-sm:hidden' : ''
                                )}
                            >
                                <div className="max-sm:hidden">{modeTabs}</div>
                                <SidebarCardNav
                                    scrollerRef={sidebarRef}
                                    mode={mode}
                                    paintMode={buildSettings.paintMode}
                                    disabled={showStartScreen}
                                />
                            </div>
                            {/* Anchor absolute screen-reader labels inside the scroller so they
                                cannot extend the document below the workspace. */}
                            {/* No scroll anchoring while over the image colors: their readout comes and
                                goes below them, and anchoring moved them from under the pointer. */}
                            <div
                                className={`relative flex-1 overflow-auto p-4 has-[[data-swatch-anchor]:hover]:[overflow-anchor:none] ${previewOnly ? 'hidden' : ''}`}
                                data-testid="workspace-sidebar"
                                ref={sidebarRef}
                            >
                                {/* Always mounted, so 3D's Choose image can open it too. */}
                                <input
                                    ref={inputRef}
                                    type="file"
                                    accept="image/*"
                                    disabled={imageEditBusy}
                                    data-testid="image-file-input"
                                    onChange={(e) => {
                                        const file = e.currentTarget.files?.[0];
                                        // Allow choosing this same source again after
                                        // cropping, resizing, or other image edits.
                                        e.currentTarget.value = '';
                                        if (file) openImageFile(file);
                                    }}
                                    className="hidden-file-input"
                                />
                                {mode === '2d' && (
                                    <>
                                        {/* Until an image is loaded, the panels that need one are faded
                                        and out of the Tab order, so focus goes to Choose image.
                                        Reduce colors stays usable for managing palettes. */}
                                        <fieldset
                                            // Phones show only the start card until then.
                                            className={`space-y-4 min-w-0 ${awaitingImage ? 'max-sm:hidden' : ''}`}
                                            disabled={newEditsBlocked}
                                        >
                                            <div className={needsImage} inert={awaitingImage}>
                                                <AdjustmentsPanel
                                                    disabled={newEditsBlocked}
                                                    // The panels here count separately, so equal numbers must not
                                                    // share a key: React would keep a stale copy.
                                                    key={`adjustments-${adjustmentsEpoch}`}
                                                    defs={SLIDER_DEFS}
                                                    initial={adjustments}
                                                    onCommit={(vals) => {
                                                        // A panel replaced by Apply or Open project
                                                        // may commit on unmount; its values are stale.
                                                        if (
                                                            adjustmentsEpoch !==
                                                            adjustmentsEpochRef.current
                                                        )
                                                            return;
                                                        if (
                                                            imageActions.areEditsPaused() ||
                                                            !imageActions.beginEdit()
                                                        )
                                                            return;
                                                        setTouchUpTool(null);
                                                        setAdjustments(vals);
                                                        // schedule a redraw
                                                        requestAnimationFrame(() =>
                                                            canvasPreviewRef.current?.redraw()
                                                        );
                                                    }}
                                                    onLive={followSliders}
                                                    onBake={imageActions.bakeAdjustments}
                                                    getAutoLight={() => {
                                                        const pixels =
                                                            imageCanvas &&
                                                            sampleCanvasPixels(imageCanvas, 512);
                                                        return pixels && autoLight(pixels);
                                                    }}
                                                    image={imageCanvas}
                                                />
                                                <ImageResizePanel
                                                    key={`resize-${workspaceEpoch}`}
                                                    imageDimensions={imageDimensions}
                                                    disabled={imageToolDisabled}
                                                    onApply={resizeImage}
                                                />
                                                <DeditherPanel
                                                    beginEdit={
                                                        imageActions.beginSettledProcessingEdit
                                                    }
                                                    canvasRef={canvasPreviewRef}
                                                    image={imageCanvas}
                                                    onApplyResult={imageActions.commitBaked}
                                                    adjustments={adjustments}
                                                    onWorkingChange={
                                                        imageActions.onDeditherWorkingChange
                                                    }
                                                    onStepChange={setProcessingStep}
                                                    onProgress={(value) => {
                                                        setProcessingProgress(clampProgress(value));
                                                    }}
                                                />
                                            </div>
                                            <ControlsPanel
                                                // finalColors controls postprocessing result count
                                                finalColors={finalColors}
                                                onFinalColorsChange={(n) => {
                                                    setFinalColors(n);
                                                    // changing the final colors should switch to auto palette
                                                    setSelectedPalette('auto');
                                                }}
                                                algorithm={algorithm}
                                                setAlgorithm={setAlgorithm}
                                                onApply={(chosen) =>
                                                    applyQuantize(canvasPreviewRef, chosen)
                                                }
                                                compareImage={imageCanvas}
                                                disabled={imageToolDisabled}
                                                applying={isQuantizing}
                                                checkedPaletteColors={checkedPaletteColors}
                                                keepDetail={keepDetail}
                                                onKeepDetailChange={setKeepDetail}
                                                paletteGap={visiblePaletteGap(paletteGap, {
                                                    imageSrc,
                                                    paletteIds: selectedPaletteIds,
                                                    colors: checkedPaletteColors,
                                                })}
                                                onReset={() => {
                                                    setFinalColors(16);
                                                    setAlgorithm('kmeans');
                                                    setSelectedPalette('auto');
                                                    setKeepDetail(false);
                                                }}
                                                paletteManager={paletteManager}
                                                imageColors={imageColorsByUse}
                                                paletteEditorOpen={paletteEditorOpen}
                                                onPaletteEditorOpenChange={setPaletteEditorOpen}
                                            />
                                            <div className={needsImage} inert={awaitingImage}>
                                                <SwatchesPanel
                                                    swatches={swatches}
                                                    loading={swatchesLoading}
                                                    cap={SWATCH_CAP}
                                                    pixelCount={
                                                        imageDimensions
                                                            ? imageDimensions.width *
                                                              imageDimensions.height
                                                            : undefined
                                                    }
                                                    inspector={swatchInspector}
                                                    onSwatchMerge={onSwatchMerge}
                                                    onSwatchApply={onSwatchApply}
                                                    filamentMatch={filamentMatch}
                                                    onApplyFilaments={onApplyColorReplacements}
                                                    onSaveFilamentPalette={(name, colors, names) =>
                                                        // Saved for later: the checked palettes and
                                                        // color count stay as they are.
                                                        paletteManager.handleCreatePalette(
                                                            name,
                                                            colors,
                                                            undefined,
                                                            names,
                                                            { select: false }
                                                        )
                                                    }
                                                >
                                                    <ColorCleanupActions cleanup={colorCleanup} />
                                                </SwatchesPanel>
                                                <ToolsCard>
                                                    <ThresholdPanel
                                                        open={thresholdEditorOpen}
                                                        onOpenChange={setThresholdEditorOpen}
                                                        disabled={
                                                            isCropMode ||
                                                            newEditsBlocked ||
                                                            isImporting
                                                        }
                                                        imageSrc={imageSrc}
                                                        imageLoading={imageCanvasLoading}
                                                        imageColors={swatches
                                                            .filter(
                                                                (swatch) =>
                                                                    swatch.a > 0 &&
                                                                    !swatch.isTransparent
                                                            )
                                                            .map((swatch) => swatch.hex)}
                                                        imageColorsLoading={swatchesLoading}
                                                        capture={
                                                            imageActions.captureThresholdSnapshot
                                                        }
                                                        render={renderThreshold}
                                                        palettes={allPalettes}
                                                        onApply={imageActions.commitAdjustedImage}
                                                    />
                                                    <NozzlePreviewPanel
                                                        canvasRef={canvasPreviewRef}
                                                        imageSrc={imageSrc}
                                                        adjustments={adjustments}
                                                        getPixelSizeMm={getPrintPixelSizeMm}
                                                        getLineWidthMm={getProfileLineWidthMm}
                                                        imageSize={imageDimensions}
                                                        disabled={imageToolDisabled}
                                                        onApplyMerge={(settings) =>
                                                            void imageActions.mergeNarrowRegions(
                                                                settings
                                                            )
                                                        }
                                                    />
                                                </ToolsCard>
                                            </div>
                                        </fieldset>
                                    </>
                                )}
                                {mode === '3d' && !hasMountedThreeDControls && (
                                    <div className="flex min-h-32 items-center justify-center text-sm text-muted-foreground">
                                        {t('app.preparingControls')}
                                    </div>
                                )}
                                {hasMountedThreeDControls && (
                                    <div className={mode === '3d' ? undefined : 'hidden'}>
                                        <ThreeDControls
                                            active={mode === '3d'}
                                            swatches={swatches}
                                            swatchesLoading={swatchesLoading}
                                            imageSrc={imageSrc}
                                            imageCanvas={imageCanvas}
                                            imageDimensions={imageDimensions}
                                            importantArea={importantArea}
                                            onMarkImportantArea={openMarkTool}
                                            builtState={builtThreeDState}
                                            builtModelShown={builtModelShown}
                                            builtFillerSummary={builtFillerSummary}
                                            // A changed image outdates the model they measure.
                                            builtFilamentVolumes={
                                                builtThreeDState && builtFilamentVolumes
                                            }
                                            onChange={handleThreeDStateChange}
                                            persisted={threeDState}
                                            desktopProfileFile={
                                                desktopFile?.kind === 'profile' &&
                                                desktopFile.content !== null
                                                    ? desktopFile
                                                    : null
                                            }
                                            onDesktopFileFinished={finishDesktopFile}
                                            calibrationDialogOpen={calibrationDialogOpen}
                                            onCalibrationDialogOpenChange={setCalibrationDialogOpen}
                                            profileSaveNewOpen={profileSaveNewOpen}
                                            onProfileSaveNewOpenChange={setProfileSaveNewOpen}
                                            profileRenameOpen={profileRenameOpen}
                                            onProfileRenameOpenChange={setProfileRenameOpen}
                                            onFilamentEditingChange={setFilamentEditing}
                                            resultsContainer={resultsHost}
                                            onAutoPaintStatusChange={setAutoPaintPaneStatus}
                                            rebuildRequest={rebuildRequest}
                                            restoreRequest={keptResults.restoreRequest}
                                            onRestoreStart={keptResults.onRestoreStart}
                                            onShowResults={showResults}
                                            onChooseImage={
                                                recoveringImage
                                                    ? undefined
                                                    : () => inputRef.current?.click()
                                            }
                                            modelReady={finishedModel}
                                            onDownload3mf={onExport3MF}
                                            exporting={exportingSTL}
                                            instructionsRequest={instructionsRequest}
                                            onShowLayer={showLayer}
                                            onAnalyzingChange={setBuildAnalyzing}
                                            forgetColorHeights={newProjects}
                                        />
                                    </div>
                                )}
                            </div>
                        </aside>
                        <main
                            className={`relative h-full w-full bg-canvas flex flex-col min-h-0 ${previewOnly ? '' : 'max-sm:h-auto'}`}
                            data-testid="image-dropzone"
                            aria-busy={isImporting}
                        >
                            <div
                                // Keep the phone preview the same height when tool settings open below it.
                                // The start card has its own height; an empty canvas would push it down.
                                className={cn(
                                    'flex-1 relative min-h-0 w-full',
                                    !previewOnly && 'max-sm:flex-none',
                                    showStartScreen
                                        ? 'max-sm:[&>[data-testid=canvas-preview]]:hidden'
                                        : !previewOnly && 'max-sm:h-[var(--phone-preview)]',
                                    mode === '2d' && !awaitingImage && 'max-sm:pt-[49px]'
                                )}
                                style={
                                    {
                                        '--phone-preview': phonePreviewCss(phonePreviewHeight),
                                    } as React.CSSProperties
                                }
                            >
                                {mode === '3d' && !hasMountedThreeDControls && (
                                    <ProgressOverlay
                                        title={WORKSPACE_PROGRESS.title}
                                        stepLabel={WORKSPACE_PROGRESS.stepLabel}
                                        progress={0}
                                        indeterminate
                                    />
                                )}
                                {mode === '2d' && (
                                    <>
                                        <CanvasPreview
                                            ref={canvasPreviewRef}
                                            imageSrc={imageSrc}
                                            imageCanvas={imageCanvas}
                                            imageLoading={imageCanvasLoading}
                                            workspaceEpoch={workspaceEpoch}
                                            isCropMode={isCropMode}
                                            background={canvasBackground}
                                            adjustments={adjustments}
                                            onCropSelectionChange={setHasValidCropSelection}
                                            cropShape={cropShape}
                                            original={originalImage}
                                            printSizeMm={printSizeMm}
                                            pixelSizeMm={buildSettings.pixelSize}
                                            pixelGrid={pixelGrid}
                                            onPixelGridChange={pixelGridPreference.save}
                                            fullScreen={canvasFullScreen}
                                            onFullScreenChange={setCanvasFullScreen}
                                            touchUpTool={touchUpTool}
                                            touchUpDisabled={processingActive || swatchRemapping}
                                            touchUpPaused={
                                                imageActions.editsPaused || strokesPaused
                                            }
                                            isTouchUpLocked={imageActions.isProcessingLocked}
                                            touchUpColor={touchUpColor}
                                            touchUpBrushSize={
                                                touchUpTool === 'mark' ? markSize : touchUpBrushSize
                                            }
                                            touchUpFillTolerance={touchUpFillTolerance}
                                            touchUpTextSize={touchUpTextSize}
                                            touchUpTextStyle={touchUpTextStyle}
                                            importantArea={importantArea}
                                            markErase={markErase}
                                            onImportantAreaCommit={commitImportantArea}
                                            onTouchUpCommit={imageActions.commitTouchUp}
                                            onTouchUpPickColor={(hex) => {
                                                setTouchUpColor(hex);
                                                setTouchUpTool('brush');
                                            }}
                                            onTouchUpExit={() => setTouchUpTool(null)}
                                            // Touch-up strokes draw on the live image, not a highlight.
                                            swatchView={
                                                touchUpTool || shapeEdgeTool
                                                    ? null
                                                    : swatchInspector.canvasView
                                            }
                                            // Image colors, which a pick opens, is hidden in full screen.
                                            swatchPick={
                                                borderTool.canvasPick ??
                                                (canvasFullScreen
                                                    ? null
                                                    : swatchInspector.canvasPick)
                                            }
                                            colorPreview={filamentMatch.canvasPreview}
                                            toolPreview={
                                                borderTool.canvasPreview ??
                                                roundEdgesTool.canvasPreview
                                            }
                                            captionPlacement={shapeEdgeTool ? 'bottom' : 'top'}
                                            histogram={
                                                showHistogram &&
                                                imageCanvas && (
                                                    <CanvasHistogram
                                                        ref={histogramRef}
                                                        image={imageCanvas}
                                                        adjustments={adjustments}
                                                        toolOptionsOpen={
                                                            isCropMode ||
                                                            !!touchUpTool ||
                                                            !!shapeEdgeTool
                                                        }
                                                    />
                                                )
                                            }
                                        />
                                        {/* Hidden while a stored session is restored, so it never flashes. */}
                                        {showStartScreen && (
                                            <ImageStartScreen
                                                disabled={processingActive || isImporting}
                                                openProjectDisabled={projectBlocked}
                                                onChooseImage={() => inputRef.current?.click()}
                                                onTrySample={() =>
                                                    void requestNewImage({ kind: 'sample' })
                                                }
                                                hasProjects={hasProjects}
                                                onOpenProject={() =>
                                                    hasProjects
                                                        ? openProjects()
                                                        : projectMenuRef.current?.pickFile()
                                                }
                                                focusOnMount={focusStartScreen}
                                                onFocused={() => setFocusStartScreen(false)}
                                            />
                                        )}
                                        {(isImporting || recoveringImage) && (
                                            <div
                                                role="status"
                                                data-testid="image-import-busy"
                                                className="pointer-events-none absolute bottom-4 right-4 z-40 flex items-center gap-2 rounded-md bg-background/95 px-3 py-2 text-sm shadow-sm"
                                            >
                                                <Loader
                                                    className="h-4 w-4 animate-spin"
                                                    aria-hidden
                                                />
                                                {isImporting
                                                    ? t('app.checkingImage')
                                                    : t('app.restoringImage')}
                                            </div>
                                        )}
                                        {imageImportError && (
                                            <div
                                                role="alert"
                                                data-testid="image-import-error"
                                                // On the start screen the buttons sit at the bottom, so the error goes on top.
                                                className={`absolute ${!imageSrc && !recoveringImage ? 'top-4' : 'bottom-4'} left-4 right-4 z-30 flex items-start gap-3 rounded-md border border-destructive/50 bg-background/95 p-4 text-sm break-words`}
                                            >
                                                <div className="min-w-0 flex-1">
                                                    <p className="font-semibold text-destructive">
                                                        {t('app.imageImportFailed')}
                                                    </p>
                                                    <p className="mt-1 text-muted-foreground">
                                                        {imageImportErrorMessage(imageImportError)}
                                                    </p>
                                                </div>
                                                <Button
                                                    variant="ghost"
                                                    size="icon"
                                                    onClick={dismissImportError}
                                                    aria-label={t('app.dismissImageImportError')}
                                                    className="h-6 w-6 shrink-0 text-muted-foreground hover:text-foreground"
                                                >
                                                    <X className="h-4 w-4" />
                                                </Button>
                                            </div>
                                        )}
                                        {projectHistory.notice && (
                                            <div
                                                role="status"
                                                data-testid="history-notice"
                                                className="absolute bottom-4 left-4 right-4 z-30 flex items-start gap-3 rounded-md border border-amber-500/50 bg-background/95 p-4 text-sm break-words"
                                            >
                                                <p className="min-w-0 flex-1">
                                                    {historyNoticeMessage(projectHistory.notice)}
                                                </p>
                                                <Button
                                                    variant="ghost"
                                                    size="icon"
                                                    onClick={projectHistory.dismissNotice}
                                                    aria-label={t('workspace:history.dismiss')}
                                                    className="h-6 w-6 shrink-0 text-muted-foreground hover:text-foreground"
                                                >
                                                    <X className="h-4 w-4" />
                                                </Button>
                                            </div>
                                        )}
                                        {projectHistory.replayProgress && (
                                            <ProgressOverlay
                                                title={t('workspace:history.rebuildingTitle')}
                                                stepLabel={t('workspace:history.rebuildingStep')}
                                                progress={
                                                    projectHistory.replayProgress.done /
                                                    projectHistory.replayProgress.total
                                                }
                                                indeterminate={false}
                                            />
                                        )}
                                        {(isQuantizing || isDedithering || isCleaningColors) && (
                                            <ProgressOverlay
                                                title={t('messages:progress.processImage')}
                                                stepLabel={
                                                    processingStep.label ??
                                                    processingLabel ??
                                                    PROCESSING_LABEL
                                                }
                                                progress={processingProgress}
                                                indeterminate={processingIndeterminate}
                                            />
                                        )}
                                    </>
                                )}
                                {hasMountedThreeDControls && (
                                    <div
                                        className={`absolute inset-0 flex-col ${mode === '3d' ? 'flex' : 'hidden'}`}
                                    >
                                        {previewSwitchShown && (
                                            <div
                                                className="@container flex flex-shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border bg-background px-4 py-3 max-[420px]:gap-x-1.5 max-[375px]:px-2 max-[350px]:px-1"
                                                data-testid="preview-view-switch"
                                            >
                                                <PreviewPaneSwitch
                                                    value={
                                                        previewView === 'results' &&
                                                        !resultsAvailable
                                                            ? 'model'
                                                            : previewView
                                                    }
                                                    onChange={setPreviewView}
                                                    modelOutdated={
                                                        autoPaintPaneStatus.modelOutdated
                                                    }
                                                    resultsAvailable={resultsAvailable}
                                                    compareAvailable={!!selectedKept}
                                                />
                                                {previewActions}
                                            </div>
                                        )}
                                        <div className="relative min-h-0 flex-1">
                                            {/* Behind Results the model stays mounted but out of reach of
                                                keyboard and screen readers, and stops redrawing. */}
                                            <div
                                                className="absolute inset-0"
                                                id={PREVIEW_PANE_IDS.model}
                                                role={previewSwitchShown ? 'tabpanel' : undefined}
                                                aria-labelledby={
                                                    previewSwitchShown
                                                        ? PREVIEW_TAB_IDS.model
                                                        : undefined
                                                }
                                                inert={reportShown}
                                                aria-hidden={reportShown || undefined}
                                            >
                                                <ThreeDView
                                                    {...builtModelSettings}
                                                    handleRef={threeDViewRef}
                                                    // Manual mode has no header row for the toolbar.
                                                    floatingToolbar={!previewSwitchShown}
                                                    fullScreen={
                                                        modelFullScreen && !workspaceCovered
                                                    }
                                                    onFullScreenChange={setModelFullScreen}
                                                    imageSrc={builtModelValid ? imageSrc : null}
                                                    imageCanvas={
                                                        builtModelValid ? imageCanvas : null
                                                    }
                                                    rebuildSignal={threeDBuildSignal}
                                                    filaments={
                                                        builtModelAutoPaint
                                                            ? builtModelState.filaments
                                                            : undefined
                                                    }
                                                    autoPaintFilamentOrder={
                                                        builtModelState.autoPaintResult
                                                            ?.filamentOrder
                                                    }
                                                    printableFeaturePixels={
                                                        builtModelState.printableFeaturePixels
                                                    }
                                                    isOrtho={isOrtho}
                                                    // Flat Paint only once a build ran it.
                                                    flatPaint={builtFlatPaint}
                                                    previewRenderMode={previewRenderMode}
                                                    reliefScale={reliefScale}
                                                    onReliefScaleReset={() => setReliefScale(1)}
                                                    previewColorMode={previewColorMode}
                                                    onBuildStarted={handleBuildStarted}
                                                    onBuildFailed={handleBuildFailed}
                                                    onBuildingChange={setIsThreeDBuilding}
                                                    onBuildCanceled={handleBuildCanceled}
                                                    printerBed={
                                                        buildSettings.printProfile?.settings.bed
                                                    }
                                                    buildOverlayHost={
                                                        compareShown ? buildOverlayHost : null
                                                    }
                                                    onBuildPercent={reportBuildPercent}
                                                    onModelReadyChange={handleModelReadyChange}
                                                    topRightAccessory={
                                                        imageCanvas ? (
                                                            <ModelImageInset
                                                                image={imageCanvas}
                                                                belowToolbar={!previewSwitchShown}
                                                            />
                                                        ) : undefined
                                                    }
                                                    onFillerSummary={setBuiltFillerSummary}
                                                    onFilamentVolumes={setBuiltFilamentVolumes}
                                                    active={mode === '3d' && !reportShown}
                                                    topLeftAccessory={modelChips}
                                                />
                                                {noVisiblePixels && (
                                                    <div
                                                        role="alert"
                                                        data-testid="no-visible-pixels"
                                                        className={cn(
                                                            'absolute left-4 right-4 z-10 rounded-md border border-destructive/50 bg-background/95 p-4 text-sm break-words',
                                                            // Below the floating 2D/3D toolbar.
                                                            previewSwitchShown
                                                                ? 'top-4'
                                                                : 'top-[4.25rem]'
                                                        )}
                                                    >
                                                        <p className="font-semibold text-destructive">
                                                            {t('app.nothingToPrint')}
                                                        </p>
                                                        <p className="mt-1 text-muted-foreground">
                                                            {t('app.noVisiblePixels')}
                                                        </p>
                                                    </div>
                                                )}
                                            </div>
                                            {/* Results stay mounted so their scroll position survives switching views. */}
                                            <div
                                                ref={setResultsHost}
                                                id={PREVIEW_PANE_IDS.results}
                                                role={previewSwitchShown ? 'tabpanel' : undefined}
                                                aria-labelledby={
                                                    previewSwitchShown
                                                        ? PREVIEW_TAB_IDS.results
                                                        : undefined
                                                }
                                                data-testid="autopaint-results-pane"
                                                className={`absolute inset-0 z-30 overflow-y-auto bg-background ${resultsShown ? '' : 'hidden'}`}
                                            />
                                            {compareShown && (
                                                <div
                                                    id={PREVIEW_PANE_IDS.compare}
                                                    role="tabpanel"
                                                    aria-labelledby={PREVIEW_TAB_IDS.compare}
                                                    className="absolute inset-0 z-30 overflow-y-auto bg-background"
                                                >
                                                    <CompareResults
                                                        kept={keptResults.kept}
                                                        selected={selectedKept}
                                                        onSelect={keptResults.select}
                                                        current={keptResults.current}
                                                        currentKept={keptResults.currentKept}
                                                        fromOtherImage={keptResults.fromOtherImage}
                                                        settings={buildSettings}
                                                        modelOutdated={modelOutdated}
                                                        canRebuild={autoPaintPaneStatus.canRebuild}
                                                        onRebuild={requestRebuild}
                                                        building={threeDBuildBusy || buildAnalyzing}
                                                        keeping={keptResults.keeping}
                                                        full={keptResults.full}
                                                        onKeep={() => void keptResults.keep()}
                                                        canUse={
                                                            !threeDBuildBusy &&
                                                            !buildAnalyzing &&
                                                            !exportingSTL &&
                                                            !!imageCanvas
                                                        }
                                                        onUse={applyKeptResult}
                                                        onRemove={keptResults.remove}
                                                    />
                                                </div>
                                            )}
                                            <div ref={setBuildOverlayHost} className="contents" />
                                            {isBuildStarting && (
                                                <ProgressOverlay
                                                    title={BUILD_START_PROGRESS.title}
                                                    stepLabel={BUILD_START_PROGRESS.stepLabel}
                                                    progress={0}
                                                    indeterminate
                                                />
                                            )}
                                            {exportingSTL && (
                                                <ProgressOverlay
                                                    focusRef={exportOverlayRef}
                                                    title={exportStep.title}
                                                    stepLabel={exportStep.stepLabel}
                                                    progress={exportProgress}
                                                    indeterminate={exportProgress <= 0}
                                                />
                                            )}
                                        </div>
                                    </div>
                                )}
                            </div>
                            {phone && !showStartScreen && !previewOnly && (
                                <PhonePreviewHandle
                                    value={phonePreviewHeight}
                                    onChange={changePhonePreviewHeight}
                                />
                            )}
                            {!previewSwitchShown && previewActions}
                        </main>
                    </ResizableSplitter>
                </div>

                {/* Build warning dialog */}
                <AlertDialog
                    open={buildWarning !== null}
                    onOpenChange={(open) => !open && cancelBuild()}
                >
                    <AlertDialogContent>
                        <AlertDialogHeader>
                            <AlertDialogTitle>{t('app.performanceWarning')}</AlertDialogTitle>
                            <AlertDialogDescription asChild>
                                <div className="space-y-2">
                                    <p>{t('app.slowBuild')}</p>
                                    <ul className="list-disc pl-5 space-y-1">
                                        {buildWarning?.warnings.map((w, i) => (
                                            <li key={i}>{translateMessage(w)}</li>
                                        ))}
                                    </ul>
                                    <p>{t('app.continue')}</p>
                                </div>
                            </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                            <AlertDialogCancel>{t('app.cancel')}</AlertDialogCancel>
                            <AlertDialogAction onClick={confirmBuild}>
                                {t('app.buildAnyway')}
                            </AlertDialogAction>
                        </AlertDialogFooter>
                        <CornerClose onClick={cancelBuild} />
                    </AlertDialogContent>
                </AlertDialog>

                {slicerChoice.chooser && (
                    <SlicerChooserDialog
                        preference={slicerChoice.preference}
                        missingSlicerName={slicerChoice.chooser.missingSlicerName}
                        saveOnly={slicerChoice.chooser.saveOnly}
                        fallbackFocusRef={downloadMenuButtonRef}
                        onConfirm={slicerChoice.onChooserConfirm}
                        onCancel={slicerChoice.onChooserCancel}
                    />
                )}
                {/* Bottom-right notices stack instead of covering each other. */}
                <div
                    className={cn(
                        'pointer-events-none fixed inset-x-0 bottom-0 z-50 flex max-h-dvh flex-col items-end gap-3 overflow-y-auto overscroll-contain p-4 sm:left-auto [&>*]:shrink-0',
                        // Clear of the 3D pane's Layer preview and fit button.
                        (downloadNoteShown ||
                            (starPromptOpen && mode === '3d' && !workspaceCovered)) &&
                            'sm:pb-28'
                    )}
                >
                    {notifications.enabled && !workspaceCovered && <AppNotificationCard />}
                    {starPromptOpen && downloadNote === null && (
                        <StarPrompt onClose={() => setStarPromptOpen(false)} />
                    )}
                    <DownloadNote
                        note={downloadNoteShown ? downloadNote : null}
                        onClose={() => setDownloadNote(null)}
                        onShowInstructions={showInstructions}
                    />
                    <SettingsNotSavedNote failed={buildSettingsStore.saveFailed} />
                    <RemovedImageNote
                        shown={canRestoreRemoved && !docsOpen}
                        onUndo={() => {
                            // The note goes with its button, so focus moves on to the image tools.
                            if (imageActions.restoreImage()) focusToolsAfterLoadRef.current = true;
                        }}
                        onClose={forgetRemoved}
                    />
                    {/* Update checker for Tauri desktop app */}
                    <UpdateChecker />
                </div>
                {fileDragOver && <DropOverlay />}
                {pendingNewImage && (
                    <UnsavedProjectDialog
                        busy={savingBeforeNewImage}
                        canSave={
                            !projectBlocked &&
                            !!imageCanvas &&
                            fitsProjectImage(imageCanvas.width, imageCanvas.height)
                        }
                        imageTooLarge={
                            !!imageCanvas &&
                            !fitsProjectImage(imageCanvas.width, imageCanvas.height)
                        }
                        onCancel={() => setPendingNewImage(null)}
                        onDiscard={() => {
                            setPendingNewImage(null);
                            startNewImage(pendingNewImage);
                        }}
                        onSave={async () => {
                            setSavingBeforeNewImage(true);
                            const request = openRequest.current;
                            try {
                                if (!(await saveProject())) return;
                                setPendingNewImage(null);
                                // Leaving the Projects page meanwhile dropped the project.
                                const left = request !== openRequest.current;
                                if (left && pendingNewImage.kind === 'project') return;
                                startNewImage(pendingNewImage);
                            } catch (error) {
                                console.warn('Project could not be saved', error);
                                const problem = projectProblem(error);
                                alert(
                                    problem
                                        ? t(`workspace:project.${problem}`)
                                        : failureText(
                                              t('workspace:project.error'),
                                              error,
                                              t as MessageTranslator
                                          )
                                );
                            } finally {
                                setSavingBeforeNewImage(false);
                            }
                        }}
                    />
                )}
                {project.changedFile && (
                    <ChangedProjectDialog onChoose={project.changedFile.answer} />
                )}
                {desktopFile &&
                    (desktopFile.content === null || failedPaletteFileId === desktopFile.id) && (
                        <DesktopFileDialog
                            name={desktopFile.name}
                            onDismiss={() => {
                                setFailedPaletteFileId(null);
                                finishDesktopFile(desktopFile.id);
                            }}
                        />
                    )}
            </div>
        </BuildSettingsContext.Provider>
    );
}

export default App;
