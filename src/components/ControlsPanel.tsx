import { useTranslation } from 'react-i18next';
import React, { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { NumberInput } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { CollapsibleCard, DirtyDot } from '@/components/CollapsibleCard';
import { Check, Info, Loader, RotateCcw } from 'lucide-react';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { PALETTES } from '../data/palettes';
import { SUPPLIER_PALETTES } from '../data/supplierFilaments';
import type { MergedPalette } from '../hooks/usePaletteManager';
import type { CustomPalette } from '../types';
import { PaletteManager } from './PaletteManager';
import { isNotablePaletteGap, type PaletteGap } from '../lib/paletteMapping';

interface Props {
    finalColors: number;
    onFinalColorsChange: (n: number) => void;
    algorithm: string;
    setAlgorithm: (a: string) => void;
    onApply: () => Promise<void> | void;
    disabled: boolean;
    selectedPalette: string;
    onPaletteSelect: (id: string, size: number) => void;
    applying?: boolean;
    /** "Keep detail" for fixed palettes. */
    keepDetail: boolean;
    onKeepDetailChange: (on: boolean) => void;
    /** Gap measured by the last Apply with the selected palette, while its image is shown. */
    paletteGap: PaletteGap | null;
    onReset?: () => void;
    // Palette manager props
    allPalettes: MergedPalette[];
    customPalettes: CustomPalette[];
    importFeedback: string | null;
    importInputRef: React.RefObject<HTMLInputElement | null>;
    onCreatePalette: (
        name: string,
        colors: string[],
        disabledColors?: number[],
        colorNames?: string[]
    ) => void;
    onUpdatePalette: (
        id: string,
        patch: {
            name?: string;
            colors?: string[];
            disabledColors?: number[];
            colorNames?: string[];
        }
    ) => void;
    onClonePalette: (id: string) => void;
    onDeletePalette: (id: string) => void;
    onExportPalette: (id: string) => void;
    onImportPaletteFile: (e: React.ChangeEvent<HTMLInputElement>) => void;
    paletteEditorOpen: boolean;
    onPaletteEditorOpenChange: (open: boolean) => void;
}

export const ControlsPanel: React.FC<Props> = ({
    finalColors,
    onFinalColorsChange,
    algorithm,
    setAlgorithm,
    onApply,
    disabled,
    selectedPalette,
    onPaletteSelect,
    applying = false,
    keepDetail,
    onKeepDetailChange,
    paletteGap,
    onReset,
    allPalettes,
    customPalettes,
    importFeedback,
    importInputRef,
    onCreatePalette,
    onUpdatePalette,
    onClonePalette,
    onDeletePalette,
    onExportPalette,
    onImportPaletteFile,
    paletteEditorOpen,
    onPaletteEditorOpenChange,
}) => {
    const { t } = useTranslation('workspace');
    // Local state for relaxed typing
    const [localColors, setLocalColors] = useState(finalColors);

    // Custom palettes as merged entries so counts reflect enabled colors only
    const customEntries = allPalettes.filter((p) => p.custom);

    // Sync from parent props
    useEffect(() => {
        setLocalColors(finalColors);
    }, [finalColors]);

    // Keep detail only shows (and only applies) with a fixed palette.
    const allDefault = finalColors === 16 && algorithm === 'kmeans' && selectedPalette === 'auto';
    const gapPercent = paletteGap ? Math.round(paletteGap.share * 100) : 0;
    const gapMessages = {
        dark: t('controlsPanel.paletteGap.dark', { percent: gapPercent }),
        light: t('controlsPanel.paletteGap.light', { percent: gapPercent }),
        gray: t('controlsPanel.paletteGap.gray', { percent: gapPercent }),
        brown: t('controlsPanel.paletteGap.brown', { percent: gapPercent }),
        red: t('controlsPanel.paletteGap.red', { percent: gapPercent }),
        orange: t('controlsPanel.paletteGap.orange', { percent: gapPercent }),
        yellow: t('controlsPanel.paletteGap.yellow', { percent: gapPercent }),
        green: t('controlsPanel.paletteGap.green', { percent: gapPercent }),
        blue: t('controlsPanel.paletteGap.blue', { percent: gapPercent }),
        purple: t('controlsPanel.paletteGap.purple', { percent: gapPercent }),
        pink: t('controlsPanel.paletteGap.pink', { percent: gapPercent }),
    };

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
                    <button
                        type="button"
                        onClick={onReset}
                        disabled={allDefault}
                        title={t('controlsPanel.resetQuantizationSettingsToDefault')}
                        aria-label={t('controlsPanel.resetQuantizationSettings')}
                        className="h-7 w-7 flex-shrink-0 flex items-center justify-center rounded-md text-muted-foreground hover:text-amber-600 hover:bg-amber-600/15 transition-colors disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent disabled:hover:text-muted-foreground select-none cursor-pointer"
                    >
                        <RotateCcw className="w-4 h-4" />
                    </button>
                )
            }
        >
            <div className="space-y-4">
                <div className="space-y-4">
                    <div className="space-y-2">
                        <Label htmlFor="palette-select" className="font-medium">
                            {t('controlsPanel.palette')}
                        </Label>
                        <Select
                            value={selectedPalette}
                            onValueChange={(paletteId) => {
                                const palette = allPalettes.find((p) => p.id === paletteId);
                                if (palette) {
                                    onPaletteSelect(paletteId, palette.size);
                                }
                            }}
                        >
                            <SelectTrigger id="palette-select">
                                <SelectValue placeholder={t('controlsPanel.selectAPalette')} />
                            </SelectTrigger>
                            <SelectContent className="max-h-48 w-[var(--radix-select-trigger-width)] overflow-y-auto">
                                {PALETTES.map((p) => (
                                    <SelectItem key={p.id} value={p.id}>
                                        <div className="flex items-center gap-2">
                                            <span>
                                                {p.id === 'auto'
                                                    ? t('controlsPanel.auto')
                                                    : t('controlsPanel.colorCount', {
                                                          count: p.size,
                                                      })}
                                            </span>
                                            {p.id !== 'auto' && (
                                                <div className="flex gap-1">
                                                    {p.colors
                                                        .slice(0, 5)
                                                        .map((c: string, i: number) => (
                                                            <div
                                                                key={i}
                                                                className="rounded border border-border/70 cursor-pointer hover:border-primary hover:shadow-md transition-all duration-200 hover:scale-110 select-none"
                                                                style={{
                                                                    background: c,
                                                                    width: '15px',
                                                                    height: '15px',
                                                                    aspectRatio: '1',
                                                                }}
                                                            />
                                                        ))}
                                                    {p.colors.length > 5 && (
                                                        <div className="text-xs text-muted-foreground">
                                                            +{p.colors.length - 5}
                                                        </div>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    </SelectItem>
                                ))}
                                {SUPPLIER_PALETTES.length > 0 && (
                                    <>
                                        <div className="px-2 py-1.5 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider select-none border-t border-border/50 mt-1 pt-2">
                                            {t('controlsPanel.supplierPalettes')}
                                        </div>
                                        <div className="px-2 pb-1.5 text-[9px] leading-snug whitespace-normal text-muted-foreground/70 select-none">
                                            {t(
                                                'controlsPanel.unofficialReferencePalettesOfFilamentColorNamesAndHex'
                                            )}
                                        </div>
                                        {SUPPLIER_PALETTES.map((p) => (
                                            <SelectItem key={p.id} value={p.id}>
                                                <div className="flex min-w-0 items-center gap-2">
                                                    <span className="truncate">
                                                        {p.label} ({p.size})
                                                    </span>
                                                    <div className="flex shrink-0 gap-1">
                                                        {p.colors
                                                            .slice(0, 5)
                                                            .map((c: string, i: number) => (
                                                                <div
                                                                    key={i}
                                                                    title={
                                                                        p.colorNames?.[i]
                                                                            ? `${p.colorNames[i]} (${c})`
                                                                            : c
                                                                    }
                                                                    className="rounded border border-border/70 select-none"
                                                                    style={{
                                                                        background: c,
                                                                        width: '15px',
                                                                        height: '15px',
                                                                        aspectRatio: '1',
                                                                    }}
                                                                />
                                                            ))}
                                                        {p.colors.length > 5 && (
                                                            <div className="text-xs text-muted-foreground">
                                                                +{p.colors.length - 5}
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                            </SelectItem>
                                        ))}
                                    </>
                                )}
                                {customEntries.length > 0 && (
                                    <>
                                        <div className="px-2 py-1.5 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider select-none border-t border-border/50 mt-1 pt-2">
                                            {t('controlsPanel.customPalettes')}
                                        </div>
                                        {customEntries.map((cp) => (
                                            <SelectItem key={cp.id} value={cp.id}>
                                                <div className="flex items-center gap-2">
                                                    <span>
                                                        {cp.label} (
                                                        {cp.totalColors !== undefined &&
                                                        cp.totalColors > cp.size
                                                            ? `${cp.size}/${cp.totalColors}`
                                                            : cp.size}
                                                        )
                                                    </span>
                                                    <div className="flex gap-1">
                                                        {cp.colors
                                                            .slice(0, 5)
                                                            .map((c: string, i: number) => (
                                                                <div
                                                                    key={i}
                                                                    title={
                                                                        cp.colorNames?.[i]
                                                                            ? `${cp.colorNames[i]} (${c})`
                                                                            : c
                                                                    }
                                                                    className="rounded border border-border/70 select-none"
                                                                    style={{
                                                                        background: c,
                                                                        width: '15px',
                                                                        height: '15px',
                                                                        aspectRatio: '1',
                                                                    }}
                                                                />
                                                            ))}
                                                        {cp.colors.length > 5 && (
                                                            <div className="text-xs text-muted-foreground">
                                                                +{cp.colors.length - 5}
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                            </SelectItem>
                                        ))}
                                    </>
                                )}
                            </SelectContent>
                        </Select>
                        <PaletteManager
                            customPalettes={customPalettes}
                            allPalettes={allPalettes}
                            selectedPalette={selectedPalette}
                            importFeedback={importFeedback}
                            importInputRef={importInputRef}
                            onCreatePalette={onCreatePalette}
                            onUpdatePalette={onUpdatePalette}
                            onClonePalette={onClonePalette}
                            onDeletePalette={onDeletePalette}
                            onExportPalette={onExportPalette}
                            onImportFile={onImportPaletteFile}
                            dialogOpen={paletteEditorOpen}
                            onDialogOpenChange={onPaletteEditorOpenChange}
                        />
                    </div>
                    {selectedPalette !== 'auto' && (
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
                    {selectedPalette !== 'auto' && isNotablePaletteGap(paletteGap) && (
                        <div
                            role="status"
                            data-testid="palette-gap-note"
                            className="flex items-start gap-2 rounded-md border border-primary/40 bg-primary/10 p-2.5 text-xs text-foreground"
                        >
                            <Info className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 text-primary" />
                            <span>
                                {paletteGap.tone
                                    ? gapMessages[paletteGap.tone]
                                    : t('controlsPanel.paletteGap.any', { percent: gapPercent })}
                            </span>
                        </div>
                    )}
                    <div className="space-y-2">
                        <div className="flex justify-between items-center">
                            <Label htmlFor="final-colors" className="font-medium">
                                {t('controlsPanel.numberOfColors')}
                            </Label>
                        </div>
                        <NumberInput
                            id="final-colors"
                            min={2}
                            max={256}
                            value={localColors}
                            // With a named palette selected the palette determines the
                            // color count, so the input (and its min-2 clamp, which would
                            // fight one-color palettes) is disabled.
                            disabled={selectedPalette !== 'auto'}
                            title={
                                selectedPalette !== 'auto'
                                    ? t('controlsPanel.determinedByTheSelectedPalette')
                                    : undefined
                            }
                            onChange={(e) => {
                                const v = Number(e.target.value);
                                if (!Number.isNaN(v)) {
                                    setLocalColors(v);
                                }
                            }}
                            onBlur={() => {
                                // clamp and commit on blur
                                const clamped = Math.max(2, Math.min(256, localColors));
                                setLocalColors(clamped);
                                onFinalColorsChange(clamped);
                            }}
                        />
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="algorithm" className="font-medium">
                            {t('controlsPanel.algorithm')}
                        </Label>
                        <Select value={algorithm} onValueChange={setAlgorithm}>
                            <SelectTrigger id="algorithm">
                                <SelectValue placeholder={t('controlsPanel.selectAlgorithm')} />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="none">
                                    {t('controlsPanel.nonePostprocessOnly')}
                                </SelectItem>
                                <SelectItem value="posterize">
                                    {t('controlsPanel.posterize')}
                                </SelectItem>
                                <SelectItem value="median-cut">
                                    {t('controlsPanel.medianCut')}
                                </SelectItem>
                                <SelectItem value="kmeans">{t('controlsPanel.kMeans')}</SelectItem>
                                <SelectItem value="wu">{t('controlsPanel.wu')}</SelectItem>
                                <SelectItem value="octree">{t('controlsPanel.octree')}</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>
                </div>
                <Button
                    onClick={onApply}
                    data-testid="quantize-apply"
                    disabled={disabled || applying}
                    className="w-full bg-green-600 hover:bg-green-700 text-white font-semibold disabled:bg-green-600/50 disabled:cursor-not-allowed transition-all duration-200 shadow-md hover:shadow-lg active:scale-95 gap-1.5"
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

export default ControlsPanel;
