import { Check, Shrink } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { SEGMENT_GROUP, segmentClass } from '@/components/ui/segmented';
import { cn } from '@/lib/utils';
import { CROP_SHAPES, type CropShape } from '../lib/cropBox';

interface Props {
    shape: CropShape;
    onShapeChange: (shape: CropShape) => void;
    /** Fits the box to the visible pixels; absent when nothing around them is empty. */
    onTrim?: () => void;
    canApply: boolean;
    onCancel: () => void;
    onApply: () => void;
}

/** The Crop tool's row under the 2D preview toolbar; on phones, under the image. */
export function CropToolOptions({
    shape,
    onShapeChange,
    onTrim,
    canApply,
    onCancel,
    onApply,
}: Props) {
    const { t } = useTranslation('workspace');
    return (
        <div
            className="flex w-full flex-col gap-2.5 border-t bg-card px-4 py-3 sm:w-auto sm:max-w-full sm:flex-row sm:flex-wrap sm:items-center sm:justify-end sm:gap-2 sm:rounded-md sm:border sm:border-border/40 sm:p-1.5 sm:shadow-md"
            data-testid="crop-options"
            role="group"
            aria-label={t('previewActions.crop')}
        >
            <div
                role="group"
                aria-label={t('previewActions.cropShape')}
                className={cn('flex h-8 gap-0.5', SEGMENT_GROUP)}
            >
                {CROP_SHAPES.map((option) => (
                    <button
                        key={option}
                        type="button"
                        aria-pressed={shape === option}
                        onClick={() => onShapeChange(option)}
                        data-testid={`crop-shape-${option}`}
                        className={segmentClass(
                            shape === option,
                            'h-6 cursor-pointer whitespace-nowrap px-2.5 text-xs tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-sm:flex-1 max-sm:px-1 sm:max-lg:px-1.5'
                        )}
                    >
                        {option === 'free' ? t('previewActions.cropFree') : option}
                    </button>
                ))}
            </div>
            <div className="flex gap-2 max-sm:flex-wrap">
                {onTrim && (
                    <Button
                        size="sm"
                        variant="outline"
                        title={t('previewActions.trimHint')}
                        aria-label={t('previewActions.trim')}
                        onClick={onTrim}
                        data-testid="crop-trim"
                        className="border-border bg-transparent hover:border-border hover:bg-muted max-sm:flex-1 sm:max-lg:w-8 sm:max-lg:px-0"
                    >
                        {/* A tablet has room for the icon only. */}
                        <Shrink className="hidden sm:max-lg:block" aria-hidden />
                        <span className="sm:max-lg:hidden">{t('previewActions.trim')}</span>
                    </Button>
                )}
                <Button
                    size="sm"
                    variant="outline"
                    title={t('borderTool.cancel')}
                    aria-label={t('previewActions.cancelCrop')}
                    onClick={onCancel}
                    className="border-border bg-transparent hover:border-border hover:bg-muted max-sm:flex-1"
                >
                    {t('previewActions.cancel')}
                </Button>
                <Button
                    size="sm"
                    disabled={!canApply}
                    aria-label={t('previewActions.saveCrop')}
                    onClick={onApply}
                    className="shadow-none max-sm:flex-1"
                >
                    <Check className="sm:max-lg:hidden" aria-hidden />
                    {/* A tablet has room for the short word only. */}
                    <span className="sm:max-lg:hidden">{t('previewActions.saveCrop')}</span>
                    <span className="hidden sm:max-lg:inline">{t('previewActions.apply')}</span>
                </Button>
            </div>
        </div>
    );
}
