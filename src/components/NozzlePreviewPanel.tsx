import { useTranslation } from 'react-i18next';
import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Loader2, Merge, ScanSearch } from 'lucide-react';
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { InfoTip } from '@/components/ui/info-tip';
import { UnitInput } from '@/components/ui/unit-input';
import { Label } from '@/components/ui/label';
import { ToolRow } from '@/components/ToolsCard';
import type { CanvasPreviewHandle } from './CanvasPreview';
import { useNozzlePreview, type NozzlePreviewRenderer } from '../hooks/useNozzlePreview';
import {
    NOZZLE_DEFAULT_LINE_WIDTHS,
    NOZZLE_EMPTY_IMAGE,
    NOZZLE_LINE_WIDTH_MAX,
    NOZZLE_LINE_WIDTH_MIN,
    NOZZLE_PREVIEW_MAX_SIDE,
    NOZZLE_PRINT_SIZE_MAX,
    NOZZLE_PRINT_SIZE_MIN,
    concealNozzleBuffers,
    nozzlePixelSizeMm,
    renderNozzleView,
    type NozzlePreviewView,
} from '../lib/nozzlePreview';
import { NARROW_MERGE_MAX_PIXELS, canMergeNarrowRegions } from '../lib/narrowRegionMerge';
import type { NarrowMergeRule, NarrowMergeSettings, NozzleSourceImage } from '../types';
import { CornerClose } from '@/components/ui/corner-close';
import { cn } from '@/lib/utils';

interface Props {
    canvasRef: React.RefObject<CanvasPreviewHandle | null>;
    imageSrc: string | null;
    /** The live adjustments; a change re-reads the image while the preview is open. */
    adjustments: Record<string, number>;
    /** The current 3D pixel size, read when the preview opens. */
    getPixelSizeMm: () => number;
    /** The print profile's line width, read when the preview opens; undefined keeps the last one. */
    getLineWidthMm: () => number | undefined;
    /** Full image size, transparent margins included, for the merge size limit. */
    imageSize: { width: number; height: number } | null;
    disabled: boolean;
    /** Merges narrow regions at full resolution as one undoable edit. */
    onApplyMerge: (settings: NarrowMergeSettings) => void;
}

const VIEWS: readonly [NozzlePreviewView, string][] = [
    ['estimate', 'nozzlePreview.viewEstimate'],
    ['original', 'nozzlePreview.viewOriginal'],
    ['narrow', 'nozzlePreview.viewNarrow'],
    ['merged', 'nozzlePreview.viewMerged'],
];

const RULES: readonly [NarrowMergeRule, string][] = [
    ['nearest', 'nozzlePreview.mergeRuleNearest'],
    ['similar', 'nozzlePreview.mergeRuleSimilar'],
];

const IMAGE_LABELS: Record<NozzlePreviewView, string> = {
    estimate: 'nozzlePreview.estimateImageLabel',
    original: 'nozzlePreview.originalImageLabel',
    narrow: 'nozzlePreview.narrowImageLabel',
    merged: 'nozzlePreview.mergedImageLabel',
};

/** A row of toggle buttons for one choice, like the view switch. */
function Segmented<T extends string>({
    label,
    value,
    options,
    testIdPrefix,
    onChange,
}: {
    label: string;
    value: T;
    options: readonly [T, string][];
    testIdPrefix: string;
    onChange: (value: T) => void;
}) {
    const { t } = useTranslation('workspace');
    return (
        <div className="@container min-w-0 space-y-1">
            <div className="text-xs text-muted-foreground">{label}</div>
            <div
                role="group"
                aria-label={label}
                className={cn(
                    'flex rounded-md border border-border/70 bg-muted/30 p-0.5 text-xs',
                    options.length === 4 &&
                        '@max-[25rem]:grid @max-[25rem]:grid-cols-2 @max-[25rem]:auto-rows-fr @max-[25rem]:gap-0.5 @max-[25rem]:[&>button]:min-h-9'
                )}
            >
                {options.map(([option, labelKey]) => (
                    <button
                        key={option}
                        type="button"
                        aria-pressed={value === option}
                        data-testid={`${testIdPrefix}-${option}`}
                        onClick={() => onChange(option)}
                        className={`min-w-0 flex-1 cursor-pointer rounded px-2 py-1.5 [overflow-wrap:anywhere] transition-colors ${value === option ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
                    >
                        {t(labelKey)}
                    </button>
                ))}
            </div>
        </div>
    );
}

/**
 * Print width range for an aspect ratio (height / width): the longer printed side stays within
 * the print size limits, so a very tall or very wide strip is neither tiny nor huge.
 */
const widthRange = (aspect: number) => {
    const longer = Math.max(1, aspect);
    return { min: NOZZLE_PRINT_SIZE_MIN / longer, max: NOZZLE_PRINT_SIZE_MAX / longer };
};
const clampWidth = (mm: number, aspect: number) => {
    const { min, max } = widthRange(aspect);
    return Math.min(max, Math.max(min, mm));
};
/** Two decimals, or three significant digits below 1 mm, as a plain number for inputs. */
const roundMm = (mm: number) => Number(mm < 1 ? mm.toPrecision(3) : mm.toFixed(2));

/** Locale-aware number formats for the preview's labels. */
function useNumberFormats() {
    const { i18n } = useTranslation('workspace');
    const locale = i18n.resolvedLanguage;
    return useMemo(() => {
        const mm = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
        const fine = new Intl.NumberFormat(locale, {
            minimumFractionDigits: 3,
            maximumFractionDigits: 3,
        });
        const share = new Intl.NumberFormat(locale, {
            minimumFractionDigits: 1,
            maximumFractionDigits: 1,
        });
        return {
            mm: (value: number) => mm.format(roundMm(value)),
            pixel: (value: number) => fine.format(value),
            megapixels: (pixels: number) => share.format(pixels / 1e6),
            percent: (part: number, whole: number) => {
                const value = (100 * part) / Math.max(1, whole);
                return value > 0 && value < 0.1 ? `<${share.format(0.1)}` : share.format(value);
            },
        };
    }, [locale]);
}

/** A millimeter field that keeps its draft while typing and commits in-range values. */
function MmField({
    id,
    label,
    inlineOnPhone = false,
    value,
    min,
    max,
    step,
    testId,
    onCommit,
}: {
    id: string;
    label: string;
    inlineOnPhone?: boolean;
    value: number;
    min: number;
    max: number;
    step: number;
    testId: string;
    onCommit: (value: number) => void;
}) {
    const [draft, setDraft] = useState(String(roundMm(value)));
    // True once the user types; until then the field follows the value, so a size set while it
    // has focus (the preview sizing itself on open) still shows.
    const [editing, setEditing] = useState(false);
    const shown = editing ? draft : String(roundMm(value));
    const parsed = Number.parseFloat(draft);
    const invalid = editing && !(parsed >= min && parsed <= max);
    return (
        <div
            className={cn(
                'flex min-w-0 flex-col gap-1',
                inlineOnPhone &&
                    'max-sm:flex-row max-sm:items-center max-sm:justify-end max-sm:gap-1.5'
            )}
        >
            <Label
                htmlFor={id}
                className={cn(
                    'text-xs',
                    inlineOnPhone && 'max-sm:wrap-anywhere max-sm:text-muted-foreground'
                )}
            >
                {label}
            </Label>
            <UnitInput
                id={id}
                unit="mm"
                wrapperClassName={cn(inlineOnPhone && 'max-sm:w-20 max-sm:shrink-0')}
                inputMode="decimal"
                min={min}
                max={max}
                step={step}
                value={shown}
                aria-invalid={invalid || undefined}
                data-testid={testId}
                className={cn('h-8', inlineOnPhone && 'max-sm:pl-2 max-sm:text-sm')}
                onBlur={() => setEditing(false)}
                onChange={(event) => {
                    setEditing(true);
                    setDraft(event.target.value);
                    const next = Number.parseFloat(event.target.value);
                    if (next >= min && next <= max) onCommit(next);
                }}
            />
        </div>
    );
}

/** Whether a preview's merge would change anything: null while it is not known yet. */
type MergeState = boolean | null;

function NozzlePreviewColumn({
    index,
    source,
    lineWidthMm,
    printWidthMm,
    view,
    mergeRule,
    sampled,
    selected,
    radioName,
    render,
    onLineWidthChange,
    onSelect,
    onMergeState,
}: {
    index: number;
    source: NozzleSourceImage;
    lineWidthMm: number;
    printWidthMm: number;
    view: NozzlePreviewView;
    mergeRule: NarrowMergeRule;
    sampled: boolean;
    selected: boolean;
    radioName: string;
    render: NozzlePreviewRenderer;
    onLineWidthChange: (value: number) => void;
    onSelect: () => void;
    onMergeState: (index: number, state: MergeState) => void;
}) {
    const { t } = useTranslation('workspace');
    const format = useNumberFormats();
    const idBase = useId();
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const { result, shown, busy, error, retry } = useNozzlePreview(
        source,
        printWidthMm,
        lineWidthMm,
        mergeRule,
        render
    );

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        canvas.width = source.width;
        canvas.height = source.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const pixels = renderNozzleView(view, source, shown);
        ctx.putImageData(new ImageData(pixels, source.width, source.height), 0, 0);
    }, [source, shown, view]);

    const mergeState: MergeState = busy || !result ? null : result.mergedPixelCount > 0;
    useEffect(() => onMergeState(index, mergeState), [index, mergeState, onMergeState]);

    const pixelSizeMm = nozzlePixelSizeMm(source, printWidthMm);
    const noEstimate = result && result.coreCount === 0;
    const narrowCount = result ? result.narrowNearWiderCount + result.narrowIsolatedCount : 0;

    let status: string;
    let state: 'busy' | 'error' | 'no-estimate' | 'ready';
    if (busy) {
        status = t('nozzlePreview.estimating');
        state = 'busy';
    } else if (error || !result) {
        status = t('nozzlePreview.failed');
        state = 'error';
    } else if (view === 'original') {
        status = t('nozzlePreview.originalStatus');
        state = 'ready';
    } else if (view === 'estimate' && noEstimate) {
        status = t('nozzlePreview.noEstimate', { lineWidth: format.mm(lineWidthMm) });
        state = 'no-estimate';
    } else if (view === 'estimate') {
        status = t('nozzlePreview.changedStatus', {
            percent: format.percent(result.changedPixelCount, result.visiblePixelCount),
        });
        state = 'ready';
    } else if (view === 'merged') {
        status =
            result.mergedPixelCount > 0
                ? t('nozzlePreview.mergedStatus', {
                      percent: format.percent(result.mergedPixelCount, result.visiblePixelCount),
                  })
                : t(
                      sampled
                          ? 'nozzlePreview.mergeNothingSampledStatus'
                          : 'nozzlePreview.mergeNothingStatus'
                  );
        state = 'ready';
    } else {
        status = t('nozzlePreview.narrowStatus', {
            percent: format.percent(narrowCount, result.visiblePixelCount),
        });
        state = 'ready';
    }

    // Screen readers hear settled results only, not every "Estimating…" while typing.
    const [announcement, setAnnouncement] = useState('');
    useEffect(() => {
        if (!busy) setAnnouncement(status);
    }, [busy, status]);

    return (
        <section
            className={`flex min-w-0 flex-col gap-3 rounded-lg border p-3 transition-colors ${selected ? 'border-primary ring-1 ring-primary' : 'border-border'}`}
            aria-labelledby={`${idBase}-title`}
            data-testid="nozzle-preview-column"
            data-index={index}
            data-selected={selected}
            onClick={onSelect}
        >
            <div className="flex items-center justify-between gap-2 sm:flex-wrap">
                <div className="flex items-center gap-2 max-sm:max-w-[42%]">
                    <input
                        id={`${idBase}-select`}
                        type="radio"
                        name={radioName}
                        checked={selected}
                        onChange={onSelect}
                        aria-labelledby={`${idBase}-title`}
                        className="h-4 w-4 shrink-0 cursor-pointer accent-[hsl(var(--primary))]"
                        data-testid="nozzle-preview-select"
                    />
                    <h3 id={`${idBase}-title`} className="cursor-pointer text-sm font-semibold">
                        <span className="max-sm:sr-only">
                            {t('nozzlePreview.previewTitle', {
                                index: index + 1,
                                lineWidth: format.mm(lineWidthMm),
                            })}
                        </span>
                        <span aria-hidden className="wrap-anywhere sm:hidden">
                            {t('nozzlePreview.previewNumber', { index: index + 1 })}
                        </span>
                    </h3>
                </div>
                <div className="min-w-0 max-sm:flex-1 sm:w-28">
                    <MmField
                        inlineOnPhone
                        id={`${idBase}-line`}
                        label={t('nozzlePreview.lineWidth')}
                        value={lineWidthMm}
                        min={NOZZLE_LINE_WIDTH_MIN}
                        max={NOZZLE_LINE_WIDTH_MAX}
                        step={0.01}
                        testId="nozzle-line-width"
                        onCommit={onLineWidthChange}
                    />
                </div>
            </div>
            <div className="relative flex min-h-32 items-center justify-center overflow-hidden rounded border border-border/60 bg-[linear-gradient(45deg,hsl(var(--muted))_25%,transparent_25%),linear-gradient(-45deg,hsl(var(--muted))_25%,transparent_25%),linear-gradient(45deg,transparent_75%,hsl(var(--muted))_75%),linear-gradient(-45deg,transparent_75%,hsl(var(--muted))_75%)] bg-[length:12px_12px] bg-[position:0_0,0_6px,6px_-6px,-6px_0px] p-1">
                <canvas
                    ref={canvasRef}
                    role="img"
                    aria-label={t(IMAGE_LABELS[view])}
                    data-testid="nozzle-preview-canvas"
                    data-view={view}
                    className={`block h-auto max-h-[44vh] w-full object-contain [image-rendering:pixelated] transition-opacity ${busy && view !== 'original' ? 'opacity-50' : ''}`}
                />
                {busy && (
                    <Loader2
                        className="absolute h-5 w-5 animate-spin text-muted-foreground"
                        aria-hidden
                    />
                )}
            </div>
            <div className="flex items-start justify-between gap-2">
                <p role="status" className="sr-only">
                    {announcement}
                </p>
                <p
                    className="text-xs text-foreground"
                    data-testid="nozzle-preview-status"
                    data-state={state}
                    data-changed={result?.changedPixelCount ?? ''}
                    data-narrow={result ? narrowCount : ''}
                    data-merged={result?.mergedPixelCount ?? ''}
                    data-line-width={lineWidthMm}
                    data-print-width={roundMm(printWidthMm)}
                >
                    {status}
                </p>
                {state === 'error' && (
                    <Button size="sm" variant="outline" onClick={retry}>
                        {t('nozzlePreview.retry')}
                    </Button>
                )}
            </div>
            {sampled && pixelSizeMm >= lineWidthMm / 2 && (
                <p
                    className="text-[11px] text-amber-700 dark:text-amber-400"
                    data-testid="nozzle-undersampled"
                >
                    {t('nozzlePreview.undersampled', { size: format.pixel(pixelSizeMm) })}
                </p>
            )}
            {view === 'narrow' && (
                <div
                    className="space-y-1.5 text-xs text-muted-foreground"
                    data-testid="nozzle-legend"
                >
                    <div className="font-medium text-foreground">
                        {t('nozzlePreview.legendTitle')}
                    </div>
                    <div className="flex items-start gap-1.5">
                        <span className="mt-0.5 h-3 w-3 flex-shrink-0 rounded-sm bg-amber-500" />
                        <span>
                            {t('nozzlePreview.legendNearWider', {
                                percent: result
                                    ? format.percent(
                                          result.narrowNearWiderCount,
                                          result.visiblePixelCount
                                      )
                                    : '–',
                            })}
                        </span>
                    </div>
                    <div className="flex items-start gap-1.5">
                        <span className="mt-0.5 h-3 w-3 flex-shrink-0 rounded-sm bg-pink-500" />
                        <span>
                            {t('nozzlePreview.legendIsolated', {
                                percent: result
                                    ? format.percent(
                                          result.narrowIsolatedCount,
                                          result.visiblePixelCount
                                      )
                                    : '–',
                            })}
                        </span>
                    </div>
                    <div className="flex items-start gap-1.5">
                        <span className="mt-0.5 h-3 w-3 flex-shrink-0 rounded-sm bg-neutral-600" />
                        <span>{t('nozzlePreview.legendWide')}</span>
                    </div>
                </div>
            )}
        </section>
    );
}

type SourceState =
    | { status: 'loading' }
    | { status: 'ready'; source: NozzleSourceImage }
    | { status: 'empty' }
    | { status: 'failed' };

/**
 * Compares how the image prints at two line widths, with one print size, view and merge rule
 * for both. Previewing never edits the image; "Merge narrow regions" applies the selected
 * preview's merge at full resolution as one undoable edit.
 */
export const NozzlePreviewPanel: React.FC<Props> = ({
    canvasRef,
    imageSrc,
    adjustments,
    getPixelSizeMm,
    getLineWidthMm,
    imageSize,
    disabled,
    onApplyMerge,
}) => {
    const { t } = useTranslation('workspace');
    const format = useNumberFormats();
    const radioName = useId();
    const [open, setOpen] = useState(false);
    const [sourceState, setSourceState] = useState<SourceState>({ status: 'loading' });
    const [attempt, setAttempt] = useState(0);
    const [lineWidths, setLineWidths] = useState<number[]>(() => [...NOZZLE_DEFAULT_LINE_WIDTHS]);
    const [printWidthMm, setPrintWidthMm] = useState(100);
    const [view, setView] = useState<NozzlePreviewView>('estimate');
    const [mergeRule, setMergeRule] = useState<NarrowMergeRule>('nearest');
    const [selected, setSelected] = useState(0);
    const [mergeStates, setMergeStates] = useState<MergeState[]>(() =>
        NOZZLE_DEFAULT_LINE_WIDTHS.map(() => null)
    );
    const pixelSizeRef = useRef(0.1);
    const openButtonRef = useRef<HTMLButtonElement>(null);
    const rowRef = useRef<HTMLDivElement>(null);
    // The crop the print width was last sized for; null sizes it on the next source.
    const sizedForRef = useRef<string | null>(null);

    const render = useCallback<NozzlePreviewRenderer>(
        (source, printWidth, lineWidthMm, rule, signal) => {
            const handle = canvasRef.current;
            if (!handle?.renderNozzlePreview) {
                return Promise.reject(new Error('The image preview is not available'));
            }
            return handle.renderNozzlePreview(source, printWidth, lineWidthMm, rule, signal);
        },
        [canvasRef]
    );

    const onMergeState = useCallback((index: number, state: MergeState) => {
        setMergeStates((previous) =>
            previous[index] === state
                ? previous
                : previous.map((value, i) => (i === index ? state : value))
        );
    }, []);

    // Read (and re-read after an image or adjustment change) the visible image, sampled.
    useEffect(() => {
        // A closed preview keeps no pixels.
        setSourceState({ status: 'loading' });
        if (!open || !imageSrc) return;
        const controller = new AbortController();
        const prepare = canvasRef.current?.prepareNozzleSource;
        if (!prepare) {
            setSourceState({ status: 'failed' });
            return;
        }
        prepare(NOZZLE_PREVIEW_MAX_SIDE, controller.signal).then(
            (source) => {
                if (controller.signal.aborted) return;
                if (!source) {
                    setSourceState({ status: 'failed' });
                    return;
                }
                concealNozzleBuffers(source);
                const crop = `${source.cropWidth}x${source.cropHeight}`;
                if (sizedForRef.current !== crop) {
                    sizedForRef.current = crop;
                    setPrintWidthMm(
                        roundMm(
                            clampWidth(
                                source.cropWidth * pixelSizeRef.current,
                                source.cropHeight / source.cropWidth
                            )
                        )
                    );
                }
                setSourceState({ status: 'ready', source });
            },
            (error: unknown) => {
                if (controller.signal.aborted) return;
                if (error instanceof Error && error.message === NOZZLE_EMPTY_IMAGE) {
                    setSourceState({ status: 'empty' });
                    return;
                }
                console.warn('Nozzle preview could not read the image', error);
                setSourceState({ status: 'failed' });
            }
        );
        return () => controller.abort();
    }, [open, imageSrc, adjustments, attempt, canvasRef]);

    // Leaving the image (busy edits, crop mode) closes the preview.
    useEffect(() => {
        if (disabled) setOpen(false);
    }, [disabled]);

    const openPreview = () => {
        pixelSizeRef.current = getPixelSizeMm();
        sizedForRef.current = null;
        const profileWidth = getLineWidthMm();
        // The second pane stays for comparing with a narrower nozzle.
        if (profileWidth !== undefined) {
            setLineWidths(([, second]) => [
                Math.min(NOZZLE_LINE_WIDTH_MAX, Math.max(NOZZLE_LINE_WIDTH_MIN, profileWidth)),
                second,
            ]);
        }
        setOpen(true);
    };

    const source = sourceState.status === 'ready' ? sourceState.source : null;
    const aspect = source ? source.cropHeight / source.cropWidth : 1;
    const widths = widthRange(aspect);
    const sampled =
        !!source && (source.width !== source.cropWidth || source.height !== source.cropHeight);
    const tooLarge = !!imageSize && !canMergeNarrowRegions(imageSize.width, imageSize.height);
    const selectedLineWidth = lineWidths[selected];
    // An unsampled preview is the full image, so it says exactly whether Apply changes anything.
    // A sampled one can miss details thinner than a sample, so there Apply decides at full size.
    const selectedMerge = mergeStates[selected];
    const canApply =
        !!source &&
        !disabled &&
        !tooLarge &&
        (selectedMerge === true || (sampled && selectedMerge === false));

    const applyMerge = () => {
        if (!canApply) return;
        setOpen(false);
        onApplyMerge({ printWidthMm, lineWidthMm: selectedLineWidth, rule: mergeRule });
    };

    return (
        <>
            <ToolRow
                icon={ScanSearch}
                title={t('nozzlePreview.title')}
                description={t('nozzlePreview.subtitle')}
                rowRef={rowRef}
                buttonRef={openButtonRef}
                disabled={disabled}
                onOpen={openPreview}
                testId="nozzle-preview-open"
            />
            <Dialog open={open} onOpenChange={setOpen}>
                <DialogContent
                    className="flex max-h-[94vh] w-[96vw] max-w-[1200px] scroll-pt-20 flex-col gap-3 overflow-y-auto p-4 sm:rounded-lg"
                    data-testid="nozzle-preview-dialog"
                    onOpenAutoFocus={(event) => {
                        // Start on the dialog itself, not the print size field, so a touch
                        // keyboard doesn't open over the previews.
                        event.preventDefault();
                        (event.currentTarget as HTMLElement | null)?.focus();
                    }}
                    onCloseAutoFocus={(event) => {
                        // Focus goes back to the open button, or to its row when closing
                        // disabled the button.
                        event.preventDefault();
                        const button = openButtonRef.current;
                        if (button && !button.disabled) button.focus();
                        else rowRef.current?.focus();
                    }}
                >
                    <DialogHeader className="sticky -top-4 z-10 -mx-4 -mt-4 shrink-0 space-y-0 border-b bg-background py-3.5 pl-4 pr-12">
                        <div className="flex items-center gap-1.5">
                            <DialogTitle>{t('nozzlePreview.title')}</DialogTitle>
                            <InfoTip
                                label={t('printing:autoPaintTab.aboutSetting', {
                                    setting: t('nozzlePreview.title'),
                                })}
                                guide="dedithering-cleanup#nozzle-size-preview"
                            >
                                <p>{t('nozzlePreview.cardHint')}</p>
                                <p className="mt-1.5">{t('nozzlePreview.disclaimer')}</p>
                                {source && (
                                    <p className="mt-1.5" data-testid="nozzle-source-info">
                                        {t('nozzlePreview.sourceInfo', {
                                            width: source.cropWidth,
                                            height: source.cropHeight,
                                        })}
                                        {sampled
                                            ? ` ${t('nozzlePreview.sampledInfo', {
                                                  width: source.width,
                                                  height: source.height,
                                              })}`
                                            : ''}{' '}
                                        {t('nozzlePreview.pixelSize', {
                                            size: format.pixel(
                                                nozzlePixelSizeMm(source, printWidthMm)
                                            ),
                                        })}
                                    </p>
                                )}
                            </InfoTip>
                        </div>
                        <DialogDescription className="sr-only">
                            {t('nozzlePreview.disclaimer')}
                        </DialogDescription>
                        <CornerClose kind="dialog" />
                    </DialogHeader>

                    <div className="grid grid-cols-2 items-end gap-2 sm:max-w-xl sm:grid-cols-[1fr_1fr_auto]">
                        <MmField
                            id={`${radioName}-width`}
                            label={t('nozzlePreview.printWidth')}
                            value={printWidthMm}
                            min={widths.min}
                            max={widths.max}
                            step={1}
                            testId="nozzle-print-width"
                            onCommit={setPrintWidthMm}
                        />
                        <MmField
                            id={`${radioName}-height`}
                            label={t('nozzlePreview.printHeight')}
                            value={printWidthMm * aspect}
                            min={widths.min * aspect}
                            max={widths.max * aspect}
                            step={1}
                            testId="nozzle-print-height"
                            onCommit={(next) => setPrintWidthMm(clampWidth(next / aspect, aspect))}
                        />
                        <Button
                            size="sm"
                            variant="outline"
                            className="min-h-8 max-sm:col-span-2 max-sm:h-auto max-sm:whitespace-normal max-sm:py-1.5"
                            disabled={!source}
                            data-testid="nozzle-use-3d-size"
                            onClick={() => {
                                if (!source) return;
                                pixelSizeRef.current = getPixelSizeMm();
                                setPrintWidthMm(
                                    roundMm(
                                        clampWidth(source.cropWidth * pixelSizeRef.current, aspect)
                                    )
                                );
                            }}
                        >
                            {t('nozzlePreview.use3dSize')}
                        </Button>
                    </div>

                    <div className="grid gap-3 md:grid-cols-2">
                        <Segmented
                            label={t('nozzlePreview.viewLabel')}
                            value={view}
                            options={VIEWS}
                            testIdPrefix="nozzle-view"
                            onChange={setView}
                        />
                        <div className="min-w-0 space-y-1">
                            <Segmented
                                label={t('nozzlePreview.mergeRuleLabel')}
                                value={mergeRule}
                                options={RULES}
                                testIdPrefix="nozzle-merge-rule"
                                onChange={setMergeRule}
                            />
                        </div>
                    </div>

                    {sourceState.status === 'loading' && (
                        <p
                            role="status"
                            className="flex items-center gap-2 text-sm text-muted-foreground"
                        >
                            <Loader2 className="h-4 w-4 animate-spin" />
                            {t('nozzlePreview.loading')}
                        </p>
                    )}
                    {sourceState.status === 'empty' && (
                        <p role="status" className="text-sm">
                            {t('nozzlePreview.empty')}
                        </p>
                    )}
                    {sourceState.status === 'failed' && (
                        <div className="flex items-center gap-3">
                            <p role="alert" className="text-sm">
                                {t('nozzlePreview.loadFailed')}
                            </p>
                            <Button
                                size="sm"
                                variant="outline"
                                onClick={() => setAttempt((n) => n + 1)}
                            >
                                {t('nozzlePreview.retry')}
                            </Button>
                        </div>
                    )}

                    {source && (
                        <div
                            role="radiogroup"
                            aria-label={t('nozzlePreview.selectLabel')}
                            className="grid gap-3 md:grid-cols-2"
                        >
                            {lineWidths.map((lineWidthMm, index) => (
                                <NozzlePreviewColumn
                                    key={index}
                                    index={index}
                                    source={source}
                                    lineWidthMm={lineWidthMm}
                                    printWidthMm={printWidthMm}
                                    view={view}
                                    mergeRule={mergeRule}
                                    sampled={sampled}
                                    selected={selected === index}
                                    radioName={radioName}
                                    render={render}
                                    onLineWidthChange={(next) =>
                                        setLineWidths((previous) =>
                                            previous.map((value, i) => (i === index ? next : value))
                                        )
                                    }
                                    onSelect={() => setSelected(index)}
                                    onMergeState={onMergeState}
                                />
                            ))}
                        </div>
                    )}

                    <DialogFooter className="flex-col sm:items-center">
                        {tooLarge && imageSize && (
                            <p
                                className="text-[11px] text-amber-700 dark:text-amber-400 sm:mr-auto"
                                data-testid="nozzle-merge-note"
                            >
                                {t('nozzlePreview.mergeTooLarge', {
                                    size: format.megapixels(imageSize.width * imageSize.height),
                                    max: format.megapixels(NARROW_MERGE_MAX_PIXELS),
                                })}
                            </p>
                        )}
                        <div className="flex flex-col-reverse gap-2 sm:flex-row">
                            <DialogClose asChild>
                                <Button variant="outline" data-testid="nozzle-preview-close">
                                    {t('nozzlePreview.close')}
                                </Button>
                            </DialogClose>
                            <Button
                                disabled={!canApply}
                                onClick={applyMerge}
                                data-testid="nozzle-merge-apply"
                            >
                                <Merge />
                                {t('nozzlePreview.applyMerge', {
                                    lineWidth: format.mm(selectedLineWidth),
                                })}
                            </Button>
                        </div>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    );
};
