import { useTranslation } from 'react-i18next';
import { SEGMENT_GROUP, segmentClass } from '@/components/ui/segmented';
import { useTextSize } from '@/hooks/useTextSize';
import { TEXT_SIZES } from '@/lib/textSize';
import { cn } from '@/lib/utils';

/** The size of all text in the app, below the theme in Settings. */
export default function TextSizeSetting() {
    const { t } = useTranslation('common');
    const [textSize, setTextSize] = useTextSize();
    return (
        <section className="mt-5 space-y-3 border-t border-border pt-5">
            <div className="text-sm font-medium">{t('textSize.title')}</div>
            <div
                role="group"
                aria-label={t('textSize.title')}
                className={cn('grid grid-cols-3 gap-1', SEGMENT_GROUP)}
            >
                {TEXT_SIZES.map((size) => (
                    <button
                        key={size}
                        type="button"
                        data-testid={`text-size-${size}`}
                        onClick={() => setTextSize(size)}
                        aria-pressed={textSize === size}
                        className={segmentClass(
                            textSize === size,
                            'min-h-8 min-w-0 px-2 text-sm [overflow-wrap:anywhere] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-sm:px-1 max-sm:py-2 max-sm:text-xs'
                        )}
                    >
                        {t(`textSize.${size}`)}
                    </button>
                ))}
            </div>
        </section>
    );
}
