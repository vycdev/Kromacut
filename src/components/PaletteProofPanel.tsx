import { useTranslation } from 'react-i18next';
import { i18n, translate } from '@/lib/i18n';
import { translateMessage } from '@/lib/runtimeMessages';
import { messageCode } from '@/lib/messageCode';
import { errorMessage } from '@/lib/messageError';
import { useEffect, useMemo, useState } from 'react';
import {
    AlertTriangle,
    ArrowLeft,
    Check,
    Download,
    ImageIcon,
    Loader2,
    Pencil,
    Plus,
    RefreshCw,
    Trash2,
} from 'lucide-react';

import PaletteProofImageTargetPicker from '@/components/PaletteProofImageTargetPicker';
import { Button } from '@/components/ui/button';
import { segmentClass } from '@/components/ui/segmented';
import {
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectLabel,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import { swatchTextColor } from '@/lib/colorUtils';
import { saveBlobToFile } from '../hooks/saveBlobToFile';
import { suggestedFilamentName } from '../lib/filamentNames';
import type { ProfileManagerState } from '../hooks/useProfileManager';
import {
    fingerprintAppearanceFilaments,
    getPaletteProofEvaluationState,
    type PaletteProofRecord,
    type PaletteTargetJudgment,
    type PaletteTargetMatchQuality,
    type PaletteTargetResponse,
} from '../lib/appearanceProfile';
import {
    buildPaletteProofSpec,
    enumerateFinalStackPrefixes,
    PALETTE_PROOF_DEFAULT_TARGETS,
    PALETTE_PROOF_MAX_CANDIDATES,
    PALETTE_PROOF_MAX_TARGETS,
    PALETTE_PROOF_MIN_CANDIDATES,
    paletteProofTargetMappingsForMode,
    selectPrefixCandidates,
    type PaletteProofCandidateRole,
    type PaletteProofTargetColorMode,
} from '../lib/paletteProof';
import { exportPaletteProof3MF, paletteProofHeadPlan } from '../lib/paletteProofExport';
import CalibrationHeadLoads from './CalibrationHeadLoads';
import { groupPaletteProofRecords, paletteProofTargetSetKey } from '../lib/paletteProofGroups';
import { buildPaletteProofHistory } from '../lib/paletteProofHistory';
import type { AutoPaintProfile } from '../lib/profileManager';
import type { FinalPrintableStackSnapshot } from '../types/appearance';
import type { Filament, RuntimeMessage } from '../types';

interface PaletteProofPanelProps {
    /** The dialog title; it shares the first row with the size and the download. */
    title: React.ReactNode;
    snapshot?: FinalPrintableStackSnapshot;
    imageCanvas?: HTMLCanvasElement | null;
    profile?: AutoPaintProfile;
    profileManager: ProfileManagerState;
    /** Head count of a multi-head printer when Auto-paint's Multi-head mode is on. */
    heads?: number;
    /** Working filaments, for head-schedule names (the saved profile may be stale). */
    filaments?: readonly Filament[];
}

type PanelView = 'proof' | 'results';
type ProofGeneration =
    | { mode: 'initial' }
    | {
          mode: 'continue';
          sourceProofId: string;
          targetMappingIds: readonly string[];
          targetSetMappingIds: readonly string[];
          skippedTargetNumbers: readonly number[];
      }
    | {
          mode: 'new-targets';
          sourceProofId: string;
          deprioritizedTargetIds: readonly string[];
      };

function candidateRoleLabel(role: PaletteProofCandidateRole): string {
    return translate(`calibration:proof.candidateRoles.${role}`);
}

const MATCH_QUALITY_OPTIONS: readonly {
    value: PaletteTargetMatchQuality;
    labelKey: string;
    titleKey: string;
}[] = [
    {
        value: 'best-available',
        labelKey: 'proof.qualityBestAvailable',
        titleKey: 'proof.qualityBestAvailableHelp',
    },
    {
        value: 'close',
        labelKey: 'proof.qualityClose',
        titleKey: 'proof.qualityCloseHelp',
    },
    {
        value: 'exact',
        labelKey: 'proof.qualityExact',
        titleKey: 'proof.qualityExactHelp',
    },
];

function proofTimestamp(record: PaletteProofRecord): string {
    return new Date(record.exportedAt).toLocaleString(i18n.resolvedLanguage, {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
    });
}

function TargetColumnBadge({
    column,
    showTooltip = false,
}: {
    column: {
        column: number;
        targetColor: { hex: string; rgb: readonly [number, number, number] };
    };
    showTooltip?: boolean;
}) {
    const { t } = useTranslation('calibration');
    const targetLabel = t('proof.target', { value1: column.column + 1 });
    return (
        <div
            className={
                showTooltip
                    ? 'flex items-center gap-2 sm:items-start'
                    : 'flex min-w-0 items-start gap-2'
            }
        >
            <div
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded border border-border text-xs font-semibold"
                style={{
                    backgroundColor: column.targetColor.hex,
                    color: swatchTextColor(column.targetColor.rgb),
                }}
                title={
                    showTooltip
                        ? t('proof.target3', {
                              value1: column.column + 1,
                              value2: column.targetColor.hex.toLowerCase(),
                          })
                        : undefined
                }
                aria-label={targetLabel}
            >
                {column.column + 1}
            </div>
            <div className={showTooltip ? 'min-w-0' : 'min-w-0 flex-1'}>
                <p className="text-xs font-medium">{targetLabel}</p>
                <p className="truncate text-xs text-muted-foreground">
                    {column.targetColor.hex.toLowerCase()}
                </p>
            </div>
        </div>
    );
}

function ProofCountSelect({
    label,
    ariaLabel,
    value,
    options,
    onValueChange,
    disabled,
    block = false,
}: {
    label: string;
    ariaLabel: string;
    value: number;
    options: readonly number[];
    onValueChange: (value: string) => void;
    disabled?: boolean;
    block?: boolean;
}) {
    return (
        <label
            className={`${block ? 'block ' : ''}space-y-1 text-xs font-medium text-muted-foreground`}
        >
            {label}
            <Select value={String(value)} onValueChange={onValueChange} disabled={disabled}>
                <SelectTrigger className="mt-1 h-8 text-xs text-foreground" aria-label={ariaLabel}>
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    {options.map((count) => (
                        <SelectItem key={count} value={String(count)} className="text-xs">
                            {count}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
        </label>
    );
}

export default function PaletteProofPanel({
    title,
    snapshot,
    imageCanvas,
    profile,
    profileManager,
    heads,
    filaments,
}: PaletteProofPanelProps) {
    const {
        isDirty: profileDirty,
        handleRegisterPaletteProof: onRegisterProof,
        handleSetPaletteTargetResponse: onSetTargetResponse,
        handleCompletePaletteProofEvaluation: onCompleteEvaluation,
        handleReopenPaletteProofEvaluation: onReopenEvaluation,
        handleDeletePaletteProof: onDeleteProof,
    } = profileManager;
    const { t } = useTranslation('calibration');
    const [requestedTargetCount, setRequestedTargetCount] = useState(PALETTE_PROOF_DEFAULT_TARGETS);
    const [requestedCandidateCount, setRequestedCandidateCount] = useState(
        PALETTE_PROOF_MAX_CANDIDATES
    );
    const [prioritizedTargetIds, setPrioritizedTargetIds] = useState<string[]>([]);
    const [proofGeneration, setProofGeneration] = useState<ProofGeneration>({ mode: 'initial' });
    const [isSelectingTargets, setIsSelectingTargets] = useState(false);
    const [targetColorMode, setTargetColorMode] = useState<PaletteProofTargetColorMode>('original');
    const targetMappingsForMode = useMemo(
        () =>
            snapshot
                ? paletteProofTargetMappingsForMode(snapshot.targetMappings, targetColorMode)
                : [],
        [snapshot, targetColorMode]
    );
    const maximumTargetCount = Math.min(PALETTE_PROOF_MAX_TARGETS, targetMappingsForMode.length);
    const maximumCandidateCount = Math.min(
        PALETTE_PROOF_MAX_CANDIDATES,
        snapshot?.palette.length ?? 0
    );
    const targetCount = Math.min(requestedTargetCount, maximumTargetCount);
    const minimumCandidateCount =
        maximumCandidateCount >= 2 ? PALETTE_PROOF_MIN_CANDIDATES : maximumCandidateCount;
    const candidateCount = Math.max(
        minimumCandidateCount,
        Math.min(requestedCandidateCount, maximumCandidateCount)
    );
    const filamentProfileFingerprint = useMemo(
        () =>
            profile && !profileDirty
                ? fingerprintAppearanceFilaments(profile.filaments)
                : undefined,
        [profile, profileDirty]
    );
    const compatibleAppearance = profileDirty ? undefined : profile?.appearance;
    const allCompletedHistory = useMemo(
        () =>
            snapshot
                ? buildPaletteProofHistory(
                      compatibleAppearance,
                      snapshot,
                      undefined,
                      filamentProfileFingerprint,
                      undefined,
                      targetColorMode
                  )
                : null,
        [compatibleAppearance, filamentProfileFingerprint, snapshot, targetColorMode]
    );
    const generationHistory = useMemo(() => {
        if (!snapshot) return null;
        if (proofGeneration.mode === 'initial') return allCompletedHistory;
        return buildPaletteProofHistory(
            compatibleAppearance,
            snapshot,
            undefined,
            filamentProfileFingerprint,
            proofGeneration.mode === 'new-targets'
                ? new Set(proofGeneration.deprioritizedTargetIds)
                : undefined,
            targetColorMode
        );
    }, [
        allCompletedHistory,
        compatibleAppearance,
        filamentProfileFingerprint,
        proofGeneration,
        snapshot,
        targetColorMode,
    ]);
    const currentProofState = useMemo(() => {
        if (!snapshot) return { spec: null, error: null as RuntimeMessage | null };
        try {
            return {
                spec: buildPaletteProofSpec(snapshot, {
                    targetCount,
                    candidateCount,
                    selectionHistory: generationHistory?.selectionHistory,
                    targetMappingIds:
                        proofGeneration.mode === 'continue'
                            ? proofGeneration.targetMappingIds
                            : undefined,
                    prioritizedTargetMappingIds:
                        proofGeneration.mode !== 'continue' && prioritizedTargetIds.length > 0
                            ? prioritizedTargetIds
                            : undefined,
                    targetColorMode,
                    candidateSelectionMode:
                        proofGeneration.mode === 'continue' ? 'local-refinement' : 'coverage',
                    targetSetMappingIds:
                        proofGeneration.mode === 'continue'
                            ? proofGeneration.targetSetMappingIds
                            : undefined,
                }),
                error: null,
            };
        } catch (error) {
            return {
                spec: null,
                error: errorMessage(error, messageCode('calibration:runtime.proofBuildFailed')),
            };
        }
    }, [
        candidateCount,
        generationHistory,
        prioritizedTargetIds,
        proofGeneration,
        snapshot,
        targetCount,
        targetColorMode,
    ]);
    const savedProofs = useMemo(
        () =>
            [...(profile?.appearance?.proofs ?? [])].sort((left, right) =>
                right.exportedAt.localeCompare(left.exportedAt)
            ),
        [profile?.appearance?.proofs]
    );
    const savedById = useMemo(
        () => new Map(savedProofs.map((proof) => [proof.id, proof])),
        [savedProofs]
    );
    const savedProofGroups = useMemo(() => groupPaletteProofRecords(savedProofs), [savedProofs]);
    const currentSpec = currentProofState.spec;
    const continuationHasExploratoryCandidate = Boolean(
        proofGeneration.mode === 'continue' &&
        currentSpec?.cells.some((cell) => cell.candidateRole === 'unseen-alternative')
    );
    const continuationCandidateCountReduced = Boolean(
        proofGeneration.mode === 'continue' &&
        currentSpec &&
        currentSpec.layout.rowCount < candidateCount
    );
    const continuationSkippedTargetNumbers =
        proofGeneration.mode === 'continue' ? proofGeneration.skippedTargetNumbers : [];
    const [selectedProofId, setSelectedProofId] = useState<string>('');
    const [view, setView] = useState<PanelView>('proof');
    const [isExporting, setIsExporting] = useState(false);
    const [exportError, setExportError] = useState<RuntimeMessage | null>(null);
    const [actionError, setActionError] = useState<RuntimeMessage | null>(null);
    const [savedFileProofId, setSavedFileProofId] = useState<string | null>(null);
    const [pendingDeleteProofId, setPendingDeleteProofId] = useState<string | null>(null);
    const targetCountOptions = Array.from({ length: maximumTargetCount }, (_, index) => index + 1);

    useEffect(() => {
        setProofGeneration({ mode: 'initial' });
        setPrioritizedTargetIds([]);
        setIsSelectingTargets(false);
        setTargetColorMode('original');
    }, [snapshot?.fingerprint]);

    useEffect(() => {
        setSelectedProofId((proofId) => {
            if (proofId && (savedById.has(proofId) || proofId === currentSpec?.id)) {
                return proofId;
            }
            return currentSpec?.id ?? savedProofs[0]?.id ?? '';
        });
    }, [currentSpec, savedById, savedProofs]);

    const selectedRecord = savedById.get(selectedProofId);
    const selectedSpec =
        selectedRecord?.proof ?? (currentSpec?.id === selectedProofId ? currentSpec : null);
    const selectedSnapshot =
        selectedSpec?.snapshotFingerprint === snapshot?.fingerprint ? snapshot : undefined;
    const isSelectedCurrent = currentSpec?.id === selectedProofId;
    const canEditCurrentProof = Boolean(currentSpec && isSelectedCurrent && !selectedRecord);
    const canTrack = Boolean(profile && !profileDirty);
    const evaluation = selectedRecord
        ? getPaletteProofEvaluationState(profile?.appearance, selectedRecord.id)
        : undefined;
    const judgmentsByColumn = useMemo(
        () => new Map(evaluation?.judgments.map((judgment) => [judgment.column, judgment]) ?? []),
        [evaluation?.judgments]
    );
    const cellsById = useMemo(
        () => new Map(selectedSpec?.cells.map((cell) => [cell.id, cell]) ?? []),
        [selectedSpec]
    );
    // Multi-head: which filament each head holds, and the reload pauses.
    const headPlan = useMemo(() => {
        if (heads === undefined || !selectedSnapshot || !selectedSpec?.comparisonEnabled) {
            return null;
        }
        try {
            return paletteProofHeadPlan(selectedSnapshot, selectedSpec, heads);
        } catch {
            return null;
        }
    }, [heads, selectedSnapshot, selectedSpec]);
    const describeHeadFilament = (id: string) => {
        // The snapshot is what the 3MF prints; names come from the working filaments.
        const filament = filaments?.find((candidate) => candidate.id === id);
        const layer = selectedSnapshot?.layers.find((candidate) => candidate.filamentId === id);
        return {
            name:
                filament?.name ||
                (layer ? suggestedFilamentName(layer.filamentColor) : (filament?.color ?? id)),
            color: layer?.filamentColor ?? filament?.color ?? 'transparent',
        };
    };
    const prefixesByKey = useMemo(() => {
        if (selectedRecord) {
            return new Map(
                selectedRecord.prefixes.map((prefix) => [
                    prefix.canonicalStackKey,
                    prefix.predictedColor,
                ])
            );
        }
        return new Map(
            (selectedSnapshot?.palette ?? []).map((entry) => [
                entry.canonicalStackKey,
                entry.predictedColor,
            ])
        );
    }, [selectedRecord, selectedSnapshot]);

    const handlePrioritizedTargetToggle = (targetId: string) => {
        setSelectedProofId('');
        setPrioritizedTargetIds((current) =>
            current.includes(targetId)
                ? current.filter((candidate) => candidate !== targetId)
                : current.length < targetCount
                  ? [...current, targetId]
                  : current
        );
    };

    const handleTargetColorModeChange = (mode: PaletteProofTargetColorMode) => {
        if (mode === targetColorMode) return;
        setSelectedProofId('');
        setPrioritizedTargetIds([]);
        setTargetColorMode(mode);
    };

    const handleDownload = async () => {
        if (!selectedSpec?.comparisonEnabled || !selectedSnapshot || isExporting) return;
        setIsExporting(true);
        setExportError(null);
        setActionError(null);
        setSavedFileProofId(null);

        try {
            const blob = await exportPaletteProof3MF(selectedSnapshot, selectedSpec, { heads });
            const result = await saveBlobToFile(blob, {
                defaultFileName: `kromacut-palette-proof-${selectedSpec.id.slice(-8)}.3mf`,
                extension: '3mf',
                filterName: translate('calibration:proof.saveDialogFormat'),
            });
            setSavedFileProofId(result !== null ? selectedSpec.id : null);
            if (result !== null && !selectedRecord && onRegisterProof) {
                try {
                    onRegisterProof(selectedSnapshot, selectedSpec);
                } catch (error) {
                    setActionError(
                        messageCode('calibration:runtime.proofTrackingFailed', {
                            error: errorMessage(
                                error,
                                messageCode('calibration:runtime.profileUpdateFailed')
                            ),
                        })
                    );
                }
            }
        } catch (error) {
            console.error('Palette Proof export failed', error);
            setExportError(
                errorMessage(error, messageCode('calibration:runtime.proofExportFailed'))
            );
        } finally {
            setIsExporting(false);
        }
    };

    const runProfileAction = (
        action: () => void,
        fallback = messageCode('calibration:runtime.proofSaveFailed')
    ) => {
        setActionError(null);
        try {
            action();
        } catch (error) {
            setActionError(errorMessage(error, fallback));
        }
    };

    const updateTargetResponse = (
        column: number,
        build: (current?: PaletteTargetJudgment) => PaletteTargetResponse | null | undefined
    ) => {
        if (!selectedRecord || !onSetTargetResponse || evaluation?.complete) return;
        const response = build(judgmentsByColumn.get(column));
        if (response === undefined) return;
        runProfileAction(() => onSetTargetResponse(selectedRecord.id, column, response));
    };

    const handleCellToggle = (column: number, cellId: string) =>
        updateTargetResponse(column, (current) => {
            const selected = current?.response === 'closest' ? current.closestCellIds : [];
            const closestCellIds = selected.includes(cellId)
                ? selected.filter((candidate) => candidate !== cellId)
                : [...selected, cellId];
            return closestCellIds.length > 0
                ? {
                      response: 'closest',
                      closestCellIds,
                      matchQuality:
                          current?.response === 'closest'
                              ? (current.matchQuality ?? 'best-available')
                              : 'best-available',
                  }
                : null;
        });

    const handleMatchQualityChange = (column: number, matchQuality: PaletteTargetMatchQuality) =>
        updateTargetResponse(column, (current) =>
            current?.response === 'closest'
                ? {
                      response: 'closest',
                      closestCellIds: current.closestCellIds,
                      matchQuality,
                  }
                : undefined
        );

    const handleNoneToggle = (column: number) =>
        updateTargetResponse(column, (current) =>
            current?.response === 'none' ? null : { response: 'none' }
        );

    const handleDeleteProof = () => {
        if (!selectedRecord || !onDeleteProof) return;
        runProfileAction(() => {
            onDeleteProof(selectedRecord.id);
            setSavedFileProofId(null);
            setPendingDeleteProofId(null);
            setProofGeneration({ mode: 'initial' });
            setView('proof');
        }, messageCode('calibration:runtime.proofDeleteFailed'));
    };

    const handleTargetCountChange = (value: string) => {
        const nextTargetCount = Number(value);
        setSelectedProofId('');
        setRequestedTargetCount(nextTargetCount);
        setPrioritizedTargetIds((current) => current.slice(0, nextTargetCount));
    };

    const resolveCellDisplay = (cellId: string) => {
        const cell = cellsById.get(cellId);
        const color = cell ? prefixesByKey.get(cell.canonicalStackKey) : undefined;
        const isFoundation = cell?.physicalPatchId === 'foundation-reference';
        return {
            cell,
            isFoundation,
            label: isFoundation ? `${cellId} F` : cellId,
            style: {
                backgroundColor: color?.hex ?? '#000000',
                color: color ? swatchTextColor(color.rgb) : '#ffffff',
            },
        };
    };

    const prepareNextProof = (generation: ProofGeneration) => {
        if (!selectedRecord || !evaluation?.complete) return;
        setActionError(null);
        setRequestedTargetCount(
            generation.mode === 'continue'
                ? generation.targetMappingIds.length
                : selectedRecord.proof.layout.columnCount
        );
        setRequestedCandidateCount(selectedRecord.proof.layout.rowCount);
        setPrioritizedTargetIds([]);
        setSelectedProofId('');
        setTargetColorMode(selectedRecord.proof.targetColorMode ?? 'original');
        setProofGeneration(generation);
        setView('proof');
    };

    const handleContinueTargets = () => {
        if (!selectedRecord) return;
        const sourceTargetIds = selectedRecord.proof.columns.map(
            (column) => column.targetMappingId
        );
        const targetSetMappingIds = selectedRecord.proof.targetSetMappingIds ?? sourceTargetIds;
        const targetMappingIds = sourceTargetIds.filter(targetHasLocalChallenger);
        if (targetMappingIds.length === 0) return;
        const continuedTargetIds = new Set(targetMappingIds);
        setIsSelectingTargets(false);
        prepareNextProof({
            mode: 'continue',
            sourceProofId: selectedRecord.id,
            targetMappingIds,
            targetSetMappingIds,
            skippedTargetNumbers: targetSetMappingIds.flatMap((targetId, index) =>
                continuedTargetIds.has(targetId) ? [] : [index + 1]
            ),
        });
    };

    const handleNewTargets = () => {
        if (!selectedRecord) return;
        prepareNextProof({
            mode: 'new-targets',
            sourceProofId: selectedRecord.id,
            deprioritizedTargetIds: selectedRecord.proof.columns.map(
                (column) => column.targetMappingId
            ),
        });
        setIsSelectingTargets(Boolean(imageCanvas));
    };

    if (
        isSelectingTargets &&
        snapshot &&
        imageCanvas &&
        !selectedRecord &&
        proofGeneration.mode !== 'continue' &&
        targetCountOptions.length > 0
    ) {
        const automaticTargetCount = Math.max(0, targetCount - prioritizedTargetIds.length);
        return (
            <section
                data-testid="palette-proof-panel"
                data-screen="target-selection"
                className="min-w-0 max-w-full space-y-3"
            >
                {title}
                <div className="flex items-start gap-2">
                    <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8 shrink-0"
                        onClick={() => setIsSelectingTargets(false)}
                        aria-label={t('proof.backToPaletteProof')}
                    >
                        <ArrowLeft className="h-4 w-4" />
                    </Button>
                    <div className="min-w-0">
                        <h4 className="text-xs font-semibold text-foreground">
                            {t('proof.chooseTargetColors')}
                        </h4>
                        <p className="text-xs text-muted-foreground">
                            {t('proof.clickRegionsInTheProcessedImageToTell')}
                        </p>
                    </div>
                </div>

                <div className="space-y-1.5">
                    <div
                        className="grid grid-cols-2 gap-1 rounded-md bg-muted p-1"
                        role="group"
                        aria-label={t('proof.paletteProofTargetColorSource')}
                        data-testid="palette-proof-target-color-mode"
                    >
                        {(
                            [
                                ['original', 'proof.originalImage'],
                                ['fitted', 'proof.fittedAchievable'],
                            ] as const
                        ).map(([mode, labelKey]) => (
                            <Button
                                key={mode}
                                type="button"
                                size="sm"
                                variant="ghost"
                                className={segmentClass(targetColorMode === mode, 'h-7 text-xs')}
                                aria-pressed={targetColorMode === mode}
                                onClick={() => handleTargetColorModeChange(mode)}
                            >
                                {t(labelKey)}
                            </Button>
                        ))}
                    </div>
                    <p className="text-xs text-muted-foreground">
                        {t(
                            targetColorMode === 'fitted'
                                ? 'proof.usesTheExactFittedColorsFromTheCurrent'
                                : 'proof.usesTheProcessedImageColorsBeforeAppearanceFitting'
                        )}
                    </p>
                </div>

                <ProofCountSelect
                    block
                    label={t('proof.totalProofTargets')}
                    ariaLabel={t('proof.paletteProofTargetCount')}
                    value={targetCount}
                    options={targetCountOptions}
                    onValueChange={handleTargetCountChange}
                />

                <PaletteProofImageTargetPicker
                    imageCanvas={imageCanvas}
                    targets={snapshot.targetMappings}
                    targetColorMode={targetColorMode}
                    selectedTargetIds={prioritizedTargetIds}
                    maximumSelected={targetCount}
                    onToggleTarget={handlePrioritizedTargetToggle}
                />

                <div className="flex flex-wrap items-center justify-end gap-2">
                    {prioritizedTargetIds.length > 0 && (
                        <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="mr-auto h-8 text-xs"
                            onClick={() => {
                                setSelectedProofId('');
                                setPrioritizedTargetIds([]);
                            }}
                        >
                            {t('proof.clearSelections')}
                        </Button>
                    )}
                    <Button
                        type="button"
                        size="sm"
                        className="h-8 text-xs"
                        onClick={() => setIsSelectingTargets(false)}
                    >
                        {prioritizedTargetIds.length === 0
                            ? t('proof.useSmartTargets')
                            : automaticTargetCount === 0
                              ? t('proof.useChosen', { value1: prioritizedTargetIds.length })
                              : t('proof.useChosenSmart', {
                                    value1: prioritizedTargetIds.length,
                                    value2: automaticTargetCount,
                                })}
                    </Button>
                </div>
            </section>
        );
    }

    if (currentProofState.error) {
        return (
            <>
                {title}
                <div className="text-xs text-destructive">
                    {translateMessage(currentProofState.error)}
                </div>
            </>
        );
    }

    if (!selectedSpec) {
        return (
            <>
                {title}
                <div className="rounded-md border border-border/60 bg-muted/20 p-4 text-sm text-muted-foreground">
                    {t('proof.generateAnAutoPaintResultToCreateA')}
                </div>
            </>
        );
    }

    const currentRecord = currentSpec ? savedById.get(currentSpec.id) : undefined;
    const currentTargetSetKey = currentSpec ? paletteProofTargetSetKey(currentSpec) : undefined;
    const matchingCurrentGroup = currentTargetSetKey
        ? savedProofGroups.find((group) => group.key === currentTargetSetKey)
        : undefined;
    const selectorGroups = savedProofGroups.map((group) => {
        const records = [...group.records].reverse();
        const items = records.map((record) => {
            const chronologicalRound = group.records.findIndex((entry) => entry.id === record.id);
            const evaluationState = getPaletteProofEvaluationState(profile?.appearance, record.id);
            const roundLabel =
                chronologicalRound === 0
                    ? t('proof.initial')
                    : t('proof.continuation', { round: chronologicalRound });
            const status = evaluationState.complete
                ? t('proof.complete')
                : `${evaluationState.answeredColumns}/${evaluationState.totalColumns}`;
            return {
                id: record.id,
                label: t('proof.savedRecordLabel', {
                    set: group.number,
                    round: roundLabel,
                    date: proofTimestamp(record),
                    status,
                }),
            };
        });
        if (currentSpec && !currentRecord && matchingCurrentGroup?.key === group.key) {
            items.unshift({
                id: currentSpec.id,
                label: t('proof.unsavedContinuationLabel', {
                    set: group.number,
                    round: group.records.length,
                }),
            });
        }
        return {
            key: group.key,
            label: t('proof.targetSetRounds', { set: group.number, count: items.length }),
            items,
        };
    });
    if (currentSpec && !currentRecord && !matchingCurrentGroup) {
        const groupNumber = savedProofGroups.length + 1;
        selectorGroups.unshift({
            key: currentTargetSetKey ?? currentSpec.id,
            label: t('proof.newTargetSetLabel', { set: groupNumber }),
            items: [
                {
                    id: currentSpec.id,
                    label: t('proof.unsavedRecordLabel', {
                        set: groupNumber,
                        round:
                            savedProofGroups.length === 0
                                ? t('proof.initial')
                                : t('proof.newTargets'),
                    }),
                },
            ],
        });
    }
    const selectorOptionCount = selectorGroups.reduce(
        (count, group) => count + group.items.length,
        0
    );
    const candidateCountOptions =
        maximumCandidateCount === 1
            ? [1]
            : Array.from(
                  { length: Math.max(0, maximumCandidateCount - PALETTE_PROOF_MIN_CANDIDATES + 1) },
                  (_, index) => index + PALETTE_PROOF_MIN_CANDIDATES
              );
    const selectedTargetIds = new Set(
        selectedRecord?.proof.columns.map((column) => column.targetMappingId) ?? []
    );
    const targetHasUnseenCandidates = (targetId: string) =>
        (allCompletedHistory?.selectionHistory.candidateHistoryByTargetId.get(targetId)
            ?.testedStackKeys.size ?? 0) < (snapshot?.palette.length ?? 0);
    const currentPrefixes = snapshot ? enumerateFinalStackPrefixes(snapshot) : [];
    const targetHasLocalChallenger = (targetId: string) => {
        const target = targetMappingsForMode.find((candidate) => candidate.id === targetId);
        const history =
            allCompletedHistory?.selectionHistory.candidateHistoryByTargetId.get(targetId);
        if (!target || !history) return false;
        return selectPrefixCandidates(
            target,
            currentPrefixes,
            undefined,
            candidateCount,
            history,
            'local-refinement'
        ).some(
            (candidate) =>
                candidate.role === 'unseen-neighbor' || candidate.role === 'unseen-alternative'
        );
    };
    const selectedTargetSetMappingIds = selectedRecord?.proof.targetSetMappingIds ?? [
        ...selectedTargetIds,
    ];
    const continuableSelectedTargetIds = [...selectedTargetIds].filter(targetHasLocalChallenger);
    const continuableSelectedTargetIdSet = new Set(continuableSelectedTargetIds);
    const exhaustedTargetNumbers = selectedTargetSetMappingIds.flatMap((targetId, index) =>
        continuableSelectedTargetIdSet.has(targetId) ? [] : [index + 1]
    );
    const selectedTargetsExistInCurrentResult = Boolean(
        snapshot &&
        [...selectedTargetIds].every((targetId) =>
            targetMappingsForMode.some((target) => target.id === targetId)
        )
    );
    const selectedProofMatchesCurrentProcess = Boolean(
        selectedRecord &&
        snapshot &&
        filamentProfileFingerprint &&
        selectedRecord.process.filamentProfileFingerprint === filamentProfileFingerprint &&
        selectedRecord.process.layerHeight === snapshot.settings.layerHeight &&
        selectedRecord.process.firstLayerHeight === snapshot.settings.firstLayerHeight &&
        selectedRecord.process.transitionOpacity === snapshot.settings.transitionOpacity
    );
    const canContinueTargets = Boolean(
        selectedProofMatchesCurrentProcess &&
        selectedTargetsExistInCurrentResult &&
        evaluation?.complete &&
        continuableSelectedTargetIds.length > 0
    );
    const canStartNewTargets = Boolean(
        selectedProofMatchesCurrentProcess &&
        evaluation?.complete &&
        targetMappingsForMode.some(
            (target) => !selectedTargetIds.has(target.id) && targetHasUnseenCandidates(target.id)
        )
    );

    return (
        <section
            data-testid="palette-proof-panel"
            data-screen="proof"
            data-proof-id={selectedSpec.id}
            className="min-w-0 max-w-full space-y-3"
        >
            <div className="flex flex-wrap items-center gap-2">
                {title}
                <p className="min-w-0 flex-1 text-xs text-muted-foreground tabular-nums max-sm:order-last max-sm:basis-full sm:ml-1">
                    {t('proof.boardSummary', {
                        width: selectedSpec.layout.widthMm,
                        height: selectedSpec.layout.heightMm,
                        targets: t('proof.targetCount', {
                            count: selectedSpec.layout.columnCount,
                        }),
                        candidates: t('proof.candidateCount', {
                            count: selectedSpec.layout.rowCount,
                        }),
                    })}
                </p>
                <Button
                    size="sm"
                    variant="outline"
                    className="ml-auto h-8 shrink-0 px-2.5 text-xs max-[480px]:w-8 max-[480px]:px-0"
                    disabled={!selectedSpec.comparisonEnabled || !selectedSnapshot || isExporting}
                    onClick={handleDownload}
                    data-testid="download-palette-proof"
                    title={
                        selectedSnapshot
                            ? t('proof.downloadPaletteProof3MF')
                            : t('proof.rebuildThisProofSSourceAutoPaintResult')
                    }
                    aria-label={t('proof.downloadPaletteProof3MF')}
                >
                    {isExporting ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin min-[481px]:mr-1.5" />
                    ) : (
                        <Download className="h-3.5 w-3.5 min-[481px]:mr-1.5" />
                    )}
                    <span className="max-[480px]:sr-only">
                        {isExporting ? t('proof.building') : t('proof.download3MF')}
                    </span>
                </Button>
                {selectedRecord && (
                    <Button
                        size="icon"
                        variant="outline"
                        className="h-8 w-8 shrink-0 text-muted-foreground hover:text-destructive"
                        disabled={!canTrack || !onDeleteProof}
                        onClick={() => setPendingDeleteProofId(selectedRecord.id)}
                        title={t('proof.deletePaletteProof')}
                        aria-label={t('proof.deletePaletteProof')}
                    >
                        <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                )}
            </div>

            {headPlan && (
                <div
                    className="space-y-1.5 rounded-md border border-border/60 bg-muted/20 p-2"
                    data-testid="palette-proof-head-schedule"
                >
                    <p className="text-xs font-semibold">{t('heads.proofSchedule', { heads })}</p>
                    <CalibrationHeadLoads plan={headPlan} describe={describeHeadFilament} />
                </div>
            )}

            {selectedRecord && pendingDeleteProofId === selectedRecord.id && (
                <div
                    className="flex flex-wrap items-center gap-2 rounded-md border border-destructive/50 bg-destructive/5 p-2"
                    role="alert"
                >
                    <p className="min-w-0 flex-1 text-xs text-foreground">
                        {t(
                            evaluation?.complete
                                ? 'proof.deleteCompletedProof'
                                : 'proof.deleteIncompleteProof'
                        )}
                    </p>
                    <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 px-2 text-xs"
                        onClick={() => setPendingDeleteProofId(null)}
                    >
                        {t('proof.cancel')}
                    </Button>
                    <Button
                        size="sm"
                        variant="destructive"
                        className="h-7 px-2 text-xs"
                        onClick={handleDeleteProof}
                    >
                        {t('proof.deleteProof')}
                    </Button>
                </div>
            )}

            {selectorOptionCount > 1 && (
                <Select
                    value={selectedProofId}
                    onValueChange={(proofId) => {
                        setSelectedProofId(proofId);
                        const record = savedById.get(proofId);
                        if (record) {
                            setTargetColorMode(record.proof.targetColorMode ?? 'original');
                        }
                        setView('proof');
                        setActionError(null);
                        setPendingDeleteProofId(null);
                    }}
                >
                    <SelectTrigger
                        className="h-8 text-xs"
                        aria-label={t('proof.paletteProofRecord')}
                    >
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="max-h-[min(24rem,var(--radix-select-content-available-height))] overscroll-contain">
                        {selectorGroups.map((group) => (
                            <SelectGroup key={group.key}>
                                <SelectLabel className="px-2 py-1 text-xs font-medium text-muted-foreground">
                                    {group.label}
                                </SelectLabel>
                                {group.items.map((option) => (
                                    <SelectItem
                                        key={option.id}
                                        value={option.id}
                                        className="text-xs"
                                    >
                                        {option.label}
                                    </SelectItem>
                                ))}
                            </SelectGroup>
                        ))}
                    </SelectContent>
                </Select>
            )}

            {canEditCurrentProof && (
                <div className="flex gap-2 max-sm:flex-col sm:items-end">
                    {targetCountOptions.length > 0 && (
                        <div
                            className="grid shrink-0 grid-cols-2 gap-2 sm:w-64"
                            data-testid="palette-proof-size-controls"
                        >
                            <ProofCountSelect
                                label={t('proof.targets')}
                                ariaLabel={t('proof.paletteProofTargetCount')}
                                value={targetCount}
                                options={targetCountOptions}
                                onValueChange={handleTargetCountChange}
                                disabled={proofGeneration.mode === 'continue'}
                            />
                            <ProofCountSelect
                                label={t('proof.candidates')}
                                ariaLabel={t('proof.paletteProofCandidateCount')}
                                value={candidateCount}
                                options={candidateCountOptions}
                                onValueChange={(value) => {
                                    setSelectedProofId('');
                                    setRequestedCandidateCount(Number(value));
                                }}
                                disabled={candidateCountOptions.length <= 1}
                            />
                        </div>
                    )}
                    {proofGeneration.mode !== 'continue' && (
                        <div
                            className="min-w-0 flex-1 space-y-1 text-xs"
                            data-testid="palette-proof-target-summary"
                        >
                            <p className="font-medium text-muted-foreground">
                                {t('proof.targetSelection')}
                            </p>
                            <div className="flex gap-2 max-sm:flex-col">
                                <div className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md border border-border/70 bg-muted/20 px-2.5 max-sm:flex-none">
                                    <ImageIcon className="h-4 w-4 shrink-0 text-primary" />
                                    <p className="min-w-0 truncate">
                                        {targetColorMode === 'fitted'
                                            ? t('proof.fittedAchievable')
                                            : t('proof.originalImage')}
                                        {' · '}
                                        {prioritizedTargetIds.length > 0
                                            ? t('proof.chosenSmart', {
                                                  value1: prioritizedTargetIds.length,
                                                  value2: Math.max(
                                                      0,
                                                      targetCount - prioritizedTargetIds.length
                                                  ),
                                              })
                                            : t('proof.smartTargets', { value1: targetCount })}
                                    </p>
                                </div>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    className="h-8 shrink-0 px-2.5 text-xs"
                                    disabled={!imageCanvas}
                                    onClick={() => setIsSelectingTargets(true)}
                                >
                                    {t('proof.chooseFromImage')}
                                </Button>
                            </div>
                        </div>
                    )}
                </div>
            )}

            {canEditCurrentProof && proofGeneration.mode === 'continue' && (
                <div
                    className={cn(
                        'flex items-start gap-2 rounded-md border p-2 text-xs',
                        continuationCandidateCountReduced ||
                            continuationSkippedTargetNumbers.length > 0
                            ? 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                            : 'border-border/70 bg-muted/20 text-muted-foreground'
                    )}
                    data-testid="palette-proof-continuation-guidance"
                >
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <p>
                        {continuationSkippedTargetNumbers.length > 0 &&
                            t('proof.continuationSkipped', {
                                count: continuationSkippedTargetNumbers.length,
                                continued: currentSpec?.layout.columnCount ?? 0,
                                total:
                                    proofGeneration.mode === 'continue'
                                        ? proofGeneration.targetSetMappingIds.length
                                        : 0,
                                targets: continuationSkippedTargetNumbers.join(', '),
                            })}
                        {continuationCandidateCountReduced
                            ? t('proof.theProofWasReducedToCandidatesPerTarget', {
                                  value1: currentSpec?.layout.rowCount ?? 0,
                              })
                            : continuationHasExploratoryCandidate
                              ? t('proof.thisRoundKeepsThePreviousBestNearbyChallengers')
                              : t('proof.thisRoundKeepsThePreviousBestAndTests')}
                    </p>
                </div>
            )}

            <Tabs value={view} onValueChange={(value) => setView(value as PanelView)}>
                <TabsList className="grid h-8 w-full grid-cols-2">
                    <TabsTrigger value="proof" className="h-6 text-xs">
                        {t('proof.proofMap')}
                    </TabsTrigger>
                    <TabsTrigger value="results" className="h-6 text-xs">
                        {t('proof.results')}
                        {evaluation && (
                            <span className="ml-1 tabular-nums text-xs text-muted-foreground">
                                {evaluation.answeredColumns}/{evaluation.totalColumns}
                            </span>
                        )}
                    </TabsTrigger>
                </TabsList>

                <TabsContent value="proof" className="mt-3 space-y-2">
                    <div className="divide-y divide-border/70 border-y border-border/70">
                        {selectedSpec.columns.map((column) => (
                            <div
                                key={column.id}
                                className="grid gap-2 py-2 sm:grid-cols-[7rem_1fr]"
                                data-testid={`palette-proof-map-target-${column.column + 1}`}
                                data-target-mapping-id={column.targetMappingId}
                            >
                                <TargetColumnBadge column={column} showTooltip />
                                <div className="grid grid-cols-5 gap-1.5">
                                    {column.cellIds.map((cellId) => {
                                        const { cell, isFoundation, label, style } =
                                            resolveCellDisplay(cellId);
                                        return (
                                            <div
                                                key={cellId}
                                                className={cn(
                                                    'flex h-10 items-center justify-center rounded border text-xs font-semibold tabular-nums',
                                                    isFoundation
                                                        ? 'border-dashed border-foreground/60'
                                                        : 'border-border/70'
                                                )}
                                                style={style}
                                                title={
                                                    cell
                                                        ? t('proof.prefix', {
                                                              value1: cell.id,
                                                              value2: cell.prefixIndex + 1,
                                                              value3: candidateRoleLabel(
                                                                  cell.candidateRole
                                                              ),
                                                              value4: isFoundation
                                                                  ? t('proof.foundationMargin')
                                                                  : '',
                                                          })
                                                        : undefined
                                                }
                                                aria-label={cell?.id}
                                            >
                                                {label}
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        ))}
                    </div>
                    <div className="flex min-h-4 items-center text-xs text-muted-foreground">
                        <span>{t('proof.fSharedFoundationReference')}</span>
                        {savedFileProofId !== null && savedFileProofId === selectedSpec?.id && (
                            <span className="ml-auto text-green-600 dark:text-green-400">
                                {t('proof.saved')}
                            </span>
                        )}
                    </div>
                    {!profile && (
                        <p className="text-xs text-amber-600 dark:text-amber-400">
                            {t('proof.saveANamedFilamentProfileToRetainThis')}
                        </p>
                    )}
                    {profileDirty && (
                        <p className="text-xs text-amber-600 dark:text-amber-400">
                            {t('proof.saveOrOverwriteFilamentEditsBeforeTrackingProof')}
                        </p>
                    )}
                    {selectedRecord && !isSelectedCurrent && (
                        <p className="text-xs text-muted-foreground">
                            {t('proof.savedProofFrom', {
                                value1: new Date(selectedRecord.exportedAt).toLocaleString(
                                    i18n.resolvedLanguage
                                ),
                            })}
                        </p>
                    )}
                </TabsContent>

                <TabsContent value="results" className="mt-3 space-y-3">
                    {!selectedRecord ? (
                        <div className="rounded-md border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                            {t('proof.downloadTheCurrent3MFToSaveThisProof')}
                        </div>
                    ) : (
                        <>
                            <div className="flex items-center gap-2 text-xs text-muted-foreground">
                                <span className="tabular-nums">
                                    {t('proof.targetsAnswered', {
                                        answered: evaluation?.answeredColumns ?? 0,
                                        count: evaluation?.totalColumns ?? 0,
                                    })}
                                </span>
                                {evaluation?.complete && (
                                    <span className="ml-auto inline-flex items-center gap-1 text-green-600 dark:text-green-400">
                                        <Check className="h-3 w-3" />
                                        {t('proof.complete')}
                                    </span>
                                )}
                            </div>

                            <div className="hidden grid-cols-[7rem_minmax(0,1fr)_7.5rem] gap-2 border-t border-border/70 px-0 py-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground sm:grid">
                                <span>{t('proof.targetHeading')}</span>
                                <span>{t('proof.candidates')}</span>
                                <span>{t('proof.matchQuality')}</span>
                            </div>
                            <div className="divide-y divide-border/70 border-b border-border/70">
                                {selectedRecord.proof.columns.map((column) => {
                                    const judgment = judgmentsByColumn.get(column.column);
                                    const selectedMatchQuality =
                                        judgment?.response === 'closest'
                                            ? (judgment.matchQuality ?? 'best-available')
                                            : null;
                                    const selectedMatchQualityOption =
                                        MATCH_QUALITY_OPTIONS.find(
                                            (option) => option.value === selectedMatchQuality
                                        ) ?? MATCH_QUALITY_OPTIONS[0];
                                    return (
                                        <div
                                            key={column.id}
                                            className="grid grid-cols-[6rem_minmax(0,1fr)] gap-2 py-2.5 sm:grid-cols-[7rem_minmax(0,1fr)_7.5rem]"
                                            data-testid={`palette-proof-result-column-${column.column + 1}`}
                                        >
                                            <TargetColumnBadge column={column} />
                                            <div className="min-w-0">
                                                <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
                                                    {column.cellIds.map((cellId) => {
                                                        const { cell, isFoundation, label, style } =
                                                            resolveCellDisplay(cellId);
                                                        const selected =
                                                            judgment?.response === 'closest' &&
                                                            judgment.closestCellIds.includes(
                                                                cellId
                                                            );
                                                        return (
                                                            <button
                                                                key={cellId}
                                                                type="button"
                                                                disabled={
                                                                    !canTrack ||
                                                                    evaluation?.complete
                                                                }
                                                                onClick={() =>
                                                                    handleCellToggle(
                                                                        column.column,
                                                                        cellId
                                                                    )
                                                                }
                                                                className={cn(
                                                                    'relative flex h-10 items-center justify-center rounded border text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60',
                                                                    selected
                                                                        ? 'border-primary ring-2 ring-primary/50'
                                                                        : 'border-border hover:border-foreground/50'
                                                                )}
                                                                style={style}
                                                                aria-pressed={selected}
                                                                aria-label={`${cellId}${
                                                                    isFoundation
                                                                        ? t(
                                                                              'proof.foundationReference'
                                                                          )
                                                                        : ''
                                                                }`}
                                                                title={`${cellId}: ${
                                                                    cell
                                                                        ? candidateRoleLabel(
                                                                              cell.candidateRole
                                                                          )
                                                                        : t('proof.candidate')
                                                                }`}
                                                            >
                                                                {label}
                                                                {selected && (
                                                                    <Check className="absolute right-0.5 top-0.5 h-3 w-3" />
                                                                )}
                                                            </button>
                                                        );
                                                    })}
                                                    <button
                                                        type="button"
                                                        disabled={!canTrack || evaluation?.complete}
                                                        onClick={() =>
                                                            handleNoneToggle(column.column)
                                                        }
                                                        className={cn(
                                                            'h-10 rounded border px-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60',
                                                            judgment?.response === 'none'
                                                                ? 'border-primary bg-primary/10 text-primary ring-2 ring-primary/30'
                                                                : 'border-dashed border-border text-muted-foreground hover:border-foreground/50'
                                                        )}
                                                        aria-pressed={judgment?.response === 'none'}
                                                    >
                                                        {t('proof.none')}
                                                    </button>
                                                </div>
                                            </div>
                                            <div className="col-start-2 min-w-0 sm:col-start-3">
                                                {selectedMatchQuality !== null ? (
                                                    <div
                                                        data-testid={`palette-proof-match-quality-${column.column + 1}`}
                                                    >
                                                        <Select
                                                            value={selectedMatchQuality}
                                                            disabled={
                                                                !canTrack || evaluation?.complete
                                                            }
                                                            onValueChange={(value) =>
                                                                handleMatchQualityChange(
                                                                    column.column,
                                                                    value as PaletteTargetMatchQuality
                                                                )
                                                            }
                                                        >
                                                            <SelectTrigger
                                                                className="h-10 w-full px-2.5 py-0 text-xs font-medium shadow-none disabled:opacity-100"
                                                                aria-label={t(
                                                                    'proof.matchQualityForTarget',
                                                                    { value1: column.column + 1 }
                                                                )}
                                                                title={t('proof.match', {
                                                                    value1: t(
                                                                        selectedMatchQualityOption.labelKey
                                                                    ),
                                                                    value2: t(
                                                                        selectedMatchQualityOption.titleKey
                                                                    ),
                                                                })}
                                                            >
                                                                <SelectValue />
                                                            </SelectTrigger>
                                                            <SelectContent
                                                                align="end"
                                                                className="w-52"
                                                            >
                                                                {MATCH_QUALITY_OPTIONS.map(
                                                                    (option) => (
                                                                        <SelectItem
                                                                            key={option.value}
                                                                            value={option.value}
                                                                            className="text-xs"
                                                                            title={t(
                                                                                option.titleKey
                                                                            )}
                                                                        >
                                                                            {t(option.labelKey)}
                                                                        </SelectItem>
                                                                    )
                                                                )}
                                                            </SelectContent>
                                                        </Select>
                                                    </div>
                                                ) : (
                                                    <div
                                                        className="flex h-10 items-center px-2.5 text-xs text-muted-foreground/60"
                                                        aria-hidden="true"
                                                    >
                                                        —
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                                <p className="text-xs text-muted-foreground">
                                    {t('proof.pickTheVisiblyClosestPatchThenDescribeThe')}
                                </p>
                                {evaluation?.complete ? (
                                    <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
                                        <Button
                                            size="sm"
                                            variant="outline"
                                            className="h-8 text-xs"
                                            disabled={!canTrack || !onReopenEvaluation}
                                            onClick={() =>
                                                runProfileAction(() =>
                                                    onReopenEvaluation?.(selectedRecord.id)
                                                )
                                            }
                                        >
                                            <Pencil className="mr-1.5 h-3.5 w-3.5" />
                                            {t('proof.editResults')}
                                        </Button>
                                        {selectedProofMatchesCurrentProcess && (
                                            <>
                                                <Button
                                                    size="sm"
                                                    variant="outline"
                                                    className="h-8 text-xs"
                                                    disabled={!canTrack || !canContinueTargets}
                                                    onClick={handleContinueTargets}
                                                    title={
                                                        canContinueTargets
                                                            ? exhaustedTargetNumbers.length > 0
                                                                ? t(
                                                                      'proof.continueOfTargetsExhaustedTargetsWillBeSkipped',
                                                                      {
                                                                          value1: continuableSelectedTargetIds.length,
                                                                          value2: selectedTargetSetMappingIds.length,
                                                                          value3: exhaustedTargetNumbers.join(
                                                                              ', '
                                                                          ),
                                                                      }
                                                                  )
                                                                : t(
                                                                      'proof.keepTheseTargetsAndTestNearbyUntriedChallengers'
                                                                  )
                                                            : t(
                                                                  'proof.noSelectedTargetHasANearbyUntriedChallenger'
                                                              )
                                                    }
                                                >
                                                    <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                                                    {canContinueTargets &&
                                                    exhaustedTargetNumbers.length > 0
                                                        ? t('proof.continueTargetCount', {
                                                              count: continuableSelectedTargetIds.length,
                                                          })
                                                        : t('proof.continueTargets')}
                                                </Button>
                                                <Button
                                                    size="sm"
                                                    className="h-8 text-xs"
                                                    disabled={!canTrack || !canStartNewTargets}
                                                    onClick={handleNewTargets}
                                                    title={
                                                        canStartNewTargets
                                                            ? t(
                                                                  'proof.prioritizeImageTargetsOutsideThisProof'
                                                              )
                                                            : t(
                                                                  'proof.noUntestedImageTargetsRemainOutsideThisProof'
                                                              )
                                                    }
                                                >
                                                    <Plus className="mr-1.5 h-3.5 w-3.5" />
                                                    {t('proof.newTargets')}
                                                </Button>
                                            </>
                                        )}
                                    </div>
                                ) : (
                                    <Button
                                        size="sm"
                                        className="ml-auto h-8 text-xs"
                                        disabled={
                                            !canTrack ||
                                            !onCompleteEvaluation ||
                                            evaluation?.answeredColumns !==
                                                evaluation?.totalColumns ||
                                            evaluation?.totalColumns === 0
                                        }
                                        onClick={() =>
                                            runProfileAction(() =>
                                                onCompleteEvaluation?.(selectedRecord.id)
                                            )
                                        }
                                    >
                                        <Check className="mr-1.5 h-3.5 w-3.5" />
                                        {t('proof.completeResults')}
                                    </Button>
                                )}
                            </div>
                        </>
                    )}
                </TabsContent>
            </Tabs>

            {exportError && (
                <p className="text-xs text-destructive">{translateMessage(exportError)}</p>
            )}
            {actionError && (
                <p className="text-xs text-destructive">{translateMessage(actionError)}</p>
            )}
            {!selectedSpec.comparisonEnabled && (
                <p className="text-xs text-muted-foreground">
                    {t('proof.atLeastTwoPrintablePrefixesAreRequired')}
                </p>
            )}
        </section>
    );
}
