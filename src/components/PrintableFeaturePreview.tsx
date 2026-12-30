import { useTranslation } from 'react-i18next';
import React from 'react';
import { Loader2 } from 'lucide-react';

import {
    AlertDialog,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
    PRINTABLE_FEATURE_NEIGHBOR_TAKEOVER,
    PRINTABLE_FEATURE_NO_SUPPORT,
    type PrintablePicture,
    type PrintableWarnings,
} from '../lib/printableFeatures.ts';
import { CornerClose } from '@/components/ui/corner-close';
import { formatFixed } from '../lib/numberFormat';

interface PrintableFeaturePreviewProps {
    simulation?: PrintablePicture;
    warnings?: PrintableWarnings;
    isComputing: boolean;
    className?: string;
}

type PreviewMode = 'result' | 'risk';

export default function PrintableFeaturePreview({
    simulation,
    warnings,
    isComputing,
    className = '',
}: PrintableFeaturePreviewProps) {
    const { t, i18n } = useTranslation('printing');
    const [canvas, setCanvas] = React.useState<HTMLCanvasElement | null>(null);
    const [mode, setMode] = React.useState<PreviewMode>('risk');
    const [open, setOpen] = React.useState(false);

    React.useEffect(() => {
        if (!canvas || !simulation || !warnings || !open) return;
        canvas.width = simulation.width;
        canvas.height = simulation.height;
        const context = canvas.getContext('2d');
        if (!context) return;

        if (mode === 'result') {
            context.putImageData(
                new ImageData(
                    new Uint8ClampedArray(simulation.data),
                    simulation.width,
                    simulation.height
                ),
                0,
                0
            );
            return;
        }

        const pixels = new Uint8ClampedArray(simulation.data);
        for (let pixel = 0; pixel < warnings.changeMask.length; pixel++) {
            const offset = pixel * 4;
            const change = warnings.changeMask[pixel];
            if (change === PRINTABLE_FEATURE_NEIGHBOR_TAKEOVER) {
                pixels[offset] = 245;
                pixels[offset + 1] = 158;
                pixels[offset + 2] = 11;
                pixels[offset + 3] = 255;
            } else if (change === PRINTABLE_FEATURE_NO_SUPPORT) {
                pixels[offset] = 236;
                pixels[offset + 1] = 72;
                pixels[offset + 2] = 153;
                pixels[offset + 3] = 255;
            } else if (pixels[offset + 3] > 0) {
                pixels[offset] = Math.round(pixels[offset] * 0.42);
                pixels[offset + 1] = Math.round(pixels[offset + 1] * 0.42);
                pixels[offset + 2] = Math.round(pixels[offset + 2] * 0.42);
            }
        }
        context.putImageData(new ImageData(pixels, simulation.width, simulation.height), 0, 0);
    }, [canvas, mode, open, simulation, warnings]);

    if (isComputing ? !simulation : simulation && !warnings) {
        return (
            <div
                className={`flex min-h-7 items-center gap-2 text-[11px] text-muted-foreground ${className}`}
            >
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                {t('printableFeaturePreview.checking')}
            </div>
        );
    }

    if (!simulation || !warnings) return null;

    const { diagnostics } = warnings;
    // The share of the image in areas nowhere as wide as the line width, after any cleanup.
    const thinPercent =
        diagnostics.sourceOpaquePixelCount > 0
            ? (diagnostics.retainedRiskPixelCount / diagnostics.sourceOpaquePixelCount) * 100
            : 0;
    const thinSummary = t('printableFeaturePreview.tooThin', {
        percentage: formatFixed(
            thinPercent,
            thinPercent > 0 && thinPercent < 1 ? 1 : 0,
            i18n.resolvedLanguage
        ),
    });
    const summary = diagnostics.omitAtRiskPixels
        ? `${thinSummary} · ${t('printableFeaturePreview.omittedPixels', {
              count: diagnostics.omittedPixelCount,
          })}`
        : thinSummary;

    return (
        <AlertDialog open={open} onOpenChange={setOpen}>
            <div className={`flex min-h-7 items-center justify-between gap-3 ${className}`}>
                <p
                    data-testid="printable-detail-summary"
                    title={summary}
                    className="min-w-0 truncate text-[11px] text-muted-foreground"
                >
                    <span className="sr-only">
                        {t('printableFeaturePreview.printableDetail')}:{' '}
                    </span>
                    {summary}
                </p>
                <button
                    type="button"
                    onClick={() => setOpen(true)}
                    className="shrink-0 cursor-pointer rounded-sm text-[11px] text-primary hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                >
                    {t('printableFeaturePreview.preview')}
                </button>
            </div>

            <AlertDialogContent className="flex max-h-[92vh] w-[96vw] max-w-[1200px] flex-col gap-3 p-4 sm:rounded-lg">
                <AlertDialogHeader className="pr-8">
                    <AlertDialogTitle>
                        {t('printableFeaturePreview.printableDetailPreview')}
                    </AlertDialogTitle>
                    <AlertDialogDescription>
                        {t(
                            'printableFeaturePreview.widthWarningsAreNotAutomaticRemovalsActualPrintedLayers'
                        )}
                    </AlertDialogDescription>
                </AlertDialogHeader>

                <div className="flex items-center justify-between gap-3">
                    <p className="text-xs text-muted-foreground">
                        {summary}
                        {diagnostics.lostColorCount > 0
                            ? t('printableFeaturePreview.omittedColors', {
                                  count: diagnostics.lostColorCount,
                              })
                            : ''}
                    </p>
                    <div className="flex rounded-md border border-border/70 bg-muted/30 p-0.5 text-xs">
                        <button
                            type="button"
                            onClick={() => setMode('risk')}
                            aria-pressed={mode === 'risk'}
                            className={`rounded px-3 py-1.5 transition-colors ${mode === 'risk' ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
                        >
                            {t('printableFeaturePreview.atRisk')}
                        </button>
                        <button
                            type="button"
                            onClick={() => setMode('result')}
                            aria-pressed={mode === 'result'}
                            className={`rounded px-3 py-1.5 transition-colors ${mode === 'result' ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
                        >
                            {t('printableFeaturePreview.result')}
                        </button>
                    </div>
                </div>

                <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto rounded border border-border/60 bg-[linear-gradient(45deg,hsl(var(--muted))_25%,transparent_25%),linear-gradient(-45deg,hsl(var(--muted))_25%,transparent_25%),linear-gradient(45deg,transparent_75%,hsl(var(--muted))_75%),linear-gradient(-45deg,transparent_75%,hsl(var(--muted))_75%)] bg-[length:12px_12px] bg-[position:0_0,0_6px,6px_-6px,-6px_0px] p-2">
                    <canvas
                        ref={setCanvas}
                        data-testid="printable-detail-canvas"
                        role="img"
                        aria-label={
                            mode === 'risk'
                                ? t('printableFeaturePreview.riskImageLabel')
                                : t('printableFeaturePreview.resultImageLabel')
                        }
                        className="block h-auto max-h-[calc(92vh-15rem)] w-full object-contain [image-rendering:pixelated]"
                    />
                </div>

                {mode === 'risk' ? (
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                        <span className="inline-flex items-center gap-1.5">
                            <span className="h-2.5 w-2.5 rounded-sm bg-amber-500" />
                            {t('printableFeaturePreview.nearWiderColors', {
                                count: diagnostics.reassignedPixelCount,
                            })}
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                            <span className="h-2.5 w-2.5 rounded-sm bg-pink-500" />
                            {t('printableFeaturePreview.withoutWiderNeighbor', {
                                count: diagnostics.unsupportedPixelCount,
                            })}
                        </span>
                        <p className="w-full">
                            {t('printableFeaturePreview.retainedPixels', {
                                count: diagnostics.retainedRiskPixelCount,
                            })}
                            {' · '}
                            {t('printableFeaturePreview.eligiblePixels', {
                                count: diagnostics.eligibleSpeckPixelCount,
                            })}
                        </p>
                    </div>
                ) : (
                    <p className="text-xs text-muted-foreground">
                        {diagnostics.omitAtRiskPixels
                            ? t('printableFeaturePreview.cleanupResult', {
                                  count: diagnostics.omittedPixelCount,
                              })
                            : t('printableFeaturePreview.cleanupDisabledResult')}
                    </p>
                )}

                <AlertDialogFooter>
                    <AlertDialogCancel>{t('printableFeaturePreview.close')}</AlertDialogCancel>
                </AlertDialogFooter>
                <CornerClose onClick={() => setOpen(false)} />
            </AlertDialogContent>
        </AlertDialog>
    );
}
