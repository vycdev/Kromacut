import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { Image as ImageIcon, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { PREVIEW_PANE_IDS } from '../lib/previewPane';
import {
    modelImageShown,
    saveModelImageShown,
    subscribeToModelImageShown,
} from '../lib/modelImagePreference';

/** Longest side of the drawn pictures, enough for each on dense screens. */
const INSET_SIDE = 400;
export const ENLARGED_SIDE = 2400;

/** Draws the shared image canvas at the size needed, so the image is not decoded again. */
export function Picture({
    image,
    label,
    maxSide,
    testId,
    className,
    style,
}: {
    image: HTMLCanvasElement;
    label: string;
    maxSide: number;
    testId: string;
    className: string;
    style?: CSSProperties;
}) {
    const ref = useRef<HTMLCanvasElement>(null);
    useLayoutEffect(() => {
        const canvas = ref.current;
        const context = canvas?.getContext('2d');
        if (!canvas || !context) return;
        const scale = Math.min(1, maxSide / Math.max(image.width, image.height));
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        context.imageSmoothingQuality = 'high';
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
    }, [image, maxSide]);
    return (
        <canvas
            ref={ref}
            role="img"
            aria-label={label}
            data-testid={testId}
            className={className}
            style={style}
        />
    );
}

/** The 2D image as large as the 3D pane allows, over the model. Escape or a click beside it closes. */
function EnlargedImage({
    image,
    container,
    belowToolbar,
}: {
    image: HTMLCanvasElement;
    container: HTMLElement | null;
    belowToolbar: boolean;
}) {
    const { t } = useTranslation('printing');
    return (
        <DialogPrimitive.Portal container={container}>
            <div
                className={cn(
                    'pointer-events-none absolute inset-2 z-20 grid place-items-center [container-type:size] sm:inset-x-6 sm:bottom-[7.75rem] sm:top-4',
                    belowToolbar && 'top-[4.25rem] sm:top-[4.25rem]'
                )}
            >
                <DialogPrimitive.Content
                    aria-describedby={undefined}
                    data-testid="model-image-enlarged"
                    className="pointer-events-auto max-w-full overflow-hidden rounded-xl border border-border bg-card shadow-2xl focus:outline-none"
                >
                    <div className="flex h-9 items-center justify-between gap-2 pl-3 pr-1.5 text-[13px] text-muted-foreground">
                        <DialogPrimitive.Title className="truncate">
                            {t('threeDView.imageInset')}
                        </DialogPrimitive.Title>
                        <DialogPrimitive.Close asChild>
                            <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                title={t('threeDView.closeImage')}
                                aria-label={t('threeDView.closeImage')}
                                className="h-7 w-7 bg-transparent text-muted-foreground hover:bg-muted hover:text-foreground"
                            >
                                <X aria-hidden />
                            </Button>
                        </DialogPrimitive.Close>
                    </div>
                    <Picture
                        image={image}
                        label={t('threeDView.imageInset')}
                        maxSide={ENLARGED_SIDE}
                        testId="model-image-large"
                        className="block bg-background"
                        // As wide as the pane, or as the image's shape allows in its height.
                        style={{
                            width: `min(calc(100cqw - 2px), calc((100cqh - 2.25rem - 2px) * ${image.width / image.height}))`,
                            aspectRatio: `${image.width} / ${image.height}`,
                            // Small pixel images stay crisp, like on the 2D canvas.
                            imageRendering:
                                Math.max(image.width, image.height) < 400 ? 'pixelated' : undefined,
                        }}
                    />
                </DialogPrimitive.Content>
            </div>
        </DialogPrimitive.Portal>
    );
}

/**
 * A small picture of the 2D image beside the 3D model, to compare them. Its button hides it, and
 * the same corner brings it back; the choice is remembered. Phones start with it hidden. A click on
 * the picture shows it large over the model.
 */
export default function ModelImageInset({
    image,
    belowToolbar = false,
}: {
    image: HTMLCanvasElement;
    /** The preview toolbar floats over the pane, so the large picture starts below it. */
    belowToolbar?: boolean;
}) {
    const { t } = useTranslation('printing');
    const [shown, setShown] = useState(modelImageShown);
    useEffect(() => subscribeToModelImageShown(setShown), []);
    const change = (next: boolean) => {
        saveModelImageShown(next);
        setShown(next);
    };
    const label = t(shown ? 'threeDView.hideImage' : 'threeDView.showImage');
    const toggle = (
        <Button
            type="button"
            variant="outline"
            size="icon"
            // The same button either way, so keyboard focus stays on it.
            onClick={() => change(!shown)}
            title={label}
            aria-label={label}
            data-testid="model-image-toggle"
            className={
                shown
                    ? 'h-6 w-6 border-transparent bg-transparent text-muted-foreground hover:border-transparent hover:bg-muted hover:text-foreground'
                    : 'h-8 w-8 border-border bg-card shadow-sm hover:border-border hover:bg-muted'
            }
        >
            {shown ? <X aria-hidden /> : <ImageIcon aria-hidden />}
        </Button>
    );
    return (
        <div
            className={
                shown
                    ? 'w-28 overflow-hidden rounded-lg border border-border bg-card shadow-md sm:w-44'
                    : 'mr-2'
            }
        >
            <div
                className={
                    shown
                        ? 'flex items-center justify-between gap-1 py-0.5 pl-2.5 pr-1 text-xs text-muted-foreground'
                        : undefined
                }
            >
                {shown && <span className="truncate">{t('threeDView.imageInset')}</span>}
                {toggle}
            </div>
            {shown && (
                // Not modal: the model behind keeps turning, and its toolbar keeps working.
                <DialogPrimitive.Root modal={false}>
                    <DialogPrimitive.Trigger
                        title={t('threeDView.enlargeImage')}
                        aria-label={t('threeDView.enlargeImage')}
                        data-testid="model-image-enlarge"
                        className="block w-full cursor-zoom-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    >
                        <Picture
                            image={image}
                            label={t('threeDView.imageInset')}
                            maxSide={INSET_SIDE}
                            testId="model-image"
                            className="block max-h-40 w-full bg-background object-contain"
                        />
                    </DialogPrimitive.Trigger>
                    <EnlargedImage
                        image={image}
                        container={document.getElementById(PREVIEW_PANE_IDS.model)}
                        belowToolbar={belowToolbar}
                    />
                </DialogPrimitive.Root>
            )}
        </div>
    );
}
