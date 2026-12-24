import React, { useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { applyAdjustments, type Adjustments } from '@/lib/applyAdjustments';
import type { DeditherSettings } from '@/lib/dedither';
import { busiestSpot, deditherPiece, SAMPLE_HEIGHT, SAMPLE_WIDTH } from '@/lib/deditherSample';

function Piece({ label, pixels }: { label: string; pixels: ImageData | null }) {
    const ref = useRef<HTMLCanvasElement>(null);
    const width = Math.min(SAMPLE_WIDTH, pixels?.width ?? SAMPLE_WIDTH);
    const height = Math.min(SAMPLE_HEIGHT, pixels?.height ?? SAMPLE_HEIGHT);
    useEffect(() => {
        const ctx = ref.current?.getContext('2d');
        if (!ctx) return;
        ctx.clearRect(0, 0, width, height);
        // The margin around the sample stays outside the canvas.
        if (pixels)
            ctx.putImageData(
                pixels,
                -Math.floor((pixels.width - width) / 2),
                -Math.floor((pixels.height - height) / 2)
            );
    }, [pixels, width, height]);
    return (
        <figure className="min-w-0 space-y-1">
            <canvas
                ref={ref}
                aria-hidden
                width={width}
                height={height}
                className="block aspect-3/2 w-full rounded-md border border-border/50 bg-muted object-contain [image-rendering:pixelated]"
            />
            <figcaption className="text-center text-xs text-muted-foreground">{label}</figcaption>
        </figure>
    );
}

/** A zoomed piece of the image, as it is and as the current settings would leave it. */
export const DeditherSample: React.FC<{
    image: HTMLCanvasElement | null;
    adjustments: Adjustments;
    settings: DeditherSettings;
}> = ({ image, adjustments, settings: { weight, passes } }) => {
    const { t } = useTranslation('workspace');
    const piece = useMemo(() => {
        const ctx = image?.getContext('2d', { willReadFrequently: true });
        if (!image || !ctx) return null;
        const spot = busiestSpot(
            image.width,
            image.height,
            ({ x, y, width, height }) => ctx.getImageData(x, y, width, height).data
        );
        return ctx.getImageData(spot.x, spot.y, spot.width, spot.height);
    }, [image]);
    const before = useMemo(
        () => piece && applyAdjustments(piece, adjustments),
        [piece, adjustments]
    );
    const after = useMemo(
        () =>
            before &&
            new ImageData(
                deditherPiece(before.data, before, { weight, passes }),
                before.width,
                before.height
            ),
        [before, weight, passes]
    );
    return (
        <div className="grid grid-cols-2 gap-2" data-testid="dedither-sample">
            <Piece label={t('deditherPanel.before')} pixels={before} />
            <Piece label={t('deditherPanel.after')} pixels={after} />
        </div>
    );
};
