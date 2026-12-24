import { useTranslation } from 'react-i18next';
import React, { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { NumberInput } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { CollapsibleCard, DirtyDot, ResetButton } from '@/components/CollapsibleCard';
import { Check, Info, Loader } from 'lucide-react';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import type { PaletteManagerState } from '../hooks/usePaletteManager';
import { PaletteManager } from './PaletteManager';
import { PalettePicker } from './PalettePicker';
import { AlgorithmCompareDialog } from './AlgorithmCompareDialog';
import { isNotablePaletteGap, type PaletteGap } from '../lib/paletteMapping';

interface Props {
    finalColors: number;
    onFinalColorsChange: (n: number) => void;
    algorithm: string;
    setAlgorithm: (a: string) => void;
    /** Applies with the chosen algorithm, or with `algorithm`. */
    onApply: (chosenAlgorithm?: string) => Promise<void> | void;
    /** The image Apply reads, for comparing the algorithms on it. */
    compareImage: HTMLCanvasElement | null;
    disabled: boolean;
    /** The enabled colors of the checked palettes, combined; [] is Auto. */
    checkedPaletteColors: string[];
    applying?: boolean;
    /** "Keep detail" for fixed palettes. */
    keepDetail: boolean;
    onKeepDetailChange: (on: boolean) => void;
    /** Gap measured by the last Apply with the selected palette, while its image is shown. */
    paletteGap: PaletteGap | null;
    onReset?: () => void;
    paletteManager: PaletteManagerState;
    /** The image's colors, most used first, for a new palette; [] without an image. */
    imageColors: string[];
    paletteEditorOpen: boolean;
    onPaletteEditorOpenChange: (open: boolean) => void;
}

const ALGORITHM_OPTIONS = [
    ['none', 'nonePostprocessOnly'],
    ['posterize', 'posterize'],
    ['median-cut', 'medianCut'],
    ['kmeans', 'kMeans'],
    ['wu', 'wu'],
    ['octree', 'octree'],
] as const;

export const ControlsPanel: React.FC<Props> = ({
    finalColors,
    onFinalColorsChange,
    algorithm,
    setAlgorithm,
    onApply,
    compareImage,
    disabled,
    checkedPaletteColors,
    applying = false,
    keepDetail,
    onKeepDetailChange,
    paletteGap,
    onReset,
    paletteManager,
    imageColors,
    paletteEditorOpen,
    onPaletteEditorOpenChange,
}) => {
    const { t } = useTranslation('workspace');
    const [localColors, setLocalColors] = useState(finalColors);
    useEffect(() => setLocalColors(finalColors), [finalColors]);

    const missingPalettes = paletteManager.missingSuppliers.length > 0;
    const fixedPalette = missingPalettes || checkedPaletteColors.length > 0;
    const allDefault = finalColors === 16 && algorithm === 'kmeans' && !fixedPalette;
    const gapPercent = paletteGap ? Math.round(paletteGap.share * 100) : 0;

    return (
        <CollapsibleCard
            id="quantization"
            title={t('controlsPanel.quantizationSettings')}
            subtitle={t('controlsPanel.configurePaletteAndReduceColors')}
            collapsedSummary={
                applying ? (
                    <Loader
                        className="w-4 h-4 animate-spin text-muted-foreground"
                        aria-label={t('controlsPanel.applyingQuantization')}
                    />
                ) : !allDefault ? (
                    <DirtyDot title={t('controlsPanel.quantizationSettingsModified')} />
                ) : undefined
            }
            actions={
                onReset && (
                    <ResetButton
                        onClick={onReset}
                        disabled={allDefault}
                        title={t('controlsPanel.resetQuantizationSettingsToDefault')}
                        ariaLabel={t('controlsPanel.resetQuantizationSettings')}
                    />
                )
            }
        >
            <div className="space-y-4">
                <div className="space-y-4">
                    <div className="space-y-2">
                        <Label htmlFor="palette-select" className="font-medium">
                            {t('controlsPanel.palette')}
                        </Label>
                        <PaletteManager
                            picker={
                                <PalettePicker
                                    id="palette-select"
                                    allPalettes={paletteManager.allPalettes}
                                    selectedPaletteIds={paletteManager.selectedPaletteIds}
                                    checkedPaletteColors={checkedPaletteColors}
                                    onSelectionChange={paletteManager.setSelectedPaletteIds}
                                />
                            }
                            paletteManager={paletteManager}
                            imageColors={imageColors}
                            dialogOpen={paletteEditorOpen}
                            onDialogOpenChange={onPaletteEditorOpenChange}
                        />
                    </div>
                    {fixedPalette && (
                        <div className="space-y-1">
                            <div className="flex items-center justify-between gap-3">
                                <Label htmlFor="keep-detail" className="cursor-pointer font-medium">
                                    {t('controlsPanel.keepDetail')}
                                </Label>
                                <Switch
                                    id="keep-detail"
                                    data-testid="quantize-keep-detail"
                                    aria-describedby="keep-detail-description"
                                    checked={keepDetail}
                                    onCheckedChange={onKeepDetailChange}
                                />
                            </div>
                            <p
                                id="keep-detail-description"
                                className="text-xs text-muted-foreground"
                            >
                                {t('controlsPanel.keepDetailDescription')}
                            </p>
                        </div>
                    )}
                    {fixedPalette && isNotablePaletteGap(paletteGap) && (
                        <div
                            role="status"
                            data-testid="palette-gap-note"
                            className="flex items-start gap-2 rounded-md border border-primary/40 bg-primary/10 p-2.5 text-xs text-foreground"
                        >
                            <Info className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 text-primary" />
                            <span>
                                {t(
                                    paletteGap.tone
                                        ? `controlsPanel.paletteGap.${paletteGap.tone}`
                                        : 'controlsPanel.paletteGap.any',
                                    { percent: gapPercent }
                                )}
                            </span>
                        </div>
                    )}
                    {!fixedPalette && (
                        <div className="space-y-2">
                            <Label htmlFor="final-colors" className="font-medium">
                                {t('controlsPanel.numberOfColors')}
                            </Label>
                            <NumberInput
                                id="final-colors"
                                min={2}
                                max={256}
                                value={localColors}
                                onChange={(e) => {
                                    const v = Number(e.target.value);
                                    if (!Number.isNaN(v)) setLocalColors(v);
                                }}
                                onBlur={() => {
                                    const clamped = Math.max(2, Math.min(256, localColors));
                                    setLocalColors(clamped);
                                    onFinalColorsChange(clamped);
                                }}
                            />
                        </div>
                    )}
                    <div className="space-y-2">
                        <Label htmlFor="algorithm" className="font-medium">
                            {t('controlsPanel.algorithm')}
                        </Label>
                        <div className="flex gap-2">
                            <Select value={algorithm} onValueChange={setAlgorithm}>
                                <SelectTrigger id="algorithm" className="min-w-0 flex-1">
                                    <SelectValue placeholder={t('controlsPanel.selectAlgorithm')} />
                                </SelectTrigger>
                                <SelectContent className="w-[var(--radix-select-trigger-width)]">
                                    {ALGORITHM_OPTIONS.map(([value, key]) => (
                                        <SelectItem
                                            key={value}
                                            value={value}
                                            description={t(`controlsPanel.algorithmHint.${key}`)}
                                        >
                                            {t(`controlsPanel.${key}`)}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                            <AlgorithmCompareDialog
                                image={compareImage}
                                options={ALGORITHM_OPTIONS.map(([value, key]) => ({
                                    value,
                                    label: t(`controlsPanel.${key}`),
                                }))}
                                algorithm={algorithm}
                                settings={{
                                    finalColors,
                                    selectedPaletteIds: paletteManager.selectedPaletteIds,
                                    customPalettes: paletteManager.customPalettes,
                                    keepDetail,
                                }}
                                disabled={disabled || applying || missingPalettes}
                                onUse={(chosen) => {
                                    setAlgorithm(chosen);
                                    void onApply(chosen);
                                }}
                            />
                        </div>
                    </div>
                </div>
                <Button
                    onClick={() => void onApply()}
                    data-testid="quantize-apply"
                    disabled={disabled || applying || missingPalettes}
                    className="w-full bg-primary hover:bg-primary/90 text-primary-foreground font-semibold disabled:bg-primary/50 disabled:cursor-not-allowed transition-all duration-200 shadow-md hover:shadow-lg active:scale-95 gap-1.5"
                >
                    {applying ? (
                        <Loader className="w-4 h-4 animate-spin" />
                    ) : (
                        <Check className="w-4 h-4" />
                    )}
                    <span>{applying ? t('controlsPanel.applying') : t('controlsPanel.apply')}</span>
                </Button>
            </div>
        </CollapsibleCard>
    );
};
