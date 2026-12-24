import { useId, useState, type ReactNode } from 'react';
import { Box, Check, Copy, Info } from 'lucide-react';
import { Trans, useTranslation } from 'react-i18next';
import { CollapsibleCard, DirtyDot } from '@/components/CollapsibleCard';
import { NamedColor } from '@/components/NamedColor';
import type { SwapEntry } from '../lib/swapPlan';
import type { MultiHeadScheduleEvent } from '../lib/multiHeadSchedule';
import type {
    Filament,
    InstructionBaseLayer,
    InstructionFiller,
    SmoothMeshingStrength,
} from '../types';
import { fillerEmptyKey, fillerLoadKey, fillerSharePercent } from '../lib/fillerFilament';
import { baseLayerInstructionKey } from '../lib/baseLayer';
import { suggestedFilamentName } from '../lib/filamentNames';
import { formatTrimmed } from '../lib/numberFormat';
import { recommendedStrength } from '../lib/printProfile';
import { escapeXmlAttribute } from '../lib/xml';
import { INSTRUCTION_HEIGHT_DECIMALS, swapFilamentName } from '../lib/swapPlan';

interface PrintInstructionsProps {
    swapPlan: SwapEntry[];
    /** The Auto-paint filaments, whose names the plan uses. Manual colors get a plain color name. */
    filaments?: readonly Filament[];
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
    /** The filament estimate, once a model is built. */
    filamentUse?: ReactNode;
    /** The 3MF pauses at each swap of the plan (#450). */
    pausesInFile?: boolean;
    /** Wall loops and infill percentage: the print profile's, or the recommended ones. */
    strength?: { walls: number; infill: number };
    /** Identifies the built plan. Its swaps can be ticked off; another plan starts unticked. */
    builtPlanKey?: string;
    /** That plan's model is finished, and not still building. */
    builtModelShown?: boolean;
    /** Changes when something else asks to see the instructions: opens the card. */
    openRequest?: number;
    /** Shows the built model up to a layer. */
    onShowLayer?: (layer: number) => void;
}

const heightText = (height: number, language?: string) =>
    formatTrimmed(height, INSTRUCTION_HEIGHT_DECIMALS, language);

/** A filament's own name, or a plain color name when it only has its hex code. */
const shownName = (name: string, hex: string) => (name === hex ? suggestedFilamentName(hex) : name);

const NO_TICKS: ReadonlySet<number> = new Set();

const settingParts = { setting: <dt />, value: <dd className="shrink-0" /> };

export default function PrintInstructions({
    swapPlan,
    filaments,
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
    filamentUse,
    pausesInFile = false,
    strength = recommendedStrength(),
    builtPlanKey,
    builtModelShown = false,
    openRequest,
    onShowLayer,
}: PrintInstructionsProps) {
    const { t, i18n } = useTranslation('printing');
    const swapId = useId();
    const [ticks, setTicks] = useState<{ planKey?: string; done: ReadonlySet<number> }>({
        planKey: builtPlanKey,
        done: NO_TICKS,
    });
    // Another finished model starts over. Until then, canceling its build brings the ticks back.
    if (builtModelShown && ticks.planKey !== builtPlanKey)
        setTicks({ planKey: builtPlanKey, done: NO_TICKS });
    const done = ticks.planKey === builtPlanKey ? ticks.done : NO_TICKS;
    const toggleTick = (index: number) => {
        const next = new Set(done);
        if (!next.delete(index)) next.add(index);
        setTicks({ planKey: builtPlanKey, done: next });
    };
    // Once one swap is ticked off, the first one left stands out.
    const nextSwap =
        done.size > 0
            ? swapPlan.findIndex(({ type }, index) => type === 'swap' && !done.has(index))
            : -1;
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
            openRequest={openRequest}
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
                    <dl className="space-y-1 text-[13px] leading-[18px] text-muted-foreground [&>div]:flex [&>div]:justify-between [&>div]:gap-3 [&_dd]:text-right [&_dd]:font-medium [&_dd]:text-foreground [&_dd]:tabular-nums">
                        <div data-testid="print-instructions-smoothing">
                            <dt>{t('printSettingsCard.smoothMeshing')}</dt>
                            <dd>{t(strengthKeys[smoothMeshingStrength])}</dd>
                        </div>
                        <div>
                            <Trans
                                ns="printing"
                                i18nKey="printInstructions.wallLoops"
                                values={{ walls: strength.walls }}
                                components={settingParts}
                            />
                        </div>
                        <div>
                            <Trans
                                ns="printing"
                                i18nKey="printInstructions.infill"
                                values={{ infill: strength.infill }}
                                components={settingParts}
                            />
                        </div>
                        <div>
                            <Trans
                                ns="printing"
                                i18nKey="printInstructions.layerHeight"
                                values={{
                                    height: heightText(layerHeight, i18n.resolvedLanguage),
                                }}
                                components={settingParts}
                            />
                        </div>
                        <div>
                            <Trans
                                ns="printing"
                                i18nKey="printInstructions.firstLayerHeight"
                                values={{
                                    height: heightText(
                                        slicerFirstLayerHeight,
                                        i18n.resolvedLanguage
                                    ),
                                }}
                                components={settingParts}
                            />
                        </div>
                    </dl>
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
                                            <span className="min-w-0 text-sm">
                                                <NamedColor hex={sw.hex}>
                                                    {swapFilamentName(swapPlan[0], filaments)}
                                                </NamedColor>
                                            </span>
                                        </div>
                                    );
                                })()
                            ) : (
                                <div className="text-muted-foreground text-sm p-3 rounded-lg bg-muted/30">
                                    —
                                </div>
                            )}
                        </div>
                        <div>
                            <div className="mb-2">
                                <div className="flex items-baseline justify-between gap-3">
                                    <div className="font-semibold text-foreground">
                                        {t('printInstructions.colorSwapPlan')}
                                    </div>
                                    <span
                                        role="status"
                                        className="shrink-0 text-xs tabular-nums text-muted-foreground"
                                    >
                                        {done.size > 0 &&
                                            t('printInstructions.swapsDone', {
                                                done: done.size,
                                                total: swapPlan.length - 1,
                                            })}
                                    </span>
                                </div>
                                {pausesInFile && !tooManyColors && swapPlan.length > 1 && (
                                    <p
                                        className="mt-1 text-xs text-muted-foreground"
                                        data-testid="print-instructions-pauses"
                                    >
                                        {t('printInstructions.pausesInFile')}
                                    </p>
                                )}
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
                                <ol className="divide-y divide-border [&>li:has([aria-current])]:bg-primary/10">
                                    {swapPlan.map((entry, idx) => {
                                        if (entry.type === 'start') return null;
                                        const step = (
                                            <SwapStep
                                                entry={entry}
                                                name={swapFilamentName(entry, filaments)}
                                                marker={
                                                    builtPlanKey === undefined ? (
                                                        <span className="shrink-0 font-semibold tabular-nums text-primary">
                                                            {idx}.
                                                        </span>
                                                    ) : (
                                                        <TickBox
                                                            checked={done.has(idx)}
                                                            disabled={!builtModelShown}
                                                            onChange={() => toggleTick(idx)}
                                                            next={idx === nextSwap}
                                                        />
                                                    )
                                                }
                                            />
                                        );
                                        return (
                                            <li key={idx} className="relative">
                                                {builtPlanKey === undefined ? (
                                                    <div className={SWAP_ROW}>{step}</div>
                                                ) : (
                                                    <>
                                                        <label
                                                            id={`${swapId}-${idx}`}
                                                            className={`${SWAP_ROW} cursor-pointer select-none ${onShowLayer ? 'pr-9' : ''}`}
                                                        >
                                                            {step}
                                                        </label>
                                                        {onShowLayer && (
                                                            <ShowSwapButton
                                                                labelledBy={`${swapId}-${idx}`}
                                                                onClick={() =>
                                                                    onShowLayer(entry.layer)
                                                                }
                                                            />
                                                        )}
                                                    </>
                                                )}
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
                {filler && filler.sharedLayers === undefined && <FillerBox filler={filler} />}

                {filamentUse}

                <div className="flex items-start gap-2 text-xs leading-relaxed text-muted-foreground p-3 rounded-lg bg-accent/5 border border-border/50">
                    <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
                    <span>
                        {t(
                            'printInstructions.heightsAreApproximateAlwaysConfirmInYourSlicerBefore'
                        )}
                    </span>
                </div>
            </div>
        </CollapsibleCard>
    );
}

const SWAP_ROW =
    'group flex items-center gap-2.5 px-1 py-2 text-[13px] leading-[18px] text-muted-foreground';

/** Ticks one swap off while printing. `next` marks the swap to do next. */
function TickBox({
    checked,
    disabled,
    onChange,
    next,
}: {
    checked: boolean;
    disabled: boolean;
    onChange: () => void;
    next: boolean;
}) {
    return (
        <span className="relative size-[18px] shrink-0">
            <input
                type="checkbox"
                checked={checked}
                disabled={disabled}
                onChange={onChange}
                aria-current={next ? 'step' : undefined}
                className="peer size-full cursor-pointer appearance-none rounded border-[1.5px] border-muted-foreground/40 bg-background transition-colors checked:border-primary checked:bg-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background"
            />
            <Check
                aria-hidden
                className="pointer-events-none absolute inset-0 m-auto size-3 text-primary-foreground opacity-0 peer-checked:opacity-100"
                strokeWidth={3}
            />
        </span>
    );
}

/** Covers a swap's row beside its tick box, and shows the model up to that swap. */
function ShowSwapButton({ labelledBy, onClick }: { labelledBy: string; onClick: () => void }) {
    const { t } = useTranslation('printing');
    return (
        <button
            type="button"
            aria-labelledby={labelledBy}
            title={t('printInstructions.showSwap')}
            onClick={onClick}
            className="absolute inset-y-0.5 right-0 left-8 flex cursor-pointer items-center justify-end rounded-md pr-2 text-muted-foreground transition-colors hover:bg-primary/5 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
            <Box className="size-4" aria-hidden />
        </button>
    );
}

/** One "Swap to … at layer …" line. It fades once its row is ticked off. */
function SwapStep({
    entry,
    name,
    marker,
}: {
    entry: Extract<SwapEntry, { type: 'swap' }>;
    name: string;
    marker: ReactNode;
}) {
    const { i18n } = useTranslation('printing');
    return (
        <>
            {marker}
            <span
                aria-hidden
                className="size-7 shrink-0 rounded-md border border-border"
                style={{ background: entry.swatch.hex }}
            />
            <span className="block min-w-0 flex-1 space-y-0.5 group-has-checked:opacity-60">
                <span className="block group-has-checked:line-through">
                    <Trans
                        ns="printing"
                        i18nKey="printInstructions.swapToColor"
                        values={{ color: escapeXmlAttribute(name) }}
                        shouldUnescape
                        components={{ color: <NamedColor hex={entry.swatch.hex} /> }}
                    />
                </span>{' '}
                <span className="block">
                    <Trans
                        ns="printing"
                        i18nKey="printInstructions.atLayer"
                        values={{
                            layer: entry.layer,
                            height: heightText(entry.height, i18n.resolvedLanguage),
                        }}
                        components={{
                            layer: <span className="font-semibold text-foreground" />,
                            height: <span className="tabular-nums text-foreground" />,
                        }}
                    />
                </span>
            </span>
        </>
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
                {events
                    .filter((evt) => evt.isPrePrint || evt.swapCount > 0)
                    .map((evt, evtIdx) => {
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
                                                <span
                                                    className={
                                                        evt.isPrePrint
                                                            ? 'font-normal text-muted-foreground'
                                                            : 'text-amber-600 dark:text-amber-400'
                                                    }
                                                />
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
                                                style={{
                                                    background: n.empty
                                                        ? 'transparent'
                                                        : n.filamentHex,
                                                }}
                                            />
                                            <span
                                                className={
                                                    n.empty ? 'italic opacity-70' : undefined
                                                }
                                            >
                                                {n.empty
                                                    ? t('multiHead.empty')
                                                    : shownName(n.filamentName, n.filamentHex)}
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
    const { t, i18n } = useTranslation('printing');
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
                        shouldUnescape
                        values={{
                            name: escapeXmlAttribute(
                                `${shownName(baseLayer.name, baseLayer.hex)} ${baseLayer.hex}`
                            ),
                            thickness: heightText(baseLayer.thickness, i18n.resolvedLanguage),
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
                            values={{
                                name: escapeXmlAttribute(
                                    `${shownName(filler.name, filler.hex)} ${filler.hex}`
                                ),
                            }}
                            shouldUnescape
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
