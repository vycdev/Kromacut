import { useTranslation } from 'react-i18next';
import { i18n } from '@/lib/i18n';
import { translateMessage } from '@/lib/runtimeMessages';
import { messageCode } from '@/lib/messageCode';
import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { Check, X } from 'lucide-react';
import { swatchTextColor } from '../lib/colorUtils';

import {
    buildPaletteProofTargetPreview,
    paletteProofRgbKey,
    paletteProofTargetImageSize,
    paletteProofTargetKeyAt,
} from '../lib/paletteProofTargetImage';
import {
    paletteProofTargetMappingsForMode,
    type PaletteProofTargetColorMode,
} from '../lib/paletteProof';
import type { FinalStackTargetMappingSnapshot } from '../types/appearance';
import type { MessageCode } from '../types';

interface PaletteProofImageTargetPickerProps {
    imageCanvas: HTMLCanvasElement;
    targets: readonly FinalStackTargetMappingSnapshot[];
    targetColorMode: PaletteProofTargetColorMode;
    selectedTargetIds: readonly string[];
    maximumSelected: number;
    onToggleTarget: (targetId: string) => void;
}

function formatUsagePercent(usageWeight: number): string {
    const percent = usageWeight * 100;
    if (percent === 0) return '0%';
    return new Intl.NumberFormat(i18n.resolvedLanguage, {
        style: 'percent',
        maximumFractionDigits: percent >= 10 ? 0 : 1,
    }).format(usageWeight);
}

export default function PaletteProofImageTargetPicker({
    imageCanvas,
    targets,
    targetColorMode,
    selectedTargetIds,
    maximumSelected,
    onToggleTarget,
}: PaletteProofImageTargetPickerProps) {
    const { t } = useTranslation('calibration');
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const sourcePixelsRef = useRef<ImageData | null>(null);
    const [imageSize, setImageSize] = useState({ width: 0, height: 0 });
    const [loadError, setLoadError] = useState<MessageCode | null>(null);
    const [selectionMessage, setSelectionMessage] = useState<MessageCode | null>(null);

    const selectableTargets = useMemo(
        () => paletteProofTargetMappingsForMode(targets, targetColorMode),
        [targetColorMode, targets]
    );
    const displayRgbBySourceKey = useMemo(
        () =>
            new Map(
                targets.map((target) => [
                    paletteProofRgbKey(...target.targetColor.rgb),
                    targetColorMode === 'fitted'
                        ? target.predictedColor.rgb
                        : target.targetColor.rgb,
                ])
            ),
        [targetColorMode, targets]
    );
    const targetByDisplayRgbKey = useMemo(
        () =>
            new Map(
                selectableTargets.map((target) => [
                    paletteProofRgbKey(...target.targetColor.rgb),
                    target,
                ])
            ),
        [selectableTargets]
    );
    const targetById = useMemo(
        () => new Map(selectableTargets.map((target) => [target.id, target])),
        [selectableTargets]
    );
    const selectedTargets = useMemo(
        () =>
            selectedTargetIds
                .map((targetId) => targetById.get(targetId))
                .filter((target): target is FinalStackTargetMappingSnapshot => Boolean(target)),
        [selectedTargetIds, targetById]
    );
    const selectedRgbKeys = useMemo(
        () =>
            new Set(selectedTargets.map((target) => paletteProofRgbKey(...target.targetColor.rgb))),
        [selectedTargets]
    );

    useEffect(() => {
        setLoadError(null);
        setSelectionMessage(null);
        sourcePixelsRef.current = null;
        setImageSize({ width: 0, height: 0 });

        try {
            const size = paletteProofTargetImageSize(imageCanvas.width, imageCanvas.height);
            const samplingCanvas = document.createElement('canvas');
            samplingCanvas.width = size.width;
            samplingCanvas.height = size.height;
            const context = samplingCanvas.getContext('2d', { willReadFrequently: true });
            if (!context) {
                setLoadError(messageCode('calibration:runtime.imagePreparationFailed'));
                return;
            }
            context.imageSmoothingEnabled = false;
            context.clearRect(0, 0, size.width, size.height);
            context.drawImage(imageCanvas, 0, 0, size.width, size.height);
            sourcePixelsRef.current = context.getImageData(0, 0, size.width, size.height);
            setImageSize(size);
        } catch {
            setLoadError(messageCode('calibration:runtime.imageReadFailed'));
        }
    }, [imageCanvas]);

    useEffect(() => {
        const canvas = canvasRef.current;
        const source = sourcePixelsRef.current;
        if (!canvas || !source || imageSize.width === 0 || imageSize.height === 0) return;
        canvas.width = imageSize.width;
        canvas.height = imageSize.height;
        const context = canvas.getContext('2d');
        if (!context) return;
        const highlighted = buildPaletteProofTargetPreview(
            source.data,
            displayRgbBySourceKey,
            selectedRgbKeys
        );
        const output = context.createImageData(source.width, source.height);
        output.data.set(highlighted);
        context.putImageData(output, 0, 0);
    }, [displayRgbBySourceKey, imageSize, selectedRgbKeys]);

    const toggleTarget = (target: FinalStackTargetMappingSnapshot) => {
        const isSelected = selectedTargetIds.includes(target.id);
        if (!isSelected && selectedTargetIds.length >= maximumSelected) {
            setSelectionMessage(
                messageCode('calibration:runtime.targetLimit', { count: maximumSelected })
            );
            return;
        }
        const color = target.targetColor.hex.toLowerCase();
        setSelectionMessage(
            isSelected
                ? messageCode('calibration:runtime.colorRemoved', { color })
                : targetColorMode === 'fitted'
                  ? messageCode('calibration:runtime.fittedColorSelected', { color })
                  : messageCode('calibration:runtime.imageColorSelected', { color })
        );
        onToggleTarget(target.id);
    };

    const handleCanvasClick = (event: MouseEvent<HTMLCanvasElement>) => {
        const canvas = event.currentTarget;
        const source = sourcePixelsRef.current;
        if (!source) return;
        const bounds = canvas.getBoundingClientRect();
        const x = ((event.clientX - bounds.left) / bounds.width) * source.width;
        const y = ((event.clientY - bounds.top) / bounds.height) * source.height;
        const sourceRgbKey = paletteProofTargetKeyAt(
            source.data,
            source.width,
            source.height,
            x,
            y
        );
        const displayRgb =
            sourceRgbKey === null ? undefined : displayRgbBySourceKey.get(sourceRgbKey);
        const target = displayRgb
            ? targetByDisplayRgbKey.get(paletteProofRgbKey(...displayRgb))
            : undefined;
        if (!target) {
            setSelectionMessage(messageCode('calibration:runtime.outsidePalette'));
            return;
        }
        toggleTarget(target);
    };

    return (
        <div className="space-y-2">
            <div className="relative flex min-h-36 items-center justify-center overflow-hidden rounded-md border border-border/70 bg-muted/30 p-1">
                {imageSize.width > 0 && (
                    <canvas
                        ref={canvasRef}
                        className="block h-auto max-h-[52vh] w-auto max-w-full cursor-crosshair rounded-sm [image-rendering:pixelated]"
                        onClick={handleCanvasClick}
                        role="img"
                        aria-label={t('picker.processedImageTargetSelectorClickAnImageRegion')}
                        data-testid="palette-proof-target-image"
                    />
                )}
                {imageSize.width === 0 && !loadError && (
                    <p className="text-xs text-muted-foreground">
                        {t('picker.loadingProcessedImage')}
                    </p>
                )}
                {loadError && (
                    <p className="text-xs text-destructive">{translateMessage(loadError)}</p>
                )}
            </div>
            <p className="text-xs text-muted-foreground sm:text-[9px]">
                {selectedTargetIds.length > 0
                    ? t('picker.selectedColorsStayBrightAllOtherImageColors')
                    : t(
                          targetColorMode === 'fitted'
                              ? 'picker.selectFittedRegion'
                              : 'picker.selectImageRegion'
                      )}
            </p>
            <div className="space-y-1">
                <p className="text-xs font-medium text-foreground sm:text-[9px]">
                    {t('picker.chooseByColor')}
                    <span className="ml-1 font-normal text-muted-foreground">
                        {t('picker.keyboardAccessible')}
                    </span>
                </p>
                <div
                    className="grid max-h-29 grid-cols-2 gap-1 overflow-y-auto rounded-md border border-border/70 bg-muted/20 p-1 sm:max-h-24 sm:grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))]"
                    role="group"
                    aria-label={t('picker.availableImageTargetColors')}
                >
                    {selectableTargets.map((target) => {
                        const selected = selectedTargetIds.includes(target.id);
                        const disabled = !selected && selectedTargetIds.length >= maximumSelected;
                        const hex = target.targetColor.hex.toLowerCase();
                        return (
                            <button
                                key={target.id}
                                type="button"
                                className="flex h-8 items-center justify-between gap-0.5 rounded border border-foreground/30 px-2 text-xs font-semibold shadow-sm outline-none ring-offset-background aria-pressed:px-1 aria-pressed:ring-1 aria-pressed:ring-foreground aria-pressed:ring-offset-1 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-40 sm:text-[9px]"
                                style={{
                                    backgroundColor: target.targetColor.hex,
                                    color: swatchTextColor(target.targetColor.rgb),
                                }}
                                onClick={() => toggleTarget(target)}
                                aria-label={t(
                                    selected ? 'picker.removeColor' : 'picker.selectColor',
                                    {
                                        color: hex,
                                        usage: formatUsagePercent(target.usageWeight),
                                    }
                                )}
                                aria-pressed={selected}
                                disabled={disabled}
                                data-available-target-id={target.id}
                            >
                                {selected && <Check className="size-3 shrink-0" aria-hidden />}
                                <span>{hex}</span>
                                <span className="opacity-75">
                                    {formatUsagePercent(target.usageWeight)}
                                </span>
                            </button>
                        );
                    })}
                </div>
            </div>
            <div
                className="flex min-h-8 flex-wrap items-center gap-1.5"
                aria-live="polite"
                data-testid="palette-proof-selected-targets"
            >
                {selectedTargets.length === 0 ? (
                    <span className="text-xs text-muted-foreground sm:text-[10px]">
                        {t('picker.noImageColorsSelectedAllTargetsWillBe')}
                    </span>
                ) : (
                    selectedTargets.map((target) => (
                        <button
                            key={target.id}
                            type="button"
                            className="inline-flex h-7 items-center gap-1.5 rounded border border-foreground/60 px-2 text-[11px] font-semibold shadow-sm sm:text-[9px]"
                            style={{
                                backgroundColor: target.targetColor.hex,
                                color: swatchTextColor(target.targetColor.rgb),
                            }}
                            onClick={() => onToggleTarget(target.id)}
                            aria-label={t('picker.removeSelected', {
                                color: target.targetColor.hex.toLowerCase(),
                            })}
                            data-selected-target-id={target.id}
                        >
                            {target.targetColor.hex.toLowerCase()}
                            <span className="opacity-75">
                                {formatUsagePercent(target.usageWeight)}
                            </span>
                            <X className="h-3 w-3" />
                        </button>
                    ))
                )}
            </div>
            {selectionMessage && (
                <p className="text-xs text-muted-foreground sm:text-[9px]">
                    {translateMessage(selectionMessage)}
                </p>
            )}
        </div>
    );
}
