import { useTranslation } from 'react-i18next';
import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Loader2, ScanSearch } from 'lucide-react';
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { CollapsibleCard } from '@/components/CollapsibleCard';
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
import type { NozzleSourceImage } from '../types';

interface Props {
    canvasRef: React.RefObject<CanvasPreviewHandle | null>;
    imageSrc: string | null;
    /** The live adjustments; a change re-reads the image while the preview is open. */
    adjustments: Record<string, number>;
    /** The current 3D pixel size, read when the preview opens. */
    getPixelSizeMm: () => number;
    disabled: boolean;
}

interface PreviewSettings {
    lineWidthMm: number;
    printWidthMm: number;
    view: NozzlePreviewView;
}

const VIEWS: readonly [NozzlePreviewView, string][] = [
    ['estimate', 'nozzlePreview.viewEstimate'],
    ['original', 'nozzlePreview.viewOriginal'],
    ['narrow', 'nozzlePreview.viewNarrow'],
];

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
    value,
    min,
    max,
    step,
    testId,
    onCommit,
}: {
    id: string;
    label: string;
    value: number;
    min: number;
    max: number;
    step: number;
    testId: string;
    onCommit: (value: number) => void;
}) {
    const [draft, setDraft] = useState(String(roundMm(value)));
    const [focused, setFocused] = useState(false);
    const shown = focused ? draft : String(roundMm(value));
    const parsed = Number.parseFloat(draft);
    const invalid = focused && !(parsed >= min && parsed <= max);
    return (
        <div className="min-w-0 space-y-1">
            <Label htmlFor={id} className="text-xs">
                {label}
            </Label>
            <Input
                id={id}
                type="number"
                inputMode="decimal"
                min={min}
                max={max}
                step={step}
                value={shown}
                aria-invalid={invalid || undefined}
                data-testid={testId}
                className="h-8"
                onFocus={() => {
                    setDraft(String(roundMm(value)));
                    setFocused(true);
                }}
                onBlur={() => setFocused(false)}
                onChange={(event) => {
                    setDraft(event.target.value);
                    const next = Number.parseFloat(event.target.value);
                    if (next >= min && next <= max) onCommit(next);
                }}
            />
        </div>
    );
}

function NozzlePreviewColumn({
    index,
    source,
    settings,
    aspect,
    sampled,
    render,
    onChange,
}: {
    index: number;
    source: NozzleSourceImage;
    settings: PreviewSettings;
    aspect: number;
    sampled: boolean;
    render: NozzlePreviewRenderer;
    onChange: (next: PreviewSettings) => void;
}) {
    const { t } = useTranslation('workspace');
    const format = useNumberFormats();
    const idBase = useId();
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const { lineWidthMm, printWidthMm, view } = settings;
    const { result, shown, busy, error, retry } = useNozzlePreview(
        source,
        printWidthMm,
        lineWidthMm,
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

    const pixelSizeMm = nozzlePixelSizeMm(source, printWidthMm);
    const widths = widthRange(aspect);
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
            className="flex min-w-0 flex-col gap-3 rounded-lg border border-border p-3"
            aria-labelledby={`${idBase}-title`}
            data-testid="nozzle-preview-column"
            data-index={index}
        >
            <h3 id={`${idBase}-title`} className="text-sm font-semibold">
                {t('nozzlePreview.previewTitle', {
                    index: index + 1,
                    lineWidth: format.mm(lineWidthMm),
                })}
            </h3>
            <div className="grid grid-cols-3 gap-2">
                <MmField
                    id={`${idBase}-line`}
                    label={t('nozzlePreview.lineWidth')}
                    value={lineWidthMm}
                    min={NOZZLE_LINE_WIDTH_MIN}
                    max={NOZZLE_LINE_WIDTH_MAX}
                    step={0.01}
                    testId="nozzle-line-width"
                    onCommit={(next) => onChange({ ...settings, lineWidthMm: next })}
                />
                <MmField
                    id={`${idBase}-width`}
                    label={t('nozzlePreview.printWidth')}
                    value={printWidthMm}
                    min={widths.min}
                    max={widths.max}
                    step={1}
                    testId="nozzle-print-width"
                    onCommit={(next) => onChange({ ...settings, printWidthMm: next })}
                />
                <MmField
                    id={`${idBase}-height`}
                    label={t('nozzlePreview.printHeight')}
                    value={printWidthMm * aspect}
                    min={widths.min * aspect}
                    max={widths.max * aspect}
                    step={1}
                    testId="nozzle-print-height"
                    onCommit={(next) =>
                        onChange({ ...settings, printWidthMm: clampWidth(next / aspect, aspect) })
                    }
                />
            </div>
            <div
                role="group"
                aria-label={t('nozzlePreview.viewLabel')}
                className="flex rounded-md border border-border/70 bg-muted/30 p-0.5 text-xs"
            >
                {VIEWS.map(([value, labelKey]) => (
                    <button
                        key={value}
                        type="button"
                        aria-pressed={view === value}
                        data-testid={`nozzle-view-${value}`}
                        onClick={() => onChange({ ...settings, view: value })}
                        className={`flex-1 cursor-pointer rounded px-2 py-1.5 transition-colors ${view === value ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
                    >
                        {t(labelKey)}
                    </button>
                ))}
            </div>
            <div className="relative flex min-h-32 items-center justify-center overflow-hidden rounded border border-border/60 bg-[linear-gradient(45deg,hsl(var(--muted))_25%,transparent_25%),linear-gradient(-45deg,hsl(var(--muted))_25%,transparent_25%),linear-gradient(45deg,transparent_75%,hsl(var(--muted))_75%),linear-gradient(-45deg,transparent_75%,hsl(var(--muted))_75%)] bg-[length:12px_12px] bg-[position:0_0,0_6px,6px_-6px,-6px_0px] p-1">
                <canvas
                    ref={canvasRef}
                    role="img"
                    aria-label={t(
                        view === 'estimate'
                            ? 'nozzlePreview.estimateImageLabel'
                            : view === 'original'
                              ? 'nozzlePreview.originalImageLabel'
                              : 'nozzlePreview.narrowImageLabel'
                    )}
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
            <p className="text-[11px] text-muted-foreground">
                {t('nozzlePreview.pixelSize', { size: format.pixel(pixelSizeMm) })}
            </p>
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

/** Read-only comparison of how the image prints at two line widths. Never edits the image. */
export const NozzlePreviewPanel: React.FC<Props> = ({
    canvasRef,
    imageSrc,
    adjustments,
    getPixelSizeMm,
    disabled,
}) => {
    const { t } = useTranslation('workspace');
    const [open, setOpen] = useState(false);
    const [sourceState, setSourceState] = useState<SourceState>({ status: 'loading' });
    const [attempt, setAttempt] = useState(0);
    const [linked, setLinked] = useState(true);
    const [previews, setPreviews] = useState<PreviewSettings[]>(() =>
        NOZZLE_DEFAULT_LINE_WIDTHS.map((lineWidthMm) => ({
            lineWidthMm,
            printWidthMm: 100,
            view: 'estimate' as const,
        }))
    );
    const pixelSizeRef = useRef(0.1);
    const openButtonRef = useRef<HTMLButtonElement>(null);
    const cardBodyRef = useRef<HTMLDivElement>(null);
    // The crop the print widths were last sized for; null sizes them on the next source.
    const sizedForRef = useRef<string | null>(null);

    const render = useCallback<NozzlePreviewRenderer>(
        (source, printWidthMm, lineWidthMm, signal) => {
            const handle = canvasRef.current;
            if (!handle?.renderNozzlePreview) {
                return Promise.reject(new Error('The image preview is not available'));
            }
            return handle.renderNozzlePreview(source, printWidthMm, lineWidthMm, signal);
        },
        [canvasRef]
    );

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
                    const width = roundMm(
                        clampWidth(
                            source.cropWidth * pixelSizeRef.current,
                            source.cropHeight / source.cropWidth
                        )
                    );
                    setPreviews((previous) =>
                        previous.map((preview) => ({ ...preview, printWidthMm: width }))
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
        setOpen(true);
    };

    const updatePreview = (index: number, next: PreviewSettings) => {
        setPreviews((previous) =>
            previous.map((preview, i) =>
                i === index
                    ? next
                    : linked
                      ? { ...preview, printWidthMm: next.printWidthMm }
                      : preview
            )
        );
    };

    const source = sourceState.status === 'ready' ? sourceState.source : null;
    const aspect = source ? source.cropHeight / source.cropWidth : 1;
    const sampled =
        !!source && (source.width !== source.cropWidth || source.height !== source.cropHeight);

    return (
        <CollapsibleCard
            id="nozzle-preview"
            title={t('nozzlePreview.title')}
            subtitle={t('nozzlePreview.subtitle')}
        >
            <div className="space-y-2 outline-none" ref={cardBodyRef} tabIndex={-1}>
                <p className="text-xs text-muted-foreground">{t('nozzlePreview.cardHint')}</p>
                <Button
                    ref={openButtonRef}
                    size="sm"
                    variant="outline"
                    className="w-full"
                    disabled={disabled}
                    onClick={openPreview}
                    data-testid="nozzle-preview-open"
                >
                    <ScanSearch />
                    {t('nozzlePreview.open')}
                </Button>
            </div>
            <Dialog open={open} onOpenChange={setOpen}>
                <DialogContent
                    className="flex max-h-[94vh] w-[96vw] max-w-[1200px] flex-col gap-3 overflow-y-auto p-4 sm:rounded-lg"
                    data-testid="nozzle-preview-dialog"
                    onCloseAutoFocus={(event) => {
                        // Focus goes back to the open button, or to the card when closing
                        // disabled the button.
                        event.preventDefault();
                        const button = openButtonRef.current;
                        if (button && !button.disabled) button.focus();
                        else cardBodyRef.current?.focus();
                    }}
                >
                    <DialogHeader>
                        <DialogTitle>{t('nozzlePreview.title')}</DialogTitle>
                        <DialogDescription>{t('nozzlePreview.disclaimer')}</DialogDescription>
                    </DialogHeader>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                        <div className="flex items-center gap-2">
                            <Switch
                                id="nozzle-preview-link"
                                checked={linked}
                                data-testid="nozzle-link-sizes"
                                onCheckedChange={(checked) => {
                                    setLinked(checked);
                                    if (checked) {
                                        setPreviews((previous) =>
                                            previous.map((preview) => ({
                                                ...preview,
                                                printWidthMm: previous[0].printWidthMm,
                                            }))
                                        );
                                    }
                                }}
                            />
                            <Label htmlFor="nozzle-preview-link" className="cursor-pointer text-sm">
                                {t('nozzlePreview.linkSizes')}
                            </Label>
                        </div>
                        <Button
                            size="sm"
                            variant="outline"
                            disabled={!source}
                            data-testid="nozzle-use-3d-size"
                            onClick={() => {
                                if (!source) return;
                                pixelSizeRef.current = getPixelSizeMm();
                                const width = roundMm(
                                    clampWidth(source.cropWidth * pixelSizeRef.current, aspect)
                                );
                                setPreviews((previous) =>
                                    previous.map((preview) => ({ ...preview, printWidthMm: width }))
                                );
                            }}
                        >
                            {t('nozzlePreview.use3dSize')}
                        </Button>
                    </div>

                    {source && (
                        <p
                            className="text-xs text-muted-foreground"
                            data-testid="nozzle-source-info"
                        >
                            {t('nozzlePreview.sourceInfo', {
                                width: source.cropWidth,
                                height: source.cropHeight,
                            })}
                            {sampled
                                ? ` ${t('nozzlePreview.sampledInfo', {
                                      width: source.width,
                                      height: source.height,
                                  })}`
                                : ''}
                        </p>
                    )}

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
                        <div className="grid gap-3 md:grid-cols-2">
                            {previews.map((settings, index) => (
                                <NozzlePreviewColumn
                                    key={index}
                                    index={index}
                                    source={source}
                                    settings={settings}
                                    aspect={aspect}
                                    sampled={sampled}
                                    render={render}
                                    onChange={(next) => updatePreview(index, next)}
                                />
                            ))}
                        </div>
                    )}

                    <p className="text-[11px] text-muted-foreground">
                        {t('nozzlePreview.readOnlyNote')}
                    </p>

                    <DialogFooter>
                        <DialogClose asChild>
                            <Button variant="outline" data-testid="nozzle-preview-close">
                                {t('nozzlePreview.close')}
                            </Button>
                        </DialogClose>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </CollapsibleCard>
    );
};

export default NozzlePreviewPanel;
