import { useTranslation } from 'react-i18next';
import React, { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { segmentClass } from '@/components/ui/segmented';
import { Label } from '@/components/ui/label';
import { InfoTip } from '@/components/ui/info-tip';
import { Slider } from '@/components/ui/slider';
import { UnitInput } from '@/components/ui/unit-input';
import { CollapsibleCard, DirtyDot, ResetButton } from '@/components/CollapsibleCard';
import { Check, Info, Loader } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useBuildSettings } from '../hooks/useBuildSettings';
import { formatTrimmed } from '../lib/numberFormat';
import type { ImageDimensions } from '../types/workspace';
import {
    calculateImageResizeDimensions,
    clampImageResizePercent,
    DEFAULT_IMAGE_RESIZE_PERCENT,
    loadResizeMode,
    MAX_IMAGE_RESIZE_PERCENT,
    MIN_IMAGE_RESIZE_PERCENT,
    resizeDimensionsForLineWidth,
    resizeDimensionsForSide,
    saveResizeMode,
} from '../lib/imageResize';
import { RESIZE_MODES, type ResizeMode } from '../lib/resample';

interface Props {
    imageDimensions: ImageDimensions | null;
    disabled?: boolean;
    onApply: (size: { width: number; height: number }, mode: ResizeMode) => Promise<void> | void;
}

/** A pixel field for one side. A size in range counts while typing; leaving the field clamps it. */
function SideField({
    id,
    label,
    value,
    max,
    disabled,
    testId,
    onChange,
}: {
    id: string;
    label: string;
    value: number | null;
    max: number;
    disabled: boolean;
    testId: string;
    onChange: (pixels: number) => void;
}) {
    const [draft, setDraft] = useState<string | null>(null);
    const pixels = draft === null ? NaN : Math.round(Number.parseFloat(draft));
    const invalid = draft !== null && !(pixels >= 1 && pixels <= max);
    return (
        <div className="min-w-0 flex-1 space-y-1">
            <Label htmlFor={id} className="block text-xs font-normal text-muted-foreground">
                {label}
            </Label>
            <UnitInput
                id={id}
                unit="px"
                inputMode="numeric"
                className="h-8 aria-[invalid=true]:border-destructive"
                min={1}
                max={max}
                step={1}
                value={draft ?? value ?? ''}
                disabled={disabled}
                aria-invalid={invalid || undefined}
                data-testid={testId}
                onChange={(event) => {
                    setDraft(event.target.value);
                    const next = Math.round(Number.parseFloat(event.target.value));
                    if (next >= 1 && next <= max) onChange(next);
                }}
                onBlur={() => {
                    if (invalid && Number.isFinite(pixels)) onChange(pixels);
                    setDraft(null);
                }}
            />
        </div>
    );
}

interface ResizeTarget {
    /** The image size it was chosen for; another size starts at 100% again. */
    source: ImageDimensions;
    width: number;
    height: number;
    percent: number;
}

export const ImageResizePanel: React.FC<Props> = ({
    imageDimensions,
    disabled = false,
    onApply,
}) => {
    const { t, i18n } = useTranslation('workspace');
    const idBase = useId();
    const [target, setTarget] = useState<ResizeTarget | null>(null);
    const [working, setWorking] = useState(false);
    const [mode, setModeState] = useState<ResizeMode>(loadResizeMode);
    const setMode = (next: ResizeMode) => {
        setModeState(next);
        saveResizeMode(next);
    };

    const { pixelSize, ditherLineWidth: lineWidth } = useBuildSettings().settings;
    // The size chosen with Match the nozzle and the print width it had, also after Apply.
    const [matched, setMatched] = useState<{
        width: number;
        height: number;
        printWidth: number;
    } | null>(null);
    // One pixel per printed line; null when the pixels are already at least that wide, or will be
    // once Pixel size follows the size applied last.
    const alreadyMatched =
        matched?.width === imageDimensions?.width && matched?.height === imageDimensions?.height;
    const lineSize =
        imageDimensions && pixelSize < lineWidth && !alreadyMatched
            ? resizeDimensionsForLineWidth(
                  imageDimensions.width,
                  imageDimensions.height,
                  pixelSize,
                  lineWidth
              )
            : null;
    const mm = (value: number, digits: number) =>
        formatTrimmed(value, digits, i18n.resolvedLanguage);

    const chosen =
        target &&
        imageDimensions &&
        target.source.width === imageDimensions.width &&
        target.source.height === imageDimensions.height
            ? target
            : null;
    const size = chosen ?? imageDimensions;
    const percent = chosen?.percent ?? DEFAULT_IMAGE_RESIZE_PERCENT;
    const noDimensionChange =
        !imageDimensions ||
        !chosen ||
        (chosen.width >= imageDimensions.width && chosen.height >= imageDimensions.height);
    const applyDisabled = disabled || working || noDimensionChange;
    const allDefault = percent === DEFAULT_IMAGE_RESIZE_PERCENT;
    const isLineSize =
        !!lineSize && chosen?.width === lineSize.width && chosen.height === lineSize.height;
    const showMatched =
        matched?.width === size?.width && matched?.height === size?.height && pixelSize < lineWidth;

    const commitPercent = (value: number) => {
        if (!imageDimensions) return;
        const { width, height } = imageDimensions;
        setTarget({
            source: imageDimensions,
            ...calculateImageResizeDimensions(width, height, clampImageResizePercent(value)),
        });
    };
    const commitSide = (side: 'width' | 'height', pixels: number) => {
        if (!imageDimensions) return;
        const { width, height } = imageDimensions;
        setTarget({
            source: imageDimensions,
            ...resizeDimensionsForSide(width, height, side, pixels),
        });
    };
    const matchLineWidth = () => {
        if (!imageDimensions || !lineSize) return;
        setTarget({ source: imageDimensions, ...lineSize });
        setMatched({
            width: lineSize.width,
            height: lineSize.height,
            printWidth: imageDimensions.opaqueWidth * pixelSize,
        });
    };

    const handleApply = async () => {
        if (applyDisabled || !chosen) return;
        setWorking(true);
        try {
            await onApply({ width: chosen.width, height: chosen.height }, mode);
            // Undo brings the old size back; it starts at 100% again too.
            setTarget(null);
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
                    onClick={() => setTarget(null)}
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
                            {/* A typed size can land between two whole percents. */}
                            {percent.toLocaleString(i18n.resolvedLanguage, {
                                maximumFractionDigits: 1,
                            })}
                            %
                        </span>
                    </div>
                    <Slider
                        id="image-resize-percent-slider"
                        data-testid="image-resize-percent-slider"
                        aria-label={t('imageResizePanel.resizePercentage')}
                        min={MIN_IMAGE_RESIZE_PERCENT}
                        max={MAX_IMAGE_RESIZE_PERCENT}
                        step={1}
                        value={[Math.max(MIN_IMAGE_RESIZE_PERCENT, percent)]}
                        onValueChange={(value) => commitPercent(value[0])}
                        className="w-full"
                        disabled={working}
                    />
                    <div className="flex items-end gap-2">
                        <SideField
                            id={`${idBase}-width`}
                            label={t('imageResizePanel.width')}
                            value={size?.width ?? null}
                            max={imageDimensions?.width ?? 1}
                            disabled={working || !imageDimensions}
                            testId="image-resize-width"
                            onChange={(pixels) => commitSide('width', pixels)}
                        />
                        <span aria-hidden className="pb-1.5 text-sm text-muted-foreground">
                            ×
                        </span>
                        <SideField
                            id={`${idBase}-height`}
                            label={t('imageResizePanel.height')}
                            value={size?.height ?? null}
                            max={imageDimensions?.height ?? 1}
                            disabled={working || !imageDimensions}
                            testId="image-resize-height"
                            onChange={(pixels) => commitSide('height', pixels)}
                        />
                    </div>
                </div>

                <div className="flex items-center gap-1.5">
                    <span className="text-sm font-medium">{t('imageResizePanel.matchNozzle')}</span>
                    <InfoTip label={t('imageResizePanel.matchNozzle')}>
                        {t('imageResizePanel.matchNozzleHint', { size: mm(lineWidth, 3) })}
                    </InfoTip>
                    <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className={cn(
                            'ml-auto h-7 px-2.5 text-xs tabular-nums',
                            isLineSize && 'border-primary bg-primary/10 text-primary'
                        )}
                        aria-pressed={isLineSize}
                        disabled={working || !lineSize}
                        onClick={matchLineWidth}
                        data-testid="image-resize-match-nozzle"
                    >
                        <span className="sr-only">{t('imageResizePanel.matchNozzle')}: </span>
                        {lineSize
                            ? t('canvasPreview.imageDimensions', {
                                  width: lineSize.width,
                                  height: lineSize.height,
                              })
                            : t('imageResizePanel.matchNozzleFits')}
                    </Button>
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

                <p
                    className="flex flex-wrap items-center justify-center gap-x-2 text-[13px] tabular-nums text-muted-foreground"
                    data-testid="image-resize-summary"
                >
                    <span data-testid="image-resize-current">
                        {!imageDimensions
                            ? t('imageResizePanel.noImage')
                            : noDimensionChange
                              ? t('canvasPreview.imageDimensions', {
                                    width: imageDimensions.width,
                                    height: imageDimensions.height,
                                })
                              : `${imageDimensions.width} × ${imageDimensions.height}`}
                    </span>
                    {chosen && !noDimensionChange && (
                        <>
                            <span aria-hidden>→</span>
                            <span className="sr-only">{t('imageResizePanel.afterResize')}</span>
                            <span className="font-semibold text-foreground">
                                {t('canvasPreview.imageDimensions', {
                                    width: chosen.width,
                                    height: chosen.height,
                                })}
                            </span>
                        </>
                    )}
                </p>

                {matched && showMatched && (
                    <div
                        role="status"
                        data-testid="image-resize-keep-size"
                        className="flex items-start gap-2 rounded-md border border-primary/40 bg-primary/10 p-2.5 text-xs text-foreground"
                    >
                        <Info className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 text-primary" />
                        <span>
                            {t('imageResizePanel.matchNozzleKeepSize', {
                                width: mm(matched.printWidth, 1),
                                size: mm(lineWidth, 3),
                            })}
                        </span>
                    </div>
                )}

                <Button
                    onClick={handleApply}
                    data-testid="image-resize-apply"
                    disabled={applyDisabled}
                    className="w-full bg-primary hover:bg-primary/90 text-primary-foreground font-semibold transition-all duration-200 shadow-md hover:shadow-lg active:scale-95 gap-1.5"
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
