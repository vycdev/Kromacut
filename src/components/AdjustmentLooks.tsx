import React, { useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { ADJUSTMENT_LOOKS, isLookActive } from '@/lib/adjustmentLooks';
import { applyAdjustments, type Adjustments } from '@/lib/applyAdjustments';

const THUMB_WIDTH = 176;
const THUMB_HEIGHT = 112;

/** The middle of the image, filling one thumbnail. */
function thumbnailPixels(image: HTMLCanvasElement): ImageData | null {
    const canvas = document.createElement('canvas');
    canvas.width = THUMB_WIDTH;
    canvas.height = THUMB_HEIGHT;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    const scale = Math.max(THUMB_WIDTH / image.width, THUMB_HEIGHT / image.height);
    const width = image.width * scale;
    const height = image.height * scale;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, (THUMB_WIDTH - width) / 2, (THUMB_HEIGHT - height) / 2, width, height);
    return ctx.getImageData(0, 0, THUMB_WIDTH, THUMB_HEIGHT);
}

function LookThumb({ pixels, look }: { pixels: ImageData | null; look: Adjustments }) {
    const ref = useRef<HTMLCanvasElement>(null);
    useEffect(() => {
        const ctx = ref.current?.getContext('2d');
        if (!ctx) return;
        if (pixels) ctx.putImageData(applyAdjustments(pixels, look), 0, 0);
        else ctx.clearRect(0, 0, THUMB_WIDTH, THUMB_HEIGHT);
    }, [pixels, look]);
    return (
        <canvas
            ref={ref}
            aria-hidden
            width={THUMB_WIDTH}
            height={THUMB_HEIGHT}
            className="block w-full rounded-sm bg-muted"
        />
    );
}

/** Ready-made slider settings, each shown on the image itself. */
export const AdjustmentLooks: React.FC<{
    image: HTMLCanvasElement | null;
    current: Adjustments;
    disabled: boolean;
    /** The look's values, or {} when the active look is clicked again. */
    onChoose: (values: Adjustments) => void;
}> = ({ image, current, disabled, onChoose }) => {
    const { t } = useTranslation('workspace');
    const pixels = useMemo(() => image && thumbnailPixels(image), [image]);
    return (
        <div
            role="group"
            aria-label={t('adjustmentsPanel.looks')}
            className="col-span-3 grid grid-cols-2 gap-2 @min-[17rem]:grid-cols-4"
        >
            {ADJUSTMENT_LOOKS.map(({ id, values }) => {
                const active = isLookActive(values, current);
                return (
                    <button
                        key={id}
                        type="button"
                        aria-pressed={active}
                        disabled={disabled}
                        onClick={() => onChoose(active ? {} : values)}
                        data-testid={`adjustment-look-${id}`}
                        className={cn(
                            'flex min-w-0 cursor-pointer flex-col gap-1 rounded-md border p-1 text-center text-xs leading-tight transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
                            active
                                ? 'border-primary bg-primary/10 font-semibold text-primary'
                                : 'border-border/50 font-medium text-muted-foreground hover:border-primary/40 hover:text-foreground'
                        )}
                    >
                        <LookThumb pixels={pixels} look={values} />
                        <span className="flex flex-1 items-center justify-center">
                            {t(`adjustmentsPanel.look.${id}`)}
                        </span>
                    </button>
                );
            })}
        </div>
    );
};
