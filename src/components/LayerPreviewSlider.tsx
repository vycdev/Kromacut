/**
 * The layer bar's track: the shown range between two handles, over the filament each height
 * prints with, and the layer numbers of the swaps under it.
 */
import { useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import * as SliderPrimitive from '@radix-ui/react-slider';
import { filamentNameForColor } from '../lib/filamentNames';
import { formatFixed } from '../lib/numberFormat';
import type { Filament } from '../types';
import LayerSwapNumbers from './LayerSwapNumbers';

/** Heights that print with one filament, in mm. */
export interface LayerPreviewSegment {
    color: string;
    startHeight: number;
    endHeight: number;
    transitionLayer: number;
    isBase: boolean;
}

const LAYER_PREVIEW_THUMB_SIZE_PX = 16;

function heightToPercent(height: number, maxHeight: number) {
    if (maxHeight <= 0) return 0;
    return Math.max(0, Math.min(100, (height / maxHeight) * 100));
}

function signedPx(value: number) {
    const rounded = Math.abs(Number(value.toFixed(4)));
    return value < 0 ? ` - ${rounded}px` : ` + ${rounded}px`;
}

function sliderCenterPercentCss(percent: number) {
    const clamped = Math.max(0, Math.min(100, percent));
    const thumbOffset = (0.5 - clamped / 100) * LAYER_PREVIEW_THUMB_SIZE_PX;
    return `calc(${Number(clamped.toFixed(4))}%${signedPx(thumbOffset)})`;
}

function sliderRightInsetPercentCss(percent: number) {
    const clamped = Math.max(0, Math.min(100, percent));
    const thumbOffset = (clamped / 100 - 0.5) * LAYER_PREVIEW_THUMB_SIZE_PX;
    return `calc(${Number((100 - clamped).toFixed(4))}%${signedPx(thumbOffset)})`;
}

function sliderSpanPercentCss(startPercent: number, endPercent: number) {
    const span = Math.max(0, endPercent - startPercent);
    return `calc(${Number(span.toFixed(4))}% - ${Number(
        ((span / 100) * LAYER_PREVIEW_THUMB_SIZE_PX).toFixed(4)
    )}px)`;
}

interface LayerPreviewSliderProps {
    /** The lower and upper cutoff in the slider's unit: millimeters, or layers for slabs. */
    range: [number, number];
    /** The highest value, in the slider's unit. */
    max: number;
    step: number;
    /** The cutoffs and the model's height in millimeters. */
    bottomHeight: number;
    topHeight: number;
    modelHeight: number;
    /** Bottom to top; empty when layers mix several filaments. */
    segments: LayerPreviewSegment[];
    filaments?: Filament[];
    onRangeChange: (range: number[]) => void;
    onThumbKeyDown: (event: KeyboardEvent<HTMLSpanElement>, upper: boolean) => void;
}

export default function LayerPreviewSlider({
    range,
    max,
    step,
    bottomHeight,
    topHeight,
    modelHeight,
    segments,
    filaments,
    onRangeChange,
    onThumbKeyDown,
}: LayerPreviewSliderProps) {
    const { t, i18n } = useTranslation('printing');
    const [hoveredSegment, setHoveredSegment] = useState<{
        segment: LayerPreviewSegment;
        xPercent: number;
    } | null>(null);
    const trackRef = useRef<HTMLDivElement | null>(null);

    const updateHoveredSegment = (
        segment: LayerPreviewSegment,
        event: PointerEvent<HTMLDivElement>
    ) => {
        const rect = trackRef.current?.getBoundingClientRect();
        if (!rect || rect.width <= 0) {
            setHoveredSegment({ segment, xPercent: 50 });
            return;
        }
        const xPercent = Math.max(
            2,
            Math.min(98, ((event.clientX - rect.left) / rect.width) * 100)
        );
        setHoveredSegment({ segment, xPercent });
    };

    const [lowPercent, highPercent] = range.map((value) => heightToPercent(value, max));
    const selectionClip = `inset(0 ${sliderRightInsetPercentCss(
        Math.max(lowPercent, highPercent)
    )} 0 ${sliderCenterPercentCss(Math.min(lowPercent, highPercent))})`;

    return (
        <>
            <div className="relative pt-0.5">
                {hoveredSegment && (
                    <div
                        className="pointer-events-none absolute -top-1.5 z-20 min-w-36 -translate-x-1/2 -translate-y-full rounded-md border border-border/70 bg-popover px-2.5 py-2 text-popover-foreground shadow-lg"
                        style={{ left: `${hoveredSegment.xPercent}%` }}
                    >
                        <div className="text-xs font-semibold leading-tight">
                            {hoveredSegment.segment.isBase
                                ? t('threeDView.startLayer1')
                                : t('threeDView.swapLayer', {
                                      layer: hoveredSegment.segment.transitionLayer,
                                  })}
                        </div>
                        <div className="mt-1 text-[10px] text-muted-foreground">
                            {t('threeDView.height', {
                                height: formatFixed(
                                    hoveredSegment.segment.startHeight,
                                    2,
                                    i18n.resolvedLanguage
                                ),
                            })}
                        </div>
                        <div className="mt-1 flex items-center gap-1.5 text-[11px] font-semibold">
                            <span
                                className="h-2.5 w-2.5 shrink-0 rounded-full border border-border/70 shadow-sm"
                                style={{
                                    backgroundColor: hoveredSegment.segment.color,
                                }}
                            />
                            <span className="max-w-40 truncate">
                                {filamentNameForColor(hoveredSegment.segment.color, filaments)}
                            </span>
                            <span className="font-mono font-normal text-muted-foreground">
                                {hoveredSegment.segment.color.toLowerCase()}
                            </span>
                        </div>
                        <div className="absolute left-1/2 top-full h-2 w-2 -translate-x-1/2 -translate-y-1/2 rotate-45 border-b border-r border-border/70 bg-popover" />
                    </div>
                )}
                <SliderPrimitive.Root
                    value={range}
                    onValueChange={onRangeChange}
                    min={0}
                    max={max}
                    step={step}
                    minStepsBetweenThumbs={0}
                    className="relative flex h-4 w-full touch-none select-none items-center"
                    data-testid="layer-preview-range"
                >
                    <SliderPrimitive.Track
                        ref={trackRef}
                        className="relative h-2 w-full grow rounded-full bg-primary/15"
                    >
                        {(() => {
                            const renderSegments = (active: boolean) =>
                                segments.map((segment, idx) => {
                                    const left = heightToPercent(segment.startHeight, modelHeight);
                                    const right = heightToPercent(segment.endHeight, modelHeight);
                                    return (
                                        <div
                                            key={`${active ? 'visible-' : ''}${segment.color}-${idx}-${segment.startHeight}`}
                                            data-testid={
                                                active
                                                    ? undefined
                                                    : 'layer-preview-filament-segment'
                                            }
                                            className={
                                                active
                                                    ? 'absolute inset-y-0'
                                                    : 'absolute inset-y-0 cursor-help transition-[filter] hover:brightness-110'
                                            }
                                            style={{
                                                left: sliderCenterPercentCss(left),
                                                width: sliderSpanPercentCss(left, right),
                                                backgroundColor: segment.color,
                                                ...(active
                                                    ? undefined
                                                    : {
                                                          filter: 'grayscale(1)',
                                                          opacity: 0.45,
                                                      }),
                                            }}
                                            onPointerEnter={
                                                active
                                                    ? undefined
                                                    : (e) => updateHoveredSegment(segment, e)
                                            }
                                            onPointerMove={
                                                active
                                                    ? undefined
                                                    : (e) => updateHoveredSegment(segment, e)
                                            }
                                            onPointerLeave={
                                                active ? undefined : () => setHoveredSegment(null)
                                            }
                                        />
                                    );
                                });
                            const renderMarkers = (active: boolean) =>
                                segments.slice(1).map((segment, idx) => (
                                    <div
                                        key={`${active ? 'visible-' : ''}marker-${segment.color}-${idx}-${segment.startHeight}`}
                                        className={`pointer-events-none absolute top-1/2 h-3.5 w-px -translate-y-1/2 ${active ? 'bg-foreground/40' : 'bg-foreground/30'}`}
                                        style={{
                                            left: sliderCenterPercentCss(
                                                heightToPercent(segment.startHeight, modelHeight)
                                            ),
                                        }}
                                    >
                                        <span
                                            className="absolute left-1/2 top-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-background shadow-sm"
                                            style={{
                                                backgroundColor: segment.color,
                                                ...(active
                                                    ? undefined
                                                    : {
                                                          filter: 'grayscale(1)',
                                                          opacity: 0.55,
                                                      }),
                                            }}
                                        />
                                    </div>
                                ));
                            return (
                                <>
                                    <div className="absolute inset-0 overflow-hidden rounded-full border border-border/40">
                                        {renderSegments(false)}
                                        <div
                                            className="pointer-events-none absolute inset-0"
                                            style={{
                                                clipPath: selectionClip,
                                            }}
                                        >
                                            {renderSegments(true)}
                                        </div>
                                    </div>
                                    {renderMarkers(false)}
                                    <div
                                        className="pointer-events-none absolute inset-0"
                                        style={{ clipPath: selectionClip }}
                                    >
                                        {renderMarkers(true)}
                                    </div>
                                </>
                            );
                        })()}
                        <SliderPrimitive.Range className="pointer-events-none absolute h-full rounded-full bg-transparent ring-1 ring-primary/70" />
                    </SliderPrimitive.Track>
                    <SliderPrimitive.Thumb
                        aria-label={t('threeDView.previewBottomLayerCutoff')}
                        onKeyDown={(event) => onThumbKeyDown(event, false)}
                        aria-valuetext={t('threeDView.height', {
                            height: formatFixed(bottomHeight, 2, i18n.resolvedLanguage),
                        })}
                        className="block h-4 w-4 rounded-full border border-primary/70 bg-background shadow transition-colors hover:shadow-md focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-offset-2"
                    />
                    <SliderPrimitive.Thumb
                        aria-label={t('threeDView.previewTopLayerCutoff')}
                        onKeyDown={(event) => onThumbKeyDown(event, true)}
                        aria-valuetext={t('threeDView.height', {
                            height: formatFixed(topHeight, 2, i18n.resolvedLanguage),
                        })}
                        className="block h-4 w-4 rounded-full border border-primary/70 bg-background shadow transition-colors hover:shadow-md focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-offset-2"
                    />
                </SliderPrimitive.Root>
            </div>
            <LayerSwapNumbers
                base={t('threeDView.base0')}
                top={t('threeDView.topHeight', {
                    height: formatFixed(modelHeight, 2, i18n.resolvedLanguage),
                })}
                swaps={segments.slice(1).map((segment) => ({
                    layer: segment.transitionLayer,
                    left: sliderCenterPercentCss(heightToPercent(segment.startHeight, modelHeight)),
                }))}
            />
        </>
    );
}
