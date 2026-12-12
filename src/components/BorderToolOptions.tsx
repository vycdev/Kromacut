import { useTranslation } from 'react-i18next';
import React, { useState } from 'react';
import { Check, Loader, Pipette, Plus, X } from 'lucide-react';
import { HexColorPicker } from '@/components/ui/localized-color-picker';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { BORDER_WIDTH_MAX, BORDER_WIDTH_MIN } from '../lib/shapeBorder';
import {
    BORDER_CHIP_COUNT,
    normalizeBorderHex,
    type BorderToolState,
} from '../hooks/useBorderTool';

interface Props {
    border: BorderToolState;
    disabled: boolean;
    onCancel: () => void;
}

interface SegmentOption<T extends string> {
    value: T;
    label: string;
}

function Segmented<T extends string>({
    label,
    value,
    options,
    onChange,
    testId,
    disabled,
}: {
    label: string;
    value: T;
    options: SegmentOption<T>[];
    onChange: (value: T) => void;
    testId: string;
    disabled: boolean;
}) {
    return (
        <div
            className="flex gap-1 rounded-md bg-muted/40 p-1"
            role="group"
            aria-label={label}
            data-testid={testId}
        >
            {options.map((option) => (
                <Button
                    key={option.value}
                    type="button"
                    size="sm"
                    variant={value === option.value ? 'default' : 'ghost'}
                    className="h-6 flex-1 px-2 text-xs"
                    aria-pressed={value === option.value}
                    disabled={disabled}
                    onClick={() => onChange(option.value)}
                    data-testid={`${testId}-${option.value}`}
                >
                    {option.label}
                </Button>
            ))}
        </div>
    );
}

/** The Border tool's options row under the 2D preview toolbar. */
export const BorderToolOptions: React.FC<Props> = ({ border, disabled, onCancel }) => {
    const { t, i18n } = useTranslation('workspace');
    const [popoverOpen, setPopoverOpen] = useState(false);
    const [draft, setDraft] = useState(border.color ?? '#000000');
    const { prefs } = border;
    const chips = border.imageColors.slice(0, BORDER_CHIP_COUNT);
    // A chosen image color past the chips shows in the "+" button instead.
    const colorInChips = !!border.color && chips.includes(border.color);
    const number = new Intl.NumberFormat(i18n.resolvedLanguage);

    const status =
        border.status === 'noColor'
            ? t('borderTool.chooseColor')
            : border.status === 'tooLarge' && border.grownSize
              ? t('borderTool.tooLarge', {
                    size: `${border.grownSize.to.width}×${border.grownSize.to.height}`,
                    max: `${border.maxSide}×${border.maxSide}`,
                })
              : border.status === 'failed'
                ? t('borderTool.previewFailed')
                : border.status === 'computing'
                  ? t('borderTool.computing')
                  : border.status === 'nothing'
                    ? t('borderTool.nothing')
                    : border.grownSize
                      ? t('borderTool.grows', {
                            pixels: number.format(border.changedPixels),
                            from: `${border.grownSize.from.width}×${border.grownSize.from.height}`,
                            to: `${border.grownSize.to.width}×${border.grownSize.to.height}`,
                        })
                      : t('borderTool.changes', { pixels: number.format(border.changedPixels) });

    return (
        <div
            className="flex w-[25rem] max-w-full flex-col gap-2.5 p-2.5 rounded-md border border-border/40 bg-card shadow-md text-left"
            data-testid="border-tool-options"
            role="group"
            aria-label={t('borderTool.title')}
        >
            <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-foreground">
                    {t('borderTool.title')}
                </span>
                <span className="flex-1" />
                <Slider
                    value={[prefs.width]}
                    min={BORDER_WIDTH_MIN}
                    max={BORDER_WIDTH_MAX}
                    step={1}
                    onValueChange={([v]) => border.setWidth(v)}
                    aria-label={t('borderTool.width')}
                    className="w-32 cursor-pointer"
                    data-testid="border-tool-width"
                    disabled={disabled}
                />
                <div className="flex-shrink-0 px-2.5 py-1 rounded-full bg-primary/10 text-primary text-xs font-mono font-semibold whitespace-nowrap">
                    {t('previewActions.pixelSize', { size: prefs.width })}
                </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5" data-testid="border-tool-colors">
                <span className="mr-1 text-xs text-muted-foreground">{t('borderTool.color')}</span>
                {chips.map((hex) => (
                    <button
                        key={hex}
                        type="button"
                        title={hex}
                        aria-label={t('previewActions.useColor', { color: hex })}
                        aria-pressed={border.color === hex}
                        disabled={disabled}
                        onClick={() => border.setColor(hex)}
                        className={`h-6 w-6 rounded-md border border-border shadow-sm cursor-pointer transition-transform hover:scale-110 disabled:cursor-not-allowed ${
                            border.color === hex
                                ? 'ring-2 ring-ring ring-offset-1 ring-offset-background'
                                : ''
                        }`}
                        style={{ backgroundColor: hex }}
                        data-testid="border-tool-color-chip"
                    />
                ))}
                <Button
                    type="button"
                    size="icon"
                    variant={border.picking ? 'default' : 'outline'}
                    className="h-6 w-6"
                    title={t('borderTool.pickFromImage')}
                    aria-label={t('borderTool.pickFromImage')}
                    aria-pressed={border.picking}
                    disabled={disabled}
                    onClick={() => border.setPicking(!border.picking)}
                    data-testid="border-tool-pick"
                >
                    <Pipette className="h-3.5 w-3.5" />
                </Button>
                <Popover
                    open={popoverOpen}
                    onOpenChange={(open) => {
                        setPopoverOpen(open);
                        if (open) setDraft(border.color ?? '#000000');
                        else if (normalizeBorderHex(draft) && draft !== border.color)
                            border.setColor(draft);
                    }}
                >
                    <PopoverTrigger asChild>
                        <button
                            type="button"
                            title={t('borderTool.otherColor')}
                            aria-label={
                                border.color && !colorInChips
                                    ? `${t('borderTool.otherColor')}: ${border.color}`
                                    : t('borderTool.otherColor')
                            }
                            aria-pressed={!!border.color && !colorInChips}
                            disabled={disabled}
                            className={`h-6 w-6 flex items-center justify-center rounded-md border border-border text-muted-foreground shadow-sm cursor-pointer hover:text-foreground disabled:cursor-not-allowed ${
                                border.color && !colorInChips
                                    ? 'ring-2 ring-ring ring-offset-1 ring-offset-background'
                                    : ''
                            }`}
                            style={
                                border.color && !colorInChips
                                    ? { backgroundColor: border.color }
                                    : undefined
                            }
                            data-testid="border-tool-other-color"
                        >
                            {(!border.color || colorInChips) && <Plus className="h-3.5 w-3.5" />}
                        </button>
                    </PopoverTrigger>
                    <PopoverContent
                        className="w-auto p-3"
                        align="end"
                        onEscapeKeyDown={(e) => e.stopPropagation()}
                    >
                        <div className="space-y-3">
                            <h4 className="font-medium text-sm">{t('borderTool.otherColor')}</h4>
                            <HexColorPicker color={draft} onChange={setDraft} />
                            {border.imageColors.length > 0 && (
                                <div className="space-y-1.5">
                                    <span className="text-xs text-muted-foreground">
                                        {t('previewActions.imageColors')}
                                    </span>
                                    <div className="grid grid-cols-8 gap-1.5 max-h-24 overflow-y-auto pr-1">
                                        {border.imageColors.map((hex) => (
                                            <button
                                                key={hex}
                                                type="button"
                                                title={hex}
                                                aria-label={t('previewActions.useColor', {
                                                    color: hex,
                                                })}
                                                onClick={() => setDraft(hex)}
                                                className="w-5 h-5 rounded-full border border-border shadow-sm cursor-pointer transition-transform hover:scale-110"
                                                style={{ backgroundColor: hex }}
                                            />
                                        ))}
                                    </div>
                                </div>
                            )}
                            <div className="flex gap-2 items-center">
                                <span className="text-xs text-muted-foreground">
                                    {t('previewActions.hex')}
                                </span>
                                <Input
                                    value={draft}
                                    onChange={(e) => setDraft(e.target.value)}
                                    className="h-7 text-xs font-mono"
                                    data-testid="border-tool-hex"
                                />
                            </div>
                        </div>
                    </PopoverContent>
                </Popover>
            </div>
            {border.color && !border.isImageColor && (
                <p className="text-[11px] leading-snug text-amber-600" role="note">
                    {t('borderTool.newColorNote')}
                </p>
            )}

            <div className="grid grid-cols-[auto_1fr] items-center gap-x-2 gap-y-1.5">
                <span className="text-xs text-muted-foreground">{t('borderTool.position')}</span>
                <Segmented
                    label={t('borderTool.position')}
                    value={prefs.position}
                    onChange={border.setPosition}
                    testId="border-tool-position"
                    disabled={disabled || border.applying}
                    options={[
                        { value: 'outside', label: t('borderTool.outside') },
                        { value: 'inside', label: t('borderTool.inside') },
                        { value: 'center', label: t('borderTool.centered') },
                    ]}
                />
                <span className="text-xs text-muted-foreground">{t('borderTool.corners')}</span>
                <Segmented
                    label={t('borderTool.corners')}
                    value={prefs.corners}
                    onChange={border.setCorners}
                    testId="border-tool-corners"
                    disabled={disabled || border.applying}
                    options={[
                        { value: 'round', label: t('borderTool.round') },
                        { value: 'square', label: t('borderTool.square') },
                    ]}
                />
            </div>
            <div className="flex items-center gap-2">
                <Switch
                    id="border-tool-holes"
                    checked={prefs.holes}
                    onCheckedChange={border.setHoles}
                    disabled={disabled}
                    data-testid="border-tool-holes"
                />
                <Label htmlFor="border-tool-holes" className="cursor-pointer text-xs font-normal">
                    {t('borderTool.holes')}
                </Label>
            </div>

            <div className="flex items-center gap-2 border-t border-border/40 pt-2">
                <p
                    className="flex-1 text-[11px] leading-snug text-muted-foreground"
                    aria-live="polite"
                    data-testid="border-tool-status"
                >
                    {status}
                    {border.status === 'failed' && (
                        <>
                            {' '}
                            <button
                                type="button"
                                onClick={border.retry}
                                className="font-medium text-primary hover:underline cursor-pointer"
                            >
                                {t('colorCleanup.retry')}
                            </button>
                        </>
                    )}
                </p>
                <Button
                    size="icon"
                    title={t('borderTool.cancel')}
                    aria-label={t('borderTool.cancel')}
                    onClick={onCancel}
                    disabled={border.applying}
                    className="h-8 w-8 bg-destructive hover:bg-destructive/80 text-destructive-foreground"
                    data-testid="border-tool-cancel"
                >
                    <X className="w-4 h-4" />
                </Button>
                <Button
                    size="icon"
                    title={t('borderTool.apply')}
                    aria-label={t('borderTool.apply')}
                    onClick={() => void border.apply()}
                    disabled={disabled || !border.canApply}
                    className="h-8 w-8 bg-green-600 hover:bg-green-700 text-white disabled:opacity-50"
                    data-testid="border-tool-apply"
                >
                    {border.applying ? (
                        <Loader className="w-4 h-4 animate-spin" />
                    ) : (
                        <Check className="w-4 h-4" />
                    )}
                </Button>
            </div>
        </div>
    );
};

export default BorderToolOptions;
