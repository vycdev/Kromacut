import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import * as Slider from '@radix-ui/react-slider';
import { ChevronsLeftRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { COMPARISON_GAP, comparisonLayout, type ComparisonLayout } from '../lib/comparisonLayout';
import { boundedSize, predictedPrint, type PixelImage } from '../lib/predictedPrint';

/** Longest side of the drawn pictures, enough for a sharp view on a high-density screen. */
const MAX_SIDE = 1600;
/** Images up to this size keep hard pixel edges when they are enlarged. */
const PIXEL_ART_SIDE = 400;
const KEY_STEP = 5;

/** A label goes away once the divider leaves hardly anything of its side. */
const labelClass = (shown: boolean) =>
    cn(
        'max-w-full self-start rounded-md bg-background/85 px-2 py-1 text-xs font-medium text-foreground transition-opacity',
        !shown && 'opacity-0'
    );
const LABEL_MIN_SHARE = 12;

/** The image and the predicted print on top of each other, with a divider to move across, and the
 *  numbers beside or under them, whichever suits the image's shape and the pane. */
export function ResultComparison({
    imageCanvas,
    printableImage,
    colors,
    numbers,
    note,
}: {
    imageCanvas: HTMLCanvasElement;
    /** The image as it was matched, whose pixels are exactly the matched colors. */
    printableImage: PixelImage;
    colors: ReadonlyArray<{ targetHex: string; predictedHex: string }>;
    numbers: (columns: ComparisonLayout['columns']) => ReactNode;
    /** Goes with the numbers where there is room, and under everything elsewhere. */
    note?: ReactNode;
}) {
    const { t } = useTranslation('printing');
    const [divider, setDivider] = useState(50);
    const boxRef = useRef<HTMLDivElement>(null);
    const [boxWidth, setBoxWidth] = useState(0);
    useLayoutEffect(() => {
        const box = boxRef.current;
        if (!box) return;
        const update = () => setBoxWidth(box.clientWidth);
        update();
        const observer = new ResizeObserver(update);
        observer.observe(box);
        return () => observer.disconnect();
    }, []);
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
    const layout = comparisonLayout(boxWidth, width / height);
    const imageRendering = Math.max(width, height) <= PIXEL_ART_SIDE ? 'pixelated' : undefined;

    return (
        <div ref={boxRef} className="space-y-2 @lg:space-y-3">
            <div
                className={cn('flex', !layout.beside && 'flex-col')}
                style={{ gap: COMPARISON_GAP }}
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
                        setDivider((value) =>
                            Math.max(0, Math.min(100, value + direction * KEY_STEP))
                        );
                    }}
                    className="@container relative flex shrink-0 cursor-ew-resize touch-pan-y items-center self-start overflow-hidden rounded-xl bg-muted select-none"
                    style={{ width: layout.pictureWidth, height: layout.pictureHeight }}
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
                        <span className="absolute top-1/2 left-1/2 h-[200rem] w-0.5 -translate-x-1/2 -translate-y-1/2 bg-white shadow-[0_0_0_1px_rgb(0_0_0/0.25)]" />
                        <span className="absolute top-1/2 left-1/2 flex size-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-black/15 bg-white text-neutral-800 shadow-md group-focus-visible:ring-2 group-focus-visible:ring-ring">
                            <ChevronsLeftRight className="h-4 w-4" aria-hidden />
                        </span>
                    </Slider.Thumb>
                    {/* In the top corners; a narrow picture has its second label at the bottom. */}
                    <div className="pointer-events-none absolute inset-0 flex justify-between gap-1.5 p-2 @max-[17rem]:flex-col @max-[5rem]:hidden">
                        <span className={labelClass(divider >= LABEL_MIN_SHARE)}>
                            {t('autoPaintResults.compareImage')}
                        </span>
                        <span
                            className={cn(
                                labelClass(divider <= 100 - LABEL_MIN_SHARE),
                                '@max-[17rem]:self-end'
                            )}
                        >
                            {t('autoPaintResults.comparePrint')}
                        </span>
                    </div>
                </Slider.Root>
                <div className="flex min-w-0 flex-1 flex-col gap-3">
                    {numbers(layout.columns)}
                    {layout.roomy && note}
                </div>
            </div>
            {!layout.roomy && note}
        </div>
    );
}
