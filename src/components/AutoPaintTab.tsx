import { useTranslation } from 'react-i18next';
import { translateRuntimeMessage } from '../lib/runtimeMessages';
import React from 'react';
import { CollapsibleCard, DirtyDot } from '@/components/CollapsibleCard';
import { NumberInput, Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import {
    Plus,
    Trash2,
    Save,
    Download,
    Upload,
    FilePlus,
    Pencil,
    Loader2,
    FlaskConical,
} from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { TabsContent } from '@/components/ui/tabs';
import { InfoTip } from '@/components/ui/info-tip';
import {
    MAX_SEPARATION_MAX_DELTA_E,
    MIN_SEPARATION_MAX_DELTA_E,
    normalizeSeparationMaxDeltaE,
    type AutoPaintResult,
    type ColorSeparationReport,
} from '../lib/autoPaint';
import type {
    PaletteProofRecord,
    PaletteTargetResponse,
    StackMatrixCalibrationV1,
} from '../lib/appearanceProfile';
import type { PaletteProofSpec } from '../lib/paletteProof';
import type { AutoPaintProfile } from '../lib/profileManager';
import type {
    AutoPaintRepeatLimit,
    AutoPaintTransitionOpacity,
    Filament,
    FinalPrintableStackSnapshot,
} from '../types';
import FilamentRow from './FilamentRow';
import {
    FilamentCalibrationDialog,
    type CalibrationApplyUpdate,
    type CalibrationSurface,
} from './FilamentCalibrationDialog';
import { SNAPMAKER_U1, TEMPLATE_PROFILES, isTemplateProfileId } from '../data/supplierFilaments';
import { getExactBaseOrderCount } from '../lib/optimizer';
import { MAX_MULTI_HEAD_HEADS } from '../lib/multiHeadAnalysisColorFirst';
import {
    MAX_MAX_FILAMENTS_PER_LAYER,
    MIN_MAX_FILAMENTS_PER_LAYER,
    normalizeMaxFilamentsPerLayer,
} from '../lib/regionStacks';
import type { PrintableFeatureSimulation } from '../lib/printableFeatures.ts';
import PrintableFeaturePreview from './PrintableFeaturePreview';

/** Small uppercase label that starts a group of settings inside the card. */
function SectionLabel({ children, first = false }: { children: React.ReactNode; first?: boolean }) {
    return (
        <h4
            className={`${first ? '' : 'pt-2 '}text-[11px] font-medium uppercase tracking-wider text-muted-foreground`}
        >
            {children}
        </h4>
    );
}

// Shared row styles: a label (with an optional ⓘ) on the left, its control on the right.
const ROW = 'flex min-h-7 items-center justify-between gap-3';
const LABEL_GROUP = 'flex min-w-0 items-center gap-1';
const LABEL = 'cursor-pointer text-xs font-medium text-foreground';
// Settings that belong to the switch above them: one indented list with a left rule.
const SUBRULE = 'ml-1 border-l-2 border-border/60 pl-3';
const SUBLIST = `${SUBRULE} space-y-2`;

/** How long the "turned off" note stays next to a switch. */
const CONFLICT_NOTE_MS = 4000;

type ConflictAnchor = 'flatPaint' | 'regionStacks' | 'multiHead';

interface ConflictNoteState {
    anchor: ConflictAnchor;
    text: string;
}

/** Brief note beside a switch whose change turned another switch off. */
function ConflictNote({
    note,
    anchor,
}: {
    note: ConflictNoteState | null;
    anchor: ConflictAnchor;
}) {
    if (note?.anchor !== anchor) return null;
    // A card-level live region announces the same text to screen readers.
    return (
        <p
            aria-hidden
            data-testid="autopaint-conflict-note"
            className="text-[10px] font-medium text-primary"
        >
            {note.text}
        </p>
    );
}

/** One-line color separation result; the full breakdown is in the Results pane. */
function ColorSeparationSummary({
    report,
    onShowDetails,
}: {
    report: ColorSeparationReport;
    onShowDetails?: () => void;
}) {
    const { t } = useTranslation('printing');
    const kept = t('autoPaintTab.separationKept', {
        kept: report.uniquelyPreservedWithinThresholdCount,
        total: report.requestedColorCount,
    });
    const worst = Number.isFinite(report.maximumPreservedDeltaE)
        ? t('autoPaintTab.separationWorst', {
              value: report.maximumPreservedDeltaE.toFixed(1),
          })
        : null;
    return (
        <div className="flex items-center justify-between gap-3 text-[11px]">
            <p
                id="autopaint-color-separation-status"
                data-testid="autopaint-color-separation-status"
                role="status"
                aria-live="polite"
                className={`min-w-0 font-medium tabular-nums ${
                    report.satisfied
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-amber-600 dark:text-amber-400'
                }`}
            >
                {worst ? `${kept} · ${worst}` : kept}
            </p>
            {onShowDetails && (
                <button
                    type="button"
                    data-testid="autopaint-color-separation-details"
                    aria-describedby="autopaint-color-separation-status"
                    onClick={onShowDetails}
                    className="shrink-0 cursor-pointer rounded-sm text-primary hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                >
                    {t('autoPaintTab.showDetails')}
                </button>
            )}
        </div>
    );
}

type OptimizerTierValue = 'fast' | 'balanced' | 'thorough' | 'deep' | 'exact';

interface OptimizerTierMeta {
    value: OptimizerTierValue;
    labelKey: string;
}

const OPTIMIZER_TIERS: readonly OptimizerTierMeta[] = [
    {
        value: 'fast',
        labelKey: 'autoPaintTab.tierFast',
    },
    {
        value: 'balanced',
        labelKey: 'autoPaintTab.tierBalanced',
    },
    {
        value: 'thorough',
        labelKey: 'autoPaintTab.tierThorough',
    },
    {
        value: 'deep',
        labelKey: 'autoPaintTab.tierDeep',
    },
    {
        value: 'exact',
        labelKey: 'autoPaintTab.tierExact',
    },
];

function formatBaseOrderCount(count: number, locale: string): string {
    return new Intl.NumberFormat(locale, {
        notation: count >= 1_000_000 ? 'compact' : 'standard',
        maximumFractionDigits: count >= 1_000_000 ? 1 : 0,
    }).format(count);
}

interface AutoPaintTabProps {
    calibrationDialogOpen: boolean;
    /** Calibration tab to open on; set when the Results pane asks for a Palette Proof. */
    calibrationInitialSurface?: CalibrationSurface;
    /** Filament to preselect; set when a filament row asks to calibrate itself. */
    calibrationInitialFilamentId?: string;
    onCalibrationDialogOpenChange: (open: boolean) => void;
    onCalibrateFilament: (filamentId: string) => void;
    // Filament state
    filaments: Filament[];
    addFilament: () => void;
    removeFilament: (id: string) => void;
    updateFilament: (id: string, updates: Partial<Omit<Filament, 'id'>>) => void;
    onFilamentEditingChange: (id: string, editing: boolean) => void;

    // Profile state
    profiles: AutoPaintProfile[];
    activeProfileId: string | null;
    templateLoading: boolean;
    templateFailed: boolean;
    onLayerHeightChange: (height: number) => void;
    isDirty: boolean;
    showSaveNewPopover: boolean;
    setShowSaveNewPopover: (v: boolean) => void;
    saveProfileName: string;
    setSaveProfileName: (v: string) => void;
    showRenamePopover: boolean;
    setShowRenamePopover: (v: boolean) => void;
    renameProfileName: string;
    setRenameProfileName: (v: string) => void;
    importFeedback: string | null;
    importInputRef: React.RefObject<HTMLInputElement | null>;
    handleSaveNewProfile: (name: string) => void;
    handleOverwriteProfile: () => void;
    handleRenameProfile: (name: string) => void;
    handleLoadProfile: (id: string) => void;
    handleDeleteProfile: (id: string) => void;
    handleExportProfile: () => void;
    handleImportFile: (e: React.ChangeEvent<HTMLInputElement>) => void;
    handleRegisterPaletteProof: (
        snapshot: FinalPrintableStackSnapshot,
        proof: PaletteProofSpec
    ) => PaletteProofRecord;
    handleSetPaletteTargetResponse: (
        proofId: string,
        column: number,
        response: PaletteTargetResponse | null
    ) => void;
    handleCompletePaletteProofEvaluation: (proofId: string) => void;
    handleReopenPaletteProofEvaluation: (proofId: string) => void;
    handleDeletePaletteProof: (proofId: string) => void;
    handleUpsertStackMatrixCalibration: (record: StackMatrixCalibrationV1) => void;
    handleDeleteStackMatrixCalibration: (matrixId: string) => void;

    // Auto-paint state
    autoPaintMaxHeight: number | undefined;
    setAutoPaintMaxHeight: (v: number | undefined) => void;
    autoPaintResult?: AutoPaintResult;
    isComputing?: boolean;
    progress?: number;
    error?: string;
    printableFeatureSimulation?: PrintableFeatureSimulation;
    printableFeatureIsComputing?: boolean;
    printLayerHeight: number;
    calibrationLayerHeight: number;
    setCalibrationLayerHeight: (v: number) => void;
    firstLayerHeight: number;

    // Image colors
    filteredCount: number;
    paletteProofImageCanvas: HTMLCanvasElement | null;

    // Enhanced matching options
    enhancedColorMatch: boolean;
    setEnhancedColorMatch: (v: boolean) => void;
    preserveSeparation: boolean;
    setPreserveSeparation: (v: boolean) => void;
    separationMaxDeltaE: number;
    setSeparationMaxDeltaE: (v: number) => void;
    failOnSeparationError: boolean;
    setFailOnSeparationError: (v: boolean) => void;
    maxRepeatedSwaps: AutoPaintRepeatLimit;
    setMaxRepeatedSwaps: (v: AutoPaintRepeatLimit) => void;
    transitionOpacity: AutoPaintTransitionOpacity;
    setTransitionOpacity: (v: AutoPaintTransitionOpacity) => void;
    heightDithering: boolean;
    setHeightDithering: (v: boolean) => void;
    omitAtRiskPixels: boolean;
    setOmitAtRiskPixels: (v: boolean) => void;

    // Flat Paint
    flatPaint: boolean;
    setFlatPaint: (v: boolean) => void;
    flatPaintFaceUp: boolean;
    setFlatPaintFaceUp: (v: boolean) => void;
    regionStacks: boolean;
    setRegionStacks: (v: boolean) => void;
    regionStacksMaxFilaments: number;
    setRegionStacksMaxFilaments: (v: number) => void;
    regionStacksNotice?: string;

    // Optimizer options
    optimizerAlgorithm: 'fast' | 'balanced' | 'thorough' | 'deep' | 'exact';
    setOptimizerAlgorithm: (v: 'fast' | 'balanced' | 'thorough' | 'deep' | 'exact') => void;
    optimizerSeed: number | undefined;
    setOptimizerSeed: (v: number | undefined) => void;
    regionWeightingMode: 'uniform' | 'center' | 'edge';
    setRegionWeightingMode: (v: 'uniform' | 'center' | 'edge') => void;

    // Multi-head mode
    multiHeadMode: boolean;
    setMultiHeadMode: (v: boolean) => void;
    multiHeadCount: number;
    setMultiHeadCount: (v: number) => void;
    multiHeadSearchDepth: 'fast' | 'balanced' | 'thorough';
    setMultiHeadSearchDepth: (v: 'fast' | 'balanced' | 'thorough') => void;
    multiHeadColorMode: 'luminance' | 'color';
    setMultiHeadColorMode: (v: 'luminance' | 'color') => void;
    /** Set after a build that fell back from Multi-head mode to a single-head model. */
    multiHeadNotice?: string;
    /** Shows the full color separation breakdown in the Results pane. */
    onShowSeparationDetails?: () => void;
}

export default function AutoPaintTab({
    calibrationDialogOpen,
    calibrationInitialSurface,
    calibrationInitialFilamentId,
    onCalibrationDialogOpenChange,
    onCalibrateFilament,
    filaments,
    addFilament,
    removeFilament,
    updateFilament,
    onFilamentEditingChange,
    profiles,
    activeProfileId,
    templateLoading,
    templateFailed,
    onLayerHeightChange,
    isDirty,
    showSaveNewPopover,
    setShowSaveNewPopover,
    saveProfileName,
    setSaveProfileName,
    showRenamePopover,
    setShowRenamePopover,
    renameProfileName,
    setRenameProfileName,
    importFeedback,
    importInputRef,
    handleSaveNewProfile,
    handleOverwriteProfile,
    handleRenameProfile,
    handleLoadProfile,
    handleDeleteProfile,
    handleExportProfile,
    handleImportFile,
    handleRegisterPaletteProof,
    handleSetPaletteTargetResponse,
    handleCompletePaletteProofEvaluation,
    handleReopenPaletteProofEvaluation,
    handleDeletePaletteProof,
    handleUpsertStackMatrixCalibration,
    handleDeleteStackMatrixCalibration,
    autoPaintMaxHeight,
    setAutoPaintMaxHeight,
    autoPaintResult,
    isComputing = false,
    progress = 0,
    error,
    printableFeatureSimulation,
    printableFeatureIsComputing = false,
    printLayerHeight,
    calibrationLayerHeight,
    firstLayerHeight,
    filteredCount,
    paletteProofImageCanvas,
    enhancedColorMatch,
    setEnhancedColorMatch,
    preserveSeparation,
    setPreserveSeparation,
    separationMaxDeltaE,
    setSeparationMaxDeltaE,
    failOnSeparationError,
    setFailOnSeparationError,
    maxRepeatedSwaps,
    setMaxRepeatedSwaps,
    transitionOpacity,
    setTransitionOpacity,
    heightDithering,
    setHeightDithering,
    omitAtRiskPixels,
    setOmitAtRiskPixels,
    flatPaint,
    setFlatPaint,
    flatPaintFaceUp,
    setFlatPaintFaceUp,
    regionStacks,
    setRegionStacks,
    regionStacksMaxFilaments,
    setRegionStacksMaxFilaments,
    regionStacksNotice,
    optimizerAlgorithm,
    setOptimizerAlgorithm,
    optimizerSeed,
    setOptimizerSeed,
    regionWeightingMode,
    setRegionWeightingMode,
    multiHeadMode,
    setMultiHeadMode,
    multiHeadCount,
    setMultiHeadCount,
    multiHeadSearchDepth,
    setMultiHeadSearchDepth,
    multiHeadColorMode,
    setMultiHeadColorMode,
    multiHeadNotice,
    onShowSeparationDetails,
}: AutoPaintTabProps) {
    const { t, i18n } = useTranslation('printing');
    const about = (setting: string) => t('autoPaintTab.aboutSetting', { setting });

    // Flat Paint and Per-region stacks each exclude Multi-head. When a toggle turns the other
    // mode off, a short note next to the switch says so for a few seconds.
    const [conflictNote, setConflictNote] = React.useState<ConflictNoteState | null>(null);
    const conflictTimerRef = React.useRef<number | null>(null);
    const showConflictNote = React.useCallback((anchor: ConflictAnchor, text: string) => {
        if (conflictTimerRef.current !== null) window.clearTimeout(conflictTimerRef.current);
        setConflictNote({ anchor, text });
        conflictTimerRef.current = window.setTimeout(() => {
            conflictTimerRef.current = null;
            setConflictNote(null);
        }, CONFLICT_NOTE_MS);
    }, []);
    React.useEffect(
        () => () => {
            if (conflictTimerRef.current !== null) window.clearTimeout(conflictTimerRef.current);
        },
        []
    );
    // Turning a switch back off withdraws the note it caused.
    const clearConflictNote = (anchor: ConflictAnchor) => {
        if (conflictNote?.anchor !== anchor) return;
        if (conflictTimerRef.current !== null) window.clearTimeout(conflictTimerRef.current);
        conflictTimerRef.current = null;
        setConflictNote(null);
    };
    const handleFlatPaintToggle = (enabled: boolean) => {
        if (enabled && multiHeadMode) {
            showConflictNote('flatPaint', t('autoPaintTab.multiHeadTurnedOff'));
        } else if (!enabled) {
            clearConflictNote('flatPaint');
        }
        setFlatPaint(enabled);
    };
    const handleRegionStacksToggle = (enabled: boolean) => {
        if (enabled && multiHeadMode) {
            showConflictNote('regionStacks', t('autoPaintTab.multiHeadTurnedOff'));
        } else if (!enabled) {
            clearConflictNote('regionStacks');
        }
        setRegionStacks(enabled);
    };
    const handleMultiHeadToggle = (enabled: boolean) => {
        if (enabled && (flatPaint || regionStacks)) {
            showConflictNote(
                'multiHead',
                flatPaint && regionStacks
                    ? t('autoPaintTab.flatPaintAndRegionStacksTurnedOff')
                    : flatPaint
                      ? t('autoPaintTab.flatPaintTurnedOff')
                      : t('autoPaintTab.regionStacksTurnedOff')
            );
        } else if (!enabled) {
            clearConflictNote('multiHead');
        }
        setMultiHeadMode(enabled);
    };
    const activeProfile = React.useMemo(
        () => profiles.find((profile) => profile.id === activeProfileId),
        [activeProfileId, profiles]
    );
    const [localSeparationMaxDeltaE, setLocalSeparationMaxDeltaE] = React.useState(
        separationMaxDeltaE.toString()
    );
    React.useEffect(() => {
        setLocalSeparationMaxDeltaE(separationMaxDeltaE.toString());
    }, [separationMaxDeltaE]);
    // Text being typed into Max filaments per layer; null shows the saved value.
    const [maxFilamentsDraft, setMaxFilamentsDraft] = React.useState<string | null>(null);
    const [localOptimizerSeed, setLocalOptimizerSeed] = React.useState(
        optimizerSeed?.toString() ?? ''
    );
    const exactBaseOrderCount = React.useMemo(
        () => getExactBaseOrderCount(filaments.length),
        [filaments.length]
    );
    const exactBaseOrderIsLarge = exactBaseOrderCount >= 1_000_000 || filaments.length >= 9;

    // Built-in templates are read-only: no overwrite, rename, or delete
    const isTemplateActive = activeProfileId !== null && isTemplateProfileId(activeProfileId);
    const isSnapmaker = activeProfileId === SNAPMAKER_U1.id;
    // The empty-state template button disappears once it fills the list; focus moves to the
    // profile selector, which now names the loaded template.
    const profileTriggerRef = React.useRef<HTMLButtonElement>(null);
    const loadTemplateFromEmptyState = React.useCallback(
        (id: string) => {
            handleLoadProfile(id);
            requestAnimationFrame(() => profileTriggerRef.current?.focus());
        },
        [handleLoadProfile]
    );

    const handleOpenCalibration = React.useCallback(() => {
        onCalibrationDialogOpenChange(true);
    }, [onCalibrationDialogOpenChange]);

    const handleCloseCalibration = React.useCallback(() => {
        onCalibrationDialogOpenChange(false);
    }, [onCalibrationDialogOpenChange]);

    const handleApplyCalibration = React.useCallback(
        (updates: CalibrationApplyUpdate[]) => {
            for (const update of updates) {
                updateFilament(update.id, {
                    td: update.td,
                    calibration: update.calibration,
                });
            }
        },
        [updateFilament]
    );

    React.useEffect(() => {
        setLocalOptimizerSeed(optimizerSeed?.toString() ?? '');
    }, [optimizerSeed]);

    return (
        <TabsContent value="autopaint" forceMount className="data-[state=inactive]:hidden">
            <CollapsibleCard
                id="autopaint"
                title={t('autoPaintTab.autoPaint')}
                collapsedSummary={
                    <>
                        {isComputing && (
                            <Loader2
                                className="w-4 h-4 animate-spin text-muted-foreground"
                                aria-label={t('autoPaintTab.computingAutoPaintLayers')}
                            />
                        )}
                        {error && !isComputing && (
                            <DirtyDot
                                title={t('autoPaintTab.errorTitle', {
                                    error: translateRuntimeMessage(error),
                                })}
                            />
                        )}
                        {activeProfileId && isDirty && (
                            <DirtyDot title={t('autoPaintTab.filamentProfileHasUnsavedChanges')} />
                        )}
                    </>
                }
            >
                {/* Profiles Section */}
                <div className="space-y-2 mb-4">
                    <div className="flex items-center gap-2">
                        <SectionLabel first>{t('autoPaintTab.sectionFilaments')}</SectionLabel>
                        <span id="autopaint-profiles-label" className="sr-only">
                            {t('autoPaintTab.profiles')}
                        </span>
                        {activeProfileId && isDirty && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-600 border border-amber-500/20">
                                {t('autoPaintTab.unsavedChanges')}
                            </span>
                        )}
                    </div>
                    <div className="@container flex flex-wrap items-center gap-1.5">
                        <Select value={activeProfileId ?? ''} onValueChange={handleLoadProfile}>
                            <SelectTrigger
                                ref={profileTriggerRef}
                                aria-labelledby="autopaint-profiles-label autopaint-profile-value"
                                className="h-8 min-w-0 flex-1 text-xs @max-[31rem]:basis-full [&>span]:min-w-0 [&>svg]:shrink-0"
                            >
                                <SelectValue
                                    id="autopaint-profile-value"
                                    placeholder={t('autoPaintTab.unsavedConfiguration')}
                                />
                            </SelectTrigger>
                            <SelectContent className="w-[max(18rem,var(--radix-select-trigger-width))] max-w-[calc(100vw-2rem)]">
                                {profiles.length === 0 ? (
                                    <div className="px-2 py-1.5 text-xs text-muted-foreground">
                                        {t('autoPaintTab.noSavedProfiles')}
                                    </div>
                                ) : (
                                    profiles.map((p) => (
                                        <SelectItem key={p.id} value={p.id} className="text-xs">
                                            <div className="flex min-w-0 items-center gap-2">
                                                <div className="flex shrink-0 gap-0.5">
                                                    {p.filaments.slice(0, 4).map((f, i) => (
                                                        <span
                                                            key={i}
                                                            className="w-3 h-3 rounded-full border border-border/50"
                                                            style={{
                                                                backgroundColor: f.color,
                                                            }}
                                                        />
                                                    ))}
                                                    {p.filaments.length > 4 && (
                                                        <span className="text-[9px] text-muted-foreground ml-0.5">
                                                            +{p.filaments.length - 4}
                                                        </span>
                                                    )}
                                                </div>
                                                <span className="truncate">{p.name}</span>
                                            </div>
                                        </SelectItem>
                                    ))
                                )}
                                {TEMPLATE_PROFILES.length > 0 && (
                                    <>
                                        <div className="px-2 py-1.5 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider select-none border-t border-border/50 mt-1 pt-2">
                                            {t('autoPaintTab.templates')}
                                        </div>
                                        <div className="px-2 pb-1.5 text-[9px] leading-snug whitespace-normal text-muted-foreground/70 select-none">
                                            {t(
                                                'autoPaintTab.unofficialReferenceFilamentSetsBasedOnSupplierColorCharts'
                                            )}
                                        </div>
                                        {TEMPLATE_PROFILES.map((p) => (
                                            <SelectItem key={p.id} value={p.id} className="text-xs">
                                                <div className="flex min-w-0 items-center gap-2">
                                                    <div className="flex shrink-0 gap-0.5">
                                                        {p.filaments.slice(0, 4).map((f, i) => (
                                                            <span
                                                                key={i}
                                                                className="w-3 h-3 rounded-full border border-border/50"
                                                                style={{
                                                                    backgroundColor: f.color,
                                                                }}
                                                            />
                                                        ))}
                                                        {p.filaments.length > 4 && (
                                                            <span className="text-[9px] text-muted-foreground ml-0.5">
                                                                +{p.filaments.length - 4}
                                                            </span>
                                                        )}
                                                    </div>
                                                    <span className="truncate">{p.name}</span>
                                                </div>
                                            </SelectItem>
                                        ))}
                                    </>
                                )}
                            </SelectContent>
                        </Select>

                        {/* Save (overwrite active profile) */}
                        <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-muted-foreground hover:text-primary cursor-pointer flex-shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
                            title={
                                isTemplateActive
                                    ? t('autoPaintTab.templatesAreReadOnlyUseSaveAsNewProfile')
                                    : t('autoPaintTab.saveChangesToCurrentProfile')
                            }
                            disabled={!activeProfileId || !isDirty || isTemplateActive}
                            onClick={handleOverwriteProfile}
                        >
                            <Save className="w-4 h-4" />
                        </Button>

                        {/* Save New */}
                        <Popover open={showSaveNewPopover} onOpenChange={setShowSaveNewPopover}>
                            <PopoverTrigger asChild>
                                <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8 text-muted-foreground hover:text-primary cursor-pointer flex-shrink-0"
                                    title={t('autoPaintTab.saveAsNewProfile')}
                                    disabled={templateLoading || templateFailed}
                                >
                                    <FilePlus className="w-4 h-4" />
                                </Button>
                            </PopoverTrigger>
                            <PopoverContent className="w-64 p-3" align="end">
                                <div className="space-y-2">
                                    <h4 className="text-xs font-semibold">
                                        {t('autoPaintTab.saveNewProfile')}
                                    </h4>
                                    <Input
                                        placeholder={t('autoPaintTab.profileName')}
                                        value={saveProfileName}
                                        onChange={(e) => setSaveProfileName(e.target.value)}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter') {
                                                handleSaveNewProfile(saveProfileName);
                                            }
                                        }}
                                        className="h-8 text-xs"
                                        autoFocus
                                    />
                                    <Button
                                        size="sm"
                                        onClick={() => handleSaveNewProfile(saveProfileName)}
                                        disabled={!saveProfileName.trim()}
                                        className="w-full h-7 text-xs cursor-pointer"
                                    >
                                        {t('autoPaintTab.save')}
                                    </Button>
                                </div>
                            </PopoverContent>
                        </Popover>

                        {/* Rename */}
                        <Popover open={showRenamePopover} onOpenChange={setShowRenamePopover}>
                            <PopoverTrigger asChild>
                                <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8 text-muted-foreground hover:text-primary cursor-pointer flex-shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
                                    title={
                                        isTemplateActive
                                            ? t('autoPaintTab.templatesCannotBeRenamed')
                                            : t('autoPaintTab.renameSelectedProfile')
                                    }
                                    disabled={!activeProfileId || isTemplateActive}
                                >
                                    <Pencil className="w-4 h-4" />
                                </Button>
                            </PopoverTrigger>
                            <PopoverContent className="w-64 p-3" align="end">
                                <div className="space-y-2">
                                    <h4 className="text-xs font-semibold">
                                        {t('autoPaintTab.renameProfile')}
                                    </h4>
                                    <Input
                                        placeholder={t('autoPaintTab.profileName')}
                                        value={renameProfileName}
                                        onChange={(e) => setRenameProfileName(e.target.value)}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter') {
                                                handleRenameProfile(renameProfileName);
                                            }
                                        }}
                                        className="h-8 text-xs"
                                        autoFocus
                                    />
                                    <Button
                                        size="sm"
                                        onClick={() => handleRenameProfile(renameProfileName)}
                                        disabled={!renameProfileName.trim()}
                                        className="w-full h-7 text-xs cursor-pointer"
                                    >
                                        {t('autoPaintTab.rename')}
                                    </Button>
                                </div>
                            </PopoverContent>
                        </Popover>

                        <div className="w-px h-5 bg-border/70 flex-shrink-0" />

                        {/* Import */}
                        <input
                            ref={importInputRef}
                            type="file"
                            accept=".kfil,.kapp,.json,.csv,.tsv"
                            data-testid="autopaint-profile-import-input"
                            className="hidden"
                            onChange={handleImportFile}
                        />
                        <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-muted-foreground hover:text-primary cursor-pointer flex-shrink-0"
                            title={t('autoPaintTab.importProfileFromFile')}
                            onClick={() => importInputRef.current?.click()}
                        >
                            <Upload className="w-4 h-4" />
                        </Button>

                        {/* Export */}
                        <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-muted-foreground hover:text-primary cursor-pointer flex-shrink-0"
                            title={t('autoPaintTab.exportCurrentFilamentsAsKfilFile')}
                            onClick={handleExportProfile}
                            disabled={filaments.length === 0 || templateLoading || templateFailed}
                        >
                            <Download className="w-4 h-4" />
                        </Button>

                        <div className="w-px h-5 bg-border/70 flex-shrink-0" />

                        {/* Delete — always rendered so the strip width stays stable */}
                        <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-muted-foreground hover:text-destructive hover:bg-destructive/10 cursor-pointer flex-shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
                            title={
                                isTemplateActive
                                    ? t('autoPaintTab.templatesCannotBeDeleted')
                                    : t('autoPaintTab.deleteSelectedProfile')
                            }
                            disabled={!activeProfileId || isTemplateActive}
                            onClick={() => activeProfileId && handleDeleteProfile(activeProfileId)}
                        >
                            <Trash2 className="w-4 h-4" />
                        </Button>
                    </div>

                    {/* Import feedback */}
                    {importFeedback && (
                        <div className="text-[10px] px-2 py-1 rounded bg-primary/10 text-primary border border-primary/20">
                            {translateRuntimeMessage(importFeedback)}
                        </div>
                    )}

                    {isSnapmaker && (
                        <div
                            className="flex items-center gap-2 rounded-md bg-muted/50 px-2 py-1.5 text-xs"
                            data-testid="snapmaker-calibration"
                            role="status"
                        >
                            {templateLoading ? (
                                <Loader2 className="size-4 animate-spin" />
                            ) : isDirty ? (
                                t('autoPaintTab.matrixEdited')
                            ) : templateFailed ? (
                                <button
                                    type="button"
                                    className="text-left text-destructive underline"
                                    onClick={() => handleLoadProfile(SNAPMAKER_U1.id)}
                                >
                                    {t('autoPaintTab.matrixLoadFailed')}
                                </button>
                            ) : printLayerHeight === 0.08 ? (
                                t('autoPaintTab.matrixMeasured')
                            ) : (
                                <>
                                    <span>{t('autoPaintTab.matrixHeight')}</span>
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        className="ml-auto h-7 shrink-0 text-xs"
                                        onClick={() => onLayerHeightChange(0.08)}
                                    >
                                        {t('autoPaintTab.useMatrixHeight')}
                                    </Button>
                                </>
                            )}
                        </div>
                    )}
                    {isTemplateActive && !isSnapmaker && (
                        <div className="text-[10px] px-2 py-1 rounded bg-amber-500/10 text-amber-600 border border-amber-500/20">
                            {t(
                                'autoPaintTab.templateHidingDistancesAreEstimatedFromColorCalibrateBefore'
                            )}
                        </div>
                    )}
                </div>

                <div className="space-y-3">
                    {filaments.length === 0 ? (
                        <div
                            data-testid="autopaint-empty-state"
                            className="space-y-2 px-3 py-4 text-center text-xs text-muted-foreground bg-muted/20 rounded-lg border border-dashed border-border"
                        >
                            <p className="font-medium text-foreground">
                                {t('autoPaintTab.noFilamentsAdded')}
                            </p>
                            {TEMPLATE_PROFILES.length > 0 && (
                                <>
                                    <p className="text-[11px] leading-snug">
                                        {t('autoPaintTab.emptyStartFromTemplate')}
                                    </p>
                                    <div className="flex flex-wrap justify-center gap-2">
                                        {TEMPLATE_PROFILES.map((p) => (
                                            <Button
                                                key={p.id}
                                                variant="outline"
                                                size="sm"
                                                className="h-8 max-w-full text-xs cursor-pointer"
                                                data-testid="autopaint-empty-template"
                                                aria-label={t('autoPaintTab.loadTemplateNamed', {
                                                    name: p.name,
                                                })}
                                                onClick={() => loadTemplateFromEmptyState(p.id)}
                                            >
                                                <span className="flex shrink-0 gap-0.5" aria-hidden>
                                                    {p.filaments.slice(0, 4).map((f, i) => (
                                                        <span
                                                            key={i}
                                                            className="w-3 h-3 rounded-full border border-border/50"
                                                            style={{ backgroundColor: f.color }}
                                                        />
                                                    ))}
                                                </span>
                                                <span className="truncate">{p.name}</span>
                                            </Button>
                                        ))}
                                    </div>
                                </>
                            )}
                        </div>
                    ) : (
                        <div className="space-y-2">
                            {filaments.map((f) => (
                                <FilamentRow
                                    key={f.id}
                                    filament={f}
                                    onUpdate={updateFilament}
                                    onRemove={removeFilament}
                                    onEditingChange={onFilamentEditingChange}
                                    onCalibrate={onCalibrateFilament}
                                />
                            ))}
                        </div>
                    )}
                    <div
                        className={
                            filaments.length > 0
                                ? 'grid grid-cols-[repeat(auto-fit,minmax(7.5rem,1fr))] gap-2'
                                : ''
                        }
                    >
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={addFilament}
                            className="w-full text-xs gap-1.5 h-8 border-dashed border-border hover:border-primary/50 hover:bg-primary/5 text-muted-foreground hover:text-primary cursor-pointer"
                        >
                            <Plus className="w-3.5 h-3.5" />
                            {t('autoPaintTab.addFilament')}
                        </Button>

                        {filaments.length > 0 && (
                            <Button
                                variant="outline"
                                size="sm"
                                onClick={() => handleOpenCalibration()}
                                className="w-full text-xs gap-1.5 h-8 cursor-pointer"
                            >
                                <FlaskConical className="w-3.5 h-3.5" />
                                {t('autoPaintTab.calibrate')}
                            </Button>
                        )}
                    </div>

                    {/* Max Height Constraint */}
                    {filaments.length > 0 && (
                        <div className="space-y-2">
                            <SectionLabel>{t('autoPaintTab.sectionSize')}</SectionLabel>
                            <div className="flex items-center gap-2">
                                <div className="min-w-0 flex-1">
                                    <Label
                                        htmlFor="autopaint-max-height"
                                        className="text-xs font-medium text-foreground"
                                    >
                                        {t('autoPaintTab.maxHeight')}{' '}
                                        <span className="font-normal text-muted-foreground">
                                            mm
                                        </span>
                                    </Label>
                                    {autoPaintResult && (
                                        <div
                                            data-testid="autopaint-height-status"
                                            className="text-[10px] text-muted-foreground"
                                        >
                                            {t('autoPaintTab.height', {
                                                height: autoPaintResult.totalHeight.toFixed(2),
                                            })}
                                            {autoPaintMaxHeight === undefined && (
                                                <span className="ml-1 text-primary">
                                                    {t('autoPaintTab.auto2')}
                                                </span>
                                            )}
                                            {autoPaintMaxHeight !== undefined &&
                                                autoPaintMaxHeight < autoPaintResult.autoHeight && (
                                                    <span className="ml-1 text-amber-600">
                                                        {t('autoPaintTab.compressedBelowAuto', {
                                                            height: autoPaintResult.autoHeight.toFixed(
                                                                1
                                                            ),
                                                        })}
                                                    </span>
                                                )}
                                        </div>
                                    )}
                                </div>
                                <NumberInput
                                    id="autopaint-max-height"
                                    data-testid="autopaint-max-height"
                                    min={0.5}
                                    max={20}
                                    step={0.1}
                                    value={autoPaintMaxHeight ?? ''}
                                    placeholder={
                                        autoPaintResult?.totalHeight?.toFixed(1) ??
                                        t('autoPaintTab.auto')
                                    }
                                    onChange={(e) => {
                                        const v = e.target.value;
                                        if (v === '' || v === undefined) {
                                            setAutoPaintMaxHeight(undefined);
                                        } else {
                                            const num = Number(v);
                                            if (!isNaN(num) && num > 0) {
                                                setAutoPaintMaxHeight(num);
                                            }
                                        }
                                    }}
                                    onBlur={() => {
                                        if (autoPaintMaxHeight !== undefined) {
                                            setAutoPaintMaxHeight(
                                                Math.max(0.5, Math.min(20, autoPaintMaxHeight))
                                            );
                                        }
                                    }}
                                    className="h-8 w-24 shrink-0"
                                />
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => setAutoPaintMaxHeight(undefined)}
                                    className="h-8 shrink-0 px-2 text-xs text-muted-foreground hover:text-foreground"
                                    title={t('autoPaintTab.useAutomaticHeight')}
                                >
                                    {t('autoPaintTab.auto')}
                                </Button>
                            </div>
                            {isComputing && (
                                <div className="space-y-1">
                                    <div className="flex items-center justify-between text-[10px] text-primary">
                                        <span className="flex items-center gap-1.5">
                                            <Loader2 className="w-3 h-3 animate-spin" />
                                            {printableFeatureIsComputing
                                                ? t('autoPaintTab.analyzingPrintableDetail')
                                                : t('autoPaintTab.optimizingFilamentOrder')}
                                        </span>
                                        <span className="tabular-nums">
                                            {!printableFeatureIsComputing &&
                                                `${Math.round(progress * 100)}%`}
                                        </span>
                                    </div>
                                    <div className="h-1 w-full overflow-hidden rounded-full bg-muted">
                                        <div
                                            className={`h-full rounded-full bg-primary transition-[width] duration-200 ease-out ${printableFeatureIsComputing ? 'animate-pulse' : ''}`}
                                            style={{
                                                width: printableFeatureIsComputing
                                                    ? '100%'
                                                    : `${Math.max(2, Math.min(100, Math.round(progress * 100)))}%`,
                                            }}
                                        />
                                    </div>
                                </div>
                            )}
                            {error && !isComputing && (
                                <div
                                    role="alert"
                                    className="space-y-1 text-[10px] text-destructive"
                                >
                                    <p>{translateRuntimeMessage(error)}</p>
                                    <p>
                                        {t('autoPaintTab.noNewAutoPaintModelWasCreatedThePreview')}
                                    </p>
                                </div>
                            )}
                        </div>
                    )}

                    {/* Color matching */}
                    {filaments.length > 0 && (
                        <div className="space-y-2">
                            <SectionLabel>{t('autoPaintTab.sectionColorMatching')}</SectionLabel>
                            <div className={ROW}>
                                <span className={LABEL_GROUP}>
                                    <Label htmlFor="omit-at-risk-pixels" className={LABEL}>
                                        {t('autoPaintTab.omitIsolatedColorSpecks')}
                                    </Label>
                                    <InfoTip
                                        label={about(t('autoPaintTab.omitIsolatedColorSpecks'))}
                                    >
                                        {t(
                                            'autoPaintTab.onlyReplacesColorsUsedExclusivelyInTinyEnclosedSpecks'
                                        )}
                                    </InfoTip>
                                </span>
                                <Switch
                                    id="omit-at-risk-pixels"
                                    data-testid="autopaint-omit-at-risk-pixels"
                                    checked={omitAtRiskPixels}
                                    onCheckedChange={setOmitAtRiskPixels}
                                />
                            </div>
                            <PrintableFeaturePreview
                                simulation={printableFeatureSimulation}
                                isComputing={printableFeatureIsComputing}
                                className={SUBRULE}
                            />

                            <div className={ROW}>
                                <span className={LABEL_GROUP}>
                                    <Label htmlFor="enhanced-color-match" className={LABEL}>
                                        {t('autoPaintTab.enhancedColorMatching')}
                                    </Label>
                                    <InfoTip label={about(t('autoPaintTab.enhancedColorMatching'))}>
                                        {t('autoPaintTab.enhancedColorMatchingTip')}
                                    </InfoTip>
                                </span>
                                <Switch
                                    id="enhanced-color-match"
                                    data-testid="autopaint-enhanced-color-match"
                                    checked={enhancedColorMatch}
                                    onCheckedChange={setEnhancedColorMatch}
                                />
                            </div>
                            <div className={SUBLIST}>
                                <div
                                    className={`${ROW} transition-opacity ${enhancedColorMatch ? 'opacity-100' : 'opacity-40 pointer-events-none'}`}
                                >
                                    <Label
                                        htmlFor="repeated-swaps"
                                        className={`${LABEL} whitespace-nowrap`}
                                    >
                                        {t('autoPaintTab.totalRepeatLimit')}
                                    </Label>
                                    <Select
                                        value={maxRepeatedSwaps.toString()}
                                        onValueChange={(value) =>
                                            setMaxRepeatedSwaps(
                                                Number(value) as AutoPaintRepeatLimit
                                            )
                                        }
                                        disabled={!enhancedColorMatch}
                                    >
                                        <SelectTrigger
                                            id="repeated-swaps"
                                            className="h-7 text-xs flex-1"
                                        >
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="0" className="text-xs">
                                                {t('autoPaintTab.off')}
                                            </SelectItem>
                                            <SelectItem value="2" className="text-xs">
                                                {t('autoPaintTab.upTo2ExtraAppearances')}
                                            </SelectItem>
                                            <SelectItem value="4" className="text-xs">
                                                {t('autoPaintTab.upTo4ExtraAppearances')}
                                            </SelectItem>
                                            <SelectItem value="6" className="text-xs">
                                                {t('autoPaintTab.upTo6ExtraAppearances')}
                                            </SelectItem>
                                            <SelectItem value="8" className="text-xs">
                                                {t('autoPaintTab.upTo8ExtraAppearances')}
                                            </SelectItem>
                                            <SelectItem value="12" className="text-xs">
                                                {t('autoPaintTab.upTo12ExtraAppearances')}
                                            </SelectItem>
                                        </SelectContent>
                                    </Select>
                                </div>
                                <div
                                    className={`${ROW} transition-opacity ${enhancedColorMatch ? 'opacity-100' : 'opacity-40 pointer-events-none'}`}
                                >
                                    <Label htmlFor="preserve-separation" className={LABEL}>
                                        {t('autoPaintTab.preserveColorSeparation')}
                                    </Label>
                                    <Switch
                                        id="preserve-separation"
                                        data-testid="autopaint-preserve-separation"
                                        checked={preserveSeparation}
                                        onCheckedChange={setPreserveSeparation}
                                        disabled={!enhancedColorMatch}
                                    />
                                </div>
                                {preserveSeparation && enhancedColorMatch && (
                                    <>
                                        <div className={ROW}>
                                            <span className={LABEL_GROUP}>
                                                <Label
                                                    htmlFor="separation-max-delta-e"
                                                    className={LABEL}
                                                >
                                                    {t('autoPaintTab.uniqueMatchLimitE')}
                                                </Label>
                                                <InfoTip
                                                    label={about(
                                                        t('autoPaintTab.uniqueMatchLimitE')
                                                    )}
                                                >
                                                    {t('autoPaintTab.separationLimitTip')}
                                                </InfoTip>
                                            </span>
                                            <NumberInput
                                                id="separation-max-delta-e"
                                                data-testid="autopaint-separation-max-delta-e"
                                                aria-label={t(
                                                    'autoPaintTab.uniqueMatchColorErrorLimit'
                                                )}
                                                min={MIN_SEPARATION_MAX_DELTA_E}
                                                max={MAX_SEPARATION_MAX_DELTA_E}
                                                step={0.1}
                                                inputMode="decimal"
                                                value={localSeparationMaxDeltaE}
                                                onChange={(event) =>
                                                    setLocalSeparationMaxDeltaE(event.target.value)
                                                }
                                                onBlur={() => {
                                                    const parsed = Number(localSeparationMaxDeltaE);
                                                    const normalized =
                                                        localSeparationMaxDeltaE.trim() === '' ||
                                                        !Number.isFinite(parsed)
                                                            ? separationMaxDeltaE
                                                            : normalizeSeparationMaxDeltaE(parsed);
                                                    setSeparationMaxDeltaE(normalized);
                                                    setLocalSeparationMaxDeltaE(
                                                        normalized.toString()
                                                    );
                                                }}
                                                onKeyDown={(event) => {
                                                    if (event.key === 'Enter') {
                                                        event.currentTarget.blur();
                                                    }
                                                }}
                                                className="h-7 w-20 shrink-0 text-right font-mono text-xs font-semibold"
                                            />
                                        </div>
                                        <div className={ROW}>
                                            <span className={LABEL_GROUP}>
                                                <Label
                                                    htmlFor="fail-on-separation-error"
                                                    className={LABEL}
                                                >
                                                    {t(
                                                        'autoPaintTab.requireAUniqueMatchForEveryColor'
                                                    )}
                                                </Label>
                                                <InfoTip
                                                    label={about(
                                                        t(
                                                            'autoPaintTab.requireAUniqueMatchForEveryColor'
                                                        )
                                                    )}
                                                >
                                                    {t('autoPaintTab.requireEveryColorTip')}
                                                </InfoTip>
                                            </span>
                                            <Switch
                                                id="fail-on-separation-error"
                                                data-testid="autopaint-fail-on-separation-error"
                                                checked={failOnSeparationError}
                                                onCheckedChange={setFailOnSeparationError}
                                            />
                                        </div>
                                        {autoPaintResult?.colorSeparation && (
                                            <ColorSeparationSummary
                                                report={autoPaintResult.colorSeparation}
                                                onShowDetails={onShowSeparationDetails}
                                            />
                                        )}
                                    </>
                                )}
                                <div
                                    className={`${ROW} transition-opacity ${enhancedColorMatch ? 'opacity-100' : 'opacity-40 pointer-events-none'}`}
                                >
                                    <Label htmlFor="height-dithering" className={LABEL}>
                                        {t('autoPaintTab.heightDithering')}
                                    </Label>
                                    <Switch
                                        id="height-dithering"
                                        data-testid="autopaint-height-dithering"
                                        checked={heightDithering}
                                        onCheckedChange={setHeightDithering}
                                        disabled={!enhancedColorMatch}
                                    />
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Print method: Flat Paint, Per-region stacks, Multi-head */}
                    {filaments.length > 0 && (
                        <div className="space-y-2">
                            <SectionLabel>{t('autoPaintTab.sectionPrintMethod')}</SectionLabel>
                            <div className={ROW}>
                                <span className={LABEL_GROUP}>
                                    <Label htmlFor="flat-paint" className={LABEL}>
                                        {t('autoPaintTab.flatPaint')}
                                    </Label>
                                    <InfoTip label={about(t('autoPaintTab.flatPaint'))}>
                                        {t('autoPaintTab.flatPaintTip')}
                                    </InfoTip>
                                </span>
                                <Switch
                                    id="flat-paint"
                                    data-testid="autopaint-flat-paint"
                                    checked={flatPaint}
                                    onCheckedChange={handleFlatPaintToggle}
                                />
                            </div>
                            <ConflictNote note={conflictNote} anchor="flatPaint" />
                            <div className={SUBLIST}>
                                <div
                                    className={`${ROW} transition-opacity ${flatPaint ? 'opacity-100' : 'opacity-40 pointer-events-none'}`}
                                >
                                    <Label htmlFor="flat-paint-face-up" className={LABEL}>
                                        {t('autoPaintTab.faceUpNoClearLayer')}
                                    </Label>
                                    <Switch
                                        id="flat-paint-face-up"
                                        data-testid="autopaint-flat-paint-face-up"
                                        checked={flatPaintFaceUp}
                                        onCheckedChange={setFlatPaintFaceUp}
                                        disabled={!flatPaint}
                                    />
                                </div>
                            </div>

                            <div className={ROW}>
                                <span className={LABEL_GROUP}>
                                    <Label htmlFor="region-stacks" className={LABEL}>
                                        {t('autoPaintTab.regionStacks')}
                                    </Label>
                                    <InfoTip label={about(t('autoPaintTab.regionStacks'))}>
                                        {t('autoPaintTab.regionStacksTip')}
                                    </InfoTip>
                                </span>
                                <Switch
                                    id="region-stacks"
                                    data-testid="autopaint-region-stacks"
                                    checked={regionStacks}
                                    onCheckedChange={handleRegionStacksToggle}
                                />
                            </div>
                            <ConflictNote note={conflictNote} anchor="regionStacks" />
                            {regionStacksNotice && (
                                <div
                                    role="alert"
                                    data-testid="autopaint-region-stacks-notice"
                                    className="text-[10px] text-destructive"
                                >
                                    {regionStacksNotice}
                                </div>
                            )}
                            {regionStacks && (
                                <div className={SUBLIST}>
                                    <div className={ROW}>
                                        <Label
                                            htmlFor="region-stacks-max-filaments"
                                            className={LABEL}
                                        >
                                            {t('autoPaintTab.regionStacksMaxFilaments')}
                                        </Label>
                                        <NumberInput
                                            id="region-stacks-max-filaments"
                                            data-testid="autopaint-region-stacks-max-filaments"
                                            className="h-7 w-20 shrink-0 text-xs"
                                            value={maxFilamentsDraft ?? regionStacksMaxFilaments}
                                            min={MIN_MAX_FILAMENTS_PER_LAYER}
                                            max={MAX_MAX_FILAMENTS_PER_LAYER}
                                            step={1}
                                            onChange={(e) => {
                                                // Keep partial input such as the "1" of "12";
                                                // commit only values already in range.
                                                setMaxFilamentsDraft(e.target.value);
                                                const v = Number(e.target.value);
                                                if (
                                                    Number.isInteger(v) &&
                                                    v >= MIN_MAX_FILAMENTS_PER_LAYER &&
                                                    v <= MAX_MAX_FILAMENTS_PER_LAYER
                                                ) {
                                                    setRegionStacksMaxFilaments(v);
                                                }
                                            }}
                                            onBlur={(e) => {
                                                const v = parseFloat(e.target.value);
                                                if (Number.isFinite(v)) {
                                                    setRegionStacksMaxFilaments(
                                                        normalizeMaxFilamentsPerLayer(v)
                                                    );
                                                }
                                                setMaxFilamentsDraft(null);
                                            }}
                                        />
                                    </div>
                                </div>
                            )}

                            <div className={ROW}>
                                <span className={LABEL_GROUP}>
                                    <Label htmlFor="multi-head-mode" className={LABEL}>
                                        {t('multiHead.mode')}
                                    </Label>
                                    <InfoTip label={about(t('multiHead.mode'))}>
                                        {t('multiHead.tip', { heads: multiHeadCount })}
                                    </InfoTip>
                                </span>
                                <Switch
                                    id="multi-head-mode"
                                    data-testid="autopaint-multi-head-mode"
                                    checked={multiHeadMode}
                                    onCheckedChange={handleMultiHeadToggle}
                                />
                            </div>
                            <ConflictNote note={conflictNote} anchor="multiHead" />
                            {multiHeadNotice && (
                                <div
                                    role="alert"
                                    data-testid="autopaint-multi-head-notice"
                                    className="text-[10px] text-destructive"
                                >
                                    {multiHeadNotice}
                                </div>
                            )}
                            {multiHeadMode && (
                                <div className={SUBLIST}>
                                    <div className={ROW}>
                                        <Label htmlFor="multi-head-count" className={LABEL}>
                                            {t('multiHead.headCount')}
                                        </Label>
                                        <NumberInput
                                            id="multi-head-count"
                                            className="h-7 w-20 shrink-0 text-xs"
                                            value={multiHeadCount}
                                            min={2}
                                            max={MAX_MULTI_HEAD_HEADS}
                                            step={1}
                                            onChange={(e) => {
                                                const v = parseInt(e.target.value, 10);
                                                if (v >= 2) {
                                                    setMultiHeadCount(
                                                        Math.min(v, MAX_MULTI_HEAD_HEADS)
                                                    );
                                                }
                                            }}
                                        />
                                    </div>
                                    <div className={ROW}>
                                        <span className={LABEL_GROUP}>
                                            <Label
                                                htmlFor="multi-head-search-depth"
                                                className={LABEL}
                                            >
                                                {t('multiHead.searchDepth')}
                                            </Label>
                                            <InfoTip label={about(t('multiHead.searchDepth'))}>
                                                {t('multiHead.searchHelp')}
                                            </InfoTip>
                                        </span>
                                        <Select
                                            value={multiHeadSearchDepth}
                                            onValueChange={(v) =>
                                                setMultiHeadSearchDepth(
                                                    v as 'fast' | 'balanced' | 'thorough'
                                                )
                                            }
                                        >
                                            <SelectTrigger
                                                id="multi-head-search-depth"
                                                className="h-7 w-36 shrink-0 text-xs"
                                            >
                                                <SelectValue />
                                            </SelectTrigger>
                                            <SelectContent>
                                                <SelectItem value="fast" className="text-xs">
                                                    {t('autoPaintTab.tierFast')}
                                                </SelectItem>
                                                <SelectItem value="balanced" className="text-xs">
                                                    {t('autoPaintTab.tierBalanced')}
                                                </SelectItem>
                                                <SelectItem value="thorough" className="text-xs">
                                                    {t('autoPaintTab.tierThorough')}
                                                </SelectItem>
                                            </SelectContent>
                                        </Select>
                                    </div>
                                    <div className={ROW}>
                                        <span className={LABEL_GROUP}>
                                            <Label
                                                htmlFor="multi-head-color-mode"
                                                className={LABEL}
                                            >
                                                {t('multiHead.colorGrouping')}
                                            </Label>
                                            <InfoTip label={about(t('multiHead.colorGrouping'))}>
                                                {t('multiHead.colorGroupingHelp')}
                                            </InfoTip>
                                        </span>
                                        <Select
                                            value={multiHeadColorMode}
                                            onValueChange={(v) =>
                                                setMultiHeadColorMode(v as 'luminance' | 'color')
                                            }
                                        >
                                            <SelectTrigger
                                                id="multi-head-color-mode"
                                                className="h-7 w-36 shrink-0 text-xs"
                                            >
                                                <SelectValue />
                                            </SelectTrigger>
                                            <SelectContent>
                                                <SelectItem value="luminance" className="text-xs">
                                                    {t('multiHead.layerBasedGrouping')}
                                                </SelectItem>
                                                <SelectItem value="color" className="text-xs">
                                                    {t('multiHead.colorBasedGrouping')}
                                                </SelectItem>
                                            </SelectContent>
                                        </Select>
                                    </div>
                                </div>
                            )}
                            <p className="sr-only" role="status" aria-live="polite">
                                {conflictNote?.text ?? ''}
                            </p>
                        </div>
                    )}

                    {/* Optimizer Settings */}
                    {filaments.length > 0 && (
                        <div
                            className={`space-y-2 transition-opacity ${enhancedColorMatch ? 'opacity-100' : 'opacity-40 pointer-events-none'}`}
                        >
                            <SectionLabel>{t('autoPaintTab.sectionOptimizer')}</SectionLabel>
                            <div className="space-y-2">
                                <div className="flex items-center gap-2">
                                    <Label
                                        htmlFor="optimizer-algorithm"
                                        className="w-28 shrink-0 text-xs text-muted-foreground whitespace-nowrap"
                                    >
                                        {t('autoPaintTab.algorithm')}
                                    </Label>
                                    <Select
                                        value={optimizerAlgorithm}
                                        onValueChange={setOptimizerAlgorithm}
                                        disabled={!enhancedColorMatch}
                                    >
                                        <SelectTrigger
                                            id="optimizer-algorithm"
                                            className="h-7 text-xs flex-1"
                                        >
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            {OPTIMIZER_TIERS.map((tier) => (
                                                <SelectItem
                                                    key={tier.value}
                                                    value={tier.value}
                                                    className="text-xs"
                                                >
                                                    {t(tier.labelKey)}
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                </div>
                                {optimizerAlgorithm === 'exact' && (
                                    <div
                                        className={`rounded-md border px-2 py-1.5 text-[10px] sm:ml-[7.5rem] ${
                                            exactBaseOrderIsLarge
                                                ? 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                                                : 'border-border/50 bg-muted/30 text-muted-foreground'
                                        }`}
                                    >
                                        {t('autoPaintTab.exactSearchEstimate', {
                                            orders: formatBaseOrderCount(
                                                exactBaseOrderCount,
                                                i18n.resolvedLanguage ?? 'en'
                                            ),
                                        })}
                                    </div>
                                )}
                                <div className="flex items-center gap-2">
                                    <Label
                                        htmlFor="region-weighting"
                                        className="w-28 shrink-0 text-xs text-muted-foreground whitespace-nowrap"
                                    >
                                        {t('autoPaintTab.regionPriority')}
                                    </Label>
                                    <Select
                                        value={regionWeightingMode}
                                        onValueChange={setRegionWeightingMode}
                                        disabled={!enhancedColorMatch}
                                    >
                                        <SelectTrigger
                                            id="region-weighting"
                                            className="h-7 text-xs flex-1"
                                        >
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="uniform" className="text-xs">
                                                {t('autoPaintTab.uniformAllEqual')}
                                            </SelectItem>
                                            <SelectItem value="center" className="text-xs">
                                                {t('autoPaintTab.centerWeighted')}
                                            </SelectItem>
                                            <SelectItem value="edge" className="text-xs">
                                                {t('autoPaintTab.edgeWeighted')}
                                            </SelectItem>
                                        </SelectContent>
                                    </Select>
                                </div>
                                <div className="flex items-center gap-2">
                                    <Label
                                        htmlFor="transition-opacity"
                                        className="w-28 shrink-0 text-xs text-muted-foreground whitespace-nowrap"
                                    >
                                        {t('autoPaintTab.transitionDetail')}
                                    </Label>
                                    <Select
                                        value={transitionOpacity.toString()}
                                        onValueChange={(value) =>
                                            setTransitionOpacity(
                                                Number(value) as AutoPaintTransitionOpacity
                                            )
                                        }
                                        disabled={!enhancedColorMatch}
                                    >
                                        <SelectTrigger
                                            id="transition-opacity"
                                            className="h-7 text-xs flex-1"
                                        >
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="0.8" className="text-xs">
                                                {t('autoPaintTab.compact80Opacity')}
                                            </SelectItem>
                                            <SelectItem value="0.9" className="text-xs">
                                                {t('autoPaintTab.detailed90Opacity')}
                                            </SelectItem>
                                            <SelectItem value="0.95" className="text-xs">
                                                {t('autoPaintTab.maximum95Opacity')}
                                            </SelectItem>
                                        </SelectContent>
                                    </Select>
                                </div>
                                <div className="flex items-center gap-2">
                                    <Label
                                        htmlFor="optimizer-seed"
                                        className="w-28 shrink-0 text-xs text-muted-foreground whitespace-nowrap"
                                    >
                                        {t('autoPaintTab.seedOptional')}
                                    </Label>
                                    <Input
                                        id="optimizer-seed"
                                        type="text"
                                        placeholder={t('autoPaintTab.automatic')}
                                        value={localOptimizerSeed}
                                        onChange={(e) => setLocalOptimizerSeed(e.target.value)}
                                        onBlur={() => {
                                            const trimmed = localOptimizerSeed.trim();
                                            if (trimmed === '') {
                                                setOptimizerSeed(undefined);
                                                setLocalOptimizerSeed('');
                                                return;
                                            }
                                            const val = parseInt(trimmed, 10);
                                            if (isNaN(val)) {
                                                setLocalOptimizerSeed(
                                                    optimizerSeed?.toString() ?? ''
                                                );
                                                return;
                                            }
                                            setOptimizerSeed(val);
                                            setLocalOptimizerSeed(val.toString());
                                        }}
                                        disabled={!enhancedColorMatch}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter') {
                                                e.currentTarget.blur();
                                            }
                                        }}
                                        className="h-7 text-xs flex-1"
                                    />
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Warning when no filaments */}
                    {filaments.length === 0 && (
                        <div className="mt-3 p-2 rounded-md bg-amber-500/10 border border-amber-500/20 text-amber-600 text-[10px]">
                            {t('autoPaintTab.addAtLeastOneFilamentToGenerateAutoPaint')}
                        </div>
                    )}

                    {/* Warning when no image colors */}
                    {filaments.length > 0 && filteredCount === 0 && (
                        <div className="mt-3 p-2 rounded-md bg-amber-500/10 border border-amber-500/20 text-amber-600 text-[10px]">
                            {t('autoPaintTab.loadAnImageToGenerateAutoPaintLayers')}
                        </div>
                    )}
                </div>
            </CollapsibleCard>

            {/* Calibration Dialog */}
            <FilamentCalibrationDialog
                open={calibrationDialogOpen}
                onClose={handleCloseCalibration}
                filaments={filaments}
                printLayerHeight={printLayerHeight}
                layerHeight={calibrationLayerHeight}
                firstLayerHeight={firstLayerHeight}
                paletteProofSnapshot={autoPaintResult?.finalStack}
                paletteProofImageCanvas={paletteProofImageCanvas}
                paletteProofProfile={activeProfile}
                paletteProofProfileDirty={isDirty}
                onRegisterPaletteProof={handleRegisterPaletteProof}
                onSetPaletteTargetResponse={handleSetPaletteTargetResponse}
                onCompletePaletteProofEvaluation={handleCompletePaletteProofEvaluation}
                onReopenPaletteProofEvaluation={handleReopenPaletteProofEvaluation}
                onDeletePaletteProof={handleDeletePaletteProof}
                onUpsertStackMatrixCalibration={handleUpsertStackMatrixCalibration}
                onDeleteStackMatrixCalibration={handleDeleteStackMatrixCalibration}
                onApply={handleApplyCalibration}
                initialSurface={calibrationInitialSurface}
                initialFilamentId={calibrationInitialFilamentId}
            />
        </TabsContent>
    );
}
