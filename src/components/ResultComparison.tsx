import { useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import * as Slider from '@radix-ui/react-slider';
import { ChevronsLeftRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { boundedSize, predictedPrint, type PixelImage } from '../lib/predictedPrint';

/** Longest side of the drawn pictures, enough for a sharp view on a high-density screen. */
const MAX_SIDE = 1400;
/** Images up to this size keep hard pixel edges when they are enlarged. */
const PIXEL_ART_SIDE = 400;
const KEY_STEP = 5;

/** A label goes away once the divider leaves hardly anything of its side. */
const labelClass = (shown: boolean) =>
    cn(
        'rounded-md bg-background/85 px-2 py-1 text-xs font-medium text-foreground transition-opacity',
        !shown && 'opacity-0'
    );
const LABEL_MIN_SHARE = 12;

/** The image and the predicted print on top of each other, with a divider to move across. */
export function ResultComparison({
    imageCanvas,
    printableImage,
    colors,
}: {
    imageCanvas: HTMLCanvasElement;
    /** The image as it was matched, whose pixels are exactly the matched colors. */
    printableImage: PixelImage;
    colors: ReadonlyArray<{ targetHex: string; predictedHex: string }>;
}) {
    const { t } = useTranslation('printing');
    const [divider, setDivider] = useState(50);
    const imageRef = useRef<HTMLCanvasElement>(null);
    const printRef = useRef<HTMLCanvasElement>(null);

    useLayoutEffect(() => {
        const canvas = imageRef.current;
        const context = canvas?.getContext('2d');
        if (!canvas || !context) return;
        const { width, height } = boundedSize(imageCanvas, MAX_SIDE);
        canvas.width = width;
        canvas.height = height;
        context.imageSmoothingEnabled = false;
        context.drawImage(imageCanvas, 0, 0, width, height);
    }, [imageCanvas]);

    useLayoutEffect(() => {
        const canvas = printRef.current;
        const context = canvas?.getContext('2d');
        if (!canvas || !context) return;
        const print = predictedPrint(printableImage, colors, MAX_SIDE);
        canvas.width = print.width;
        canvas.height = print.height;
        const pixels = context.createImageData(print.width, print.height);
        pixels.data.set(print.data);
        context.putImageData(pixels, 0, 0);
    }, [printableImage, colors]);

    const { width, height } = printableImage;
    const picture = {
        className: 'absolute inset-0 h-full w-full',
        'aria-hidden': true,
    };
    // At most 18rem tall.
    const pictureWidth = `min(100%, ${(18 * width) / height}rem)`;
    const imageRendering = Math.max(width, height) <= PIXEL_ART_SIDE ? 'pixelated' : undefined;

    return (
        <div
            className="relative rounded-xl border border-border bg-muted/40 p-2"
            data-testid="autopaint-results-comparison"
        >
            <Slider.Root
                min={0}
                max={100}
                step={0.5}
                value={[divider]}
                onValueChange={([value]) => setDivider(value)}
                onKeyDown={(event) => {
                    const direction = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
                    if (!direction) return;
                    // The fine step is for dragging.
                    event.preventDefault();
                    setDivider((value) => Math.max(0, Math.min(100, value + direction * KEY_STEP)));
                }}
                className="relative mx-auto flex max-w-full items-center cursor-ew-resize touch-pan-y select-none overflow-hidden rounded-md"
                style={{ aspectRatio: `${width} / ${height}`, width: pictureWidth }}
            >
                <canvas
                    ref={imageRef}
                    {...picture}
                    style={{ imageRendering, clipPath: `inset(0 ${100 - divider}% 0 0)` }}
                />
                <canvas
                    ref={printRef}
                    {...picture}
                    style={{ imageRendering, clipPath: `inset(0 0 0 ${divider}%)` }}
                />
                {/* Radix keeps the thumb's width inside the track, so a thumb without width
                    sits exactly on the divider. */}
                <Slider.Thumb
                    aria-label={t('autoPaintResults.compareLabel')}
                    aria-valuetext={`${Math.round(divider)}%`}
                    data-testid="autopaint-results-comparison-divider"
                    className="group block h-0 w-0 focus:outline-none"
                >
                    <span className="absolute top-1/2 left-1/2 h-72 w-0.5 -translate-x-1/2 -translate-y-1/2 bg-white shadow-[0_0_0_1px_rgb(0_0_0/0.25)]" />
                    <span className="absolute top-1/2 left-1/2 flex size-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-black/15 bg-white text-neutral-800 shadow-md group-focus-visible:ring-2 group-focus-visible:ring-ring">
                        <ChevronsLeftRight className="h-4 w-4" aria-hidden />
                    </span>
                </Slider.Thumb>
            </Slider.Root>
            {/* On the picture's corners, or a little beside a narrow one. */}
            <div
                className="pointer-events-none absolute inset-x-2 top-2 mx-auto flex min-w-68 justify-between p-1.5"
                style={{ width: pictureWidth, maxWidth: 'calc(100% - 1rem)' }}
            >
                <span className={labelClass(divider >= LABEL_MIN_SHARE)}>
                    {t('autoPaintResults.compareImage')}
                </span>
                <span className={labelClass(divider <= 100 - LABEL_MIN_SHARE)}>
                    {t('autoPaintResults.comparePrint')}
                </span>
            </div>
        </div>
    );
}
