import { useMemo, useState, type ReactNode } from 'react';
import { Minus, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { NumberInput } from '@/components/ui/input';
import { maxSliceLayers, sliceLayerCounts } from '../lib/colorSliceReconciliation';

const STEP_BUTTON =
    'flex h-full w-7 cursor-pointer items-center justify-center text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:text-accent-foreground focus-visible:outline-none disabled:pointer-events-none disabled:opacity-40';

/** Gives every Manual color the same number of layers. `children` go beside it. */
export function AllColorLayers({
    heights,
    order,
    layerHeight,
    firstLayerHeight,
    onChange,
    children,
}: {
    heights: number[];
    order: number[];
    layerHeight: number;
    firstLayerHeight: number;
    onChange: (layers: number) => void;
    children?: ReactNode;
}) {
    const { t } = useTranslation('printing');
    const [fewest, most] = useMemo(() => {
        const counts = sliceLayerCounts(heights, order, layerHeight, firstLayerHeight);
        return [Math.min(...counts), Math.max(...counts)];
    }, [heights, order, layerHeight, firstLayerHeight]);
    const mixed = fewest !== most;
    const limit = maxSliceLayers(layerHeight, firstLayerHeight);
    // What is being typed, until it is applied.
    const [draft, setDraft] = useState<string | null>(null);
    const apply = (layers: number) => {
        setDraft(null);
        onChange(Math.max(1, Math.min(limit, Math.round(layers))));
    };
    const applyDraft = () => {
        if (draft === null) return;
        if (draft.trim() === '' || !Number.isFinite(Number(draft))) setDraft(null);
        else apply(Number(draft));
    };
    const step = (up: boolean) => {
        const typed = draft?.trim() ? Number(draft) : NaN;
        if (Number.isFinite(typed)) apply(typed + (up ? 1 : -1));
        // Mixed colors first level out: down to the thinnest, or up to the thickest.
        else apply(up ? (mixed ? most : most + 1) : mixed ? fewest : fewest - 1);
    };
    return (
        <div className="mb-3 flex items-center justify-between gap-2 pl-2 pr-1">
            <span className="text-xs font-medium text-muted-foreground">
                {t('threeDControls.layersPerColor')}
            </span>
            <div className="flex shrink-0 items-center gap-2">
                <div className="flex h-8 items-center overflow-hidden rounded-md border border-input bg-background focus-within:ring-1 focus-within:ring-ring">
                    <button
                        type="button"
                        className={STEP_BUTTON}
                        aria-label={t('threeDControls.fewerLayers')}
                        disabled={!mixed && fewest <= 1}
                        onClick={() => step(false)}
                    >
                        <Minus className="h-3.5 w-3.5" aria-hidden />
                    </button>
                    <NumberInput
                        aria-label={t('threeDControls.layersPerColor')}
                        min={1}
                        max={limit}
                        step={1}
                        value={draft ?? (mixed ? '' : String(most))}
                        placeholder={t('threeDControls.mixedLayers')}
                        data-testid="all-color-layers"
                        onChange={(event) => setDraft(event.target.value)}
                        onFocus={(event) => event.target.select()}
                        onBlur={applyDraft}
                        onKeyDown={(event) => {
                            if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
                                step(event.key === 'ArrowUp');
                            } else if (event.key === 'Enter') {
                                applyDraft();
                            } else if (event.key === 'Escape' && draft !== null) {
                                event.stopPropagation();
                                setDraft(null);
                            }
                        }}
                        className="h-full w-16 rounded-none border-0 border-x border-input px-1 text-center text-xs font-medium tabular-nums shadow-none focus-visible:ring-0 md:text-xs"
                    />
                    <button
                        type="button"
                        className={STEP_BUTTON}
                        aria-label={t('threeDControls.moreLayers')}
                        disabled={!mixed && most >= limit}
                        onClick={() => step(true)}
                    >
                        <Plus className="h-3.5 w-3.5" aria-hidden />
                    </button>
                </div>
                {children}
            </div>
        </div>
    );
}
