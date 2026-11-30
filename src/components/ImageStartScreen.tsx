import { ImagePlus, Sparkles, Upload } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';

interface ImageStartScreenProps {
    /** A file is being dragged over the preview. */
    dragOver: boolean;
    /** Importing or processing; both actions wait until it finishes. */
    disabled: boolean;
    onChooseImage: () => void;
    onTrySample: () => void;
}

/** Empty 2D preview: a drop zone with Choose image and Try a sample. */
export default function ImageStartScreen({
    dragOver,
    disabled,
    onChooseImage,
    onTrySample,
}: ImageStartScreenProps) {
    const { t } = useTranslation('workspace');
    return (
        <div
            className="absolute inset-0 z-20 flex items-center justify-center overflow-y-auto bg-background p-4 sm:p-8"
            data-testid="image-start-screen"
        >
            <section
                aria-labelledby="image-start-title"
                className={`flex w-full max-w-xl flex-col items-center gap-3 rounded-2xl border-2 border-dashed px-6 py-10 text-center transition-colors sm:py-14 ${
                    dragOver ? 'border-primary bg-primary/10' : 'border-primary/40 bg-primary/5'
                }`}
            >
                <span className="flex h-16 w-16 items-center justify-center rounded-full bg-accent text-accent-foreground">
                    <Upload className="h-7 w-7" aria-hidden />
                </span>
                <h2 id="image-start-title" className="mt-2 text-xl font-bold">
                    {t('startScreen.title')}
                </h2>
                <p className="max-w-md text-sm text-muted-foreground">
                    {t('startScreen.description')}
                </p>
                <div className="mt-3 flex flex-wrap justify-center gap-3">
                    <Button
                        size="lg"
                        onClick={onChooseImage}
                        disabled={disabled}
                        data-testid="start-choose-image"
                    >
                        <ImagePlus className="h-4 w-4" aria-hidden />
                        {t('startScreen.chooseImage')}
                    </Button>
                    <Button
                        size="lg"
                        variant="outline"
                        onClick={onTrySample}
                        disabled={disabled}
                        data-testid="start-try-sample"
                    >
                        <Sparkles className="h-4 w-4" aria-hidden />
                        {t('startScreen.trySample')}
                    </Button>
                </div>
            </section>
        </div>
    );
}
