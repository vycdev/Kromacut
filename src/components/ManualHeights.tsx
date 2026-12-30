import { memo, startTransition, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CollapsibleCard, DirtyDot, ResetButton } from '@/components/CollapsibleCard';
import { Sortable, SortableContent, SortableOverlay } from '@/components/ui/sortable';
import ThreeDColorRow from './ThreeDColorRow';
import { SliceSortMenu } from './SliceSortMenu';
import { AllColorLayers } from './AllColorLayers';
import { printableFirstLayerHeight } from '../lib/colorSliceHeight';
import type { SliceSort } from '../lib/colorSliceReconciliation';
import type { Swatch } from '../types';

interface ManualHeightsProps {
    /** The Manual tab is selected. */
    shown: boolean;
    filtered: Swatch[];
    /** Indices into `filtered`, first printed color first. */
    order: number[];
    heights: number[];
    layerHeight: number;
    firstLayerHeight: number;
    isResetState: boolean;
    onReset: () => void;
    onRowChange: (index: number, height: number) => void;
    onOrderChange: (order: string[]) => void;
    onSort: (sort: SliceSort) => void;
    onAllLayersChange: (layers: number) => void;
}

interface HeightsCardProps extends ManualHeightsProps {
    /** The heights the hidden tab may show. */
    settledHeights: number[];
}

/** How long the heights stay the same before the hidden tab follows. */
const SETTLE_MS = 300;

function canSkipRender(before: HeightsCardProps, now: HeightsCardProps): boolean {
    const keys = now.shown
        ? (Object.keys(now) as (keyof HeightsCardProps)[])
        : (['filtered', 'order', 'settledHeights'] as const);
    return keys.every((key) => before[key] === now[key]);
}

const HeightsCard = memo(function HeightsCard({
    filtered,
    order,
    heights,
    layerHeight,
    firstLayerHeight,
    isResetState,
    onReset,
    onRowChange,
    onOrderChange,
    onSort,
    onAllLayersChange,
}: HeightsCardProps) {
    const { t } = useTranslation('printing');
    return (
        <CollapsibleCard
            id="color-slice-heights"
            title={t('threeDControls.colorSliceHeights')}
            subtitle={t('threeDControls.dragToReorderAdjustSlidersToCustomize')}
            headingLevel={4}
            collapsedSummary={
                !isResetState ? (
                    <DirtyDot title={t('threeDControls.colorHeightsOrOrderModified')} />
                ) : undefined
            }
            actions={
                <>
                    <ResetButton
                        onClick={onReset}
                        disabled={isResetState}
                        title={t('threeDControls.resetAllHeightsAndSortByLuminance')}
                        ariaLabel={t('threeDControls.resetAllHeightsAndSorting')}
                    />
                    <span className="px-2 py-1 rounded-full bg-primary/10 text-primary text-xs font-semibold">
                        {t('threeDControls.colorCount', { count: filtered.length })}
                    </span>
                </>
            }
        >
            {order.length > 1 && order.length <= 256 && (
                <AllColorLayers
                    heights={heights}
                    order={order}
                    layerHeight={layerHeight}
                    firstLayerHeight={firstLayerHeight}
                    onChange={onAllLayersChange}
                >
                    <SliceSortMenu onSort={onSort} disabled={filtered.length < 2} />
                </AllColorLayers>
            )}
            <Sortable value={order.map(String)} onValueChange={onOrderChange}>
                <SortableContent asChild>
                    <div className="@container">
                        {order.length > 256 ? (
                            <div className="p-4 bg-destructive/10 border border-destructive/20 rounded-md text-sm text-destructive-foreground">
                                <p className="font-semibold mb-2">
                                    {t('threeDControls.tooManyColors', {
                                        count: order.length,
                                    })}
                                </p>
                                <p>{t('threeDControls.theImageHasMoreThan64UniqueColorsPlease')}</p>
                            </div>
                        ) : (
                            order.map((fi, idx) => {
                                const { hex } = filtered[fi];
                                return (
                                    <ThreeDColorRow
                                        key={`${hex}-${fi}`}
                                        fi={fi}
                                        hex={hex}
                                        value={heights[fi] ?? layerHeight}
                                        layerHeight={layerHeight}
                                        minHeight={
                                            idx === 0
                                                ? printableFirstLayerHeight(
                                                      layerHeight,
                                                      firstLayerHeight
                                                  )
                                                : layerHeight
                                        }
                                        onChange={onRowChange}
                                    />
                                );
                            })
                        )}
                    </div>
                </SortableContent>
                <SortableOverlay>
                    <div className="rounded-lg bg-primary/10 h-11" />
                </SortableOverlay>
            </Sortable>
        </CollapsibleCard>
    );
}, canSkipRender);

/**
 * The Manual tab: the height and the print order of every image color.
 *
 * It stays mounted while Auto-paint is selected, so switching to it is quick. Behind it, every key
 * typed in the print settings would redraw every color for nobody to see, so the hidden tab
 * follows once, after the typing. Showing it sooner brings it up to date in the same render.
 */
export function ManualHeights(props: ManualHeightsProps) {
    const { shown, heights } = props;
    const [settledHeights, setSettledHeights] = useState(heights);
    useEffect(() => {
        if (shown) return;
        const timer = window.setTimeout(
            () => startTransition(() => setSettledHeights(heights)),
            SETTLE_MS
        );
        return () => window.clearTimeout(timer);
    }, [shown, heights]);
    return <HeightsCard {...props} settledHeights={settledHeights} />;
}
