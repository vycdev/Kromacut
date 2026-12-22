import { useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '../lib/utils';

/** Free space in pixels between two labels. */
const GAP = 6;
/** The labels are small, so a wider area around them takes the click. */
const LABEL_BUTTON =
    'cursor-pointer rounded-sm transition-colors after:absolute after:-inset-x-2 after:-top-1 after:-bottom-2.5 hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring';

interface LayerSwapNumbersProps {
    /** Layers where the filament changes, with the CSS position of their mark on the bar. */
    swaps: Array<{ layer: number; left: string }>;
    base: string;
    top: string;
    /** The highest layer shown. */
    shown: number;
    /** Shows the print up to a layer, or all of it. */
    onShow: (layer: number | 'all') => void;
}

/**
 * The row under the Layer preview bar: its two ends, and the layer number at each filament swap.
 * Pressing a number shows the print up to that layer, and pressing the top label shows all of it.
 * Numbers that would touch the one before them are left out, and an end label gives way to them.
 */
export default function LayerSwapNumbers({
    swaps,
    base,
    top,
    shown,
    onShow,
}: LayerSwapNumbersProps) {
    const { t } = useTranslation('printing');
    const rowRef = useRef<HTMLDivElement>(null);
    const key = swaps.map(({ layer, left }) => `${layer}@${left}`).join('|');
    useLayoutEffect(() => {
        const row = rowRef.current;
        if (!row) return;
        const update = () => {
            const [baseLabel, ...rest] = Array.from(row.children) as HTMLElement[];
            const topLabel = rest.pop();
            if (!baseLabel || !topLabel) return;
            const base = baseLabel.getBoundingClientRect();
            const top = topLabel.getBoundingClientRect();
            let free = -Infinity;
            let first = Infinity;
            for (const number of rest) {
                const { left, right } = number.getBoundingClientRect();
                const fits = left >= free;
                number.style.visibility = fits ? 'visible' : 'hidden';
                if (!fits) continue;
                free = right + GAP;
                first = Math.min(first, left);
            }
            baseLabel.style.visibility = base.right + GAP <= first ? 'visible' : 'hidden';
            topLabel.style.visibility = top.left >= free ? 'visible' : 'hidden';
        };
        const observer = new ResizeObserver(update);
        observer.observe(row);
        update();
        return () => observer.disconnect();
    }, [key, base, top]);

    return (
        <div
            ref={rowRef}
            className="relative flex justify-between text-[11px] leading-none text-muted-foreground"
        >
            <span>{base}</span>
            {swaps.map(({ layer, left }) => (
                <button
                    key={`${layer}-${left}`}
                    type="button"
                    data-testid="layer-preview-swap"
                    onClick={() => onShow(layer)}
                    aria-pressed={layer === shown}
                    title={t('threeDView.showToLayer', { layer })}
                    aria-label={t('threeDView.showToLayer', { layer })}
                    className={cn(
                        LABEL_BUTTON,
                        'absolute top-0 -translate-x-1/2 font-semibold tabular-nums',
                        layer === shown && 'text-foreground'
                    )}
                    style={{ left }}
                >
                    {layer}
                </button>
            ))}
            <button
                type="button"
                data-testid="layer-preview-all"
                onClick={() => onShow('all')}
                title={t('threeDView.showAllLayers')}
                className={cn(LABEL_BUTTON, 'relative')}
            >
                {top}
            </button>
        </div>
    );
}
