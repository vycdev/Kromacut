import { Check, Copy } from 'lucide-react';
import { Trans, useTranslation } from 'react-i18next';
import { CollapsibleCard, DirtyDot } from '@/components/CollapsibleCard';
import type { SwapEntry } from '../lib/swapPlan';
import type { MultiHeadScheduleEvent } from '../lib/multiHeadSchedule';
import type { InstructionBaseLayer, InstructionFiller, SmoothMeshingStrength } from '../types';
import { fillerEmptyKey, fillerLoadKey, fillerSharePercent } from '../lib/fillerFilament';
import { baseLayerInstructionKey } from '../lib/baseLayer';

interface PrintInstructionsProps {
    swapPlan: SwapEntry[];
    multiHeadPlan?: MultiHeadScheduleEvent[] | null;
    multiHeadMode?: boolean;
    layerHeight: number;
    slicerFirstLayerHeight: number;
    copied: boolean;
    onCopy: () => void;
    tooManyColors?: boolean;
    colorCount?: number;
    /** Flat Paint prints swap filaments per layer via AMS — no manual plan */
    flatPaint?: boolean;
    /** Flat Paint is printed face-up without a transparent carrier. */
    flatPaintFaceUp?: boolean;
    /** Relief per-region stacks print several filaments per layer via AMS. */
    regionStacks?: boolean;
    smoothMeshingStrength?: SmoothMeshingStrength;
    /** Filler filament the built model prints hidden material in (#275). */
    filler?: InstructionFiller;
    /** Fixed base layer under the model (#95). */
    baseLayer?: InstructionBaseLayer;
}

export default function PrintInstructions({
    swapPlan,
    multiHeadPlan,
    multiHeadMode = false,
    layerHeight,
    slicerFirstLayerHeight,
    copied,
    onCopy,
    tooManyColors = false,
    colorCount = 0,
    flatPaint = false,
    flatPaintFaceUp = false,
    regionStacks = false,
    smoothMeshingStrength = 'none',
    filler,
    baseLayer,
}: PrintInstructionsProps) {
    const { t } = useTranslation('printing');
    const strengthKeys = {
        none: 'printSettingsCard.smoothingNone',
        minimal: 'printSettingsCard.smoothingMinimal',
        medium: 'printSettingsCard.smoothingMedium',
        aggressive: 'printSettingsCard.smoothingAggressive',
    };
    return (
        <CollapsibleCard
            id="print-instructions"
            title={t('printInstructions.printInstructions')}
            subtitle={t('printInstructions.generatedSwapPlanForYourPrinter')}
            headingLevel={4}
            className="mt-6"
            collapsedSummary={
                tooManyColors ? (
                    <DirtyDot title={t('printInstructions.tooManyColorsForASwapPlan')} />
                ) : undefined
            }
            actions={
                <button
                    type="button"
                    onClick={onCopy}
                    title={t('printInstructions.copyPrintInstructionsToClipboard')}
                    aria-pressed={copied}
                    className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors ${
                        copied
                            ? 'border-green-600 bg-green-600 text-white'
                            : 'border-border bg-transparent text-foreground hover:bg-muted disabled:opacity-50 disabled:cursor-not-allowed'
                    }`}
                >
                    {copied ? (
                        <Check className="h-3.5 w-3.5" aria-hidden />
                    ) : (
                        <Copy className="h-3.5 w-3.5" aria-hidden />
                    )}
                    {copied ? t('printInstructions.copied') : t('printInstructions.copy')}
                </button>
            }
        >
            <div className="space-y-4 text-sm">
                {tooManyColors && (
                    <div className="text-amber-600 text-sm p-3 rounded-lg bg-amber-500/10 border border-amber-500/20">
                        {t('multiHead.largePrintWarning', { layers: colorCount })}
                    </div>
                )}
                {/* Recommended Settings */}
                <div className="p-3 rounded-lg bg-primary/5 border border-primary/20">
                    <div className="font-semibold text-foreground mb-2">
                        {t('printInstructions.recommendedSettings')}
                    </div>
                    <div className="space-y-1 text-muted-foreground text-xs">
                        <div data-testid="print-instructions-smoothing">
                            {t('printSettingsCard.smoothMeshing')}:{' '}
                            {t(strengthKeys[smoothMeshingStrength])}
                        </div>
                        <div>
                            <Trans
                                ns="printing"
                                i18nKey="printInstructions.wallLoops"
                                components={{
                                    value: <span className="text-foreground font-medium" />,
                                }}
                            />
                        </div>
                        <div>
                            <Trans
                                ns="printing"
                                i18nKey="printInstructions.infill"
                                components={{
                                    value: <span className="text-foreground font-medium" />,
                                }}
                            />
                        </div>
                        <div>
                            <Trans
                                ns="printing"
                                i18nKey="printInstructions.layerHeight"
                                values={{ height: layerHeight.toFixed(3) }}
                                components={{
                                    value: <span className="text-foreground font-mono" />,
                                }}
                            />
                        </div>
                        <div>
                            <Trans
                                ns="printing"
                                i18nKey="printInstructions.firstLayerHeight"
                                values={{ height: slicerFirstLayerHeight.toFixed(3) }}
                                components={{
                                    value: <span className="text-foreground font-mono" />,
                                }}
                            />
                        </div>
                    </div>
                </div>

                {/* Flat Paint: no manual swap sequence — slicer assigns filaments */}
                {flatPaint ? (
                    <div className="p-3 rounded-lg bg-accent/5 border border-border/50 space-y-2">
                        <div className="font-semibold text-foreground">
                            {t('printInstructions.flatPaintMultiMaterialPrint')}
                        </div>
                        <ul className="list-disc pl-4 space-y-1 text-muted-foreground text-xs">
                            <li>
                                <Trans
                                    ns="printing"
                                    i18nKey="printInstructions.exportMultiMaterial"
                                    components={{ format: <span className="font-semibold" /> }}
                                />
                            </li>
                            {flatPaintFaceUp ? (
                                <>
                                    <li>
                                        {t(
                                            'printInstructions.noClearOrTransparentCarrierObjectIsIncluded'
                                        )}
                                    </li>
                                    <li>{t('printInstructions.printAsIsAndFaceUpDoNotMirror')}</li>
                                    <li>
                                        {t('printInstructions.theArtworkIsExposedOnTheTopSurface')}
                                    </li>
                                </>
                            ) : (
                                <>
                                    <li>
                                        <Trans
                                            ns="printing"
                                            i18nKey="printInstructions.transparentCarrier"
                                            components={{
                                                material: <span className="font-semibold" />,
                                            }}
                                        />
                                    </li>
                                    <li>
                                        {t(
                                            'printInstructions.printAsIsTheArtworkIsAlreadyMirroredFor'
                                        )}
                                    </li>
                                    <li>
                                        {t(
                                            'printInstructions.afterPrintingFlipThePieceOverToViewThe'
                                        )}
                                    </li>
                                </>
                            )}
                        </ul>
                    </div>
                ) : regionStacks ? (
                    <div className="p-3 rounded-lg bg-accent/5 border border-border/50 space-y-2">
                        <div className="font-semibold text-foreground">
                            {t('printInstructions.regionStacksMultiMaterialPrint')}
                        </div>
                        <ul className="list-disc pl-4 space-y-1 text-muted-foreground text-xs">
                            <li>
                                <Trans
                                    ns="printing"
                                    i18nKey="printInstructions.exportMultiMaterial"
                                    components={{ format: <span className="font-semibold" /> }}
                                />
                            </li>
                            <li>{t('printInstructions.printAsIsAndFaceUpDoNotMirror')}</li>
                        </ul>
                    </div>
                ) : multiHeadPlan ? (
                    <HeadSchedule events={multiHeadPlan} />
                ) : multiHeadMode ? (
                    <div className="text-muted-foreground text-sm p-3 rounded-lg bg-accent/5 border border-border/50">
                        <Trans
                            ns="printing"
                            i18nKey="multiHead.buildSchedulePrompt"
                            components={{
                                action: <span className="font-semibold text-foreground" />,
                            }}
                        />
                    </div>
                ) : (
                    /* Single-head */
                    <>
                        <div>
                            <div className="font-semibold text-foreground mb-3">
                                {t('printInstructions.startWithColor')}
                            </div>
                            {tooManyColors ? (
                                <div className="text-muted-foreground text-sm p-3 rounded-lg bg-muted/30">
                                    —
                                </div>
                            ) : swapPlan.length && swapPlan[0].type === 'start' ? (
                                (() => {
                                    const sw = swapPlan[0].swatch;
                                    return (
                                        <div className="flex items-center gap-3 p-4 rounded-lg bg-primary/5 border-2 border-primary/30 shadow-sm">
                                            <span
                                                className="block w-8 h-8 rounded-md border-2 border-border flex-shrink-0 shadow-md"
                                                style={{ background: sw.hex }}
                                                title={sw.hex}
                                            />
                                            <span className="font-mono text-sm font-semibold text-foreground">
                                                {sw.hex}
                                            </span>
                                        </div>
                                    );
                                })()
                            ) : (
                                <div className="text-muted-foreground text-sm p-3 rounded-lg bg-muted/30">—</div>
                            )}
                        </div>
                        <div>
                            <div className="font-semibold text-foreground mb-2">
                                {t('printInstructions.colorSwapPlan')}
                            </div>
                            {tooManyColors ? (
                                <div className="text-amber-600 text-sm p-3 rounded-lg bg-amber-500/10 border border-amber-500/20">
                                    {t('printInstructions.tooManyColors', { count: colorCount })}
                                </div>
                            ) : swapPlan.length <= 1 ? (
                                <div className="text-muted-foreground text-sm p-3 rounded-lg bg-accent/5 border border-border/50">
                                    {t('printInstructions.onlyOneColorConfiguredNoSwapsNeeded')}
                                </div>
                            ) : (
                                <ol className="space-y-2">
                                    {swapPlan.map((entry, idx) => {
                                        if (entry.type === 'start') return null;
                                        return (
                                            <li
                                                key={idx}
                                                className="flex items-start gap-2 text-muted-foreground text-xs p-2 rounded bg-accent/5"
                                            >
                                                <span className="text-primary font-semibold flex-shrink-0">
                                                    {idx}.
                                                </span>
                                                <div className="flex-1 flex flex-col gap-1.5">
                                                    <div className="flex items-center gap-2">
                                                        <Trans
                                                            ns="printing"
                                                            i18nKey="printInstructions.swapToColor"
                                                            values={{ color: entry.swatch.hex }}
                                                            components={{
                                                                swatch: (
                                                                    <span
                                                                        className="inline-block w-4 h-4 rounded border border-border flex-shrink-0"
                                                                        style={{
                                                                            background:
                                                                                entry.swatch.hex,
                                                                        }}
                                                                    />
                                                                ),
                                                                color: (
                                                                    <span className="font-mono text-foreground" />
                                                                ),
                                                            }}
                                                        />
                                                    </div>
                                                    <div>
                                                        <Trans
                                                            ns="printing"
                                                            i18nKey="printInstructions.atLayer"
                                                            values={{
                                                                layer: entry.layer,
                                                                height: entry.height.toFixed(3),
                                                            }}
                                                            components={{
                                                                layer: (
                                                                    <span className="font-semibold text-foreground" />
                                                                ),
                                                                height: (
                                                                    <span className="font-mono text-foreground" />
                                                                ),
                                                            }}
                                                        />
                                                    </div>
                                                </div>
                                            </li>
                                        );
                                    })}
                                </ol>
                            )}
                        </div>
                    </>
                )}

                {baseLayer && (
                    <BaseLayerBox baseLayer={baseLayer} faceDown={flatPaint && !flatPaintFaceUp} />
                )}

                {/* The shared swap sequence shows the filler as its first swap step. */}
                {filler && filler.sharedLayers === undefined && (
                    <FillerBox filler={filler} />
                )}

                <div className="text-xs text-muted-foreground p-3 rounded-lg bg-accent/5 border border-border/50">
                    <span>ℹ️</span>{' '}
                    <span className="italic">
                        {t(
                            'printInstructions.heightsAreApproximateAlwaysConfirmInYourSlicerBefore'
                        )}
                    </span>
                </div>
            </div>
        </CollapsibleCard>
    );
}

// ---------------------------------------------------------------------------
// HeadSchedule — multi-head load / swap schedule in layer order
// ---------------------------------------------------------------------------

function HeadSchedule({ events }: { events: MultiHeadScheduleEvent[] }) {
    const { t } = useTranslation('printing');
    if (events.length === 0) {
        return (
            <div className="text-muted-foreground text-sm p-3 rounded-lg bg-accent/5 border border-border/50">
                {t('multiHead.noAssignments')}
            </div>
        );
    }

    return (
        <div>
            <div className="font-semibold text-foreground mb-3">{t('multiHead.schedule')}</div>
            <div className="space-y-3">
                {events.filter(evt => evt.isPrePrint || evt.swapCount > 0).map((evt, evtIdx) => {
                    return (
                        <div
                            key={evtIdx}
                            className={`p-3 rounded-lg border ${
                                evt.isPrePrint
                                    ? 'bg-primary/5 border-primary/20'
                                    : 'bg-accent/5 border-border/50'
                            }`}
                        >
                            {/* Event header */}
                            <div className="text-xs font-semibold text-foreground mb-2">
                                <Trans
                                    ns="printing"
                                    i18nKey={
                                        evt.isPrePrint
                                            ? 'multiHead.beforePrint'
                                            : 'multiHead.swapCheckpoint'
                                    }
                                    values={{ layer: evt.startLayer, swaps: evt.swapCount }}
                                    components={{
                                        detail: (
                                            <span className={
                                                evt.isPrePrint
                                                    ? 'font-normal text-muted-foreground'
                                                    : 'text-amber-600 dark:text-amber-400'
                                            } />
                                        ),
                                    }}
                                />
                            </div>

                            {/* Nozzle rows — all heads shown; changed ones highlighted */}
                            <div className="space-y-1">
                                {evt.nozzles.map((n) => (
                                    <div
                                        key={n.nozzle}
                                        className={`flex items-center gap-2 text-xs ${
                                            n.changed
                                                ? 'text-amber-600 dark:text-amber-400 font-semibold'
                                                : 'text-muted-foreground'
                                        }`}
                                    >
                                        <span className="w-14 flex-shrink-0 font-medium">
                                            {t('multiHead.head', { head: n.nozzle })}
                                        </span>
                                        <span
                                            className={`inline-block w-3.5 h-3.5 rounded border flex-shrink-0 ${
                                                n.empty
                                                    ? 'border-dashed border-muted-foreground/60'
                                                    : 'border-border'
                                            }`}
                                            style={{ background: n.empty ? 'transparent' : n.filamentHex }}
                                        />
                                        <span className={n.empty ? 'italic opacity-70' : undefined}>
                                            {n.empty ? t('multiHead.empty') : n.filamentName}
                                        </span>
                                    </div>
                                ))}
                            </div>
                        </div>
                    );
                })}
            </div>
        </div>
    );
}

function BaseLayerBox({
    baseLayer,
    faceDown,
}: {
    baseLayer: InstructionBaseLayer;
    faceDown: boolean;
}) {
    const { t } = useTranslation('printing');
    return (
        <div
            data-testid="print-instructions-base"
            className="p-3 rounded-lg bg-primary/5 border border-primary/20 space-y-2"
        >
            <div className="font-semibold text-foreground">{t('printInstructions.baseTitle')}</div>
            <ul className="list-disc pl-4 space-y-1 text-muted-foreground text-xs">
                <li>
                    <Trans
                        ns="printing"
                        i18nKey={baseLayerInstructionKey(faceDown)}
                        values={{
                            name: baseLayer.name,
                            thickness: baseLayer.thickness.toFixed(2),
                        }}
                        components={{
                            swatch: (
                                <span
                                    className="inline-block w-3 h-3 align-middle rounded-sm border border-border"
                                    style={{ background: baseLayer.hex }}
                                />
                            ),
                        }}
                    />
                </li>
            </ul>
        </div>
    );
}

function FillerBox({ filler }: { filler: InstructionFiller }) {
    const { t } = useTranslation('printing');
    const summary = filler.summary;
    const share = summary ? fillerSharePercent(summary.share) : undefined;
    const loadKey = fillerLoadKey(filler);
    return (
        <div
            data-testid="print-instructions-filler"
            className="p-3 rounded-lg bg-primary/5 border border-primary/20 space-y-2"
        >
            <div className="font-semibold text-foreground">
                {t('printInstructions.fillerTitle')}
            </div>
            <ul className="list-disc pl-4 space-y-1 text-muted-foreground text-xs">
                {/* A filler that prints nothing needs no filament loaded. */}
                {share !== 0 && (
                    <li>
                        <Trans
                            ns="printing"
                            i18nKey={loadKey}
                            values={{ name: filler.name }}
                            components={{
                                swatch: (
                                    <span
                                        className="inline-block w-3 h-3 align-middle rounded-sm border border-border"
                                        style={{ background: filler.hex }}
                                    />
                                ),
                            }}
                        />
                    </li>
                )}
                {summary && share !== undefined && (
                    <li>
                        {share > 0
                            ? t('printInstructions.fillerShare', { share })
                            : t(fillerEmptyKey(summary))}
                    </li>
                )}
                {summary?.noFreeHead && share !== undefined && share > 0 && (
                    <li>{t('printInstructions.fillerPartlyNoFreeHead')}</li>
                )}
            </ul>
        </div>
    );
}
