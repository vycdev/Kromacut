import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { ENLARGED_SIDE, Picture } from './ModelImageInset';

/** The 2D image as one half of the 3D view, beside the model or above it on a narrow pane. */
export default function ModelImagePane({
    image,
    belowToolbar,
    onClose,
}: {
    image: HTMLCanvasElement;
    /** The preview toolbar floats over the pane, so the image starts below it. */
    belowToolbar: boolean;
    onClose: () => void;
}) {
    const { t } = useTranslation('printing');
    return (
        <div
            data-testid="model-image-pane"
            className={cn(
                'relative min-h-0 min-w-0 shrink-0 basis-1/2 border-b border-border bg-canvas p-4 pt-12 @min-[44rem]:border-b-0 @min-[44rem]:border-r',
                belowToolbar && 'pt-28'
            )}
        >
            <div
                className={cn(
                    'absolute inset-x-2 top-2 flex items-center justify-between',
                    belowToolbar && 'top-[4.25rem]'
                )}
            >
                <span className="rounded-full bg-background/85 px-2 py-1 text-xs font-medium text-muted-foreground">
                    {t('threeDView.imageInset')}
                </span>
                <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    onClick={onClose}
                    title={t('threeDView.closeImage')}
                    aria-label={t('threeDView.closeImage')}
                    data-testid="close-side-by-side"
                    className="h-8 w-8 border-border bg-card shadow-sm hover:border-border hover:bg-muted"
                >
                    <X aria-hidden />
                </Button>
            </div>
            <Picture
                image={image}
                label={t('threeDView.imageInset')}
                maxSide={ENLARGED_SIDE}
                testId="side-by-side-image"
                className="block h-full w-full object-contain"
                // Small pixel images stay crisp, like on the 2D canvas.
                style={{
                    imageRendering:
                        Math.max(image.width, image.height) < 400 ? 'pixelated' : undefined,
                }}
            />
        </div>
    );
}
