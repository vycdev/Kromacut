import React, { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { NumberInput } from '@/components/ui/input';
import { Slider } from '@/components/ui/slider';
import { ResetButton } from '@/components/CollapsibleCard';

/**
 * One line per slider: name, slider, value. The value column keeps its width, so a slider never
 * moves while it is dragged. A narrow panel puts the slider below. Adjustments and Dedither
 * share it.
 */
export const SliderRows: React.FC<{ children: React.ReactNode }> = ({ children }) => (
    <div className="@container">
        <div className="space-y-4 @min-[20rem]:grid @min-[20rem]:grid-cols-[fit-content(8.5rem)_minmax(0,1fr)_auto] @min-[20rem]:items-center @min-[20rem]:gap-x-3 @min-[20rem]:gap-y-1.5 @min-[20rem]:space-y-0">
            {children}
        </div>
    </div>
);

/** A heading over the slider rows that follow it. */
export const SliderRowHeading: React.FC<{ children: React.ReactNode }> = ({ children }) => (
    <h4 className="col-span-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground [&:not(:first-child)]:mt-6 @min-[20rem]:[&:not(:first-child)]:mt-2.5">
        {children}
    </h4>
);

interface ValueFieldProps {
    label: string;
    unit?: string;
    min: number;
    max: number;
    step: number;
    value: number;
    modified: boolean;
    disabled?: boolean;
    testId?: string;
    /** A typed value in range, before it is confirmed: moves the slider only. */
    onPreview: (value: number) => void;
    /** Enter, or leaving the field. `changed` is false when the value it opened with is back. */
    onDone: (value: number, changed: boolean) => void;
}

/** The value at the end of a slider row: click it and type. It looks like text until then. */
function ValueField({
    label,
    unit,
    min,
    max,
    step,
    value,
    modified,
    disabled,
    testId,
    onPreview,
    onDone,
}: ValueFieldProps) {
    const [draft, setDraft] = useState<string | null>(null);
    const openedWith = useRef(value);
    const decimals = (String(step).split('.')[1] ?? '').length;
    const snap = (n: number) =>
        Number((Math.round(Math.max(min, Math.min(max, n)) / step) * step).toFixed(decimals));
    const typed = draft === null ? NaN : Number.parseFloat(draft);
    const invalid = draft !== null && draft.trim() !== '' && !(typed >= min && typed <= max);
    const finish = (text: string) => {
        const number = Number.parseFloat(text);
        const next = Number.isFinite(number) ? snap(number) : openedWith.current;
        const changed = next !== openedWith.current;
        setDraft(null);
        openedWith.current = next;
        onDone(next, changed);
    };
    // Wide enough for every value, so the slider keeps its width.
    const width = Math.max(...[min, max, min + step].map((n) => n.toFixed(decimals).length));
    return (
        <label
            className={cn(
                'flex h-6 cursor-text items-center rounded-md border border-transparent px-1.5 text-xs whitespace-nowrap transition-colors',
                'focus-within:border-primary focus-within:bg-background focus-within:text-foreground focus-within:ring-2 focus-within:ring-primary/25',
                modified
                    ? 'bg-primary/10 font-semibold text-primary'
                    : 'font-medium text-muted-foreground',
                disabled
                    ? 'pointer-events-none opacity-50'
                    : 'hover:not-focus-within:border-border',
                invalid && 'focus-within:border-destructive focus-within:ring-destructive/25'
            )}
        >
            <NumberInput
                aria-label={label}
                aria-invalid={invalid || undefined}
                data-testid={testId}
                disabled={disabled}
                min={min}
                max={max}
                step={step}
                value={draft ?? value}
                style={{ width: `${width}ch` }}
                className="h-full rounded-none border-0 p-0 text-right text-xs tabular-nums shadow-none focus-visible:ring-0 disabled:opacity-100 md:text-xs"
                onFocus={(event) => {
                    openedWith.current = value;
                    event.currentTarget.select();
                }}
                onChange={(event) => {
                    setDraft(event.target.value);
                    const next = Number.parseFloat(event.target.value);
                    if (next >= min && next <= max) onPreview(snap(next));
                }}
                onBlur={(event) => {
                    if (draft !== null) finish(event.target.value);
                }}
                onKeyDown={(event) => {
                    if (draft === null) return;
                    if (event.key === 'Enter') {
                        event.preventDefault();
                        finish(event.currentTarget.value);
                    } else if (event.key === 'Escape') {
                        event.preventDefault();
                        event.stopPropagation();
                        finish(String(openedWith.current));
                    }
                }}
            />
            {unit && <span className="ml-1">{unit}</span>}
        </label>
    );
}

interface SliderRowProps {
    label: string;
    /** Accessible name of the slider, when it differs from the visible label. */
    sliderLabel?: string;
    unit?: string;
    min: number;
    max: number;
    step: number;
    value: number;
    defaultValue: number;
    centered?: boolean;
    trackColors?: string[];
    disabled?: boolean;
    sliderTestId?: string;
    valueTestId?: string;
    onSlide: (value: number) => void;
    onPointerDown?: () => void;
    onPointerUp?: () => void;
    onBlur?: () => void;
    onType: (value: number) => void;
    onTypeDone?: (value: number, changed: boolean) => void;
    onReset: () => void;
    resetTitle: string;
    resetLabel: string;
}

export const SliderRow: React.FC<SliderRowProps> = ({
    label,
    sliderLabel = label,
    unit,
    min,
    max,
    step,
    value,
    defaultValue,
    centered,
    trackColors,
    disabled,
    sliderTestId,
    valueTestId,
    onSlide,
    onPointerDown,
    onPointerUp,
    onBlur,
    onType,
    onTypeDone,
    onReset,
    resetTitle,
    resetLabel,
}) => {
    const { t } = useTranslation('workspace');
    const isDefault = value === defaultValue;
    const canReset = !isDefault && !disabled;
    return (
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 @min-[20rem]:contents">
            <span
                className={cn(
                    'w-fit touch-manipulation text-sm font-medium text-foreground select-none',
                    canReset && 'cursor-pointer hover:text-primary'
                )}
                title={canReset ? t('adjustmentsPanel.doubleClickToReset') : undefined}
                onDoubleClick={canReset ? onReset : undefined}
            >
                {label}
            </span>
            <Slider
                centered={centered}
                trackColors={trackColors}
                className="col-span-2 row-start-2 @min-[20rem]:col-span-1 @min-[20rem]:row-start-auto"
                aria-label={sliderLabel}
                data-testid={sliderTestId}
                disabled={disabled}
                min={min}
                max={max}
                step={step}
                value={[value]}
                onValueChange={(next) => onSlide(next[0])}
                onPointerDown={onPointerDown}
                onPointerUp={onPointerUp}
                onBlur={onBlur}
            />
            <div className="flex items-center justify-end gap-1 [&>button:disabled]:invisible">
                <ValueField
                    label={t('adjustmentsPanel.settingValue', { setting: sliderLabel })}
                    unit={unit}
                    min={min}
                    max={max}
                    step={step}
                    value={value}
                    modified={!isDefault}
                    disabled={disabled}
                    testId={valueTestId}
                    onPreview={onType}
                    onDone={(next, changed) => {
                        onType(next);
                        onTypeDone?.(next, changed);
                    }}
                />
                <ResetButton
                    size="sm"
                    onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        onReset();
                    }}
                    disabled={isDefault}
                    title={resetTitle}
                    ariaLabel={resetLabel}
                />
            </div>
        </div>
    );
};
