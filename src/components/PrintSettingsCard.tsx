import { useTranslation } from 'react-i18next';
import { translateRuntimeMessage } from '../lib/runtimeMessages';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { CollapsibleCard, DirtyDot } from '@/components/CollapsibleCard';
import { Input, NumberInput } from '@/components/ui/input';
import {
    Select,
    SelectTrigger,
    SelectValue,
    SelectContent,
    SelectItem,
} from '@/components/ui/select';
import type { SmoothMeshingStrength } from '../types';
import { RotateCcw } from 'lucide-react';
import { InfoTip } from '@/components/ui/info-tip';
import { cn } from '@/lib/utils';

interface PrintSettingsCardProps {
    layerHeight: number;
    slicerFirstLayerHeight: number;
    pixelSize: number;
    effectiveLineWidth: number;
    modelSizeEstimate?: { width: number; height: number; depth: number } | null;
    smoothMeshingStrength: SmoothMeshingStrength;
    onLayerHeightChange: (v: number) => void;
    onSlicerFirstLayerHeightChange: (v: number) => void;
    onPixelSizeChange: (v: number) => void;
    onEffectiveLineWidthChange: (v: number) => void;
    onSmoothMeshingStrengthChange: (v: SmoothMeshingStrength) => void;
    onReset: () => void;
    allDefault?: boolean;
}

interface DraftNumberInput {
    value: string;
    error: string;
    onChange: (value: string) => void;
    onFocus: () => void;
    onBlur: () => void;
}

function formatDraftNumber(value: number) {
    if (!Number.isFinite(value)) return '';
    return Number(value.toFixed(4)).toString();
}

function parseDraftNumber(value: string) {
    const normalized = value.trim().replace(',', '.');
    if (normalized === '' || normalized === '.' || normalized === '-' || normalized === '-.') {
        return undefined;
    }

    const parsed = Number(normalized);
    return Number.isFinite(parsed) ? parsed : undefined;
}

function formatModelDimension(value: number) {
    if (!Number.isFinite(value)) return '0.0';
    return value.toFixed(1);
}

function fieldInputClass(error: string | undefined, paddingRight: string) {
    return cn('h-9', paddingRight, error && 'border-red-500 focus-visible:ring-red-500');
}

/** Label above, unit as a muted suffix inside the field, error below. */
function SettingField({
    id,
    label,
    unit,
    error,
    children,
}: {
    id: string;
    label: string;
    unit: string;
    error?: string;
    children: ReactNode;
}) {
    return (
        <div className="min-w-0 space-y-1.5">
            <label htmlFor={id} className="block text-xs font-medium text-muted-foreground">
                {label}
                <span className="sr-only"> ({unit})</span>
            </label>
            <div className="relative">
                {children}
                <span
                    aria-hidden="true"
                    className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground"
                >
                    {unit}
                </span>
            </div>
            {error && (
                <span id={`${id}-error`} className="block text-xs text-red-500">
                    {translateRuntimeMessage(error)}
                </span>
            )}
        </div>
    );
}

function useDraftNumberInput(
    value: number,
    onCommit: (value: number) => void,
    options: { min: number; max: number }
): DraftNumberInput {
    const [draft, setDraft] = useState(() => formatDraftNumber(value));
    const [focused, setFocused] = useState(false);

    useEffect(() => {
        if (!focused) {
            setDraft(formatDraftNumber(value));
        }
    }, [focused, value]);

    const parsedDraft = parseDraftNumber(draft);
    const error =
        parsedDraft === undefined
            ? ''
            : parsedDraft < options.min
              ? `Minimum value is ${options.min}`
              : parsedDraft > options.max
                ? `Maximum value is ${options.max}`
                : '';

    return {
        value: draft,
        error,
        onChange: (nextDraft) => {
            setDraft(nextDraft);
            const parsed = parseDraftNumber(nextDraft);
            if (parsed !== undefined && parsed >= options.min && parsed <= options.max) {
                onCommit(parsed);
            }
        },
        onFocus: () => setFocused(true),
        onBlur: () => {
            setFocused(false);
            const parsed = parseDraftNumber(draft);
            const fallback = Number.isFinite(value) ? value : options.min;
            const committed =
                parsed === undefined
                    ? Math.max(options.min, Math.min(options.max, fallback))
                    : Math.max(options.min, Math.min(options.max, parsed));

            onCommit(committed);
            setDraft(formatDraftNumber(committed));
        },
    };
}

export default function PrintSettingsCard({
    layerHeight,
    slicerFirstLayerHeight,
    pixelSize,
    effectiveLineWidth,
    modelSizeEstimate,
    smoothMeshingStrength,
    onLayerHeightChange,
    onSlicerFirstLayerHeightChange,
    onPixelSizeChange,
    onEffectiveLineWidthChange,
    onSmoothMeshingStrengthChange,
    onReset,
    allDefault = false,
}: PrintSettingsCardProps) {
    const { t } = useTranslation('printing');
    const idPrefix = useId();
    const [lineWidthDraft, setLineWidthDraft] = useState(() => effectiveLineWidth.toString());
    useEffect(() => {
        setLineWidthDraft(effectiveLineWidth.toString());
    }, [effectiveLineWidth]);

    const pixelSizeInput = useDraftNumberInput(pixelSize, onPixelSizeChange, {
        min: 0.01,
        max: 10,
    });
    const layerHeightInput = useDraftNumberInput(layerHeight, onLayerHeightChange, {
        min: 0.01,
        max: 10,
    });
    const firstLayerHeightInput = useDraftNumberInput(
        slicerFirstLayerHeight,
        onSlicerFirstLayerHeightChange,
        {
            min: 0,
            max: 10,
        }
    );

    // Actionable: the build uses a thicker first layer than entered.
    const firstLayerRaised = !firstLayerHeightInput.error && slicerFirstLayerHeight < layerHeight;

    return (
        <CollapsibleCard
            id="print-settings"
            title={t('printSettingsCard.3DPrintSettings')}
            subtitle={t('printSettingsCard.configureYourPrintingParameters')}
            collapsedSummary={
                !allDefault ? (
                    <DirtyDot title={t('printSettingsCard.printSettingsModified')} />
                ) : undefined
            }
            actions={
                <button
                    type="button"
                    onClick={onReset}
                    disabled={allDefault}
                    title={t('printSettingsCard.resetPrintSettingsToDefault')}
                    aria-label={t('printSettingsCard.resetPrintSettings')}
                    className="h-7 w-7 flex-shrink-0 flex items-center justify-center rounded-md text-muted-foreground hover:text-amber-600 hover:bg-amber-600/15 transition-colors disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent disabled:hover:text-muted-foreground select-none cursor-pointer"
                >
                    <RotateCcw className="w-4 h-4" />
                </button>
            }
        >
            <div className="@container space-y-3">
                {/* Pixel size | Line width, then Layer height | First layer.
                    One column when the sidebar is narrower than about 360px. */}
                <div
                    className="grid grid-cols-1 gap-x-3 gap-y-3 @min-[18rem]:grid-cols-2"
                    data-testid="print-settings-grid"
                >
                    <SettingField
                        id={`${idPrefix}-pixel-size`}
                        label={t('printSettingsCard.pixelSize')}
                        unit="mm/px"
                        error={pixelSizeInput.error}
                    >
                        <Input
                            id={`${idPrefix}-pixel-size`}
                            data-testid="print-pixel-size"
                            type="text"
                            inputMode="decimal"
                            value={pixelSizeInput.value}
                            aria-invalid={pixelSizeInput.error ? true : undefined}
                            aria-describedby={
                                pixelSizeInput.error ? `${idPrefix}-pixel-size-error` : undefined
                            }
                            className={fieldInputClass(pixelSizeInput.error, 'pr-14')}
                            onChange={(e) => pixelSizeInput.onChange(e.target.value)}
                            onFocus={pixelSizeInput.onFocus}
                            onBlur={pixelSizeInput.onBlur}
                        />
                    </SettingField>

                    <SettingField
                        id="effective-line-width"
                        label={t('printSettingsCard.lineWidth')}
                        unit="mm"
                    >
                        <NumberInput
                            id="effective-line-width"
                            data-testid="print-effective-line-width"
                            min={0.1}
                            max={2}
                            step={0.01}
                            value={lineWidthDraft}
                            onChange={(event) => setLineWidthDraft(event.target.value)}
                            onBlur={() => {
                                const parsed = parseFloat(lineWidthDraft);
                                if (Number.isNaN(parsed)) {
                                    setLineWidthDraft(effectiveLineWidth.toString());
                                    return;
                                }
                                const value = Math.max(0.1, Math.min(2, parsed));
                                onEffectiveLineWidthChange(value);
                                setLineWidthDraft(value.toString());
                            }}
                            onKeyDown={(event) => {
                                if (event.key === 'Enter') event.currentTarget.blur();
                            }}
                            className={fieldInputClass('', 'pr-10')}
                        />
                    </SettingField>

                    <SettingField
                        id={`${idPrefix}-layer-height`}
                        label={t('printSettingsCard.layerHeight')}
                        unit="mm"
                        error={layerHeightInput.error}
                    >
                        <Input
                            id={`${idPrefix}-layer-height`}
                            data-testid="print-layer-height"
                            type="text"
                            inputMode="decimal"
                            value={layerHeightInput.value}
                            aria-invalid={layerHeightInput.error ? true : undefined}
                            aria-describedby={
                                layerHeightInput.error
                                    ? `${idPrefix}-layer-height-error`
                                    : undefined
                            }
                            className={fieldInputClass(layerHeightInput.error, 'pr-10')}
                            onChange={(e) => layerHeightInput.onChange(e.target.value)}
                            onFocus={layerHeightInput.onFocus}
                            onBlur={layerHeightInput.onBlur}
                        />
                    </SettingField>

                    <SettingField
                        id={`${idPrefix}-first-layer`}
                        label={t('printSettingsCard.firstLayer')}
                        unit="mm"
                        error={firstLayerHeightInput.error}
                    >
                        <Input
                            id={`${idPrefix}-first-layer`}
                            data-testid="print-first-layer-height"
                            type="text"
                            inputMode="decimal"
                            value={firstLayerHeightInput.value}
                            aria-invalid={firstLayerHeightInput.error ? true : undefined}
                            aria-describedby={
                                firstLayerHeightInput.error
                                    ? `${idPrefix}-first-layer-error`
                                    : firstLayerRaised
                                      ? `${idPrefix}-first-layer-raised`
                                      : undefined
                            }
                            className={fieldInputClass(firstLayerHeightInput.error, 'pr-10')}
                            onChange={(e) => firstLayerHeightInput.onChange(e.target.value)}
                            onFocus={firstLayerHeightInput.onFocus}
                            onBlur={firstLayerHeightInput.onBlur}
                        />
                    </SettingField>
                </div>

                {firstLayerRaised && (
                    <p
                        id={`${idPrefix}-first-layer-raised`}
                        className="text-xs text-muted-foreground"
                        data-testid="print-first-layer-raised"
                    >
                        {t('printSettingsCard.firstLayerRaised', {
                            height: formatDraftNumber(layerHeight),
                        })}
                    </p>
                )}

                {modelSizeEstimate && (
                    <p
                        className="text-xs text-muted-foreground"
                        data-testid="print-model-size"
                        title={t('printSettingsCard.estimatedModelSizeBeforeBuilding')}
                    >
                        {t('printSettingsCard.modelSize', {
                            width: formatModelDimension(modelSizeEstimate.width),
                            height: formatModelDimension(modelSizeEstimate.height),
                            depth: formatModelDimension(modelSizeEstimate.depth),
                        })}
                    </p>
                )}

                {/* Smooth Meshing */}
                <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                        <label
                            htmlFor="smooth-meshing"
                            className="text-sm font-medium text-foreground"
                        >
                            {t('printSettingsCard.smoothMeshing')}
                        </label>
                        <InfoTip label={t('printSettingsCard.aboutSmoothMeshing')}>
                            {t('printSettingsCard.smoothingHelp')}
                        </InfoTip>
                    </div>
                    <Select
                        value={smoothMeshingStrength}
                        onValueChange={(value) =>
                            onSmoothMeshingStrengthChange(value as SmoothMeshingStrength)
                        }
                    >
                        <SelectTrigger
                            id="smooth-meshing"
                            data-testid="print-smooth-meshing"
                            aria-label={t('printSettingsCard.smoothMeshing')}
                            className="w-36 shrink-0"
                        >
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="none">
                                {t('printSettingsCard.smoothingNone')}
                            </SelectItem>
                            <SelectItem value="minimal">
                                {t('printSettingsCard.smoothingMinimal')}
                            </SelectItem>
                            <SelectItem value="medium">
                                {t('printSettingsCard.smoothingMedium')}
                            </SelectItem>
                            <SelectItem value="aggressive">
                                {t('printSettingsCard.smoothingAggressive')}
                            </SelectItem>
                        </SelectContent>
                    </Select>
                </div>
            </div>
        </CollapsibleCard>
    );
}
