import { useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { spotlightColor } from '../lib/colorSpotlight';
import type { PixelImage } from '../lib/predictedPrint';

/** Longest side of the drawn picture, enough for a sharp view on a high-density screen. */
const MAX_SIDE = 1200;
/** Images up to this size keep hard pixel edges when they are enlarged. */
const PIXEL_ART_SIDE = 400;

/** Lets a color row unfold into a picture of where its color is. */
export interface RowSpotlight {
    image: PixelImage;
    open: boolean;
    onToggle: () => void;
}

export function ColorSpotlightToggle({
    hex,
    open,
    onToggle,
}: {
    hex: string;
    open: boolean;
    onToggle: () => void;
}) {
    const { t } = useTranslation('printing');
    const label = t('autoPaintResults.showInImage', { hex });
    return (
        <button
            type="button"
            aria-expanded={open}
            aria-label={label}
            title={label}
            data-testid="autopaint-results-show-color"
            onClick={(event) => {
                // The row behind the button toggles too.
                event.stopPropagation();
                onToggle();
            }}
            className="col-start-5 row-span-2 row-start-1 -my-0.5 flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
        >
            <ChevronDown
                className={cn('h-4 w-4 transition-transform', open && 'rotate-180')}
                aria-hidden
            />
        </button>
    );
}

/** The image with everything but one color faded. */
export function ColorSpotlight({ hex, image }: { hex: string; image: PixelImage }) {
    const { t } = useTranslation('printing');
    const boxRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);

    useLayoutEffect(() => {
        const canvas = canvasRef.current;
        const picture = spotlightColor(image, hex, MAX_SIDE);
        if (!canvas || !picture) return;
        canvas.width = picture.width;
        canvas.height = picture.height;
        const context = canvas.getContext('2d');
        const pixels = context?.createImageData(picture.width, picture.height);
        if (!context || !pixels) return;
        pixels.data.set(picture.data);
        context.putImageData(pixels, 0, 0);
    }, [image, hex]);

    useLayoutEffect(() => {
        boxRef.current?.scrollIntoView({ block: 'nearest' });
    }, []);

    return (
        <div
            ref={boxRef}
            className="col-span-full mt-1.5 mb-1 w-full shrink-0 scroll-my-3 rounded-xl border border-border bg-muted/40 p-2"
        >
            <canvas
                ref={canvasRef}
                role="img"
                aria-label={t('autoPaintResults.colorInImage', { hex })}
                data-testid="autopaint-results-color-in-image"
                className="mx-auto block rounded-md"
                style={{
                    aspectRatio: `${image.width} / ${image.height}`,
                    width: `min(100%, ${(18 * image.width) / image.height}rem)`,
                    imageRendering:
                        Math.max(image.width, image.height) <= PIXEL_ART_SIDE
                            ? 'pixelated'
                            : undefined,
                }}
            />
        </div>
    );
}
