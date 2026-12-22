import { useTranslation } from 'react-i18next';
import React, { useCallback, useState } from 'react';
import { Button } from '@/components/ui/button';
import { CollapsibleCard, DirtyDot, ResetButton } from '@/components/CollapsibleCard';
import { DeditherSample } from '@/components/DeditherSample';
import { SliderRow, SliderRows } from '@/components/SliderRow';
import { Check, Loader } from 'lucide-react';
import type { CanvasPreviewHandle } from './CanvasPreview';
import { deditherRowProgress } from '../lib/progress';
import { decodeImage } from '../lib/decodeImage';
import { createHistoryImageUrl } from '../lib/historyImageBlobs';
import type { HistoryOp } from '../lib/historySteps';
import { canvasToPngBlob } from '../hooks/canvasTools';
import { useDeditherWorker } from '../hooks/useDeditherWorker';
import { nextAnimationFrame } from '@/lib/yield';
import { messageCode } from '../lib/messageCode.ts';
import { failureText } from '../lib/failureMessage.ts';
import type { ProgressStep } from '../types';

interface Props {
    beginEdit: () => (() => boolean) | null;
    canvasRef: React.RefObject<CanvasPreviewHandle | null>;
    /** The image before adjustments, for the sample. */
    image: HTMLCanvasElement | null;
    onApplyResult: (blobUrl: string, op: HistoryOp) => void;
    /** The live adjustments the dedither reads the image with. */
    adjustments: Record<string, number>;
    onWorkingChange?: (working: boolean) => void;
    onProgress?: (value: number) => void;
    onStepChange?: (step: ProgressStep) => void;
}

export const DeditherPanel: React.FC<Props> = ({
    beginEdit,
    canvasRef,
    image,
    onApplyResult,
    adjustments,
    onWorkingChange,
    onProgress,
    onStepChange,
}) => {
    const { t } = useTranslation('workspace');
    const [weight, setWeight] = useState<number>(4);
    const [passes, setPasses] = useState<number>(1);
    const [working, setWorking] = useState(false);
    const { run: runDedither, cancel: cancelDedither } = useDeditherWorker();
    const DEFAULT_WEIGHT = 4;
    const DEFAULT_PASSES = 1;

    const handleApply = useCallback(async () => {
        if (!canvasRef.current) return;
        const isCurrent = beginEdit();
        if (!isCurrent) return;
        const totalPasses = Math.max(1, Math.min(10, Math.round(passes)));
        const op: HistoryOp = {
            type: 'dedither',
            adjustments: { ...adjustments },
            weight,
            passes: totalPasses,
        };
        setWorking(true);
        onWorkingChange?.(true);
        onStepChange?.({
            stepIndex: 1,
            stepCount: totalPasses,
            label: messageCode('messages:progress.deditherPass', { pass: 1 }),
            stepProgress: 0,
        });
        onProgress?.(0.01);
        await nextAnimationFrame();
        let sourceUrl: string | null = null;
        try {
            if (!isCurrent() || !canvasRef.current) return;
            // prefer adjusted image if available
            const blob = await canvasRef.current.exportAdjustedImageBlob?.();
            if (!blob || !isCurrent()) return;
            sourceUrl = URL.createObjectURL(blob);
            const img = await decodeImage(sourceUrl);
            if (!img || !isCurrent()) return;
            onProgress?.(0.06);

            const w = img.naturalWidth;
            const h = img.naturalHeight;
            const c = document.createElement('canvas');
            c.width = w;
            c.height = h;
            const ctx = c.getContext('2d');
            if (!ctx) return;
            ctx.drawImage(img, 0, 0, w, h);
            const data = ctx.getImageData(0, 0, w, h);
            onProgress?.(0.1);

            const totalRows = Math.max(1, totalPasses * h);
            const reportPass = (pass: number, stepProgress: number) =>
                onStepChange?.({
                    stepIndex: pass + 1,
                    stepCount: totalPasses,
                    label: messageCode('messages:progress.deditherPass', { pass: pass + 1 }),
                    stepProgress,
                });
            // The worker reports after each row chunk; stop it once this edit is superseded.
            const current = await runDedither(
                data.data,
                w,
                h,
                { weight, passes: totalPasses },
                ({ pass, row, processedRows }) => {
                    if (!isCurrent()) {
                        cancelDedither();
                        return;
                    }
                    reportPass(pass, row / Math.max(1, h));
                    onProgress?.(deditherRowProgress(processedRows, totalRows));
                }
            );
            if (!current || !isCurrent()) return;
            reportPass(totalPasses - 1, 1);
            onProgress?.(deditherRowProgress(totalRows, totalRows));

            const outData = new ImageData(current, w, h);
            ctx.putImageData(outData, 0, 0);
            onProgress?.(0.95);
            const outBlob = await canvasToPngBlob(c);
            if (!outBlob || !isCurrent()) return;
            onProgress?.(1);
            const url = createHistoryImageUrl(outBlob);
            onApplyResult(url, op);
        } catch (err) {
            if (isCurrent()) {
                console.warn('Dedither failed', err);
                alert(failureText(t('deditherPanel.failed'), err, t));
            }
        } finally {
            if (sourceUrl) URL.revokeObjectURL(sourceUrl);
            setWorking(false);
            onWorkingChange?.(false);
        }
    }, [
        beginEdit,
        canvasRef,
        weight,
        passes,
        adjustments,
        onApplyResult,
        onWorkingChange,
        onProgress,
        onStepChange,
        runDedither,
        cancelDedither,
        t,
    ]);

    const allDefault = weight === DEFAULT_WEIGHT && passes === DEFAULT_PASSES;

    const handleResetAll = useCallback(() => {
        setWeight(DEFAULT_WEIGHT);
        setPasses(DEFAULT_PASSES);
    }, []);

    return (
        <CollapsibleCard
            id="dedither"
            title={t('deditherPanel.dedither')}
            subtitle={t('deditherPanel.smoothDitheredPatterns')}
            collapsedSummary={
                working ? (
                    <Loader
                        className="w-4 h-4 animate-spin text-muted-foreground"
                        aria-label={t('deditherPanel.applyingDedither')}
                    />
                ) : !allDefault ? (
                    <DirtyDot title={t('deditherPanel.deditherSettingsModified')} />
                ) : undefined
            }
            actions={
                <ResetButton
                    onClick={handleResetAll}
                    disabled={allDefault}
                    title={t('deditherPanel.resetAllDeditherSettingsToDefault')}
                    ariaLabel={t('deditherPanel.resetAllDeditherSettings')}
                />
            }
        >
            <div className="space-y-4">
                <SliderRows>
                    <SliderRow
                        label={t('deditherPanel.weight')}
                        sliderLabel={t('deditherPanel.deditherWeight')}
                        min={1}
                        max={9}
                        step={1}
                        value={weight}
                        defaultValue={DEFAULT_WEIGHT}
                        sliderTestId="dedither-weight-slider"
                        onSlide={setWeight}
                        onType={setWeight}
                        onReset={() => setWeight(DEFAULT_WEIGHT)}
                        resetTitle={t('deditherPanel.resetWeightToDefault')}
                        resetLabel={t('deditherPanel.resetWeight')}
                    />
                    <SliderRow
                        label={t('deditherPanel.passes')}
                        sliderLabel={t('deditherPanel.deditherPasses')}
                        min={1}
                        max={10}
                        step={1}
                        value={passes}
                        defaultValue={DEFAULT_PASSES}
                        sliderTestId="dedither-passes-slider"
                        onSlide={setPasses}
                        onType={setPasses}
                        onReset={() => setPasses(DEFAULT_PASSES)}
                        resetTitle={t('deditherPanel.resetPassesToDefault')}
                        resetLabel={t('deditherPanel.resetPasses')}
                    />
                </SliderRows>

                <DeditherSample
                    image={image}
                    adjustments={adjustments}
                    settings={{ weight, passes }}
                />

                <div className="h-px bg-border/50" />

                <Button
                    onClick={handleApply}
                    data-testid="dedither-apply"
                    disabled={working}
                    className="w-full bg-primary hover:bg-primary/90 text-primary-foreground font-semibold disabled:bg-primary/50 disabled:cursor-not-allowed transition-all duration-200 shadow-md hover:shadow-lg active:scale-95 gap-1.5"
                >
                    {working ? (
                        <Loader className="w-4 h-4 animate-spin" />
                    ) : (
                        <Check className="w-4 h-4" />
                    )}
                    <span>{working ? t('deditherPanel.applying') : t('deditherPanel.apply')}</span>
                </Button>
            </div>
        </CollapsibleCard>
    );
};
