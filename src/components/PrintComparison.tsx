import { ChevronsLeftRight } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import photo from '../assets/workflow/fuji-photo.webp';
// The photo of the finished print in fuji-printed.webp, straightened to line up with the artwork.
import print from '../assets/workflow/fuji-print-flat.webp';

const imageClassName = 'absolute inset-0 h-full w-full object-cover';
const labelClassName =
    'absolute bottom-3 max-w-[calc(50%-1.5rem)] rounded-md bg-black/70 px-2.5 py-1 text-xs font-semibold text-white';

/** The artwork and the finished print in one frame, with a divider to drag between them. */
export default function PrintComparison() {
    const { t } = useTranslation('public');
    const [position, setPosition] = useState(50);

    return (
        <div
            data-testid="print-comparison"
            className="relative aspect-[1012/558] rounded-xl border border-border bg-muted shadow-xl select-none"
        >
            <div
                className="absolute inset-0 overflow-hidden rounded-[inherit]"
                style={{ clipPath: `inset(0 0 0 ${position}%)` }}
            >
                <img
                    src={print}
                    alt={t('landing.finishedKromacutPrint')}
                    loading="lazy"
                    className={imageClassName}
                />
                <span className={`${labelClassName} right-3`}>{t('landing.finishedPrint')}</span>
            </div>
            <div
                className="absolute inset-0 overflow-hidden rounded-[inherit]"
                style={{ clipPath: `inset(0 ${100 - position}% 0 0)` }}
            >
                <img
                    src={photo}
                    alt={t('landing.original2DArtwork')}
                    loading="lazy"
                    className={imageClassName}
                />
                <span className={`${labelClassName} left-3`}>{t('landing.original2DArtwork')}</span>
            </div>
            {/* Half a thumb wider on both sides, so the thumb's middle is the divider at any value. */}
            <input
                type="range"
                min={0}
                max={100}
                step="any"
                value={position}
                onChange={(event) => setPosition(event.target.valueAsNumber)}
                aria-label={t('landing.comparePrint')}
                aria-valuetext={`${Math.round(position)}%`}
                className="peer absolute inset-y-0 -left-5 z-10 m-0 block w-[calc(100%+2.5rem)] cursor-ew-resize touch-pan-y appearance-none opacity-0 [&::-moz-range-thumb]:h-full [&::-moz-range-thumb]:w-10 [&::-moz-range-thumb]:border-0 [&::-webkit-slider-runnable-track]:h-full [&::-webkit-slider-thumb]:h-full [&::-webkit-slider-thumb]:w-10 [&::-webkit-slider-thumb]:appearance-none"
            />
            <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 z-20 w-0.5 -translate-x-1/2 bg-white shadow-[0_0_0_1px_rgb(0_0_0/0.2)] peer-focus-visible:[&>span]:ring-2 peer-focus-visible:[&>span]:ring-offset-2"
                style={{ left: `${position}%` }}
            >
                <span className="absolute left-1/2 top-1/2 grid size-10 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-white text-blue-700 shadow-lg ring-blue-700">
                    <ChevronsLeftRight className="size-5" />
                </span>
            </span>
        </div>
    );
}
