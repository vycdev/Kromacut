import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Image as ImageIcon, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import {
    modelImageShown,
    saveModelImageShown,
    subscribeToModelImageShown,
} from '../lib/modelImagePreference';

/** Longest side of the drawn picture, enough for the inset on dense screens. */
const MAX_SIDE = 400;

/** Draws the shared image canvas small, so the image is not decoded again. */
function InsetPicture({ image, label }: { image: HTMLCanvasElement; label: string }) {
    const ref = useRef<HTMLCanvasElement>(null);
    useLayoutEffect(() => {
        const canvas = ref.current;
        const context = canvas?.getContext('2d');
        if (!canvas || !context) return;
        const scale = Math.min(1, MAX_SIDE / Math.max(image.width, image.height));
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        context.imageSmoothingQuality = 'high';
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
    }, [image]);
    return (
        <canvas
            ref={ref}
            role="img"
            aria-label={label}
            data-testid="model-image"
            className="block max-h-40 w-full bg-background object-contain"
        />
    );
}

/**
 * A small picture of the 2D image beside the 3D model, to compare them. Its button hides it, and
 * the same corner brings it back; the choice is remembered. Phones start with it hidden.
 */
export default function ModelImageInset({ image }: { image: HTMLCanvasElement }) {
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
            {shown && <InsetPicture image={image} label={t('threeDView.imageInset')} />}
        </div>
    );
}
