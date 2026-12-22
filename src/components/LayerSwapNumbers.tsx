import { useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

/** Free space in pixels between two labels. */
const GAP = 6;

interface LayerSwapNumbersProps {
    /** Layers where the filament changes, with the CSS position of their mark on the bar. */
    swaps: Array<{ layer: number; left: string }>;
    base: string;
    top: string;
}

/**
 * The row under the Layer preview bar: its two ends, and the layer number at each filament swap.
 * Numbers that would touch the one before them are left out, and an end label gives way to them.
 */
export default function LayerSwapNumbers({ swaps, base, top }: LayerSwapNumbersProps) {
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
                <span
                    key={`${layer}-${left}`}
                    data-testid="layer-preview-swap"
                    title={t('threeDView.swapLayer', { layer })}
                    className="absolute top-0 -translate-x-1/2 font-semibold tabular-nums"
                    style={{ left }}
                >
                    {layer}
                </span>
            ))}
            <span>{top}</span>
        </div>
    );
}
