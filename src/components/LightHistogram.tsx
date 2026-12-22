import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { sampleCanvasPixels } from '@/hooks/canvasTools';
import { isAllDefault, type Adjustments } from '@/lib/applyAdjustments';
import { lightHistogram } from '@/lib/lightHistogram';

/** Small enough to redraw on every step of a drag. */
const SAMPLE_SIDE = 256;
const HEIGHT = 48;

/** The bars as one filled step shape, in bar widths by pixels. */
function areaPath(bars: number[]): string {
    const steps = bars.map((bar, i) => `V${(HEIGHT * (1 - bar)).toFixed(1)}H${i + 1}`).join('');
    return `M0 ${HEIGHT}${steps}V${HEIGHT}Z`;
}

/** The image's brightness, black on the left. Once a slider moves, the original stays behind. */
export const LightHistogram: React.FC<{
    image: HTMLCanvasElement | null;
    adjustments: Adjustments;
}> = ({ image, adjustments }) => {
    const { t } = useTranslation('workspace');
    const sample = useMemo(() => image && sampleCanvasPixels(image, SAMPLE_SIDE), [image]);
    const original = useMemo(() => sample && areaPath(lightHistogram(sample, {})), [sample]);
    const changed = !isAllDefault(adjustments);
    const adjusted = useMemo(
        () => (sample && changed ? areaPath(lightHistogram(sample, adjustments)) : null),
        [sample, changed, adjustments]
    );
    const label = t('adjustmentsPanel.histogram');
    return (
        <div
            role="img"
            aria-label={label}
            title={label}
            data-testid="light-histogram"
            className="col-span-3 mb-1 overflow-hidden rounded-md border border-border/50 bg-muted/50"
        >
            <svg
                aria-hidden
                viewBox={`0 0 64 ${HEIGHT}`}
                preserveAspectRatio="none"
                className="block h-12 w-full"
            >
                {original && (
                    <path
                        d={original}
                        className={
                            adjusted ? 'fill-muted-foreground/30' : 'fill-muted-foreground/70'
                        }
                    />
                )}
                {adjusted && <path d={adjusted} className="fill-primary/70" />}
            </svg>
            <div aria-hidden className="h-1 bg-linear-to-r from-black to-white" />
        </div>
    );
};
