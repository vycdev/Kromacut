import { useTranslation } from 'react-i18next';
import React, { useState } from 'react';
import { Pipette, Plus } from 'lucide-react';
import { HexColorPickerBody } from '@/components/ui/localized-color-picker';
import { Button } from '@/components/ui/button';
import { segmentClass } from '@/components/ui/segmented';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { BORDER_WIDTH_MAX, BORDER_WIDTH_MIN } from '../lib/shapeBorder';
import { normalizeBorderHex, type BorderToolState } from '../hooks/useBorderTool';
import { ShapeEdgeOptionsShell } from './RoundEdgesToolOptions';

interface Props {
    border: BorderToolState;
    disabled: boolean;
    onCancel: () => void;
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
    options: Array<{ value: T; label: string }>;
    onChange: (value: T) => void;
    testId: string;
    disabled: boolean;
}) {
    return (
        <div
            className="flex gap-1 rounded-md bg-muted p-1"
            role="group"
            aria-label={label}
            data-testid={testId}
        >
            {options.map((option) => (
                <Button
                    key={option.value}
                    type="button"
                    size="sm"
                    variant="ghost"
                    className={segmentClass(
                        value === option.value,
                        'h-6 flex-1 px-2 text-xs max-[22rem]:px-1'
                    )}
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
    const chips = border.chipColors;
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
                : border.status === 'applyFailed'
                  ? t('projects.actionFailed')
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
        <ShapeEdgeOptionsShell
            testIdPrefix="border-tool"
            containerTestId="border-tool-options"
            title={t('borderTool.title')}
            slider={{
                value: prefs.width,
                min: BORDER_WIDTH_MIN,
                max: BORDER_WIDTH_MAX,
                label: t('borderTool.width'),
                testId: 'border-tool-width',
                onChange: border.setWidth,
            }}
            status={status}
            failed={border.status === 'failed'}
            onRetry={border.retry}
            cancelLabel={t('borderTool.cancel')}
            applyLabel={t('borderTool.apply')}
            disabled={disabled}
            applying={border.applying}
            canApply={border.canApply}
            onCancel={onCancel}
            onApply={() => void border.apply()}
        >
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
                        <HexColorPickerBody
                            title={t('borderTool.otherColor')}
                            color={draft}
                            onPickerChange={setDraft}
                            onHexChange={setDraft}
                            hexLabel={t('previewActions.hex')}
                            hexTestId="border-tool-hex"
                            paletteColors={border.imageColors}
                            paletteLabel={t('previewActions.imageColors')}
                            paletteChipLabel={(hex) => t('previewActions.useColor', { color: hex })}
                        />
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
        </ShapeEdgeOptionsShell>
    );
};
