import { useTranslation } from 'react-i18next';
import React, { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { segmentClass } from '@/components/ui/segmented';
import { Label } from '@/components/ui/label';
import { InfoTip } from '@/components/ui/info-tip';
import { Slider } from '@/components/ui/slider';
import { CollapsibleCard, DirtyDot, ResetButton } from '@/components/CollapsibleCard';
import { Check, Loader } from 'lucide-react';
import type { ImageDimensions } from '../types/workspace';
import {
    calculateImageResizeDimensions,
    clampImageResizePercent,
    DEFAULT_IMAGE_RESIZE_PERCENT,
    loadResizeMode,
    MAX_IMAGE_RESIZE_PERCENT,
    MIN_IMAGE_RESIZE_PERCENT,
    saveResizeMode,
} from '../lib/imageResize';
import { RESIZE_MODES, type ResizeMode } from '../lib/resample';

interface Props {
    imageDimensions: ImageDimensions | null;
    disabled?: boolean;
    onApply: (percent: number, mode: ResizeMode) => Promise<void> | void;
}

export const ImageResizePanel: React.FC<Props> = ({
    imageDimensions,
    disabled = false,
    onApply,
}) => {
    const { t } = useTranslation('workspace');
    const [percent, setPercent] = useState(DEFAULT_IMAGE_RESIZE_PERCENT);
    const [working, setWorking] = useState(false);
    const [mode, setModeState] = useState<ResizeMode>(loadResizeMode);
    const setMode = (next: ResizeMode) => {
        setModeState(next);
        saveResizeMode(next);
    };

    const targetDimensions = useMemo(() => {
        if (!imageDimensions) return null;
        return calculateImageResizeDimensions(
            imageDimensions.width,
            imageDimensions.height,
            percent
        );
    }, [imageDimensions, percent]);

    const noDimensionChange =
        !imageDimensions ||
        !targetDimensions ||
        (targetDimensions.width >= imageDimensions.width &&
            targetDimensions.height >= imageDimensions.height);
    const applyDisabled = disabled || working || noDimensionChange;
    const allDefault = percent === DEFAULT_IMAGE_RESIZE_PERCENT;

    const commitPercent = (value: number) => {
        setPercent(clampImageResizePercent(value));
    };

    const handleApply = async () => {
        if (applyDisabled) return;
        setWorking(true);
        try {
            await onApply(percent, mode);
        } finally {
            setWorking(false);
        }
    };

    return (
        <CollapsibleCard
            id="resize-image"
            title={t('imageResizePanel.resizeImage')}
            subtitle={t('imageResizePanel.downscalePixelResolution')}
            collapsedSummary={
                working ? (
                    <Loader
                        className="w-4 h-4 animate-spin text-muted-foreground"
                        aria-label={t('imageResizePanel.resizingImage')}
                    />
                ) : !allDefault ? (
                    <DirtyDot title={t('imageResizePanel.resizePercentageModified')} />
                ) : undefined
            }
            actions={
                <ResetButton
                    onClick={() => commitPercent(DEFAULT_IMAGE_RESIZE_PERCENT)}
                    disabled={allDefault || working}
                    title={t('imageResizePanel.resetResizePercentageToDefault')}
                    ariaLabel={t('imageResizePanel.resetResizePercentage')}
                />
            }
        >
            <div className="space-y-4">
                <div className="space-y-3">
                    <div className="flex justify-between items-center gap-2">
                        <div className="flex items-center gap-1.5">
                            <Label htmlFor="image-resize-percent-slider" className="font-medium">
                                {t('imageResizePanel.scale')}
                            </Label>
                            <InfoTip label={t('imageResizePanel.method')}>
                                {RESIZE_MODES.map((option) => (
                                    <p key={option} className="[&+p]:mt-1.5">
                                        <span className="font-semibold text-foreground">
                                            {t(`imageResizePanel.${option}`)}
                                        </span>{' '}
                                        {t(`imageResizePanel.${option}Hint`)}
                                    </p>
                                ))}
                            </InfoTip>
                        </div>
                        <span className="py-1 text-[13px] font-semibold tabular-nums">
                            {percent}%
                        </span>
                    </div>
                    <Slider
                        id="image-resize-percent-slider"
                        data-testid="image-resize-percent-slider"
                        aria-label={t('imageResizePanel.resizePercentage')}
                        min={MIN_IMAGE_RESIZE_PERCENT}
                        max={MAX_IMAGE_RESIZE_PERCENT}
                        step={1}
                        value={[percent]}
                        onValueChange={(value) => commitPercent(value[0])}
                        className="w-full"
                        disabled={working}
                    />
                </div>

                <div className="space-y-1.5">
                    <div
                        className="flex gap-1 rounded-md bg-muted p-1"
                        role="group"
                        aria-label={t('imageResizePanel.method')}
                        data-testid="image-resize-mode"
                    >
                        {RESIZE_MODES.map((option) => (
                            <Button
                                key={option}
                                type="button"
                                size="sm"
                                variant="ghost"
                                className={segmentClass(mode === option, 'h-6 flex-1 px-2 text-xs')}
                                aria-pressed={mode === option}
                                disabled={working}
                                onClick={() => setMode(option)}
                                data-testid={`image-resize-mode-${option}`}
                            >
                                {t(`imageResizePanel.${option}`)}
                            </Button>
                        ))}
                    </div>
                </div>

                <div className="rounded-md border border-border/60 bg-background/60 px-3 py-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                        <span className="text-muted-foreground">
                            {t('imageResizePanel.current')}
                        </span>
                        <span className="shrink-0 text-[13px] tabular-nums">
                            {imageDimensions
                                ? t('canvasPreview.imageDimensions', {
                                      width: imageDimensions.width,
                                      height: imageDimensions.height,
                                  })
                                : t('imageResizePanel.noImage')}
                        </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2">
                        <span className="text-muted-foreground">
                            {t('imageResizePanel.afterResize')}
                        </span>
                        <span className="shrink-0 text-[13px] font-semibold tabular-nums">
                            {targetDimensions
                                ? t('canvasPreview.imageDimensions', {
                                      width: targetDimensions.width,
                                      height: targetDimensions.height,
                                  })
                                : '-'}
                        </span>
                    </div>
                </div>

                <Button
                    onClick={handleApply}
                    data-testid="image-resize-apply"
                    disabled={applyDisabled}
                    className="w-full bg-primary hover:bg-primary/90 text-primary-foreground font-semibold disabled:bg-primary/50 disabled:cursor-not-allowed transition-all duration-200 shadow-md hover:shadow-lg active:scale-95 gap-1.5"
                >
                    {working ? (
                        <Loader className="w-4 h-4 animate-spin" />
                    ) : (
                        <Check className="w-4 h-4" />
                    )}
                    <span>
                        {working ? t('imageResizePanel.resizing') : t('imageResizePanel.apply')}
                    </span>
                </Button>
            </div>
        </CollapsibleCard>
    );
};
