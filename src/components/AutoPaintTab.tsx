import { useTranslation } from 'react-i18next';
import { formatFixed, localizeDecimal } from '../lib/numberFormat';
import type { TFunction } from 'i18next';
import { translateMessage } from '../lib/runtimeMessages';
import React from 'react';
import { CollapsibleCard, DirtyDot } from '@/components/CollapsibleCard';
import { NumberInput, Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Plus, Globe, Loader2, FlaskConical, X } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { TabsContent } from '@/components/ui/tabs';
import { InfoTip } from '@/components/ui/info-tip';
import { Slider } from '@/components/ui/slider';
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
    RuntimeMessage,
} from '../types';
import {
    effectiveFillerFilamentId,
    fillerEmptyKey,
    fillerSharePercent,
    formatFillerDelta,
} from '../lib/fillerFilament';
import { IMPORTANT_AREA_STRENGTH } from '../lib/importantArea';
import { effectiveBaseFilamentId } from '../lib/baseLayer';
import {
    DETAIL_MODES,
    detailModeOf,
    detailModeSettings,
    type DetailMode,
} from '../lib/buildSettings';
import { filamentDisplayName } from '../lib/filamentNames';
import { useBuildSettings } from '../hooks/useBuildSettings';
import FilamentRow from './FilamentRow';
import {
    FilamentCalibrationDialog,
    type CalibrationApplyUpdate,
    type CalibrationSurface,
} from './FilamentCalibrationDialog';
import { CommunityLibraryDialog } from './CommunityLibraryDialog';
import { FilamentLibraryDialog } from './FilamentLibraryDialog';
import FilamentNotice from './FilamentNotice';
import { UNDO_REPLACEMENT_ID } from './ReplaceFilamentDialog';
import { ProfileActions } from './ProfileActionsMenu';
import { communityProfileFromFile } from '../lib/communityCatalog';
import { getExactBaseOrderCount } from '../lib/optimizer';
import { MAX_MULTI_HEAD_HEADS } from '../lib/multiHeadAnalysisColorFirst';
import {
    MAX_MAX_FILAMENTS_PER_LAYER,
    MIN_MAX_FILAMENTS_PER_LAYER,
    normalizeMaxFilamentsPerLayer,
} from '../lib/regionStacks';
import type { PrintablePicture, PrintableWarnings } from '../lib/printableFeatures.ts';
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
// The Optimizer group stays in view but fades while off; its disabled controls don't fade a second time.
const DIMMED =
    'opacity-60 pointer-events-none [&_:disabled]:!opacity-100 [&_[data-disabled]]:!opacity-100';

const CONFLICT_NOTE_MS = 4000;
type ConflictAnchor = 'flatPaint' | 'regionStacks' | 'multiHead';
interface ConflictNoteState {
    anchor: ConflictAnchor;
    text: string;
}

function ConflictNote({
    note,
    anchor,
}: {
    note: ConflictNoteState | null;
    anchor: ConflictAnchor;
}) {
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
    guide,
    aboutLabel,
    checked,
    onCheckedChange,
}: {
    id: string;
    testId: string;
    label: string;
    tip?: string;
    guide?: string;
    aboutLabel?: string;
    checked: boolean;
    onCheckedChange: (checked: boolean) => void;
}) {
    return (
        <div className={ROW}>
            {tip ? (
                <span className={LABEL_GROUP}>
                    <Label htmlFor={id} className={LABEL}>
                        {label}
                    </Label>
                    <InfoTip label={aboutLabel ?? label} guide={guide}>
                        {tip}
                    </InfoTip>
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
            />
        </div>
    );
}

function SelectRow({
    id,
    label,
    tip,
    guide,
    aboutLabel,
    value,
    selectedLabel,
    onValueChange,
    options,
    disabled,
    compact = false,
    fill = false,
}: {
    id: string;
    label: string;
    tip?: string;
    guide?: string;
    aboutLabel?: string;
    value: string;
    selectedLabel?: string;
    onValueChange: (value: string) => void;
    options: ReadonlyArray<readonly [string, string]>;
    disabled?: boolean;
    compact?: boolean;
    /** With a tip, use the whole row, for options too long for the usual width. */
    fill?: boolean;
}) {
    const labelEl = tip ? (
        <span className={LABEL_GROUP}>
            <Label htmlFor={id} className={LABEL}>
                {label}
            </Label>
            <InfoTip label={aboutLabel ?? label} guide={guide}>
                {tip}
            </InfoTip>
        </span>
    ) : (
        <Label
            htmlFor={id}
            className={
                compact
                    ? 'w-28 shrink-0 text-xs text-muted-foreground'
                    : `${LABEL} whitespace-nowrap`
            }
        >
            {label}
        </Label>
    );
    return (
        <div className={compact ? 'flex items-center gap-2' : ROW}>
            {labelEl}
            <Select value={value} onValueChange={onValueChange} disabled={disabled}>
                <SelectTrigger
                    id={id}
                    className={
                        tip && !fill
                            ? 'ml-auto h-7 w-36 shrink-0 text-xs'
                            : 'h-7 min-w-0 text-xs flex-1'
                    }
                >
                    <SelectValue>{selectedLabel}</SelectValue>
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

/** The marked part of the 2D image: how strongly it counts, and the way to its 2D tool. */
function ImportantAreaRow({
    marked,
    strength,
    onStrengthChange,
    onMark,
    ignored,
    empty,
    onEnableEnhanced,
}: {
    marked: boolean;
    strength: number;
    onStrengthChange: (strength: number) => void;
    onMark?: () => void;
    /** The stack goes by brightness only, so marks would change nothing. */
    ignored: boolean;
    /** The marks cover no pixels that print. */
    empty: boolean;
    onEnableEnhanced: () => void;
}) {
    const { t } = useTranslation('printing');
    // Every change plans again, so a drag counts once it ends.
    const [draft, setDraft] = React.useState<number | null>(null);
    // The keyboard reports a change after its commit, so the draft ends with the new strength.
    const [draftedFrom, setDraftedFrom] = React.useState(strength);
    if (draftedFrom !== strength) {
        setDraftedFrom(strength);
        setDraft(null);
    }
    const shown = draft ?? strength;
    const action = marked ? t('autoPaintTab.editMarks') : t('autoPaintTab.markIn2d');
    return (
        <div className="space-y-1" data-testid="autopaint-important-area">
            <div className="flex min-h-7 items-center gap-2">
                <span className="w-28 shrink-0 text-xs text-muted-foreground">
                    {t('autoPaintTab.importantArea')}
                </span>
                {marked && (
                    <>
                        <Slider
                            value={[shown]}
                            min={IMPORTANT_AREA_STRENGTH.min}
                            max={IMPORTANT_AREA_STRENGTH.max}
                            step={IMPORTANT_AREA_STRENGTH.step}
                            onValueChange={([value]) => setDraft(value)}
                            onValueCommit={([value]) => onStrengthChange(value)}
                            disabled={ignored || empty}
                            aria-label={t('autoPaintTab.importantAreaStrength')}
                            className="min-w-8 flex-1 cursor-pointer"
                        />
                        <span className="w-8 shrink-0 text-right text-xs tabular-nums">
                            {shown}%
                        </span>
                    </>
                )}
                <Button
                    type="button"
                    variant="outline"
                    className={`h-7 px-2 text-xs ${marked ? 'shrink-0' : 'flex-1'}`}
                    aria-label={`${action}: ${t('autoPaintTab.importantArea')}`}
                    disabled={!onMark}
                    onClick={onMark}
                    data-testid="autopaint-mark-area"
                >
                    {action}
                </Button>
            </div>
            {marked && empty && (
                <p
                    className="text-[11px] text-muted-foreground"
                    data-testid="autopaint-important-area-empty"
                >
                    {t('autoPaintTab.importantAreaEmpty')}
                </p>
            )}
            {marked && ignored && !empty && (
                <div
                    className="flex items-center gap-2 text-[11px] text-muted-foreground"
                    data-testid="autopaint-important-area-ignored"
                >
                    <span className="min-w-0 flex-1">{t('autoPaintTab.importantAreaIgnored')}</span>
                    <Button
                        type="button"
                        variant="outline"
                        className="h-7 shrink-0 px-2 text-xs"
                        aria-label={t('autoPaintResults.turnOnEnhanced')}
                        onClick={onEnableEnhanced}
                    >
                        {t('autoPaintResults.turnOn')}
                    </Button>
                </div>
            )}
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
    guide,
    defaultLabel,
    filaments,
    filamentId,
    onChange,
}: {
    id: string;
    testId: string;
    label: string;
    tip: string;
    guide: string;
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
                <InfoTip label={t('autoPaintTab.aboutSetting', { setting: label })} guide={guide}>
                    {tip}
                </InfoTip>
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
                <SelectTrigger
                    id={id}
                    data-testid={testId}
                    className="ml-auto h-7 w-36 shrink-0 text-xs"
                >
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
                            <span
                                className="flex min-w-0 items-center gap-1.5"
                                title={filament.color}
                            >
                                <span
                                    aria-hidden
                                    className="h-3 w-3 shrink-0 rounded-sm border border-border"
                                    style={{ background: filament.color }}
                                />
                                <span className="truncate">{filamentDisplayName(filament)}</span>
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
        <div data-testid="autopaint-base-section">
            <ProfileFilamentSelectRow
                id="autopaint-base"
                testId="autopaint-base-select"
                label={t('autoPaintTab.baseLayer')}
                tip={t('autoPaintTab.baseLayerTip')}
                guide="auto-paint#base-layer"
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
            <ProfileFilamentSelectRow
                id="autopaint-filler"
                testId="autopaint-filler-select"
                label={t('autoPaintTab.hiddenMaterial')}
                tip={t('autoPaintTab.hiddenMaterialTip')}
                guide="auto-paint#filler-for-hidden-material"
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

function ProfileSelectItem({
    profile,
}: {
    profile: Pick<AutoPaintProfile, 'id' | 'name' | 'filaments'>;
}) {
    return (
        <SelectItem value={profile.id} className="text-xs">
            <div className="flex min-w-0 items-center gap-2">
                <ProfileColorDots filaments={profile.filaments} showOverflow />
                <span className="truncate">{profile.name}</span>
            </div>
        </SelectItem>
    );
}

function ColorSeparationSummary({
    report,
    onShowDetails,
}: {
    report: ColorSeparationReport;
    onShowDetails?: () => void;
}) {
    const { t, i18n } = useTranslation('printing');
    const kept = t('autoPaintTab.separationKept', {
        kept: report.uniquelyPreservedWithinThresholdCount,
        total: report.requestedColorCount,
    });
    const worst = Number.isFinite(report.maximumPreservedDeltaE)
        ? t('autoPaintTab.separationWorst', {
              value: formatFixed(report.maximumPreservedDeltaE, 1, i18n.resolvedLanguage),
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

const DETAIL_LABELS: Record<DetailMode, string> = {
    shading: 'autoPaintTab.detailShading',
    closest: 'autoPaintTab.detailClosest',
    dithering: 'autoPaintTab.detailDithering',
    separation: 'autoPaintTab.detailSeparation',
};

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
    /** Opens the comparison with an owned filament in this one's place. */
    onReplaceFilament: (filament: Filament) => void;
    /** The replacement just accepted, while it can be undone. */
    replaced: { from: Filament; to: Filament } | null;
    onUndoReplace: () => void;
    onDismissReplaced: () => void;
    onFilamentEditingChange: (id: string, editing: boolean) => void;
    profileManager: ProfileManagerState;
    autoPaintResult?: AutoPaintResult;
    isComputing?: boolean;
    progress?: number;
    error?: RuntimeMessage;
    printableFeatureSimulation?: PrintablePicture;
    printableWarnings?: PrintableWarnings;
    printableFeatureIsComputing?: boolean;
    filteredCount: number;
    /** Part of the 2D image is marked as important. */
    hasImportantArea?: boolean;
    /** The marks cover only pixels that don't print, so they change nothing. */
    importantAreaEmpty?: boolean;
    /** Marks can't change this build, because brightness picks its layers. */
    importantAreaIgnored?: boolean;
    /** Opens the 2D tool that marks it. */
    onMarkImportantArea?: () => void;
    paletteProofImageCanvas: HTMLCanvasElement | null;
    regionStacksNotice?: string;
    multiHeadNotice?: string;
    /** What the chosen filler does in the built model. */
    fillerResult?: FillerResult;
    onShowSeparationDetails?: () => void;
    /** Whether the Community profiles dialog is open; the build button opens it too. */
    communityOpen: boolean;
    onCommunityOpenChange: (open: boolean) => void;
}

/** The Auto-paint settings tab. It reads and changes the build settings through their store. */
export default function AutoPaintTab({
    calibrationDialogOpen,
    calibrationInitialSurface,
    calibrationInitialFilamentId,
    onCalibrationDialogOpenChange,
    onCalibrateFilament,
    onReplaceFilament,
    replaced,
    onUndoReplace,
    onDismissReplaced,
    onFilamentEditingChange,
    profileManager,
    autoPaintResult,
    isComputing = false,
    progress = 0,
    error,
    printableFeatureSimulation,
    printableWarnings,
    printableFeatureIsComputing = false,
    filteredCount,
    hasImportantArea = false,
    importantAreaEmpty = false,
    importantAreaIgnored = false,
    onMarkImportantArea,
    paletteProofImageCanvas,
    regionStacksNotice,
    multiHeadNotice,
    fillerResult,
    onShowSeparationDetails,
    communityOpen,
    onCommunityOpenChange: setCommunityOpen,
}: AutoPaintTabProps) {
    const { settings, actions } = useBuildSettings();
    const {
        filaments,
        autoPaintMaxHeight,
        layerHeight: printLayerHeight,
        calibrationLayerHeight,
        slicerFirstLayerHeight: firstLayerHeight,
        enhancedColorMatch,
        preserveSeparation,
        separationMaxDeltaE,
        failOnSeparationError,
        maxRepeatedSwaps,
        transitionOpacity,
        heightDithering,
        omitAtRiskPixels,
        flatPaint,
        flatPaintFaceUp,
        regionStacks,
        regionStacksMaxFilaments,
        optimizerAlgorithm,
        optimizerSeed,
        regionWeightingMode,
        importantAreaStrength,
        multiHeadMode,
        multiHeadCount,
        multiHeadSearchDepth,
        multiHeadColorMode,
    } = settings;
    const {
        removeFilament,
        updateFilament,
        setAutoPaintMaxHeight,
        setEnhancedColorMatch,
        setSeparationMaxDeltaE,
        setFailOnSeparationError,
        setMaxRepeatedSwaps,
        setTransitionOpacity,
        setOmitAtRiskPixels,
        setFlatPaint,
        setFlatPaintFaceUp,
        setRegionStacks,
        setRegionStacksMaxFilaments,
        setOptimizerAlgorithm,
        setOptimizerSeed,
        setRegionWeightingMode,
        setImportantAreaStrength,
        setMultiHeadMode,
        setMultiHeadCount,
        setMultiHeadSearchDepth,
        setMultiHeadColorMode,
        setFillerFilamentId,
        setBaseFilamentId,
    } = actions;
    const detailMode = detailModeOf(settings);
    // A filler or base filament no longer in the profile shows as Auto or None.
    const fillerFilamentId = effectiveFillerFilamentId(settings.fillerFilamentId, filaments);
    const baseFilamentId = effectiveBaseFilamentId(settings.baseFilamentId, filaments);
    const {
        profiles,
        activeProfileId,
        isDirty,
        importFeedback,
        handleLoadProfile,
        importCommunityProfile,
        library,
    } = profileManager;
    const optimizerGroup = `space-y-2 transition-opacity ${enhancedColorMatch ? 'opacity-100' : DIMMED}`;
    const { offered } = library;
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
        if (enabled && multiHeadMode)
            showConflictNote('flatPaint', t('autoPaintTab.multiHeadTurnedOff'));
        else if (!enabled) clearConflictNote('flatPaint');
        setFlatPaint(enabled);
    };
    const handleRegionStacksToggle = (enabled: boolean) => {
        if (enabled && multiHeadMode)
            showConflictNote('regionStacks', t('autoPaintTab.multiHeadTurnedOff'));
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
    React.useEffect(
        () => setLocalSeparationMaxDeltaE(separationMaxDeltaE.toString()),
        [separationMaxDeltaE]
    );
    const [maxFilamentsDraft, setMaxFilamentsDraft] = React.useState<string | null>(null);
    const [localOptimizerSeed, setLocalOptimizerSeed] = React.useState(
        optimizerSeed?.toString() ?? ''
    );
    React.useEffect(() => setLocalOptimizerSeed(optimizerSeed?.toString() ?? ''), [optimizerSeed]);

    // On Auto the field itself shows the real height. A cap can give a lower one.
    const heightCompressed =
        !!autoPaintResult &&
        autoPaintMaxHeight !== undefined &&
        autoPaintMaxHeight < autoPaintResult.autoHeight;
    const heightNote =
        heightCompressed ||
        (!!autoPaintResult &&
            autoPaintMaxHeight !== undefined &&
            autoPaintResult.totalHeight.toFixed(2) !== autoPaintMaxHeight.toFixed(2));

    const exactBaseOrderCount = React.useMemo(
        () => getExactBaseOrderCount(filaments.length),
        [filaments.length]
    );
    const exactBaseOrderIsLarge = exactBaseOrderCount >= 1_000_000 || filaments.length >= 9;
    const [libraryOpen, setLibraryOpen] = React.useState(false);
    const [libraryFilamentId, setLibraryFilamentId] = React.useState<string | null>(null);
    const { entryFor } = library;
    const openLibrary = React.useCallback(
        (filament?: Filament) => {
            setLibraryFilamentId(filament ? entryFor(filament) : null);
            setLibraryOpen(true);
        },
        [entryFor]
    );
    // With nothing to choose from yet, adding starts with a new filament.
    const [libraryStartsNew, setLibraryStartsNew] = React.useState(false);
    const handleAddFilament = () => {
        setLibraryStartsNew(library.library.length === 0);
        openLibrary();
    };
    // Files opened from the desktop wait until the library is closed.
    React.useEffect(
        () => onFilamentEditingChange('library', libraryOpen),
        [libraryOpen, onFilamentEditingChange]
    );
    const profileTriggerRef = React.useRef<HTMLButtonElement>(null);
    const handleCommunityDownload = React.useCallback(
        (entry: { meta: { kind: 'measured' | 'estimated' } }, text: string) =>
            importCommunityProfile(communityProfileFromFile(text), entry.meta.kind === 'estimated'),
        [importCommunityProfile]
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
                                    error: translateMessage(error),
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
                    <div className="flex items-center gap-1.5">
                        <Select value={activeProfileId ?? ''} onValueChange={handleLoadProfile}>
                            <SelectTrigger
                                ref={profileTriggerRef}
                                aria-labelledby="autopaint-profiles-label autopaint-profile-value"
                                className="h-8 min-w-0 flex-1 text-xs [&>span]:min-w-0 [&>svg]:shrink-0"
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
                                        <ProfileSelectItem key={p.id} profile={p} />
                                    ))
                                )}
                            </SelectContent>
                        </Select>

                        <ProfileActions
                            profileManager={profileManager}
                            canExport={filaments.length > 0}
                            onOpenCommunity={() => setCommunityOpen(true)}
                            onOpenLibrary={() => openLibrary()}
                        />
                    </div>

                    {importFeedback && (
                        <div className="text-[10px] px-2 py-1 rounded bg-primary/10 text-primary border border-primary/20">
                            {translateMessage(importFeedback)}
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
                            <p className="text-[11px] leading-snug">
                                {t('autoPaintTab.emptyStartFromCommunity')}
                            </p>
                            <Button
                                variant="outline"
                                size="sm"
                                className="h-8 max-w-full text-xs cursor-pointer"
                                data-testid="autopaint-empty-community"
                                onClick={() => setCommunityOpen(true)}
                            >
                                <Globe className="h-3.5 w-3.5" />
                                {t('autoPaintTab.browseCommunityProfiles')}
                            </Button>
                        </div>
                    ) : (
                        <div className="space-y-2">
                            {replaced && (
                                <FilamentNotice
                                    testId="filament-replaced"
                                    actions={
                                        <>
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                id={UNDO_REPLACEMENT_ID}
                                                className="h-7 text-xs"
                                                onClick={onUndoReplace}
                                            >
                                                {t('workspace:previewActions.undo')}
                                            </Button>
                                            <Button
                                                variant="ghost"
                                                size="sm"
                                                className="h-7 w-7 px-0"
                                                aria-label={t('replaceFilament.dismiss')}
                                                title={t('replaceFilament.dismiss')}
                                                onClick={onDismissReplaced}
                                            >
                                                <X className="h-3.5 w-3.5" aria-hidden />
                                            </Button>
                                        </>
                                    }
                                >
                                    {t('replaceFilament.replaced', {
                                        name: filamentDisplayName(replaced.to),
                                        replaced: filamentDisplayName(replaced.from),
                                    })}
                                </FilamentNotice>
                            )}
                            {offered && (
                                <FilamentNotice
                                    testId="project-filaments-note"
                                    actions={
                                        <>
                                            <Button
                                                variant="ghost"
                                                size="sm"
                                                className="h-7 text-xs"
                                                onClick={library.dismissMissing}
                                            >
                                                {t('replaceFilament.notNow')}
                                            </Button>
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                className="h-7 text-xs"
                                                onClick={() => onReplaceFilament(offered)}
                                            >
                                                {t('replaceFilament.useMine')}
                                            </Button>
                                        </>
                                    }
                                >
                                    {t('replaceFilament.projectNote', {
                                        count: library.missing.length,
                                    })}
                                </FilamentNotice>
                            )}
                            {filaments.map((f) => (
                                <FilamentRow
                                    key={f.id}
                                    filament={f}
                                    onUpdate={updateFilament}
                                    onRemove={removeFilament}
                                    onEditingChange={onFilamentEditingChange}
                                    onCalibrate={onCalibrateFilament}
                                    onOpenLibrary={openLibrary}
                                    onReplace={onReplaceFilament}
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
                            onClick={handleAddFilament}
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
                                            className="text-sm font-medium wrap-anywhere text-foreground"
                                        >
                                            {t('autoPaintTab.maxHeight')}
                                            <span className="sr-only"> mm</span>
                                        </Label>
                                        {heightNote && autoPaintResult && (
                                            <div
                                                data-testid="autopaint-height-status"
                                                className="mt-0.5 text-xs text-muted-foreground"
                                            >
                                                {t('autoPaintTab.height', {
                                                    height: formatFixed(
                                                        autoPaintResult.totalHeight,
                                                        2,
                                                        i18n.resolvedLanguage
                                                    ),
                                                })}
                                                {heightCompressed && (
                                                    <span className="ml-1 text-amber-600">
                                                        {t('autoPaintTab.compressedBelowAuto', {
                                                            height: formatFixed(
                                                                autoPaintResult.autoHeight,
                                                                1,
                                                                i18n.resolvedLanguage
                                                            ),
                                                        })}
                                                    </span>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                    <div className="relative w-[5.25rem] shrink-0">
                                        <NumberInput
                                            id="autopaint-max-height"
                                            data-testid="autopaint-max-height"
                                            min={0.5}
                                            max={20}
                                            step={0.1}
                                            value={autoPaintMaxHeight ?? ''}
                                            placeholder={
                                                autoPaintResult
                                                    ? localizeDecimal(
                                                          autoPaintResult.totalHeight.toFixed(2),
                                                          i18n.resolvedLanguage
                                                      )
                                                    : t('autoPaintTab.auto')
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
                                                        Math.max(
                                                            0.5,
                                                            Math.min(20, autoPaintMaxHeight)
                                                        )
                                                    );
                                                }
                                            }}
                                            className="h-8 pl-2 pr-8 text-sm"
                                        />
                                        <span
                                            aria-hidden
                                            className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground"
                                        >
                                            mm
                                        </span>
                                    </div>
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
                                        <p>{translateMessage(error)}</p>
                                        <p>
                                            {t(
                                                'autoPaintTab.noNewAutoPaintModelWasCreatedThePreview'
                                            )}
                                        </p>
                                    </div>
                                )}
                            </div>

                            {/* Color matching */}
                            <div className="space-y-2">
                                <SectionLabel>
                                    {t('autoPaintTab.sectionColorMatching')}
                                </SectionLabel>
                                <SwitchRow
                                    id="omit-at-risk-pixels"
                                    testId="autopaint-omit-at-risk-pixels"
                                    label={t('autoPaintTab.omitIsolatedColorSpecks')}
                                    aboutLabel={about(t('autoPaintTab.omitIsolatedColorSpecks'))}
                                    tip={t(
                                        'autoPaintTab.onlyReplacesColorsUsedExclusivelyInTinyEnclosedSpecks'
                                    )}
                                    guide="auto-paint#printable-detail"
                                    checked={omitAtRiskPixels}
                                    onCheckedChange={setOmitAtRiskPixels}
                                />
                                <PrintableFeaturePreview
                                    simulation={printableFeatureSimulation}
                                    warnings={printableWarnings}
                                    isComputing={printableFeatureIsComputing}
                                    className={SUBRULE}
                                />
                                <SwitchRow
                                    id="enhanced-color-match"
                                    testId="autopaint-enhanced-color-match"
                                    label={t('autoPaintTab.enhancedColorMatching')}
                                    aboutLabel={about(t('autoPaintTab.enhancedColorMatching'))}
                                    tip={t('autoPaintTab.enhancedColorMatchingTip')}
                                    guide="auto-paint#enhanced-color-matching"
                                    checked={enhancedColorMatch}
                                    onCheckedChange={setEnhancedColorMatch}
                                />
                                {/* A project can have one of these on by itself, and it still
                                    applies. */}
                                {(enhancedColorMatch || preserveSeparation || heightDithering) && (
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
                                            options={REPEAT_LIMIT_OPTIONS.map(([v, k]) => [
                                                v,
                                                t(k),
                                            ])}
                                        />
                                        <SelectRow
                                            id="auto-paint-detail"
                                            fill
                                            label={t('autoPaintTab.detail')}
                                            aboutLabel={about(t('autoPaintTab.detail'))}
                                            tip={t('autoPaintTab.detailTip')}
                                            value={detailMode}
                                            onValueChange={(value) =>
                                                actions.change(
                                                    detailModeSettings(value as DetailMode)
                                                )
                                            }
                                            options={DETAIL_MODES.map((mode) => [
                                                mode,
                                                t(DETAIL_LABELS[mode]),
                                            ])}
                                        />
                                        {preserveSeparation && (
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
                                                            guide="auto-paint#preserve-color-separation"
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
                                                            const parsed =
                                                                Number(localSeparationMaxDeltaE);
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
                                                    guide="auto-paint#preserve-color-separation"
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
                                    </div>
                                )}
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
                                    guide="flat-paint"
                                    checked={flatPaint}
                                    onCheckedChange={handleFlatPaintToggle}
                                />
                                <ConflictNote note={conflictNote} anchor="flatPaint" />
                                {flatPaint && (
                                    <div className={SUBLIST}>
                                        <SwitchRow
                                            id="flat-paint-face-up"
                                            testId="autopaint-flat-paint-face-up"
                                            label={t('autoPaintTab.faceUpNoClearLayer')}
                                            checked={flatPaintFaceUp}
                                            onCheckedChange={setFlatPaintFaceUp}
                                        />
                                    </div>
                                )}

                                <SwitchRow
                                    id="region-stacks"
                                    testId="autopaint-region-stacks"
                                    label={t('autoPaintTab.regionStacks')}
                                    aboutLabel={about(t('autoPaintTab.regionStacks'))}
                                    tip={t('autoPaintTab.regionStacksTip')}
                                    guide="auto-paint#per-region-stacks"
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
                                    guide="multi-head-printing"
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
                                            guide="multi-head-printing#choosing-filaments-per-window"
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
                                            guide="multi-head-printing#color-grouping"
                                            value={multiHeadColorMode}
                                            selectedLabel={
                                                multiHeadColorMode === 'color'
                                                    ? t('multiHead.colorBasedShort')
                                                    : t('multiHead.layerBasedShort')
                                            }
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

                            <div className="space-y-2.5 border-t border-border pt-3">
                                <BaseSection
                                    filaments={filaments}
                                    baseFilamentId={baseFilamentId}
                                    onChange={setBaseFilamentId}
                                />
                                <FillerSection
                                    filaments={filaments}
                                    fillerFilamentId={fillerFilamentId}
                                    onChange={setFillerFilamentId}
                                    result={fillerResult}
                                />
                            </div>

                            {/* Optimizer Settings */}
                            <div className="space-y-2">
                                <div className={optimizerGroup}>
                                    <SectionLabel>
                                        {t('autoPaintTab.sectionOptimizer')}
                                    </SectionLabel>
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
                                </div>
                                <ImportantAreaRow
                                    marked={hasImportantArea}
                                    strength={importantAreaStrength}
                                    onStrengthChange={setImportantAreaStrength}
                                    onMark={
                                        paletteProofImageCanvas ? onMarkImportantArea : undefined
                                    }
                                    ignored={importantAreaIgnored}
                                    empty={importantAreaEmpty}
                                    onEnableEnhanced={() => setEnhancedColorMatch(true)}
                                />
                                <div className={optimizerGroup}>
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
                                            className="w-28 shrink-0 text-xs text-muted-foreground"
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

                    {/* Without filaments, the empty filament list already says what to do. */}
                    {filaments.length > 0 && filteredCount === 0 && (
                        <div className="mt-3 p-2 rounded-md bg-amber-500/10 border border-amber-500/20 text-amber-600 text-[10px]">
                            {t('autoPaintTab.loadAnImageToGenerateAutoPaintLayers')}
                        </div>
                    )}
                </div>
            </CollapsibleCard>

            {/* Outside the card, so the build button can open it while the card is collapsed. */}
            <CommunityLibraryDialog
                kind="profiles"
                open={communityOpen}
                onOpenChange={setCommunityOpen}
                onDownload={handleCommunityDownload}
            />

            <FilamentLibraryDialog
                open={libraryOpen}
                onOpenChange={(open) => {
                    setLibraryOpen(open);
                    if (!open) setLibraryStartsNew(false);
                }}
                library={library}
                filaments={filaments}
                profileName={activeProfile?.name}
                selectedId={libraryFilamentId}
                onSelect={setLibraryFilamentId}
                createOnOpen={libraryStartsNew}
            />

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
