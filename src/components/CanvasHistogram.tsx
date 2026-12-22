import React, { useDeferredValue, useImperativeHandle, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import type { Adjustments } from '@/lib/applyAdjustments';
import { HISTOGRAM_LEVELS, imageHistogram, sampleCount } from '@/lib/imageHistogram';

/** Samples per side: enough for a steady shape, few enough to redraw while a slider moves. */
const SAMPLES = 320;
const HEIGHT = 100;

const CHANNELS = [
    { key: 'red', color: 'rgb(226 60 60)' },
    { key: 'green', color: 'rgb(34 190 72)' },
    { key: 'blue', color: 'rgb(56 110 235)' },
] as const;

/** One histogram as a line from its first level to its last, in levels by percent. */
const linePath = (heights: Float64Array) =>
    `M${Array.from(heights, (height, level) => `${level} ${(HEIGHT * (1 - height)).toFixed(1)}`).join('L')}`;
const areaPath = (heights: Float64Array) => `${linePath(heights)}V${HEIGHT}H0Z`;

function samplePixels(image: HTMLCanvasElement): Uint8ClampedArray | null {
    const sample = document.createElement('canvas');
    sample.width = sampleCount(image.width, SAMPLES);
    sample.height = sampleCount(image.height, SAMPLES);
    const ctx = sample.getContext('2d', { willReadFrequently: true });
    if (!ctx || !sample.width || !sample.height) return null;
    // Real pixels: blended ones would invent colors a reduced image doesn't have.
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(image, 0, 0, sample.width, sample.height);
    return ctx.getImageData(0, 0, sample.width, sample.height).data;
}

export interface CanvasHistogramHandle {
    /** Shows slider values that are not committed yet. */
    follow: (adjustments: Adjustments) => void;
}

interface Props {
    image: HTMLCanvasElement;
    /** The committed adjustments, as the canvas shows them. */
    adjustments: Adjustments;
    /** A tool's options sit under the toolbar, where the histogram goes in a narrow pane. */
    toolOptionsOpen: boolean;
    ref?: React.Ref<CanvasHistogramHandle>;
}

/** The image's RGB histogram over the corner of the 2D canvas; presses go through to the canvas. */
export function CanvasHistogram({ image, adjustments, toolOptionsOpen, ref }: Props) {
    const { t } = useTranslation('workspace');
    const [shown, setShown] = useState({ committed: adjustments, live: adjustments });
    if (shown.committed !== adjustments) setShown({ committed: adjustments, live: adjustments });
    useImperativeHandle(
        ref,
        () => ({ follow: (live) => setShown((current) => ({ ...current, live })) }),
        []
    );
    // Steps that come faster than they can be counted are skipped.
    const live = useDeferredValue(shown.live);
    const pixels = useMemo(() => samplePixels(image), [image]);
    const histogram = useMemo(() => pixels && imageHistogram(pixels, live), [pixels, live]);
    if (!histogram) return null;
    return (
        <div
            role="img"
            aria-label={t('previewActions.histogram')}
            data-testid="canvas-histogram"
            className={cn(
                'pointer-events-none absolute left-2 top-2 z-20 h-18 w-36 overflow-hidden rounded-lg border border-white/15 bg-neutral-900/85 px-1.5 pt-1.5 shadow-md sm:left-4 sm:top-[4.25rem] sm:h-24 sm:w-56 @min-[60rem]:top-4',
                toolOptionsOpen &&
                    '@max-[60rem]:top-auto @max-[60rem]:bottom-13 @max-[60rem]:sm:bottom-16'
            )}
        >
            <svg
                aria-hidden
                viewBox={`0 0 ${HISTOGRAM_LEVELS - 1} ${HEIGHT}`}
                preserveAspectRatio="none"
                className="isolate size-full"
            >
                {/* Added like light: red and green make yellow, and all three make white. */}
                {CHANNELS.map(({ key, color }) => (
                    <path
                        key={key}
                        d={areaPath(histogram[key])}
                        fill={color}
                        className="mix-blend-screen"
                    />
                ))}
                <path
                    d={linePath(histogram.luma)}
                    fill="none"
                    stroke="white"
                    strokeOpacity={0.75}
                    strokeWidth={1}
                    vectorEffect="non-scaling-stroke"
                />
            </svg>
        </div>
    );
}
