import { useTranslation } from 'react-i18next';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { CollapsibleCard, DirtyDot, ResetButton } from '@/components/CollapsibleCard';
import { Check } from 'lucide-react';
import type { SliderDef } from '@/lib/sliderDefs';

interface Props {
    disabled?: boolean;
    defs: SliderDef[];
    initial?: Record<string, number>;
    /** Called when user finishes a slider drag (pointer up). */
    onCommit?: (vals: Record<string, number>) => void;
    /** Explicit bake/apply: permanently apply current adjustments to the underlying image. */
    onBake?: (vals: Record<string, number>) => void;
}

// Memoize to avoid parent re-render noise when props are stable
export const AdjustmentsPanel: React.FC<Props> = React.memo(
    ({ defs, initial, onCommit, onBake, disabled = false }) => {
        const { t } = useTranslation('workspace');
        // Local state only; parent not updated per-drag
        const [values, setValues] = useState<Record<string, number>>(() => {
            const base: Record<string, number> = {};
            defs.forEach((d) => {
                base[d.key] = initial?.[d.key] ?? d.default;
            });
            return base;
        });
        // Keep a ref to latest values for unmount commit without recreating flush
        const valuesRef = useRef(values);
        valuesRef.current = values;

        // Track if a commit is pending (user dragging)
        const dirtyRef = useRef(false);
        const frameRef = useRef<number | null>(null);
        // Track active dragging so we only flush once per drag interaction
        const draggingRef = useRef(false);

        const scheduleSet = useCallback((k: string, v: number) => {
            // Keep the ref current before React renders, so an early blur commits this value.
            if (valuesRef.current[k] !== v) valuesRef.current = { ...valuesRef.current, [k]: v };
            setValues((prev) => {
                if (prev[k] === v) return prev; // no change
                return { ...prev, [k]: v };
            });
            dirtyRef.current = true;
        }, []);

        const flush = useCallback(() => {
            if (!dirtyRef.current) return;
            dirtyRef.current = false;
            onCommit?.(valuesRef.current);
        }, [onCommit]);

        // Commit on unmount ONLY (not on every value change)
        useEffect(() => {
            return () => {
                if (dirtyRef.current) {
                    onCommit?.(valuesRef.current);
                    dirtyRef.current = false;
                }
            };
            // eslint-disable-next-line react-hooks/exhaustive-deps
        }, []);

        const handlePointerUp = useCallback(() => {
            if (!draggingRef.current) return; // only commit if a drag was active
            draggingRef.current = false;
            // Defer flush to next frame so final value state is applied
            if (frameRef.current) cancelAnimationFrame(frameRef.current);
            frameRef.current = requestAnimationFrame(() => {
                frameRef.current = null;
                flush();
            });
        }, [flush]);

        const cancelPendingFlush = useCallback(() => {
            if (frameRef.current) cancelAnimationFrame(frameRef.current);
            frameRef.current = null;
        }, []);

        // The latest value is in valuesRef when focus leaves, so commit now (including a drag
        // whose deferred flush is still pending): focusing another control such as
        // Dedither can start processing before the next frame.
        const handleBlur = useCallback(() => {
            if (!draggingRef.current && frameRef.current === null) return;
            draggingRef.current = false;
            cancelPendingFlush();
            flush();
        }, [cancelPendingFlush, flush]);

        // Attach a global pointerup listener only while dragging (simple approach)
        useEffect(() => {
            const up = () => handlePointerUp();
            window.addEventListener('pointerup', up);
            return () => window.removeEventListener('pointerup', up);
        }, [handlePointerUp]);

        const handleResetSingle = useCallback(
            (key: string, defaultVal: number) => {
                setValues((prev) => {
                    if (prev[key] === defaultVal) return prev;
                    return { ...prev, [key]: defaultVal };
                });
                draggingRef.current = false;
                cancelPendingFlush();
                dirtyRef.current = true;
                onCommit?.({ ...valuesRef.current, [key]: defaultVal });
            },
            [cancelPendingFlush, onCommit]
        );

        const handleResetAll = useCallback(() => {
            const defaults: Record<string, number> = {};
            defs.forEach((d) => {
                defaults[d.key] = d.default;
            });
            setValues(defaults);
            dirtyRef.current = true;
            draggingRef.current = false;
            cancelPendingFlush();
            onCommit?.(defaults);
        }, [cancelPendingFlush, defs, onCommit]);

        const allDefault = defs.every((d) => values[d.key] === d.default);

        const handleBake = useCallback(() => {
            // Ensure any in-progress drag is flushed before bake
            if (dirtyRef.current) {
                dirtyRef.current = false;
                onCommit?.(valuesRef.current);
            }
            onBake?.(valuesRef.current);
        }, [onBake, onCommit]);

        return (
            <CollapsibleCard
                id="adjustments"
                title={t('adjustmentsPanel.adjustments')}
                subtitle={t('adjustmentsPanel.fineTuneImageProperties')}
                collapsedSummary={
                    !allDefault ? (
                        <DirtyDot title={t('adjustmentsPanel.adjustmentsModified')} />
                    ) : undefined
                }
                actions={
                    <ResetButton
                        onClick={handleResetAll}
                        disabled={allDefault}
                        title={t('adjustmentsPanel.resetAllAdjustmentsToDefault')}
                        ariaLabel={t('adjustmentsPanel.resetAllAdjustments')}
                    />
                }
            >
                {/* One line per slider: name, slider, value. The value column keeps its width, so a
                slider never moves while it is dragged. A narrow panel puts the slider below. */}
                <div className="@container">
                    <div className="space-y-4 @min-[20rem]:grid @min-[20rem]:grid-cols-[fit-content(8.5rem)_minmax(0,1fr)_auto] @min-[20rem]:items-center @min-[20rem]:gap-x-3 @min-[20rem]:gap-y-1.5 @min-[20rem]:space-y-0">
                        {defs.map((s) => {
                            const displayVal = values[s.key];
                            const isDefault = displayVal === s.default;
                            const unit = s.unitKey ? t(s.unitKey) : s.unit;
                            const withUnit = (value: number) =>
                                unit ? `${value} ${unit}` : String(value);
                            return (
                                <div
                                    key={s.key}
                                    className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 @min-[20rem]:contents"
                                >
                                    <span className="text-sm font-medium text-foreground">
                                        {t(s.labelKey)}
                                    </span>
                                    <Slider
                                        centered
                                        className="col-span-2 row-start-2 @min-[20rem]:col-span-1 @min-[20rem]:row-start-auto"
                                        aria-label={t(s.labelKey)}
                                        disabled={disabled}
                                        min={s.min}
                                        max={s.max}
                                        step={s.step}
                                        value={[displayVal]}
                                        onValueChange={(val) => {
                                            if (!draggingRef.current) {
                                                draggingRef.current = true;
                                            }
                                            scheduleSet(s.key, val[0]);
                                        }}
                                        onPointerDown={() => {
                                            draggingRef.current = true;
                                        }}
                                        onPointerUp={() => handlePointerUp()}
                                        onBlur={handleBlur}
                                    />
                                    <div className="flex items-center justify-end gap-1 [&>button:disabled]:invisible">
                                        <span className="grid justify-items-end text-xs whitespace-nowrap tabular-nums">
                                            <span
                                                className={cn(
                                                    'col-start-1 row-start-1 rounded-full px-2 py-1',
                                                    isDefault
                                                        ? 'font-medium text-muted-foreground'
                                                        : 'bg-primary/10 font-semibold text-primary'
                                                )}
                                            >
                                                {withUnit(displayVal)}
                                            </span>
                                            {/* Reserves the widest value, so the sliders never move. */}
                                            <span
                                                className="invisible col-start-1 row-start-1 h-0 px-2 font-semibold"
                                                aria-hidden
                                            >
                                                {withUnit(s.min + s.step)}
                                            </span>
                                        </span>
                                        <ResetButton
                                            size="sm"
                                            onClick={(e) => {
                                                e.preventDefault();
                                                e.stopPropagation();
                                                handleResetSingle(s.key, s.default);
                                            }}
                                            disabled={isDefault}
                                            title={t('adjustmentsPanel.resetSettingDefault', {
                                                setting: t(s.labelKey),
                                            })}
                                            ariaLabel={t('adjustmentsPanel.resetSetting', {
                                                setting: t(s.labelKey),
                                            })}
                                        />
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
                <div className="h-px bg-border/50 my-4" />
                <Button
                    type="button"
                    onClick={handleBake}
                    // Nothing to apply until a slider moves.
                    disabled={disabled || allDefault}
                    className="w-full bg-primary hover:bg-primary/90 text-primary-foreground font-semibold transition-all duration-200 shadow-md hover:shadow-lg active:scale-95 gap-1.5"
                    title={t('adjustmentsPanel.applyBakeAdjustmentsToTheImage')}
                    aria-label={t('adjustmentsPanel.applyAdjustments')}
                >
                    <Check className="w-4 h-4" />
                    <span>{t('adjustmentsPanel.apply')}</span>
                </Button>
            </CollapsibleCard>
        );
    }
);

AdjustmentsPanel.displayName = 'AdjustmentsPanel';
