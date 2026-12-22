import { useTranslation } from 'react-i18next';
import { formatFixed, localizeDecimal } from '../lib/numberFormat';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { CollapsibleCard, DirtyDot, ResetButton } from '@/components/CollapsibleCard';
import { Input, NumberInput } from '@/components/ui/input';
import {
    Select,
    SelectTrigger,
    SelectValue,
    SelectContent,
    SelectItem,
} from '@/components/ui/select';
import type { FilamentSwaps, SmoothMeshingStrength } from '../types';
import { useBuildSettings } from '../hooks/useBuildSettings';
import { arePrintSettingsDefault, DEFAULT_EFFECTIVE_LINE_WIDTH } from '../lib/printSettingsStorage';
import { effectiveFilamentSwaps, needsFilamentChanger } from '../lib/swapPauses';
import { InfoTip } from '@/components/ui/info-tip';
import { cn } from '@/lib/utils';
import { PrintProfileRow } from './PrintProfileRow';

interface PrintSettingsCardProps {
    modelSizeEstimate?: { width: number; height: number; depth: number } | null;
    /** Print settings and the line width back to their defaults, with the color heights. */
    onReset: () => void;
}

interface DraftNumberInput {
    value: string;
    error: string;
    onChange: (value: string) => void;
    onFocus: () => void;
    onBlur: () => void;
}

function formatDraftNumber(value: number, language?: string) {
    if (!Number.isFinite(value)) return '';
    return localizeDecimal(Number(value.toFixed(4)).toString(), language);
}

function parseDraftNumber(value: string) {
    const normalized = value.trim().replace(',', '.');
    if (normalized === '' || normalized === '.' || normalized === '-' || normalized === '-.') {
        return undefined;
    }

    const parsed = Number(normalized);
    return Number.isFinite(parsed) ? parsed : undefined;
}

function formatModelDimension(value: number, language?: string, decimals = 1) {
    return formatFixed(Number.isFinite(value) ? value : 0, decimals, language);
}

function fieldInputClass(error: string | undefined, paddingRight: string) {
    return cn(
        'h-9 @max-[18rem]:pl-2',
        paddingRight,
        error && 'border-red-500 focus-visible:ring-red-500'
    );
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
                    className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground @max-[18rem]:right-2"
                >
                    {unit}
                </span>
            </div>
            {error && (
                <span id={`${id}-error`} className="block text-xs text-red-500">
                    {error}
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
    const { t, i18n } = useTranslation('printing');
    const language = i18n.resolvedLanguage;
    const [draft, setDraft] = useState(() => formatDraftNumber(value, language));
    const [focused, setFocused] = useState(false);

    useEffect(() => {
        if (!focused) {
            setDraft(formatDraftNumber(value, language));
        }
    }, [focused, value, language]);

    const parsedDraft = parseDraftNumber(draft);
    const error =
        parsedDraft === undefined
            ? ''
            : parsedDraft < options.min
              ? t('runtime.minimumValue', { minimum: options.min })
              : parsedDraft > options.max
                ? t('runtime.maximumValue', { maximum: options.max })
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
            setDraft(formatDraftNumber(committed, language));
        },
    };
}

function DraftSettingField({
    id,
    testId,
    label,
    unit,
    paddingRight = 'pr-10',
    extraDescribedBy,
    input,
}: {
    id: string;
    testId: string;
    label: string;
    unit: string;
    paddingRight?: string;
    extraDescribedBy?: string;
    input: DraftNumberInput;
}) {
    return (
        <SettingField id={id} label={label} unit={unit} error={input.error}>
            <Input
                id={id}
                data-testid={testId}
                type="text"
                inputMode="decimal"
                value={input.value}
                aria-invalid={input.error ? true : undefined}
                aria-describedby={input.error ? `${id}-error` : extraDescribedBy}
                className={fieldInputClass(input.error, paddingRight)}
                onChange={(e) => input.onChange(e.target.value)}
                onFocus={input.onFocus}
                onBlur={input.onBlur}
            />
        </SettingField>
    );
}

export default function PrintSettingsCard({ modelSizeEstimate, onReset }: PrintSettingsCardProps) {
    const { t, i18n } = useTranslation('printing');
    const { settings, actions } = useBuildSettings();
    const {
        layerHeight,
        slicerFirstLayerHeight,
        pixelSize,
        ditherLineWidth: effectiveLineWidth,
        smoothMeshingStrength,
        filamentSwaps,
        printProfile,
    } = settings;
    const {
        setLayerHeight: onLayerHeightChange,
        setSlicerFirstLayerHeight: onSlicerFirstLayerHeightChange,
        setPixelSize: onPixelSizeChange,
        setDitherLineWidth: onEffectiveLineWidthChange,
        setSmoothMeshingStrength: onSmoothMeshingStrengthChange,
        setFilamentSwaps: onFilamentSwapsChange,
    } = actions;
    const allDefault =
        effectiveLineWidth === DEFAULT_EFFECTIVE_LINE_WIDTH &&
        arePrintSettingsDefault({
            layerHeight,
            slicerFirstLayerHeight,
            pixelSize,
            smoothMeshingStrength,
            filamentSwaps,
            printProfile,
        });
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
                <ResetButton
                    onClick={onReset}
                    disabled={allDefault}
                    title={t('printSettingsCard.resetPrintSettingsToDefault')}
                    ariaLabel={t('printSettingsCard.resetPrintSettings')}
                />
            }
        >
            <div className="@container space-y-3">
                <PrintProfileRow />
                {/* Keep the pairs together down to a 320px phone. */}
                <div
                    className="grid grid-cols-1 items-end gap-3 @min-[15.5rem]:grid-cols-2 @max-[18rem]:gap-x-2"
                    data-testid="print-settings-grid"
                >
                    <DraftSettingField
                        id={`${idPrefix}-pixel-size`}
                        testId="print-pixel-size"
                        label={t('printSettingsCard.pixelSize')}
                        unit="mm/px"
                        paddingRight="pr-14"
                        input={pixelSizeInput}
                    />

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

                    <DraftSettingField
                        id={`${idPrefix}-layer-height`}
                        testId="print-layer-height"
                        label={t('printSettingsCard.layerHeight')}
                        unit="mm"
                        input={layerHeightInput}
                    />

                    <DraftSettingField
                        id={`${idPrefix}-first-layer`}
                        testId="print-first-layer-height"
                        label={t('printSettingsCard.firstLayer')}
                        unit="mm"
                        extraDescribedBy={
                            firstLayerRaised ? `${idPrefix}-first-layer-raised` : undefined
                        }
                        input={firstLayerHeightInput}
                    />
                </div>

                {firstLayerRaised && (
                    <p
                        id={`${idPrefix}-first-layer-raised`}
                        className="text-xs text-muted-foreground"
                        data-testid="print-first-layer-raised"
                    >
                        {t('printSettingsCard.firstLayerRaised', {
                            height: formatDraftNumber(layerHeight, i18n.resolvedLanguage),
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
                            width: formatModelDimension(
                                modelSizeEstimate.width,
                                i18n.resolvedLanguage
                            ),
                            height: formatModelDimension(
                                modelSizeEstimate.height,
                                i18n.resolvedLanguage
                            ),
                            depth: formatModelDimension(
                                modelSizeEstimate.depth,
                                i18n.resolvedLanguage,
                                2
                            ),
                        })}
                    </p>
                )}

                {/* Smooth Meshing */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                        <label
                            htmlFor="smooth-meshing"
                            className="text-sm font-medium text-foreground"
                        >
                            {t('printSettingsCard.smoothMeshing')}
                        </label>
                        <InfoTip
                            label={t('printSettingsCard.aboutSmoothMeshing')}
                            guide="3d-mode#smooth-meshing"
                        >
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
                            className="ml-auto w-36 shrink-0"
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

                {/* Filament swaps */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                        <label
                            htmlFor="filament-swaps"
                            className="text-sm font-medium text-foreground"
                        >
                            {t('printSettingsCard.filamentSwaps')}
                        </label>
                        <InfoTip
                            label={t('printSettingsCard.aboutFilamentSwaps')}
                            guide="generating-exporting-output#pauses-for-swaps-by-hand"
                        >
                            {t('printSettingsCard.filamentSwapsHelp')}
                        </InfoTip>
                    </div>
                    <Select
                        value={effectiveFilamentSwaps(settings)}
                        disabled={needsFilamentChanger(settings)}
                        onValueChange={(value) => onFilamentSwapsChange(value as FilamentSwaps)}
                    >
                        <SelectTrigger
                            id="filament-swaps"
                            data-testid="print-filament-swaps"
                            aria-label={t('printSettingsCard.filamentSwaps')}
                            className="ml-auto w-36 shrink-0"
                        >
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="automatic">
                                {t('printSettingsCard.swapsAutomatic')}
                            </SelectItem>
                            <SelectItem value="by-hand">
                                {t('printSettingsCard.swapsByHand')}
                            </SelectItem>
                        </SelectContent>
                    </Select>
                </div>
            </div>
        </CollapsibleCard>
    );
}
