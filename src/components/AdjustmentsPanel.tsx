import { useTranslation } from 'react-i18next';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { CollapsibleCard, DirtyDot, ResetButton } from '@/components/CollapsibleCard';
import { SliderRow, SliderRowHeading, SliderRows } from '@/components/SliderRow';
import { StyleColorPickers, StylePresets } from '@/components/StylePresets';
import { Check, WandSparkles } from 'lucide-react';
import type { AutoLight } from '@/lib/autoLight';
import { styleStrengthDef, type SliderDef } from '@/lib/sliderDefs';
import {
    loadStyleColors,
    readImageStyle,
    saveStyleColors,
    styleEntries,
    STYLE_STRENGTH_MAX,
    withImageStyle,
    type ImageStyle,
    type StyleColors,
} from '@/lib/imageStyles';

/** The preview follows a color being picked once it rests this long. */
const COLOR_COMMIT_MS = 150;
const NO_ADJUSTMENTS = {};

interface Props {
    disabled?: boolean;
    defs: SliderDef[];
    initial?: Record<string, number>;
    /** Called when user finishes a slider drag (pointer up). */
    onCommit?: (vals: Record<string, number>) => void;
    /** Follows the sliders while they move, before anything is committed. */
    onLive?: (vals: Record<string, number>) => void;
    /** Explicit bake/apply: permanently apply current adjustments to the underlying image. */
    onBake?: (vals: Record<string, number>) => void;
    /** Exposure and contrast read from the current image; null when it can't be read. */
    getAutoLight: () => AutoLight | null;
    /** The image before adjustments, for the style thumbnails. */
    image: HTMLCanvasElement | null;
}

// Memoize to avoid parent re-render noise when props are stable
export const AdjustmentsPanel: React.FC<Props> = React.memo(
    ({ defs, initial, onCommit, onLive, onBake, getAutoLight, image, disabled = false }) => {
        const { t } = useTranslation('workspace');
        // Local state only; parent not updated per-drag
        const [values, setValues] = useState<Record<string, number>>(() => {
            const base: Record<string, number> = {};
            defs.forEach((d) => {
                base[d.key] = initial?.[d.key] ?? d.default;
            });
            return { ...base, ...styleEntries(readImageStyle(initial ?? NO_ADJUSTMENTS)) };
        });
        // Keep a ref to latest values for unmount commit without recreating flush
        const valuesRef = useRef(values);
        valuesRef.current = values;

        useEffect(() => onLive?.(values), [onLive, values]);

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

        // Moves two sliders and commits, as if they had been dragged; the others stay.
        const handleAutoLight = () => {
            const light = getAutoLight();
            if (!light) return;
            draggingRef.current = false;
            cancelPendingFlush();
            valuesRef.current = { ...valuesRef.current, ...light };
            setValues(valuesRef.current);
            dirtyRef.current = false;
            onCommit?.(valuesRef.current);
        };

        const style = readImageStyle(values) ?? null;
        // Kept while another style is on, and for the next time.
        const [styleColors, setStyleColors] = useState<StyleColors>(
            () => style?.colors ?? loadStyleColors()
        );
        const colorTimerRef = useRef<number | undefined>(undefined);
        useEffect(() => () => window.clearTimeout(colorTimerRef.current), []);
        const flushRef = useRef(flush);
        flushRef.current = flush;

        const setStyle = (next: ImageStyle | null) => {
            draggingRef.current = false;
            cancelPendingFlush();
            valuesRef.current = withImageStyle(valuesRef.current, next);
            setValues(valuesRef.current);
            dirtyRef.current = true;
        };
        const handleStyle = (id: ImageStyle['id'] | null) => {
            const strength = style?.strength ?? STYLE_STRENGTH_MAX;
            setStyle(id && { id, strength, colors: styleColors });
            flush();
        };
        const handleStyleColors = (colors: StyleColors) => {
            if (!style || disabled) return;
            setStyleColors(colors);
            saveStyleColors(colors);
            setStyle({ ...style, colors });
            window.clearTimeout(colorTimerRef.current);
            colorTimerRef.current = window.setTimeout(() => flushRef.current(), COLOR_COMMIT_MS);
        };

        const allDefault = !style && defs.every((d) => values[d.key] === d.default);
        const rows = style ? [styleStrengthDef(style.id), ...defs] : defs;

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
                    <>
                        <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 gap-1.5 px-2.5 text-xs"
                            disabled={disabled}
                            onClick={handleAutoLight}
                            title={t('adjustmentsPanel.autoLightTitle')}
                            aria-label={t('adjustmentsPanel.autoLightLabel')}
                            data-testid="adjustments-auto-light"
                        >
                            <WandSparkles className="size-3.5" />
                            {t('adjustmentsPanel.autoLight')}
                        </Button>
                        <ResetButton
                            onClick={handleResetAll}
                            disabled={allDefault}
                            title={t('adjustmentsPanel.resetAllAdjustmentsToDefault')}
                            ariaLabel={t('adjustmentsPanel.resetAllAdjustments')}
                        />
                    </>
                }
            >
                <SliderRows>
                    <SliderRowHeading>{t('adjustmentsPanel.group.style')}</SliderRowHeading>
                    <StylePresets
                        image={image}
                        adjustments={initial ?? NO_ADJUSTMENTS}
                        active={style?.id ?? null}
                        colors={styleColors}
                        disabled={disabled}
                        onChoose={handleStyle}
                    />
                    {style?.id === 'twoColors' && (
                        <StyleColorPickers
                            colors={styleColors}
                            disabled={disabled}
                            onChange={handleStyleColors}
                            onDone={flush}
                        />
                    )}
                    {rows.map((s, index) => {
                        const setting = t(s.labelKey);
                        return (
                            <React.Fragment key={s.key}>
                                {s.group !== 'style' && s.group !== rows[index - 1]?.group && (
                                    <SliderRowHeading>
                                        {t(`adjustmentsPanel.group.${s.group}`)}
                                    </SliderRowHeading>
                                )}
                                <SliderRow
                                    centered={s.group !== 'style'}
                                    trackColors={s.trackColors}
                                    label={setting}
                                    unit={s.unitKey ? t(s.unitKey) : s.unit}
                                    disabled={disabled}
                                    min={s.min}
                                    max={s.max}
                                    step={s.step}
                                    value={values[s.key]}
                                    defaultValue={s.default}
                                    onSlide={(value) => {
                                        draggingRef.current = true;
                                        scheduleSet(s.key, value);
                                    }}
                                    onPointerDown={() => {
                                        draggingRef.current = true;
                                    }}
                                    onPointerUp={handlePointerUp}
                                    onBlur={handleBlur}
                                    onType={(value) => scheduleSet(s.key, value)}
                                    onTypeDone={(_value, changed) => {
                                        // Enter or leaving the field commits, like a drag's end.
                                        if (changed) flush();
                                        else dirtyRef.current = false;
                                    }}
                                    onReset={() => handleResetSingle(s.key, s.default)}
                                    resetTitle={t('adjustmentsPanel.resetSettingDefault', {
                                        setting,
                                    })}
                                    resetLabel={t('adjustmentsPanel.resetSetting', { setting })}
                                />
                            </React.Fragment>
                        );
                    })}
                </SliderRows>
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
