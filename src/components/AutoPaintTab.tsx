import { useTranslation } from 'react-i18next';
import { localizeDecimal } from '../lib/numberFormat';
import type { TFunction } from 'i18next';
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
import type { AutoPaintProfile } from '../lib/profileManager';
import type { ProfileManagerState } from '../hooks/useProfileManager';
import type {
    AutoPaintRepeatLimit,
    AutoPaintTransitionOpacity,
    Filament,
    FillerResult,
} from '../types';
import { fillerEmptyKey, fillerSharePercent, formatFillerDelta } from '../lib/fillerFilament';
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

function SectionLabel({ children, first = false }: { children: React.ReactNode; first?: boolean }) {
    return (
        <h4
            className={`${first ? '' : 'pt-2 '}text-[11px] font-medium uppercase tracking-wider text-muted-foreground`}
        >
            {children}
        </h4>
    );
}

const ROW = 'flex min-h-7 flex-wrap items-center justify-between gap-x-3 gap-y-1';
const LABEL_GROUP = 'flex min-w-0 items-center gap-1';
const LABEL = 'cursor-pointer text-xs font-medium text-foreground';
const SUBRULE = 'ml-1 border-l-2 border-border/60 pl-3';
const SUBLIST = `${SUBRULE} space-y-2`;
// A switched-off row or group fades once; its disabled controls don't fade a second time.
const DIMMED = 'opacity-60 pointer-events-none [&_:disabled]:!opacity-100 [&_[data-disabled]]:!opacity-100';
const ICON_BTN =
    'h-8 w-8 text-muted-foreground hover:text-primary cursor-pointer flex-shrink-0 disabled:opacity-40 disabled:cursor-not-allowed';

const CONFLICT_NOTE_MS = 4000;
type ConflictAnchor = 'flatPaint' | 'regionStacks' | 'multiHead';
interface ConflictNoteState {
    anchor: ConflictAnchor;
    text: string;
}

function ConflictNote({ note, anchor }: { note: ConflictNoteState | null; anchor: ConflictAnchor }) {
    if (note?.anchor !== anchor) return null;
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

function SwitchRow({
    id,
    testId,
    label,
    tip,
    aboutLabel,
    checked,
    onCheckedChange,
    disabled,
    dimmed,
}: {
    id: string;
    testId: string;
    label: string;
    tip?: string;
    aboutLabel?: string;
    checked: boolean;
    onCheckedChange: (checked: boolean) => void;
    disabled?: boolean;
    dimmed?: boolean;
}) {
    return (
        <div
            className={
                dimmed !== undefined
                    ? `${ROW} transition-opacity ${dimmed ? DIMMED : 'opacity-100'}`
                    : ROW
            }
        >
            {tip ? (
                <span className={LABEL_GROUP}>
                    <Label htmlFor={id} className={LABEL}>
                        {label}
                    </Label>
                    <InfoTip label={aboutLabel ?? label}>{tip}</InfoTip>
                </span>
            ) : (
                <Label htmlFor={id} className={LABEL}>
                    {label}
                </Label>
            )}
            <Switch
                id={id}
                data-testid={testId}
                checked={checked}
                onCheckedChange={onCheckedChange}
                disabled={disabled}
            />
        </div>
    );
}

function SelectRow({
    id,
    label,
    tip,
    aboutLabel,
    value,
    onValueChange,
    options,
    disabled,
    dimmed,
    compact = false,
}: {
    id: string;
    label: string;
    tip?: string;
    aboutLabel?: string;
    value: string;
    onValueChange: (value: string) => void;
    options: ReadonlyArray<readonly [string, string]>;
    disabled?: boolean;
    dimmed?: boolean;
    compact?: boolean;
}) {
    const labelEl = tip ? (
        <span className={LABEL_GROUP}>
            <Label htmlFor={id} className={LABEL}>
                {label}
            </Label>
            <InfoTip label={aboutLabel ?? label}>{tip}</InfoTip>
        </span>
    ) : (
        <Label
            htmlFor={id}
            className={
                compact
                    ? 'w-28 shrink-0 text-xs text-muted-foreground whitespace-nowrap'
                    : `${LABEL} whitespace-nowrap`
            }
        >
            {label}
        </Label>
    );
    return (
        <div
            className={
                compact
                    ? 'flex items-center gap-2'
                    : dimmed !== undefined
                      ? `${ROW} transition-opacity ${dimmed ? DIMMED : 'opacity-100'}`
                      : ROW
            }
        >
            {labelEl}
            <Select value={value} onValueChange={onValueChange} disabled={disabled}>
                <SelectTrigger
                    id={id}
                    className={
                        tip ? 'ml-auto h-7 w-36 shrink-0 text-xs' : 'h-7 text-xs flex-1'
                    }
                >
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    {options.map(([optValue, optLabel]) => (
                        <SelectItem key={optValue} value={optValue} className="text-xs">
                            {optLabel}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
        </div>
    );
}

const FILAMENT_DEFAULT = 'auto';
const filamentOptionValue = (id: string) => `filament:${id}`;

function fillerResultText(result: FillerResult, t: TFunction<'printing'>) {
    if (result.status === 'pending') return t('autoPaintTab.fillerPending');
    const summary = result.summary;
    const share = fillerSharePercent(summary.share);
    if (share === 0) return t(fillerEmptyKey(summary));
    const parts = [t('autoPaintTab.fillerShare', { share })];
    if (summary.noFreeHead) parts.push(t('autoPaintTab.fillerPartlyNoFreeHead'));
    if (summary.swapDelta) {
        parts.push(
            t('autoPaintTab.fillerSwaps', {
                count: Math.abs(summary.swapDelta),
                delta: formatFillerDelta(summary.swapDelta),
            })
        );
    }
    if (summary.toolChangeDelta) {
        parts.push(
            t('autoPaintTab.fillerToolChanges', {
                count: Math.abs(summary.toolChangeDelta),
                delta: formatFillerDelta(summary.toolChangeDelta),
            })
        );
    }
    if (summary.peakFilaments !== undefined && summary.peakLimit !== undefined) {
        parts.push(
            t('autoPaintTab.fillerPeak', {
                peak: summary.peakFilaments,
                limit: summary.peakLimit,
            })
        );
    }
    return parts.join(' · ');
}

/**
 * One row that picks a profile filament, or a default option (Auto or None)
 * stored as null. Used by the Base and Filler sections.
 */
function ProfileFilamentSelectRow({
    id,
    testId,
    label,
    tip,
    defaultLabel,
    filaments,
    filamentId,
    onChange,
}: {
    id: string;
    testId: string;
    label: string;
    tip: string;
    defaultLabel: string;
    filaments: readonly Filament[];
    filamentId: string | null;
    onChange?: (id: string | null) => void;
}) {
    const { t } = useTranslation('printing');
    const value =
        filamentId && filaments.some((filament) => filament.id === filamentId)
            ? filamentOptionValue(filamentId)
            : FILAMENT_DEFAULT;
    return (
        <div className={ROW}>
            <span className={LABEL_GROUP}>
                <Label htmlFor={id} className={LABEL}>
                    {label}
                </Label>
                <InfoTip label={t('autoPaintTab.aboutSetting', { setting: label })}>{tip}</InfoTip>
            </span>
            <Select
                value={value}
                onValueChange={(next) => {
                    const filament = filaments.find(
                        (entry) => filamentOptionValue(entry.id) === next
                    );
                    onChange?.(filament ? filament.id : null);
                }}
                disabled={!onChange}
            >
                <SelectTrigger id={id} data-testid={testId} className="ml-auto h-7 w-36 shrink-0 text-xs">
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem value={FILAMENT_DEFAULT} className="text-xs">
                        {defaultLabel}
                    </SelectItem>
                    {filaments.map((filament) => (
                        <SelectItem
                            key={filament.id}
                            value={filamentOptionValue(filament.id)}
                            className="text-xs"
                        >
                            <span className="flex min-w-0 items-center gap-1.5">
                                <span
                                    aria-hidden
                                    className="h-3 w-3 shrink-0 rounded-sm border border-border"
                                    style={{ background: filament.color }}
                                />
                                <span className="truncate">
                                    {filament.name?.trim() || filament.color}
                                </span>
                            </span>
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
        </div>
    );
}

/** The Base section: a fixed base layer filament under the stack, or None (#95). */
function BaseSection({
    filaments,
    baseFilamentId,
    onChange,
}: {
    filaments: readonly Filament[];
    baseFilamentId: string | null;
    onChange?: (id: string | null) => void;
}) {
    const { t } = useTranslation('printing');
    return (
        <div className="space-y-2" data-testid="autopaint-base-section">
            <SectionLabel>{t('autoPaintTab.sectionBase')}</SectionLabel>
            <ProfileFilamentSelectRow
                id="autopaint-base"
                testId="autopaint-base-select"
                label={t('autoPaintTab.baseLayer')}
                tip={t('autoPaintTab.baseLayerTip')}
                defaultLabel={t('autoPaintTab.baseNone')}
                filaments={filaments}
                filamentId={baseFilamentId}
                onChange={onChange}
            />
        </div>
    );
}

/** The Filler section: one select for the hidden material, and its result line. */
function FillerSection({
    filaments,
    fillerFilamentId,
    onChange,
    result,
}: {
    filaments: readonly Filament[];
    fillerFilamentId: string | null;
    onChange?: (id: string | null) => void;
    result?: FillerResult;
}) {
    const { t } = useTranslation('printing');
    const chosen =
        !!fillerFilamentId && filaments.some((filament) => filament.id === fillerFilamentId);
    return (
        <div className="space-y-2" data-testid="autopaint-filler-section">
            <SectionLabel>{t('autoPaintTab.sectionFiller')}</SectionLabel>
            <ProfileFilamentSelectRow
                id="autopaint-filler"
                testId="autopaint-filler-select"
                label={t('autoPaintTab.hiddenMaterial')}
                tip={t('autoPaintTab.hiddenMaterialTip')}
                defaultLabel={t('autoPaintTab.fillerAuto')}
                filaments={filaments}
                filamentId={fillerFilamentId}
                onChange={onChange}
            />
            {chosen && result && (
                <p
                    role="status"
                    data-testid="autopaint-filler-result"
                    className="text-[10px] font-medium text-primary"
                >
                    {fillerResultText(result, t)}
                </p>
            )}
        </div>
    );
}

function ProfileColorDots({
    filaments,
    showOverflow = false,
}: {
    filaments: ReadonlyArray<{ color: string }>;
    showOverflow?: boolean;
}) {
    return (
        <span className="flex shrink-0 gap-0.5" aria-hidden={!showOverflow || undefined}>
            {filaments.slice(0, 4).map((f, i) => (
                <span
                    key={i}
                    className="w-3 h-3 rounded-full border border-border/50"
                    style={{ backgroundColor: f.color }}
                />
            ))}
            {showOverflow && filaments.length > 4 && (
                <span className="text-[9px] text-muted-foreground ml-0.5">
                    +{filaments.length - 4}
                </span>
            )}
        </span>
    );
}

function ProfileSelectItem({ profile }: { profile: Pick<AutoPaintProfile, 'id' | 'name' | 'filaments'> }) {
    return (
        <SelectItem value={profile.id} className="text-xs">
            <div className="flex min-w-0 items-center gap-2">
                <ProfileColorDots filaments={profile.filaments} showOverflow />
                <span className="truncate">{profile.name}</span>
            </div>
        </SelectItem>
    );
}

function ProfileNamePopover({
    open,
    onOpenChange,
    title,
    triggerTitle,
    placeholder,
    value,
    onChange,
    onSubmit,
    submitLabel,
    disabled,
    icon,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    title: string;
    triggerTitle: string;
    placeholder: string;
    value: string;
    onChange: (v: string) => void;
    onSubmit: () => void;
    submitLabel: string;
    disabled?: boolean;
    icon: React.ReactNode;
}) {
    return (
        <Popover open={open} onOpenChange={onOpenChange}>
            <PopoverTrigger asChild>
                <Button
                    variant="ghost"
                    size="icon"
                    className={ICON_BTN}
                    title={triggerTitle}
                    disabled={disabled}
                >
                    {icon}
                </Button>
            </PopoverTrigger>
            <PopoverContent className="w-64 p-3" align="end">
                <div className="space-y-2">
                    <h4 className="text-xs font-semibold">{title}</h4>
                    <Input
                        placeholder={placeholder}
                        value={value}
                        onChange={(e) => onChange(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter') onSubmit();
                        }}
                        className="h-8 text-xs"
                        autoFocus
                    />
                    <Button
                        size="sm"
                        onClick={onSubmit}
                        disabled={!value.trim()}
                        className="w-full h-7 text-xs cursor-pointer"
                    >
                        {submitLabel}
                    </Button>
                </div>
            </PopoverContent>
        </Popover>
    );
}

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
        ? t('autoPaintTab.separationWorst', { value: report.maximumPreservedDeltaE.toFixed(1) })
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

const OPTIMIZER_TIERS: ReadonlyArray<readonly [OptimizerTierValue, string]> = [
    ['fast', 'autoPaintTab.tierFast'],
    ['balanced', 'autoPaintTab.tierBalanced'],
    ['thorough', 'autoPaintTab.tierThorough'],
    ['deep', 'autoPaintTab.tierDeep'],
    ['exact', 'autoPaintTab.tierExact'],
];

const REPEAT_LIMIT_OPTIONS: ReadonlyArray<readonly [string, string]> = [
    ['0', 'autoPaintTab.off'],
    ['2', 'autoPaintTab.upTo2ExtraAppearances'],
    ['4', 'autoPaintTab.upTo4ExtraAppearances'],
    ['6', 'autoPaintTab.upTo6ExtraAppearances'],
    ['8', 'autoPaintTab.upTo8ExtraAppearances'],
    ['12', 'autoPaintTab.upTo12ExtraAppearances'],
];

function formatBaseOrderCount(count: number, locale: string): string {
    return new Intl.NumberFormat(locale, {
        notation: count >= 1_000_000 ? 'compact' : 'standard',
        maximumFractionDigits: count >= 1_000_000 ? 1 : 0,
    }).format(count);
}

interface AutoPaintTabProps {
    calibrationDialogOpen: boolean;
    calibrationInitialSurface?: CalibrationSurface;
    calibrationInitialFilamentId?: string;
    onCalibrationDialogOpenChange: (open: boolean) => void;
    onCalibrateFilament: (filamentId: string) => void;
    filaments: Filament[];
    addFilament: () => void;
    removeFilament: (id: string) => void;
    updateFilament: (id: string, updates: Partial<Omit<Filament, 'id'>>) => void;
    onFilamentEditingChange: (id: string, editing: boolean) => void;
    profileManager: ProfileManagerState;
    onLayerHeightChange: (height: number) => void;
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
    firstLayerHeight: number;
    filteredCount: number;
    paletteProofImageCanvas: HTMLCanvasElement | null;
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
    flatPaint: boolean;
    setFlatPaint: (v: boolean) => void;
    flatPaintFaceUp: boolean;
    setFlatPaintFaceUp: (v: boolean) => void;
    regionStacks: boolean;
    setRegionStacks: (v: boolean) => void;
    regionStacksMaxFilaments: number;
    setRegionStacksMaxFilaments: (v: number) => void;
    regionStacksNotice?: string;
    optimizerAlgorithm: OptimizerTierValue;
    setOptimizerAlgorithm: (v: OptimizerTierValue) => void;
    optimizerSeed: number | undefined;
    setOptimizerSeed: (v: number | undefined) => void;
    regionWeightingMode: 'uniform' | 'center' | 'edge';
    setRegionWeightingMode: (v: 'uniform' | 'center' | 'edge') => void;
    multiHeadMode: boolean;
    setMultiHeadMode: (v: boolean) => void;
    multiHeadCount: number;
    setMultiHeadCount: (v: number) => void;
    multiHeadSearchDepth: 'fast' | 'balanced' | 'thorough';
    setMultiHeadSearchDepth: (v: 'fast' | 'balanced' | 'thorough') => void;
    multiHeadColorMode: 'luminance' | 'color';
    setMultiHeadColorMode: (v: 'luminance' | 'color') => void;
    multiHeadNotice?: string;
    /** Filament that prints hidden material; null is Auto (#275). */
    fillerFilamentId?: string | null;
    setFillerFilamentId?: (id: string | null) => void;
    /** What the chosen filler does in the built model. */
    fillerResult?: FillerResult;
    /** Fixed base layer filament under the stack; null is None (#95). */
    baseFilamentId?: string | null;
    setBaseFilamentId?: (id: string | null) => void;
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
    profileManager,
    onLayerHeightChange,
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
    fillerFilamentId = null,
    setFillerFilamentId,
    fillerResult,
    baseFilamentId = null,
    setBaseFilamentId,
    onShowSeparationDetails,
}: AutoPaintTabProps) {
    const {
        profiles,
        activeProfileId,
        templateLoading,
        templateFailed,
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
    } = profileManager;
    const { t, i18n } = useTranslation('printing');
    const about = (setting: string) => t('autoPaintTab.aboutSetting', { setting });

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
    const clearConflictNote = (anchor: ConflictAnchor) => {
        if (conflictNote?.anchor !== anchor) return;
        if (conflictTimerRef.current !== null) window.clearTimeout(conflictTimerRef.current);
        conflictTimerRef.current = null;
        setConflictNote(null);
    };
    const handleFlatPaintToggle = (enabled: boolean) => {
        if (enabled && multiHeadMode) showConflictNote('flatPaint', t('autoPaintTab.multiHeadTurnedOff'));
        else if (!enabled) clearConflictNote('flatPaint');
        setFlatPaint(enabled);
    };
    const handleRegionStacksToggle = (enabled: boolean) => {
        if (enabled && multiHeadMode) showConflictNote('regionStacks', t('autoPaintTab.multiHeadTurnedOff'));
        else if (!enabled) clearConflictNote('regionStacks');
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
    React.useEffect(() => setLocalSeparationMaxDeltaE(separationMaxDeltaE.toString()), [separationMaxDeltaE]);
    const [maxFilamentsDraft, setMaxFilamentsDraft] = React.useState<string | null>(null);
    const [localOptimizerSeed, setLocalOptimizerSeed] = React.useState(
        optimizerSeed?.toString() ?? ''
    );
    React.useEffect(() => setLocalOptimizerSeed(optimizerSeed?.toString() ?? ''), [optimizerSeed]);

    const exactBaseOrderCount = React.useMemo(
        () => getExactBaseOrderCount(filaments.length),
        [filaments.length]
    );
    const exactBaseOrderIsLarge = exactBaseOrderCount >= 1_000_000 || filaments.length >= 9;
    const isTemplateActive = activeProfileId !== null && isTemplateProfileId(activeProfileId);
    const isSnapmaker = activeProfileId === SNAPMAKER_U1.id;
    const profileTriggerRef = React.useRef<HTMLButtonElement>(null);
    const loadTemplateFromEmptyState = React.useCallback(
        (id: string) => {
            handleLoadProfile(id);
            requestAnimationFrame(() => profileTriggerRef.current?.focus());
        },
        [handleLoadProfile]
    );

    const handleCloseCalibration = React.useCallback(
        () => onCalibrationDialogOpenChange(false),
        [onCalibrationDialogOpenChange]
    );
    const handleApplyCalibration = React.useCallback(
        (updates: CalibrationApplyUpdate[]) => {
            for (const update of updates) {
                updateFilament(update.id, { td: update.td, calibration: update.calibration });
            }
        },
        [updateFilament]
    );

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
                                    profiles.map((p) => <ProfileSelectItem key={p.id} profile={p} />)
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
                                            <ProfileSelectItem key={p.id} profile={p} />
                                        ))}
                                    </>
                                )}
                            </SelectContent>
                        </Select>

                        <Button
                            variant="ghost"
                            size="icon"
                            className={ICON_BTN}
                            title={t(
                                isTemplateActive
                                    ? 'autoPaintTab.templatesAreReadOnlyUseSaveAsNewProfile'
                                    : 'autoPaintTab.saveChangesToCurrentProfile'
                            )}
                            disabled={!activeProfileId || !isDirty || isTemplateActive}
                            onClick={handleOverwriteProfile}
                        >
                            <Save className="w-4 h-4" />
                        </Button>

                        <ProfileNamePopover
                            open={showSaveNewPopover}
                            onOpenChange={setShowSaveNewPopover}
                            title={t('autoPaintTab.saveNewProfile')}
                            triggerTitle={t('autoPaintTab.saveAsNewProfile')}
                            placeholder={t('autoPaintTab.profileName')}
                            value={saveProfileName}
                            onChange={setSaveProfileName}
                            onSubmit={() => handleSaveNewProfile(saveProfileName)}
                            submitLabel={t('autoPaintTab.save')}
                            disabled={templateLoading || templateFailed}
                            icon={<FilePlus className="w-4 h-4" />}
                        />

                        <ProfileNamePopover
                            open={showRenamePopover}
                            onOpenChange={setShowRenamePopover}
                            title={t('autoPaintTab.renameProfile')}
                            triggerTitle={t(
                                isTemplateActive
                                    ? 'autoPaintTab.templatesCannotBeRenamed'
                                    : 'autoPaintTab.renameSelectedProfile'
                            )}
                            placeholder={t('autoPaintTab.profileName')}
                            value={renameProfileName}
                            onChange={setRenameProfileName}
                            onSubmit={() => handleRenameProfile(renameProfileName)}
                            submitLabel={t('autoPaintTab.rename')}
                            disabled={!activeProfileId || isTemplateActive}
                            icon={<Pencil className="w-4 h-4" />}
                        />

                        <div className="w-px h-5 bg-border/70 flex-shrink-0" />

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
                            className={ICON_BTN}
                            title={t('autoPaintTab.importProfileFromFile')}
                            onClick={() => importInputRef.current?.click()}
                        >
                            <Upload className="w-4 h-4" />
                        </Button>

                        <Button
                            variant="ghost"
                            size="icon"
                            className={ICON_BTN}
                            title={t('autoPaintTab.exportCurrentFilamentsAsKfilFile')}
                            onClick={handleExportProfile}
                            disabled={filaments.length === 0 || templateLoading || templateFailed}
                        >
                            <Download className="w-4 h-4" />
                        </Button>

                        <div className="w-px h-5 bg-border/70 flex-shrink-0" />

                        <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-muted-foreground hover:text-destructive hover:bg-destructive/10 cursor-pointer flex-shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
                            title={t(
                                isTemplateActive
                                    ? 'autoPaintTab.templatesCannotBeDeleted'
                                    : 'autoPaintTab.deleteSelectedProfile'
                            )}
                            disabled={!activeProfileId || isTemplateActive}
                            onClick={() => activeProfileId && handleDeleteProfile(activeProfileId)}
                        >
                            <Trash2 className="w-4 h-4" />
                        </Button>
                    </div>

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
                                                <ProfileColorDots filaments={p.filaments} />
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
                                onClick={() => onCalibrationDialogOpenChange(true)}
                                className="w-full text-xs gap-1.5 h-8 cursor-pointer"
                            >
                                <FlaskConical className="w-3.5 h-3.5" />
                                {t('autoPaintTab.calibrate')}
                            </Button>
                        )}
                    </div>

                    {filaments.length > 0 && (
                        <>
                            {/* Max Height Constraint */}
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
                                                    autoPaintMaxHeight <
                                                        autoPaintResult.autoHeight && (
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
                                            (autoPaintResult?.totalHeight !== undefined
                                                ? localizeDecimal(autoPaintResult.totalHeight.toFixed(1), i18n.resolvedLanguage)
                                                : undefined) ??
                                            t('autoPaintTab.auto')
                                        }
                                        onChange={(e) => {
                                            const v = e.target.value;
                                            if (v === '' || v === undefined) {
                                                setAutoPaintMaxHeight(undefined);
                                            } else {
                                                const num = Number(v);
                                                if (!isNaN(num) && num > 0)
                                                    setAutoPaintMaxHeight(num);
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
                                                {t(
                                                    printableFeatureIsComputing
                                                        ? 'autoPaintTab.analyzingPrintableDetail'
                                                        : 'autoPaintTab.optimizingFilamentOrder'
                                                )}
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

                            {/* Color matching */}
                            <div className="space-y-2">
                                <SectionLabel>{t('autoPaintTab.sectionColorMatching')}</SectionLabel>
                                <SwitchRow
                                    id="omit-at-risk-pixels"
                                    testId="autopaint-omit-at-risk-pixels"
                                    label={t('autoPaintTab.omitIsolatedColorSpecks')}
                                    aboutLabel={about(t('autoPaintTab.omitIsolatedColorSpecks'))}
                                    tip={t(
                                        'autoPaintTab.onlyReplacesColorsUsedExclusivelyInTinyEnclosedSpecks'
                                    )}
                                    checked={omitAtRiskPixels}
                                    onCheckedChange={setOmitAtRiskPixels}
                                />
                                <PrintableFeaturePreview
                                    simulation={printableFeatureSimulation}
                                    isComputing={printableFeatureIsComputing}
                                    className={SUBRULE}
                                />
                                <SwitchRow
                                    id="enhanced-color-match"
                                    testId="autopaint-enhanced-color-match"
                                    label={t('autoPaintTab.enhancedColorMatching')}
                                    aboutLabel={about(t('autoPaintTab.enhancedColorMatching'))}
                                    tip={t('autoPaintTab.enhancedColorMatchingTip')}
                                    checked={enhancedColorMatch}
                                    onCheckedChange={setEnhancedColorMatch}
                                />
                                <div className={SUBLIST}>
                                    <SelectRow
                                        id="repeated-swaps"
                                        label={t('autoPaintTab.totalRepeatLimit')}
                                        value={maxRepeatedSwaps.toString()}
                                        onValueChange={(value) =>
                                            setMaxRepeatedSwaps(
                                                Number(value) as AutoPaintRepeatLimit
                                            )
                                        }
                                        disabled={!enhancedColorMatch}
                                        dimmed={!enhancedColorMatch}
                                        options={REPEAT_LIMIT_OPTIONS.map(([v, k]) => [v, t(k)])}
                                    />
                                    <SwitchRow
                                        id="preserve-separation"
                                        testId="autopaint-preserve-separation"
                                        label={t('autoPaintTab.preserveColorSeparation')}
                                        checked={preserveSeparation}
                                        onCheckedChange={setPreserveSeparation}
                                        disabled={!enhancedColorMatch}
                                        dimmed={!enhancedColorMatch}
                                    />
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
                                                        setLocalSeparationMaxDeltaE(
                                                            event.target.value
                                                        )
                                                    }
                                                    onBlur={() => {
                                                        const parsed = Number(
                                                            localSeparationMaxDeltaE
                                                        );
                                                        const normalized =
                                                            localSeparationMaxDeltaE.trim() ===
                                                                '' || !Number.isFinite(parsed)
                                                                ? separationMaxDeltaE
                                                                : normalizeSeparationMaxDeltaE(
                                                                      parsed
                                                                  );
                                                        setSeparationMaxDeltaE(normalized);
                                                        setLocalSeparationMaxDeltaE(
                                                            normalized.toString()
                                                        );
                                                    }}
                                                    onKeyDown={(event) => {
                                                        if (event.key === 'Enter')
                                                            event.currentTarget.blur();
                                                    }}
                                                    className="h-7 w-20 shrink-0 text-right font-mono text-xs font-semibold"
                                                />
                                            </div>
                                            <SwitchRow
                                                id="fail-on-separation-error"
                                                testId="autopaint-fail-on-separation-error"
                                                label={t(
                                                    'autoPaintTab.requireAUniqueMatchForEveryColor'
                                                )}
                                                aboutLabel={about(
                                                    t(
                                                        'autoPaintTab.requireAUniqueMatchForEveryColor'
                                                    )
                                                )}
                                                tip={t('autoPaintTab.requireEveryColorTip')}
                                                checked={failOnSeparationError}
                                                onCheckedChange={setFailOnSeparationError}
                                            />
                                            {autoPaintResult?.colorSeparation && (
                                                <ColorSeparationSummary
                                                    report={autoPaintResult.colorSeparation}
                                                    onShowDetails={onShowSeparationDetails}
                                                />
                                            )}
                                        </>
                                    )}
                                    <SwitchRow
                                        id="height-dithering"
                                        testId="autopaint-height-dithering"
                                        label={t('autoPaintTab.heightDithering')}
                                        checked={heightDithering}
                                        onCheckedChange={setHeightDithering}
                                        disabled={!enhancedColorMatch}
                                        dimmed={!enhancedColorMatch}
                                    />
                                </div>
                            </div>

                            {/* Print method: Flat Paint, Per-region stacks, Multi-head */}
                            <div className="space-y-2">
                                <SectionLabel>{t('autoPaintTab.sectionPrintMethod')}</SectionLabel>
                                <SwitchRow
                                    id="flat-paint"
                                    testId="autopaint-flat-paint"
                                    label={t('autoPaintTab.flatPaint')}
                                    aboutLabel={about(t('autoPaintTab.flatPaint'))}
                                    tip={t('autoPaintTab.flatPaintTip')}
                                    checked={flatPaint}
                                    onCheckedChange={handleFlatPaintToggle}
                                />
                                <ConflictNote note={conflictNote} anchor="flatPaint" />
                                <div className={SUBLIST}>
                                    <SwitchRow
                                        id="flat-paint-face-up"
                                        testId="autopaint-flat-paint-face-up"
                                        label={t('autoPaintTab.faceUpNoClearLayer')}
                                        checked={flatPaintFaceUp}
                                        onCheckedChange={setFlatPaintFaceUp}
                                        disabled={!flatPaint}
                                        dimmed={!flatPaint}
                                    />
                                </div>

                                <SwitchRow
                                    id="region-stacks"
                                    testId="autopaint-region-stacks"
                                    label={t('autoPaintTab.regionStacks')}
                                    aboutLabel={about(t('autoPaintTab.regionStacks'))}
                                    tip={t('autoPaintTab.regionStacksTip')}
                                    checked={regionStacks}
                                    onCheckedChange={handleRegionStacksToggle}
                                />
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
                                                value={
                                                    maxFilamentsDraft ?? regionStacksMaxFilaments
                                                }
                                                min={MIN_MAX_FILAMENTS_PER_LAYER}
                                                max={MAX_MAX_FILAMENTS_PER_LAYER}
                                                step={1}
                                                onChange={(e) => {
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

                                <SwitchRow
                                    id="multi-head-mode"
                                    testId="autopaint-multi-head-mode"
                                    label={t('multiHead.mode')}
                                    aboutLabel={about(t('multiHead.mode'))}
                                    tip={t('multiHead.tip', { heads: multiHeadCount })}
                                    checked={multiHeadMode}
                                    onCheckedChange={handleMultiHeadToggle}
                                />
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
                                        <SelectRow
                                            id="multi-head-search-depth"
                                            label={t('multiHead.searchDepth')}
                                            aboutLabel={about(t('multiHead.searchDepth'))}
                                            tip={t('multiHead.searchHelp')}
                                            value={multiHeadSearchDepth}
                                            onValueChange={(v) =>
                                                setMultiHeadSearchDepth(
                                                    v as 'fast' | 'balanced' | 'thorough'
                                                )
                                            }
                                            options={[
                                                ['fast', t('autoPaintTab.tierFast')],
                                                ['balanced', t('autoPaintTab.tierBalanced')],
                                                ['thorough', t('autoPaintTab.tierThorough')],
                                            ]}
                                        />
                                        <SelectRow
                                            id="multi-head-color-mode"
                                            label={t('multiHead.colorGrouping')}
                                            aboutLabel={about(t('multiHead.colorGrouping'))}
                                            tip={t('multiHead.colorGroupingHelp')}
                                            value={multiHeadColorMode}
                                            onValueChange={(v) =>
                                                setMultiHeadColorMode(v as 'luminance' | 'color')
                                            }
                                            options={[
                                                ['luminance', t('multiHead.layerBasedGrouping')],
                                                ['color', t('multiHead.colorBasedGrouping')],
                                            ]}
                                        />
                                    </div>
                                )}
                                <p className="sr-only" role="status" aria-live="polite">
                                    {conflictNote?.text ?? ''}
                                </p>
                            </div>

                            {/* Base: a fixed base layer under the stack */}
                            <BaseSection
                                filaments={filaments}
                                baseFilamentId={baseFilamentId}
                                onChange={setBaseFilamentId}
                            />

                            {/* Filler: one filament for hidden material */}
                            <FillerSection
                                filaments={filaments}
                                fillerFilamentId={fillerFilamentId}
                                onChange={setFillerFilamentId}
                                result={fillerResult}
                            />

                            {/* Optimizer Settings */}
                            <div
                                className={`space-y-2 transition-opacity ${enhancedColorMatch ? 'opacity-100' : DIMMED}`}
                            >
                                <SectionLabel>{t('autoPaintTab.sectionOptimizer')}</SectionLabel>
                                <div className="space-y-2">
                                    <SelectRow
                                        compact
                                        id="optimizer-algorithm"
                                        label={t('autoPaintTab.algorithm')}
                                        value={optimizerAlgorithm}
                                        onValueChange={(v) =>
                                            setOptimizerAlgorithm(v as OptimizerTierValue)
                                        }
                                        disabled={!enhancedColorMatch}
                                        options={OPTIMIZER_TIERS.map(([v, k]) => [v, t(k)])}
                                    />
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
                                    <SelectRow
                                        compact
                                        id="region-weighting"
                                        label={t('autoPaintTab.regionPriority')}
                                        value={regionWeightingMode}
                                        onValueChange={(v) =>
                                            setRegionWeightingMode(
                                                v as 'uniform' | 'center' | 'edge'
                                            )
                                        }
                                        disabled={!enhancedColorMatch}
                                        options={[
                                            ['uniform', t('autoPaintTab.uniformAllEqual')],
                                            ['center', t('autoPaintTab.centerWeighted')],
                                            ['edge', t('autoPaintTab.edgeWeighted')],
                                        ]}
                                    />
                                    <SelectRow
                                        compact
                                        id="transition-opacity"
                                        label={t('autoPaintTab.transitionDetail')}
                                        value={transitionOpacity.toString()}
                                        onValueChange={(value) =>
                                            setTransitionOpacity(
                                                Number(value) as AutoPaintTransitionOpacity
                                            )
                                        }
                                        disabled={!enhancedColorMatch}
                                        options={[
                                            ['0.8', t('autoPaintTab.compact80Opacity')],
                                            ['0.9', t('autoPaintTab.detailed90Opacity')],
                                            ['0.95', t('autoPaintTab.maximum95Opacity')],
                                        ]}
                                    />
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
                                                if (e.key === 'Enter') e.currentTarget.blur();
                                            }}
                                            className="h-7 text-xs flex-1"
                                        />
                                    </div>
                                </div>
                            </div>
                        </>
                    )}

                    {(filaments.length === 0 || filteredCount === 0) && (
                        <div className="mt-3 p-2 rounded-md bg-amber-500/10 border border-amber-500/20 text-amber-600 text-[10px]">
                            {filaments.length === 0
                                ? t('autoPaintTab.addAtLeastOneFilamentToGenerateAutoPaint')
                                : t('autoPaintTab.loadAnImageToGenerateAutoPaintLayers')}
                        </div>
                    )}
                </div>
            </CollapsibleCard>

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
                profileManager={profileManager}
                onApply={handleApplyCalibration}
                initialSurface={calibrationInitialSurface}
                initialFilamentId={calibrationInitialFilamentId}
                heads={
                    multiHeadMode && Number.isInteger(multiHeadCount) && multiHeadCount >= 2
                        ? multiHeadCount
                        : undefined
                }
            />
        </TabsContent>
    );
}
