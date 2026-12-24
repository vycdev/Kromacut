import { i18n } from '../lib/i18n';
import { formatFixed } from '../lib/numberFormat';
import React from 'react';
import { Trans, useTranslation } from 'react-i18next';
import {
    Check,
    BookOpen,
    ChevronRight,
    CircleHelp,
    Copy,
    Cpu,
    FlaskConical,
    Info,
    Loader2,
    MoveHorizontal,
    Plus,
    Ruler,
    Sparkles,
    Spool,
    TrendingUp,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ColorSpotlight, ColorSpotlightToggle, type RowSpotlight } from './ColorSpotlight';
import { cn } from '@/lib/utils';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import type { AutoPaintResult, TransitionZone } from '../lib/autoPaint';
import {
    summarizeAutoPaintResult,
    type AutoPaintResultSummary,
    type ResultColorSummary,
    type ResultNextStep,
    type ResultPredictionBasis,
} from '../lib/autoPaintResultSummary';
import {
    confidenceLabelMessage,
    getConfidenceLevel,
    sanitizeFrontlitCalibration,
} from '../lib/calibration';
import { translateMessage } from '../lib/runtimeMessages';
import { suggestedFilamentName } from '../lib/filamentNames';
import { copyText } from '../lib/copyText';
import { resultsTable } from '../lib/resultsTable';
import { formatColorSeparationStatus } from '../lib/colorSeparationStatus';
import type { MessageTranslator } from '../lib/messageCode';
import {
    loadResultsColorSort,
    saveResultsColorSort,
    type ResultsColorSort,
} from '../lib/previewPrefs';
import { InfoTip } from '@/components/ui/info-tip';
import { SEGMENT_GROUP, segmentClass } from '@/components/ui/segmented';
import { PREVIEW_PANE_IDS, RESULTS_SEPARATION_ID } from '../lib/previewPane';
import { openDocsAt } from '../lib/docs/navigation';
import { scrollToTopWithin } from '../lib/scrollWithin';
import type { PixelImage } from '../lib/predictedPrint';
import { ResultComparison } from './ResultComparison';
import { useNextBestColorWorker } from '../hooks/useNextBestColorWorker';
import type {
    AppearanceEffectiveOpticsModelV1,
    AppearancePredictionMethod,
} from '../types/appearance';
import type { Filament } from '../types';

/** toFixed in the app language's decimal style, so German shows 12,3 rather than 12.3. */
const fixed = (value: number, digits: number) => formatFixed(value, digits, i18n.resolvedLanguage);

interface AutoPaintResultsProps {
    result: AutoPaintResult;
    /** The image of the 2D view, and the same image as Auto-paint matched it. */
    imageCanvas: HTMLCanvasElement | null;
    printableImage?: PixelImage;
    /** Physical printer layers in the sliced stack; undefined when the slice grid does not match. */
    physicalLayerCount?: number;
    autoPaintMaxHeight?: number;
    filaments: Filament[];
    imageSwatches: Array<{ hex: string; count?: number }>;
    addFilamentWithProps: (props: { color: string; td: number; name: string }) => void;
    onOpenPaletteProof: () => void;
    /**
     * How the build turns these matches into heights. 'brightness' (Enhanced color matching
     * off) and 'routed' (Multi-head or Per-region stacks) can print other colors than listed.
     */
    predictionBasis: ResultPredictionBasis;
    /** Part of the image is marked as important. */
    hasImportantArea: boolean;
    /** The match there, once known: routed modes only know it from the built model. */
    importantArea?: AutoPaintResult['importantArea'];
    /** Turns on Enhanced color matching, so the build prints these matches. */
    onEnableEnhancedMatching: () => void;
    /** Open state of the collapsible sections, kept by the parent across recomputes. */
    openSections: ResultOpenSections;
    onOpenSectionsChange: (sections: ResultOpenSections) => void;
}

export interface ResultOpenSections {
    /** Every row of a long Colors list. */
    allColors: boolean;
    zones: boolean;
    details: boolean;
}

/** Next free number for `Kromacut-Suggestion-NN`, so names stay unique across recomputes. */
function nextSuggestionName(filaments: readonly Filament[]): string {
    const used = filaments
        .map((filament) => /^Kromacut-Suggestion-(\d+)$/.exec(filament.name ?? '')?.[1])
        .filter((match): match is string => match !== undefined)
        .map(Number);
    const next = (used.length > 0 ? Math.max(...used) : 0) + 1;
    return `Kromacut-Suggestion-${String(next).padStart(2, '0')}`;
}

/** The whole row can be clicked; the arrow button serves the keyboard and screen readers. */
const spotlightRowProps = (spotlight?: RowSpotlight) =>
    spotlight && {
        onClick: () => {
            // Selecting the hex to copy it is not a click on the row.
            if (window.getSelection()?.isCollapsed !== false) spotlight.onToggle();
        },
    };
const SPOTLIGHT_ROW = 'cursor-pointer transition-colors hover:bg-muted/50';

const METHOD_ICONS: Record<
    AppearancePredictionMethod,
    React.ComponentType<{ className?: string }>
> = {
    exact: Ruler,
    interpolated: MoveHorizontal,
    fitted: TrendingUp,
    simulated: Cpu,
};

/** Smallest ΔE that fills a color's error bar; larger errors scale the bars to the worst color. */
const MIN_FULL_BAR_DELTA_E = 10;

const NUMBER_COLUMNS = { 1: 'grid-cols-1', 2: 'grid-cols-2', 4: 'grid-cols-4' } as const;

/** Rows a long Colors list starts with, and the length from which it counts as long. */
const FIRST_COLORS = 10;
const LONG_COLOR_LIST = 13;

const SECTION_IDS = {
    summary: 'autopaint-results-summary',
    nextStep: 'autopaint-results-next-step',
    colors: 'autopaint-results-colors',
    zones: 'autopaint-results-transition-zones',
    details: 'autopaint-results-details',
} as const;

const COLOR_LIST_ID = 'autopaint-results-color-list';

/** One factor in Details: its name and value, and a sentence that says what it means. */
function DetailStat({
    label,
    value,
    description,
    share,
}: {
    label: string;
    value: string;
    description: string;
    /** Draws a slim bar for a value between 0 and 1. */
    share?: number;
}) {
    return (
        <div className="space-y-1.5 rounded-md border border-border/60 bg-background p-2.5">
            <div className="flex items-baseline justify-between gap-2">
                <span className="text-muted-foreground">{label}</span>
                <span className="font-semibold tabular-nums text-foreground">{value}</span>
            </div>
            {share !== undefined && (
                <div className="h-1 overflow-hidden rounded-full bg-muted">
                    <div
                        className="h-full rounded-full bg-primary"
                        style={{ width: `${Math.max(4, Math.min(100, Math.round(share * 100)))}%` }}
                    />
                </div>
            )}
            <p className="text-muted-foreground">{description}</p>
        </div>
    );
}

const percent = (value: number) => `${Math.round(value * 100)}%`;

function AppearanceModelStat({ result }: { result: AutoPaintResult }) {
    const { t } = useTranslation('printing');
    const model = result.finalStack.appearanceModel;
    const effectiveOptics = model.effectiveOptics;
    const physicalFitApplied = effectiveOptics?.applied ?? false;
    const exactAnchorCount = model.exactAnchors?.length ?? 0;
    const matrixAnchorCount =
        model.exactAnchors?.filter((anchor) => anchor.source === 'stack-matrix').length ?? 0;
    const matrixLutSampleCount =
        model.empiricalLuts?.reduce((sum, lut) => sum + lut.samples.length, 0) ?? 0;
    const localEvidenceCount = model.localEvidence?.length ?? 0;
    const proofAnchorCount = exactAnchorCount - matrixAnchorCount;
    const comparedStackKeys = new Set(model.comparedStackKeys);
    const comparedCoverage = result.finalStack.targetMappings
        .filter((mapping) => comparedStackKeys.has(mapping.canonicalStackKey))
        .reduce((sum, mapping) => sum + mapping.usageWeight, 0);
    const localCoverage = result.finalStack.targetMappings
        .filter(
            (mapping) =>
                (result.finalStack.palette[mapping.paletteIndex]?.localEvidenceIds?.length ?? 0) > 0
        )
        .reduce((sum, mapping) => sum + mapping.usageWeight, 0);
    const mappedPredictionConfidence = result.finalStack.targetMappings
        .map((mapping) => ({
            confidence: mapping.predictionConfidence,
            weight: mapping.usageWeight,
        }))
        .filter(
            (
                entry
            ): entry is {
                confidence: NonNullable<typeof entry.confidence>;
                weight: number;
            } => Boolean(entry.confidence)
        );
    const predictionWeight = mappedPredictionConfidence.reduce(
        (sum, entry) => sum + entry.weight,
        0
    );
    const averagePredictionConfidence =
        predictionWeight > 0
            ? mappedPredictionConfidence.reduce(
                  (sum, entry) => sum + entry.confidence.confidence * entry.weight,
                  0
              ) / predictionWeight
            : null;
    const minimumPredictionConfidence =
        mappedPredictionConfidence.length > 0
            ? mappedPredictionConfidence.reduce(
                  (lowest, entry) => Math.min(lowest, entry.confidence.confidence),
                  Infinity
              )
            : null;
    const predictionMethods = new Map<string, number>();
    for (const entry of mappedPredictionConfidence) {
        const method = entry.confidence.method;
        predictionMethods.set(method, (predictionMethods.get(method) ?? 0) + 1);
    }
    const evidenceNeeds = [
        model.trainingObservationCount < 8
            ? t('autoPaintTab.moreTrainingChoices', { count: 8 - model.trainingObservationCount })
            : null,
        model.trainingDistinctStackCount < 8
            ? t('autoPaintTab.moreTrainingStacks', { count: 8 - model.trainingDistinctStackCount })
            : null,
    ].filter((need): need is string => need !== null);
    const gateDetail =
        model.gateReason === 'insufficient-evidence'
            ? evidenceNeeds.join(' / ')
            : model.gateReason === 'insufficient-heldout'
              ? t('autoPaintTab.completeValidationProof')
              : model.gateReason === 'no-training-improvement'
                ? t('autoPaintTab.baseModelRanksChoices')
                : model.gateReason === 'heldout-below-threshold'
                  ? t('autoPaintTab.heldOutAgreementLow')
                  : model.gateReason === 'heldout-no-improvement'
                    ? t('autoPaintTab.heldOutGainLow')
                    : null;
    const evidenceActive =
        model.applied || physicalFitApplied || exactAnchorCount > 0 || localEvidenceCount > 0;

    // Counts of zero say nothing, so they are left out.
    const evidence = [
        [model.sourceProofIds.length, 'evidenceSets'],
        [model.distinctStackCount, 'comparedStacks'],
        [proofAnchorCount, 'exactAnchors'],
        [localEvidenceCount, 'localNeighborhoods'],
        [matrixLutSampleCount, 'matrixRecipes'],
        [model.noneCount, 'noMatches'],
    ] as const;
    const training = [
        [model.trainingObservationCount, 'trainingChoices'],
        [model.trainingDistinctStackCount, 'trainingStacks'],
        [model.heldOutCount, 'heldOutChoices'],
        [model.heldOutDistinctStackCount, 'heldOutStacks'],
    ] as const;
    const countLine = (counts: ReadonlyArray<(typeof evidence | typeof training)[number]>) => {
        const shown = counts.filter(([count]) => count > 0);
        if (shown.length === 0) return null;
        return (
            <div className="text-muted-foreground">
                {shown.map(([count, key]) => t(`autoPaintTab.${key}`, { count })).join(' / ')}
            </div>
        );
    };
    const hasMeasurements =
        evidenceActive ||
        (effectiveOptics?.sampleCount ?? 0) > 0 ||
        [...evidence, ...training].some(([count]) => count > 0);

    return (
        <div className="space-y-1 text-xs" data-testid="autopaint-results-appearance-model">
            <div className="flex items-center justify-between gap-2">
                <span className="font-semibold">{t('autoPaintTab.appearanceModel')}</span>
                {hasMeasurements && (
                    <span
                        className={
                            evidenceActive ? 'font-medium text-primary' : 'text-muted-foreground'
                        }
                    >
                        {physicalFitApplied
                            ? t('autoPaintTab.matrixPhysicalFit', {
                                  percentage: fixed((effectiveOptics?.confidence ?? 0) * 100, 0),
                              })
                            : model.applied
                              ? localEvidenceCount > 0
                                  ? t('autoPaintTab.globalLocalFit', {
                                        percentage: fixed(model.confidence * 100, 0),
                                    })
                                  : t('autoPaintTab.fittedEstimate', {
                                        percentage: fixed(model.confidence * 100, 0),
                                    })
                              : localEvidenceCount > 0
                                ? exactAnchorCount > 0 || matrixLutSampleCount > 0
                                    ? t('autoPaintTab.measuredLocalEvidenceActive')
                                    : t('autoPaintTab.localPaletteProofEvidenceActive')
                                : exactAnchorCount > 0 || matrixLutSampleCount > 0
                                  ? matrixAnchorCount > 0 && proofAnchorCount === 0
                                      ? t('autoPaintTab.stackMatrixLUTActive')
                                      : t('autoPaintTab.measuredAnchorsActive')
                                  : model.observationCount > 0 || model.noneCount > 0
                                    ? t('autoPaintTab.evidenceGatheredFitGated')
                                    : t('autoPaintTab.estimatedOnly')}
                    </span>
                )}
            </div>
            {!hasMeasurements && (
                <div className="text-muted-foreground">{t('autoPaintResults.noMeasurements')}</div>
            )}
            {countLine(evidence)}
            {effectiveOptics && effectiveOptics.sampleCount > 0 && (
                <div className="text-muted-foreground">
                    {t('autoPaintTab.physicalFitSamples', { count: effectiveOptics.sampleCount })}{' '}
                    {' / '}
                    {t('autoPaintTab.substratePairs', {
                        count: effectiveOptics.substrateInteractions.length,
                    })}
                    {physicalFitApplied && (
                        <>
                            {' / '}
                            {t('autoPaintTab.meanDeltaEChange', {
                                before: fixed(effectiveOptics.baselineMeanDeltaE, 1),
                                after: fixed(effectiveOptics.fittedMeanDeltaE, 1),
                            })}
                            {effectiveOptics.crossValidationSampleCount > 0 && (
                                <>
                                    {' / '}
                                    {t('autoPaintTab.heldOutDeltaE', {
                                        value: fixed(effectiveOptics.crossValidationMeanDeltaE, 1),
                                    })}
                                </>
                            )}
                        </>
                    )}
                </div>
            )}
            {averagePredictionConfidence !== null && minimumPredictionConfidence !== null && (
                <div className="text-muted-foreground">
                    {t('autoPaintTab.predictionConfidence', {
                        average: fixed(averagePredictionConfidence * 100, 0),
                        lowest: fixed(minimumPredictionConfidence * 100, 0),
                    })}
                    {[...predictionMethods.entries()].map(([method, count]) => (
                        <span key={method}>
                            {' / '}
                            {t(`autoPaintTab.predictionMethod.${method}`, { count })}
                        </span>
                    ))}
                </div>
            )}
            {countLine(training)}
            {(model.applied || physicalFitApplied || localEvidenceCount > 0) && (
                <div className="text-muted-foreground">
                    {t('autoPaintTab.evidenceCoverage', {
                        compared: fixed(comparedCoverage * 100, 0),
                        local: fixed(localCoverage * 100, 0),
                    })}
                </div>
            )}
            {gateDetail && (model.observationCount > 0 || model.noneCount > 0) && (
                <div className="text-muted-foreground">{gateDetail}</div>
            )}
        </div>
    );
}

/** Full color separation breakdown; Auto-paint's one-line summary links here. */
function ColorSeparationStat({ result }: { result: AutoPaintResult }) {
    const { t } = useTranslation('printing');
    const report = result.colorSeparation;
    if (!report) return null;
    const extraRepeatCount = result.optimizerMetadata?.extraRepeatCount ?? 0;
    return (
        <div
            id={RESULTS_SEPARATION_ID}
            tabIndex={-1}
            className="scroll-mt-4 space-y-1 text-xs rounded-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            data-testid="autopaint-results-color-separation"
        >
            <div className="font-semibold">{t('autoPaintResults.colorSeparation')}</div>
            <p
                className={
                    report.satisfied
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-amber-600 dark:text-amber-400'
                }
            >
                {formatColorSeparationStatus(
                    report,
                    extraRepeatCount,
                    t as unknown as MessageTranslator
                )}
            </p>
        </div>
    );
}

function OptimizerStats({ result }: { result: AutoPaintResult }) {
    const { t, i18n } = useTranslation('printing');
    const metadata = result.optimizerMetadata;
    if (!metadata) return null;
    const partial = result.colorSeparation?.satisfied === false;
    const tag = 'rounded border border-border/60 bg-background px-1.5 py-0.5';

    return (
        <div className="space-y-2 text-xs" data-testid="autopaint-results-optimizer">
            <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-semibold">{t('autoPaintTab.optimizerPerformance')}</span>
                <span className="ml-auto flex flex-wrap items-center gap-1.5 text-muted-foreground">
                    {metadata.cacheHit && <span className={tag}>{t('autoPaintTab.cacheHit')}</span>}
                    <span
                        className={tag}
                        title={
                            metadata.optimality === 'exact'
                                ? t('autoPaintTab.everyCandidateInTheApplicableExactSearchSpaceWas')
                                : t(
                                      'autoPaintTab.heuristicSearchResultABetterCombinedOrderMayStill'
                                  )
                        }
                    >
                        {metadata.optimality === 'exact'
                            ? t('autoPaintTab.exactOptimum')
                            : t('autoPaintTab.bestFound')}
                    </span>
                    {metadata.singleRemovalMinimal && (
                        <span
                            className={tag}
                            title={t(
                                'autoPaintTab.removingAnyOneFilamentOccurrenceWorsensPreservedColorsCoverage'
                            )}
                        >
                            {t('autoPaintTab.noRemovableRun')}
                        </span>
                    )}
                </span>
            </div>
            <div className="grid gap-2 @lg:grid-cols-3">
                <DetailStat
                    label={t('autoPaintTab.algorithm')}
                    value={t(`autoPaintTab.algorithms.${metadata.algorithm}`, {
                        defaultValue: metadata.algorithm.replace(/-/g, ' '),
                    })}
                    description={t('autoPaintResults.aboutAlgorithm')}
                />
                <DetailStat
                    label={t('autoPaintTab.qualityScore')}
                    value={
                        partial
                            ? t('autoPaintTab.partialPalette')
                            : Number.isFinite(metadata.score)
                              ? fixed(metadata.score, 2)
                              : t('autoPaintTab.unavailable')
                    }
                    description={
                        partial
                            ? t('autoPaintTab.someSourceColorsHadNoDistinctPrintableMatchInside')
                            : t('autoPaintTab.lowerIsBetter')
                    }
                />
                <DetailStat
                    label={t('autoPaintTab.iterations')}
                    value={metadata.iterations.toLocaleString(i18n.resolvedLanguage)}
                    description={t('autoPaintResults.aboutIterations')}
                />
            </div>
        </div>
    );
}

/** The filament stack in proportion, from the build plate on the left to the top on the right. */
function StackBar({ result }: { result: AutoPaintResult }) {
    const { t } = useTranslation('printing');
    return (
        <div className="space-y-1 px-4 pb-3 text-xs" data-testid="autopaint-results-stack-bar">
            <div className="flex h-5 w-full overflow-hidden rounded-md border border-border/60">
                {result.transitionZones.map((zone: TransitionZone, idx: number) => (
                    <div
                        key={`bar-${idx}`}
                        className="h-full"
                        style={{
                            width: `${(zone.actualThickness / result.totalHeight) * 100}%`,
                            backgroundColor: zone.filamentColor,
                        }}
                        title={`${zone.filamentColor} · ${fixed(zone.startHeight, 2)}–${fixed(zone.endHeight, 2)} mm · Δ${fixed(zone.actualThickness, 2)} mm`}
                    />
                ))}
            </div>
            <div className="flex justify-between text-muted-foreground">
                <span>{t('autoPaintTab.0MmPlate')}</span>
                <span>{t('autoPaintTab.topHeight', { height: fixed(result.totalHeight, 2) })}</span>
            </div>
        </div>
    );
}

function TransitionZones({
    result,
    physicalLayerCount,
    autoPaintMaxHeight,
}: {
    result: AutoPaintResult;
    physicalLayerCount?: number;
    autoPaintMaxHeight?: number;
}) {
    const { t } = useTranslation('printing');
    return (
        <div className="space-y-3 text-xs">
            <div className="text-muted-foreground">
                {t('autoPaintTab.totalHeight', { height: fixed(result.totalHeight, 2) })}
                {physicalLayerCount !== undefined && (
                    <span className="ml-2">
                        {t('autoPaintTab.physicalLayers', { count: physicalLayerCount })}
                    </span>
                )}
            </div>
            <ul className="grid gap-1 sm:grid-cols-2">
                {result.transitionZones.map((zone: TransitionZone, idx: number) => {
                    const isCompressed =
                        autoPaintMaxHeight !== undefined &&
                        autoPaintMaxHeight < result.autoHeight &&
                        zone.actualThickness < zone.idealThickness - 0.01;
                    return (
                        <li
                            key={`zone-${idx}`}
                            className="flex items-center gap-2 rounded-md border border-border/50 bg-muted/30 px-2 py-1"
                            title={
                                isCompressed
                                    ? t('autoPaintTab.compressedZone', {
                                          thickness: fixed(zone.idealThickness, 2),
                                      })
                                    : undefined
                            }
                        >
                            <span
                                className="h-3.5 w-3.5 flex-shrink-0 rounded-full border border-border"
                                style={{ backgroundColor: zone.filamentColor }}
                            />
                            <span className="font-mono">{zone.filamentColor}</span>
                            {isCompressed && (
                                <span className="rounded bg-accent px-1 py-0.5 font-medium text-accent-foreground">
                                    {t('autoPaintTab.compressed')}
                                </span>
                            )}
                            <span className="ml-auto tabular-nums text-muted-foreground">
                                {fixed(zone.startHeight, 2)} → {fixed(zone.endHeight, 2)} mm
                            </span>
                            <span className="w-12 text-right font-medium tabular-nums text-primary">
                                Δ{fixed(zone.actualThickness, 2)}
                            </span>
                        </li>
                    );
                })}
            </ul>
        </div>
    );
}

/** Both buttons in the Next step card share a width, so the two rows line up. */
const NEXT_STEP_ACTION =
    'min-w-46 @max-[32rem]:col-span-2 @max-[32rem]:h-auto @max-[32rem]:min-h-8 @max-[32rem]:whitespace-normal @max-[32rem]:py-1.5';

/** One suggestion in the Next step card. */
function NextStepRow({
    icon: Icon,
    title,
    body,
    action,
    children,
}: {
    icon: React.ComponentType<{ className?: string }>;
    title: string;
    body: React.ReactNode;
    action?: React.ReactNode;
    /** What the action found, across the full width under the row. */
    children?: React.ReactNode;
}) {
    return (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 @max-[32rem]:grid @max-[32rem]:grid-cols-[auto_1fr] @max-[32rem]:items-start @max-[32rem]:gap-2.5">
            <Icon className="h-4 w-4 flex-shrink-0 text-primary @max-[32rem]:mt-0.5" aria-hidden />
            <div className="min-w-0 flex-1 space-y-1">
                <div className="text-sm font-semibold">{title}</div>
                <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                    {body}
                </div>
            </div>
            {action}
            {React.Children.toArray(children).length > 0 && (
                <div className="basis-full @min-[32rem]:pl-8 @max-[32rem]:col-span-2">
                    {children}
                </div>
            )}
        </div>
    );
}

function NextStepCard({
    step,
    coverage,
    onOpenPaletteProof,
    ...suggestion
}: {
    step: ResultNextStep;
    coverage: number;
    onOpenPaletteProof: () => void;
} & Omit<React.ComponentProps<typeof NextFilamentSuggestion>, 'icon' | 'title' | 'body'>) {
    const { t } = useTranslation('printing');
    let title: string;
    let body: React.ReactNode;
    const showProofAction = step.kind === 'measure-colors' || step.kind === 'complete-validation';
    switch (step.kind) {
        case 'measure-colors':
            title = t('autoPaintResults.nextMeasureTitle');
            body = (
                <>
                    <span className="flex items-center gap-1" aria-hidden>
                        {step.colors.map((color) => (
                            <span
                                key={color.id}
                                className="h-4 w-4 rounded border border-border"
                                style={{ backgroundColor: color.targetHex }}
                            />
                        ))}
                    </span>
                    <span>
                        {t('autoPaintResults.nextMeasureBody', {
                            count: step.colors.length,
                            percentage: Math.round(step.share * 100),
                        })}
                    </span>
                </>
            );
            break;
        case 'complete-validation':
            title = t('autoPaintResults.nextValidateTitle');
            body = t('autoPaintResults.nextValidateBody');
            break;
        case 'add-filament':
            title = t('autoPaintResults.nextAddFilamentTitle');
            body = t('autoPaintResults.nextAddFilamentBody', {
                percentage: Math.round(coverage * 100),
            });
            break;
        default:
            title = t('autoPaintResults.nextNoneTitle');
            body = t('autoPaintResults.nextNoneBody');
    }
    return (
        <div
            className="divide-y divide-border/60 rounded-xl border border-border bg-card"
            data-testid="autopaint-results-next-step"
            data-kind={step.kind}
        >
            {step.kind === 'add-filament' ? (
                // The suggestion is this step's action, so one row says it all.
                <NextFilamentSuggestion {...suggestion} icon={Sparkles} title={title} body={body} />
            ) : (
                <>
                    <NextStepRow
                        icon={Sparkles}
                        title={title}
                        body={body}
                        action={
                            showProofAction && (
                                <Button
                                    size="sm"
                                    className={NEXT_STEP_ACTION}
                                    onClick={onOpenPaletteProof}
                                >
                                    <FlaskConical className="h-3.5 w-3.5" />
                                    {t('autoPaintResults.openPaletteProof')}
                                </Button>
                            )
                        }
                    />
                    <NextFilamentSuggestion
                        {...suggestion}
                        icon={Spool}
                        title={t('autoPaintResults.nextAddFilamentTitle')}
                        body={t('autoPaintResults.nextSuggestBody')}
                    />
                </>
            )}
        </div>
    );
}

function NextFilamentSuggestion({
    filaments,
    imageSwatches,
    addFilamentWithProps,
    effectiveOptics,
    icon,
    title,
    body,
}: Pick<AutoPaintResultsProps, 'filaments' | 'imageSwatches' | 'addFilamentWithProps'> & {
    icon: React.ComponentType<{ className?: string }>;
    title: string;
    body: React.ReactNode;
    /** The fitted optics this Auto-paint result used, so suggestions blend the same way. */
    effectiveOptics?: AppearanceEffectiveOpticsModelV1;
}) {
    const { t } = useTranslation('printing');
    const {
        result: nextBestResult,
        isComputing: isNextBestComputing,
        error: nextBestError,
        requestSuggestion: requestNextBestSuggestion,
        reset: resetNextBestSuggestion,
    } = useNextBestColorWorker();
    React.useEffect(() => {
        resetNextBestSuggestion();
    }, [filaments, imageSwatches, resetNextBestSuggestion]);

    const candidate = nextBestResult?.candidate;

    return (
        <NextStepRow
            icon={icon}
            title={title}
            body={body}
            action={
                imageSwatches.length > 0 && (
                    <Button
                        size="sm"
                        variant="outline"
                        className={NEXT_STEP_ACTION}
                        disabled={isNextBestComputing}
                        onClick={() =>
                            requestNextBestSuggestion(filaments, imageSwatches, effectiveOptics)
                        }
                    >
                        {isNextBestComputing ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                            <Sparkles className="h-3.5 w-3.5" />
                        )}
                        {isNextBestComputing
                            ? t('autoPaintTab.findingSuggestion')
                            : t('autoPaintTab.suggestNextFilament')}
                    </Button>
                )
            }
        >
            {candidate && nextBestResult && (
                <div
                    className="space-y-2 rounded-lg bg-muted/50 p-3 text-xs"
                    data-testid="autopaint-results-suggestion"
                >
                    <div className="flex items-center gap-2">
                        <span
                            className="h-5 w-5 flex-shrink-0 rounded border border-border"
                            style={{ backgroundColor: candidate.hex }}
                        />
                        <span className="flex-1 font-mono text-sm font-semibold">
                            {candidate.hex.toLowerCase()}
                        </span>
                        <span
                            className="cursor-default font-semibold"
                            title={t(
                                'autoPaintTab.estimatedReductionInBlendAwareAverageColorErrorE'
                            )}
                        >
                            <Trans
                                ns="printing"
                                i18nKey="autoPaintTab.estimatedImprovement"
                                values={{ percentage: fixed(candidate.improvementPct, 1) }}
                                components={{
                                    value: <span className="text-sm font-bold text-primary" />,
                                }}
                            />
                        </span>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5 text-muted-foreground">
                        <span
                            title={t(
                                'autoPaintTab.recommendedStartingHidingDistanceMmBorrowedFromTheNearest'
                            )}
                        >
                            <Trans
                                ns="printing"
                                i18nKey="autoPaintTab.suggestedHd"
                                values={{ value: fixed(candidate.td, 2) }}
                                components={{
                                    value: <span className="font-semibold text-foreground" />,
                                }}
                            />
                        </span>
                        <span
                            title={t(
                                'autoPaintTab.percentageOfImagePixelsWhoseBlendAwareColorError'
                            )}
                        >
                            <Trans
                                ns="printing"
                                i18nKey="autoPaintTab.capturesPixels"
                                values={{
                                    percentage: fixed(
                                        (candidate.pixelsCaptured / nextBestResult.totalPixels) *
                                            100,
                                        1
                                    ),
                                }}
                                components={{
                                    value: <span className="font-semibold text-foreground" />,
                                }}
                            />
                        </span>
                        <span title={t('autoPaintTab.howFarThisColorSitsFromExistingFilamentsIn')}>
                            <Trans
                                ns="printing"
                                i18nKey="autoPaintTab.isolationValue"
                                values={{ value: fixed(candidate.isolationScore, 2) }}
                                components={{
                                    value: <span className="font-semibold text-foreground" />,
                                }}
                            />
                        </span>
                    </div>
                    <Button
                        size="sm"
                        variant="outline"
                        className="w-full"
                        onClick={() => {
                            addFilamentWithProps({
                                color: candidate.hex,
                                td: candidate.td,
                                name: nextSuggestionName(filaments),
                            });
                            resetNextBestSuggestion();
                        }}
                    >
                        <Plus className="h-3.5 w-3.5" />
                        {t('autoPaintTab.addToFilaments')}
                    </Button>
                </div>
            )}
            {nextBestResult && !candidate && (
                <p className="text-xs text-muted-foreground">
                    {t('autoPaintTab.currentFilamentSetAlreadyCoversAllImageColorsWell')}
                </p>
            )}
            {nextBestError && (
                <p className="text-xs text-destructive">{translateMessage(nextBestError)}</p>
            )}
        </NextStepRow>
    );
}

/** A plain name such as "Olive" with the hex: stacked on narrow panes, side by side on wide ones. */
function ColorName({ hex }: { hex: string }) {
    const name = suggestedFilamentName(hex);
    return (
        <span className="row-span-2 flex min-w-0 flex-col gap-0.5 @xl:w-20 @xl:flex-shrink-0 @2xl:w-auto @2xl:flex-row @2xl:items-center @2xl:gap-3">
            <span
                className="truncate text-[13px] font-semibold text-foreground @2xl:w-28"
                title={name}
            >
                {name}
            </span>
            <span className="font-mono text-xs text-muted-foreground @2xl:w-16">{hex}</span>
        </span>
    );
}

function ColorRow({
    color,
    isWorst,
    showMethod,
    fullBarDeltaE,
    spotlight,
}: {
    color: ResultColorSummary;
    isWorst: boolean;
    /** Off when every color has the same source, which the summary above the list says once. */
    showMethod: boolean;
    fullBarDeltaE: number;
    spotlight?: RowSpotlight;
}) {
    const { t } = useTranslation('printing');
    const MethodIcon = color.method ? METHOD_ICONS[color.method] : CircleHelp;
    return (
        <li
            className={cn(
                'grid grid-cols-[auto_auto_1fr_auto_auto] items-center gap-x-2.5 gap-y-0.5 border-b border-border/60 py-2 last:border-b-0 @xl:flex @xl:flex-wrap @xl:gap-x-3 @xl:gap-y-1',
                spotlight && SPOTLIGHT_ROW
            )}
            data-testid="autopaint-results-color"
            {...spotlightRowProps(spotlight)}
        >
            <span
                className="row-span-2 flex flex-shrink-0 overflow-hidden rounded-md border border-border"
                role="img"
                aria-label={t('autoPaintResults.targetPredicted', {
                    target: color.targetHex,
                    predicted: color.predictedHex,
                })}
                title={t('autoPaintResults.targetPredicted', {
                    target: color.targetHex,
                    predicted: color.predictedHex,
                })}
            >
                <span className="h-9 w-6 @xl:size-5" style={{ backgroundColor: color.targetHex }} />
                <span
                    className="h-9 w-6 @xl:size-5"
                    style={{ backgroundColor: color.predictedHex }}
                />
            </span>
            <ColorName hex={color.targetHex} />
            <span className="hidden h-1.5 max-w-48 min-w-8 flex-1 overflow-hidden rounded-full bg-muted @xl:block">
                <span
                    className="block h-full rounded-full bg-primary"
                    style={{
                        width: `${Math.max(2, Math.min(100, (color.deltaE / fullBarDeltaE) * 100))}%`,
                    }}
                />
            </span>
            <span className="col-start-4 row-start-1 justify-self-end text-sm font-semibold tabular-nums @xl:w-16 @xl:flex-shrink-0">
                {t('autoPaintResults.deltaE', { value: fixed(color.deltaE, 1) })}
            </span>
            <span className="col-start-3 row-start-1 @xl:w-22 @xl:flex-shrink-0">
                {isWorst && (
                    <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-medium text-accent-foreground">
                        {t('autoPaintResults.worst')}
                    </span>
                )}
            </span>
            {showMethod && (
                <span className="col-start-3 row-start-2 flex items-center gap-1.5 text-xs text-muted-foreground @xl:min-w-29 @xl:shrink-0 @xl:whitespace-nowrap">
                    <MethodIcon className="h-3.5 w-3.5 shrink-0" aria-hidden />
                    {color.method
                        ? t(`autoPaintResults.method.${color.method}`)
                        : t('autoPaintResults.method.unknown')}
                </span>
            )}
            <span className="col-start-4 row-start-2 ml-auto text-right text-xs tabular-nums @xl:min-w-29 text-muted-foreground">
                {t('autoPaintResults.colorShare', {
                    percentage: fixed(color.share * 100, 1),
                })}
            </span>
            {spotlight && <ColorSpotlightToggle hex={color.targetHex} {...spotlight} />}
            {spotlight?.open && <ColorSpotlight hex={color.targetHex} image={spotlight.image} />}
        </li>
    );
}

/** Copies the Colors list, in the order shown, as cells for a spreadsheet. */
function CopyColorsButton({
    colors,
    unmappedColors,
}: {
    colors: readonly ResultColorSummary[];
    unmappedColors: AutoPaintResultSummary['unmappedColors'];
}) {
    const { t, i18n } = useTranslation('printing');
    const [copied, setCopied] = React.useState(false);
    React.useEffect(() => {
        if (!copied) return;
        const timer = window.setTimeout(() => setCopied(false), 2000);
        return () => window.clearTimeout(timer);
    }, [copied]);
    const copy = async () => {
        const table = resultsTable(
            colors,
            unmappedColors,
            {
                target: t('autoPaintResults.table.target'),
                predicted: t('autoPaintResults.table.predicted'),
                deltaE: 'ΔE',
                share: t('autoPaintResults.table.share'),
                source: t('autoPaintResults.source'),
                noPrediction: t('autoPaintResults.noPrediction'),
                method: (method) => t(`autoPaintResults.method.${method ?? 'unknown'}`),
            },
            i18n.resolvedLanguage
        );
        try {
            await copyText(table);
            setCopied(true);
        } catch (error) {
            console.error('Could not copy the results', error);
        }
    };
    const Icon = copied ? Check : Copy;
    return (
        <>
            <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={copy}
                title={t('autoPaintResults.copyColors')}
                aria-label={t('autoPaintResults.copyColors')}
                data-testid="autopaint-results-copy"
                className="h-[34px] shrink-0 border-border bg-background hover:border-border hover:bg-muted @max-[32rem]:w-[34px] @max-[32rem]:px-0"
            >
                <Icon className={cn('h-3.5 w-3.5', copied && 'text-primary')} aria-hidden />
                <span className="@max-[32rem]:hidden">{t('printInstructions.copy')}</span>
            </Button>
            <span role="status" className="sr-only">
                {copied && t('printInstructions.copied')}
            </span>
        </>
    );
}

/** An image color the result has no prediction for, e.g. one Region priority gave no weight. */
function UnmappedColorRow({
    hex,
    share,
    spotlight,
}: {
    hex: string;
    share: number;
    spotlight?: RowSpotlight;
}) {
    const { t } = useTranslation('printing');
    return (
        <li
            className={cn(
                'flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border/60 py-2 text-muted-foreground last:border-b-0',
                spotlight && SPOTLIGHT_ROW
            )}
            data-testid="autopaint-results-unmapped-color"
            {...spotlightRowProps(spotlight)}
        >
            <span className="flex flex-shrink-0 overflow-hidden rounded-md border border-border">
                <span className="h-5 w-5" style={{ backgroundColor: hex }} />
                <span className="h-5 w-5 bg-muted" />
            </span>
            <ColorName hex={hex} />
            <span className="flex flex-shrink-0 items-center gap-1.5 text-xs">
                <CircleHelp className="h-3.5 w-3.5" aria-hidden />
                {t('autoPaintResults.noPrediction')}
            </span>
            <span className="ml-auto text-xs tabular-nums">
                {t('autoPaintResults.colorShare', { percentage: fixed(share * 100, 1) })}
            </span>
            {spotlight && <ColorSpotlightToggle hex={hex} {...spotlight} />}
            {spotlight?.open && <ColorSpotlight hex={hex} image={spotlight.image} />}
        </li>
    );
}

function FoldSection({
    id,
    title,
    meta,
    overview,
    testId,
    open,
    onOpenChange,
    children,
}: {
    id: string;
    title: string;
    meta: React.ReactNode;
    /** Shown under the title whether the section is open or closed. */
    overview?: React.ReactNode;
    testId: string;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    children: React.ReactNode;
}) {
    return (
        <Collapsible
            id={id}
            open={open}
            onOpenChange={onOpenChange}
            className="scroll-mt-4 rounded-xl border border-border bg-card"
            data-testid={testId}
        >
            <CollapsibleTrigger className="group flex w-full items-center gap-2 px-4 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xl">
                <ChevronRight
                    className="h-4 w-4 flex-shrink-0 text-muted-foreground transition-transform group-data-[state=open]:rotate-90"
                    aria-hidden
                />
                <span className="text-sm font-semibold">{title}</span>
                <span className="ml-auto truncate text-xs text-muted-foreground">{meta}</span>
            </CollapsibleTrigger>
            {overview}
            <CollapsibleContent className="px-4 pb-4">{children}</CollapsibleContent>
        </Collapsible>
    );
}

function ResultsNavigation({ onNavigate }: { onNavigate: (id: string) => void }) {
    const { t } = useTranslation('printing');
    const [current, setCurrent] = React.useState<string>(SECTION_IDS.summary);
    const requested = React.useRef<string | null>(null);
    React.useEffect(() => {
        const pane = document.getElementById(PREVIEW_PANE_IDS.results);
        if (!pane) return;
        const sections = Object.values(SECTION_IDS)
            .reverse()
            .map((id) => document.getElementById(id)!);
        let lastScrollTop = pane.scrollTop;
        const update = () => {
            if (!pane.clientHeight) return;
            if (pane.scrollTop < lastScrollTop) requested.current = null;
            lastScrollTop = pane.scrollTop;
            const top = pane.getBoundingClientRect().top + 24;
            const atEnd = pane.scrollHeight - pane.clientHeight - pane.scrollTop <= 1;
            // Several short sections may share the same final scroll position.
            const target = requested.current && document.getElementById(requested.current);
            if (atEnd && target && target.getBoundingClientRect().top >= top - 8) {
                setCurrent(target.id);
            } else if (atEnd && pane.scrollTop > 0) {
                // The last sections cannot reach the top, so the one that fills the most counts.
                const view = pane.getBoundingClientRect();
                let most = 0;
                let fullest: string = SECTION_IDS.details;
                for (const section of sections) {
                    const { top: start, bottom } = section.getBoundingClientRect();
                    const shown = Math.min(bottom, view.bottom) - Math.max(start, view.top);
                    if (shown <= most) continue;
                    most = shown;
                    fullest = section.id;
                }
                setCurrent(fullest);
            } else {
                const active = sections.find(
                    (section) => section.getBoundingClientRect().top <= top
                );
                setCurrent(active?.id ?? SECTION_IDS.summary);
            }
        };
        const observer = new ResizeObserver(update);
        observer.observe(pane);
        sections.forEach((section) => observer.observe(section));
        pane.addEventListener('scroll', update, { passive: true });
        update();
        return () => {
            pane.removeEventListener('scroll', update);
            observer.disconnect();
        };
    }, []);

    const nav: Array<[string, string]> = [
        [SECTION_IDS.summary, t('autoPaintResults.sectionSummary')],
        [SECTION_IDS.nextStep, t('autoPaintResults.sectionNextStep')],
        [SECTION_IDS.colors, t('autoPaintResults.sectionColors')],
        [SECTION_IDS.zones, t('autoPaintResults.sectionTransitionZones')],
        [SECTION_IDS.details, t('autoPaintResults.sectionDetails')],
    ];
    return (
        <nav
            className="sticky top-6 hidden w-40 flex-shrink-0 self-start @4xl:block"
            aria-label={t('autoPaintResults.onThisPage')}
        >
            <div className="mb-2 px-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {t('autoPaintResults.onThisPage')}
            </div>
            <ul className="space-y-0.5">
                {nav.map(([id, label]) => (
                    <li key={id}>
                        <button
                            type="button"
                            aria-current={current === id ? 'location' : undefined}
                            onClick={() => {
                                requested.current = id;
                                setCurrent(id);
                                onNavigate(id);
                            }}
                            className="w-full rounded-md px-2 py-1.5 text-left text-sm text-muted-foreground hover:bg-accent hover:text-accent-foreground aria-[current=location]:bg-primary/10 aria-[current=location]:font-semibold aria-[current=location]:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                            {label}
                        </button>
                    </li>
                ))}
            </ul>
        </nav>
    );
}

/** How close the marked part of the picture comes, and what the rest pays for it. */
function ImportantAreaStat({ match }: { match: AutoPaintResult['importantArea'] }) {
    const { t } = useTranslation('printing');
    const show = (value: number | null | undefined) =>
        value === null || value === undefined ? null : fixed(value, 1);
    const cells = [
        ['marked', t('autoPaintResults.areaMarked')],
        ['rest', t('autoPaintResults.areaRest')],
    ] as const;
    const changed = cells.some(
        ([key]) => match?.before && show(match.before[key]) !== show(match.after[key])
    );
    return (
        <div
            className="overflow-hidden rounded-xl border border-border bg-card"
            data-testid="autopaint-results-important-area"
        >
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 px-3 pt-2 text-xs">
                <h3 className="font-semibold">{t('autoPaintTab.importantArea')}</h3>
                <span className="text-muted-foreground">
                    {!match
                        ? t('autoPaintResults.areaAfterBuild')
                        : changed
                          ? t('autoPaintResults.areaBeforeAfter')
                          : t('autoPaintResults.kpiAverageDeltaE')}
                </span>
            </div>
            <dl className="grid grid-cols-2">
                {cells.map(([key, label]) => {
                    const after = show(match?.after[key]) ?? '–';
                    const before = changed ? show(match?.before?.[key]) : null;
                    return (
                        <div
                            key={key}
                            className="flex flex-col-reverse border-border px-3 pb-2 pt-1 [&:not(:first-child)]:border-l"
                        >
                            <dt className="mt-0.5 text-xs text-muted-foreground">{label}</dt>
                            <dd className="text-xl font-bold tabular-nums">
                                {before !== null && (
                                    <span className="font-normal text-muted-foreground">
                                        {before} →{' '}
                                    </span>
                                )}
                                {after}
                            </dd>
                        </div>
                    );
                })}
            </dl>
        </div>
    );
}

/** Auto-paint results report shown in the right pane (M2 single-column layout, #122). */
export default function AutoPaintResults({
    result,
    imageCanvas,
    printableImage,
    physicalLayerCount,
    autoPaintMaxHeight,
    filaments,
    imageSwatches,
    addFilamentWithProps,
    onOpenPaletteProof,
    predictionBasis,
    hasImportantArea,
    importantArea,
    onEnableEnhancedMatching,
    openSections,
    onOpenSectionsChange,
}: AutoPaintResultsProps) {
    const { t } = useTranslation('printing');
    const summary = React.useMemo(() => {
        const pixelCounts = new Map<string, number>();
        for (const swatch of imageSwatches) {
            const key = swatch.hex.slice(0, 7).toLowerCase();
            pixelCounts.set(key, (pixelCounts.get(key) ?? 0) + (swatch.count ?? 0));
        }
        return summarizeAutoPaintResult(result, { pixelCounts });
    }, [result, imageSwatches]);
    const qualityLabel = translateMessage(confidenceLabelMessage(result.confidence));
    const qualityPercent = Math.round(result.confidence * 100);
    const knownMethodCount = Object.values(summary.methodCounts).reduce((a, b) => a + b, 0);
    const simulatedCount = summary.methodCounts.simulated;
    // One source for every color is said once above the list.
    const methods = new Set(summary.colors.map((color) => color.method ?? 'unknown'));
    const [sharedMethod] = summary.colors.length > 1 && methods.size === 1 ? methods : [];

    // Measured predictions, or filaments with a measured hiding distance, are a start.
    const calibrated =
        simulatedCount < knownMethodCount ||
        filaments.some((filament) => sanitizeFrontlitCalibration(filament.calibration));
    const match = t(`autoPaintResults.match.${getConfidenceLevel(result.confidence)}`);
    const headline =
        summary.certaintyBand === null
            ? match
            : t('autoPaintResults.headline', {
                  match,
                  calibration: t(
                      `autoPaintResults.calibrated.${
                          !calibrated
                              ? 'none'
                              : summary.certaintyBand === 'high'
                                ? 'well'
                                : 'partly'
                      }`
                  ),
              });
    const [spotlightHex, setSpotlightHex] = React.useState<string | null>(null);
    const spotlightFor = (hex: string): RowSpotlight | undefined =>
        printableImage && {
            image: printableImage,
            open: spotlightHex === hex,
            onToggle: () => setSpotlightHex((shown) => (shown === hex ? null : hex)),
        };
    const [colorSort, setColorSort] = React.useState<ResultsColorSort>(loadResultsColorSort);
    const sortedColors = React.useMemo(
        () =>
            colorSort === 'worst'
                ? [...summary.colors].sort((a, b) => b.deltaE - a.deltaE)
                : summary.colors,
        [summary.colors, colorSort]
    );
    const colorCount = summary.colors.length + summary.unmappedColors.length;
    const longColorList = colorCount >= LONG_COLOR_LIST;
    const shownColors = longColorList && !openSections.allColors ? FIRST_COLORS : colorCount;
    const evidenceSentence =
        knownMethodCount === 0
            ? null
            : simulatedCount === knownMethodCount
              ? t('autoPaintResults.summaryAllSimulated', { count: knownMethodCount })
              : simulatedCount > 0
                ? t('autoPaintResults.summarySomeSimulated', {
                      simulated: simulatedCount,
                      total: knownMethodCount,
                  })
                : t('autoPaintResults.summaryMeasured');

    const scrollTo = (id: string) => {
        // Folded sections open when their link is used.
        if (id === SECTION_IDS.zones && !openSections.zones)
            onOpenSectionsChange({ ...openSections, zones: true });
        if (id === SECTION_IDS.details && !openSections.details)
            onOpenSectionsChange({ ...openSections, details: true });
        // Measure on the next frame, once a section opened here has expanded.
        requestAnimationFrame(() => {
            const target = document.getElementById(id);
            if (target) scrollToTopWithin(target, 'smooth');
        });
    };
    const kpis: Array<{ value: React.ReactNode; label: string }> = [
        {
            value: `${qualityPercent}%`,
            label: t('autoPaintResults.kpiConfidence', { label: qualityLabel }),
        },
        {
            value: fixed(summary.error.average, 1),
            label: t('autoPaintResults.kpiAverageDeltaE'),
        },
        {
            value:
                summary.certainty === null
                    ? t('autoPaintResults.unknown')
                    : `${Math.round(summary.certainty * 100)}%`,
            label: t('autoPaintResults.kpiCertainty'),
        },
        {
            value: `${fixed(result.totalHeight, 2)} mm`,
            label:
                physicalLayerCount !== undefined
                    ? t('autoPaintResults.kpiLayersZones', {
                          layers: physicalLayerCount,
                          zones: result.transitionZones.length,
                      })
                    : t('autoPaintResults.kpiZones', { zones: result.transitionZones.length }),
        },
    ];

    // One tip per number above, in the same order.
    const readouts = 'auto-paint#transition-zones-and-confidence';
    const kpiTips = [
        { text: t('autoPaintResults.tipConfidence'), guide: readouts },
        { text: t('autoPaintResults.tipAverageDeltaE'), guide: 'auto-paint#results-view' },
        { text: t('autoPaintResults.tipCertainty'), guide: readouts },
        { text: t('autoPaintResults.tipHeight'), guide: readouts },
    ];
    const numbers = (columns?: keyof typeof NUMBER_COLUMNS) => (
        <dl
            className={cn(
                'grid flex-1 auto-rows-fr gap-px overflow-hidden rounded-xl border border-border bg-border',
                columns ? NUMBER_COLUMNS[columns] : 'grid-cols-2 @2xl:grid-cols-4'
            )}
        >
            {kpis.map((kpi, index) => (
                <div
                    key={index}
                    className="flex flex-col-reverse justify-center bg-card px-3 py-2 @lg:py-2.5"
                >
                    <dt className="mt-0.5 text-xs text-muted-foreground">{kpi.label}</dt>
                    <dd className="flex items-center justify-between gap-2 text-xl font-bold tabular-nums">
                        {kpi.value}
                        <InfoTip label={kpi.label} guide={kpiTips[index].guide}>
                            {kpiTips[index].text}
                        </InfoTip>
                    </dd>
                </div>
            ))}
        </dl>
    );
    const basisNote = predictionBasis !== 'match' && (
        <div
            className="flex items-center gap-2 rounded-xl border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground"
            data-testid="autopaint-results-basis-note"
            data-basis={predictionBasis}
        >
            <Info className="h-4 w-4 flex-shrink-0 text-primary" aria-hidden />
            <span className="min-w-0 flex-1">
                {predictionBasis === 'brightness'
                    ? t('autoPaintResults.basisBrightness')
                    : t('autoPaintResults.basisRouted')}
            </span>
            {predictionBasis === 'brightness' && (
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={onEnableEnhancedMatching}
                    aria-label={t('autoPaintResults.turnOnEnhanced')}
                    data-testid="autopaint-results-turn-on-enhanced"
                    className="shrink-0 border-border bg-background hover:border-border hover:bg-muted"
                >
                    {t('autoPaintResults.turnOn')}
                </Button>
            )}
        </div>
    );

    const notes = (hasImportantArea || basisNote) && (
        <>
            {hasImportantArea && <ImportantAreaStat match={importantArea} />}
            {basisNote}
        </>
    );

    return (
        <div className="@container" data-testid="autopaint-results">
            <div className="mx-auto flex max-w-5xl gap-8 @6xl:max-w-[77rem] px-4 py-3.5 @lg:p-6">
                <ResultsNavigation onNavigate={scrollTo} />

                <div className="min-w-0 max-w-3xl flex-1 space-y-6 @6xl:max-w-5xl">
                    <section
                        id={SECTION_IDS.summary}
                        className="scroll-mt-4 space-y-2 @lg:space-y-3"
                    >
                        <div className="hidden text-xs font-semibold uppercase tracking-wider text-muted-foreground @lg:block">
                            {t('autoPaintResults.eyebrow')}
                        </div>
                        <h2
                            className="text-lg font-bold leading-6 @lg:text-2xl"
                            data-testid="autopaint-results-headline"
                        >
                            {headline}
                        </h2>
                        <p className="text-sm text-muted-foreground">
                            {evidenceSentence}{' '}
                            {summary.error.worst &&
                                t('autoPaintResults.summaryWorst', {
                                    hex: summary.error.worst.targetHex,
                                    value: fixed(summary.error.worst.deltaE, 1),
                                })}
                        </p>
                        {imageCanvas && printableImage && summary.colors.length > 0 ? (
                            <ResultComparison
                                imageCanvas={imageCanvas}
                                printableImage={printableImage}
                                colors={summary.colors}
                                numbers={numbers}
                                note={notes}
                            />
                        ) : (
                            <>
                                {numbers()}
                                {notes}
                            </>
                        )}
                    </section>

                    <section id={SECTION_IDS.nextStep} className="scroll-mt-4 space-y-2">
                        <h3 className="text-base font-semibold">
                            {t('autoPaintResults.sectionNextStep')}
                        </h3>
                        <NextStepCard
                            step={summary.nextStep}
                            coverage={result.confidenceFactors.filamentCoverage}
                            onOpenPaletteProof={onOpenPaletteProof}
                            filaments={filaments}
                            imageSwatches={imageSwatches}
                            addFilamentWithProps={addFilamentWithProps}
                            effectiveOptics={result.finalStack.appearanceModel.effectiveOptics}
                        />
                    </section>

                    <section id={SECTION_IDS.colors} className="scroll-mt-4 space-y-2">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3">
                                <h3 className="text-base font-semibold">
                                    {t('autoPaintResults.sectionColors')}
                                </h3>
                                <span className="text-xs text-muted-foreground">
                                    {t(
                                        sharedMethod
                                            ? 'autoPaintResults.colorsHintShort'
                                            : 'autoPaintResults.colorsHint'
                                    )}
                                </span>
                            </div>
                            <CopyColorsButton
                                colors={sortedColors}
                                unmappedColors={summary.unmappedColors}
                            />
                            {summary.colors.length > 1 && (
                                <div
                                    role="group"
                                    aria-label={t('autoPaintResults.sortColors')}
                                    className={cn(
                                        SEGMENT_GROUP,
                                        'flex gap-0.5 p-[3px] @max-[32rem]:w-full'
                                    )}
                                >
                                    {(['area', 'worst'] as const).map((sort) => (
                                        <button
                                            key={sort}
                                            type="button"
                                            aria-pressed={colorSort === sort}
                                            onClick={() => {
                                                setColorSort(sort);
                                                saveResultsColorSort(sort);
                                            }}
                                            data-testid={`autopaint-results-sort-${sort}`}
                                            className={segmentClass(
                                                colorSort === sort,
                                                'h-7 flex-1 cursor-pointer whitespace-nowrap px-2.5 text-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring'
                                            )}
                                        >
                                            {t(`autoPaintResults.sort.${sort}`)}
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>
                        <div
                            className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground"
                            data-testid="autopaint-results-error-stats"
                        >
                            <span>
                                {t('autoPaintResults.statTypical')}{' '}
                                <b className="tabular-nums text-foreground">
                                    {t('autoPaintResults.deltaE', {
                                        value: fixed(summary.error.median, 1),
                                    })}
                                </b>
                            </span>
                            <span title={t('autoPaintResults.statP95Hint')}>
                                {t('autoPaintResults.statP95')}{' '}
                                <b className="tabular-nums text-foreground">
                                    {t('autoPaintResults.deltaE', {
                                        value: fixed(summary.error.p95, 1),
                                    })}
                                </b>
                            </span>
                            {summary.error.worst && (
                                <span className="inline-flex items-center gap-1">
                                    {t('autoPaintResults.statWorst')}
                                    <span
                                        className="h-3 w-3 rounded border border-border"
                                        style={{ backgroundColor: summary.error.worst.targetHex }}
                                        aria-hidden
                                    />
                                    <b className="tabular-nums text-foreground">
                                        {t('autoPaintResults.deltaE', {
                                            value: fixed(summary.error.worst.deltaE, 1),
                                        })}
                                    </b>
                                </span>
                            )}
                            {sharedMethod && (
                                <span data-testid="autopaint-results-shared-method">
                                    {t('autoPaintResults.source')}{' '}
                                    <b className="text-foreground">
                                        {t(`autoPaintResults.method.${sharedMethod}`)}
                                    </b>
                                </span>
                            )}
                        </div>
                        <ul id={COLOR_LIST_ID}>
                            {sortedColors.slice(0, shownColors).map((color) => (
                                <ColorRow
                                    key={color.id}
                                    color={color}
                                    spotlight={spotlightFor(color.targetHex)}
                                    showMethod={!sharedMethod}
                                    isWorst={
                                        summary.colors.length > 1 && color === summary.error.worst
                                    }
                                    fullBarDeltaE={Math.max(
                                        MIN_FULL_BAR_DELTA_E,
                                        summary.error.worst?.deltaE ?? 0
                                    )}
                                />
                            ))}
                            {summary.unmappedColors
                                .slice(0, Math.max(0, shownColors - sortedColors.length))
                                .map((color) => (
                                    <UnmappedColorRow
                                        key={color.hex}
                                        hex={color.hex}
                                        share={color.share}
                                        spotlight={spotlightFor(color.hex)}
                                    />
                                ))}
                        </ul>
                        {longColorList && (
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="w-full border-border bg-background hover:border-border hover:bg-muted"
                                aria-expanded={openSections.allColors}
                                aria-controls={COLOR_LIST_ID}
                                data-testid="autopaint-results-all-colors"
                                onClick={() => {
                                    const allColors = !openSections.allColors;
                                    onOpenSectionsChange({ ...openSections, allColors });
                                    if (allColors) return;
                                    // The list shrinks from below, so go back to its start. An
                                    // open picture may be in the part that goes away.
                                    setSpotlightHex(null);
                                    scrollTo(SECTION_IDS.colors);
                                }}
                            >
                                {openSections.allColors
                                    ? t('autoPaintResults.showFewerColors')
                                    : t('autoPaintResults.showAllColors', { total: colorCount })}
                            </Button>
                        )}
                    </section>

                    <FoldSection
                        id={SECTION_IDS.zones}
                        testId="autopaint-results-transition-zones"
                        open={openSections.zones}
                        onOpenChange={(zones) => onOpenSectionsChange({ ...openSections, zones })}
                        title={t('autoPaintResults.sectionTransitionZones')}
                        meta={
                            <>
                                {t('autoPaintTab.zoneCount', {
                                    count: result.transitionZones.length,
                                })}
                                {' · '}
                                {t('autoPaintTab.totalHeight', {
                                    height: fixed(result.totalHeight, 2),
                                })}
                            </>
                        }
                        overview={<StackBar result={result} />}
                    >
                        <TransitionZones
                            result={result}
                            physicalLayerCount={physicalLayerCount}
                            autoPaintMaxHeight={autoPaintMaxHeight}
                        />
                    </FoldSection>

                    <FoldSection
                        id={SECTION_IDS.details}
                        testId="autopaint-results-details"
                        open={openSections.details}
                        onOpenChange={(details) =>
                            onOpenSectionsChange({ ...openSections, details })
                        }
                        title={t('autoPaintResults.sectionDetails')}
                        meta={t('autoPaintResults.detailsHint')}
                    >
                        <div className="space-y-4">
                            <ColorSeparationStat result={result} />
                            <div className="space-y-2 text-xs">
                                <div className="flex items-center justify-between">
                                    <span className="font-semibold">
                                        {t('autoPaintTab.resultConfidence')}
                                    </span>
                                    <span className="font-semibold text-primary">
                                        {t('autoPaintTab.confidenceValue', {
                                            confidence: qualityLabel,
                                            percentage: qualityPercent,
                                        })}
                                    </span>
                                </div>
                                <div className="grid gap-2 @lg:grid-cols-3">
                                    <DetailStat
                                        label={t('autoPaintTab.calibration')}
                                        value={percent(result.confidenceFactors.calibrationQuality)}
                                        share={result.confidenceFactors.calibrationQuality}
                                        description={t('autoPaintResults.aboutCalibration')}
                                    />
                                    <DetailStat
                                        label={t('autoPaintTab.coverage')}
                                        value={percent(result.confidenceFactors.filamentCoverage)}
                                        share={result.confidenceFactors.filamentCoverage}
                                        description={t('autoPaintResults.aboutCoverage')}
                                    />
                                    <DetailStat
                                        label={t('autoPaintTab.compression')}
                                        value={percent(result.confidenceFactors.compressionImpact)}
                                        share={result.confidenceFactors.compressionImpact}
                                        description={t('autoPaintResults.aboutCompression')}
                                    />
                                </div>
                            </div>
                            <AppearanceModelStat result={result} />
                            <OptimizerStats result={result} />
                            <button
                                type="button"
                                onClick={() =>
                                    openDocsAt('auto-paint', 'transition-zones-and-confidence')
                                }
                                data-testid="autopaint-results-guide"
                                className="inline-flex cursor-pointer items-center gap-1.5 rounded-sm text-xs font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                                <BookOpen className="h-3.5 w-3.5" aria-hidden />
                                {t('autoPaintResults.detailsGuide')}
                            </button>
                        </div>
                    </FoldSection>
                </div>
            </div>
        </div>
    );
}
