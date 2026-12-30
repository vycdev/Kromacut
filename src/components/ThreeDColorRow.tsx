import { useTranslation } from 'react-i18next';
import React, { useState } from 'react';
import { Slider } from '@/components/ui/slider';
import { GripVertical, Layers } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { NumberInput } from '@/components/ui/input';
import { SortableItem, SortableItemHandle } from '@/components/ui/sortable';
import {
    MAX_COLOR_SLICE_HEIGHT,
    printLayerStartingAt,
    snapColorSliceHeight,
} from '../lib/colorSliceHeight';
import { trimDecimals } from '../lib/numberFormat';

/** Two decimals, or up to four when the height needs them. */
function heightText(height: number) {
    const short = height.toFixed(2);
    return Number(short) === Number(height.toFixed(4)) ? short : trimDecimals(height, 4);
}

type Props = {
    fi: number;
    hex: string;
    value: number;
    layerHeight: number;
    minHeight?: number;
    onChange: (fi: number, value: number) => void;
};

function ThreeDColorRowInner({ fi, hex, value, layerHeight, minHeight, onChange }: Props) {
    const { t } = useTranslation('printing');
    const [tempValue, setTempValue] = useState<number>(value);

    // Follow the value prop when it changes (e.g., when layerHeight changes). Doing it here instead
    // of in an effect saves every row a second render.
    const [seenValue, setSeenValue] = useState<number>(value);
    if (!Object.is(seenValue, value)) {
        setSeenValue(value);
        setTempValue(value);
    }

    const handleChange = (v: number[]) => {
        setTempValue(v[0]);
    };

    const handleValueCommit = (v: number[]) => {
        onChange(fi, v[0]);
    };

    // What is being typed in the height field, until it is applied.
    const [draft, setDraft] = useState<string | null>(null);
    const lowest = minHeight ?? layerHeight;
    const applyHeight = (height: number) => {
        setDraft(null);
        const snapped = snapColorSliceHeight(height, layerHeight, lowest, lowest > layerHeight);
        setTempValue(snapped);
        if (snapped !== value) onChange(fi, snapped);
    };
    const applyDraft = () => {
        if (draft === null) return;
        const typed = Number(draft);
        if (draft.trim() === '' || !Number.isFinite(typed)) setDraft(null);
        else applyHeight(typed);
    };

    // The first color's lowest height is one first layer; every other step is one regular layer.
    const layers = printLayerStartingAt(tempValue, layerHeight, minHeight ?? layerHeight) - 1;

    return (
        <SortableItem value={String(fi)} asChild>
            <div className="flex gap-2 items-center px-1 py-1.5 rounded-lg transition-all duration-200 group hover:bg-primary/5 data-dragging:bg-primary/15 data-dragging:shadow-lg border border-border/0 hover:border-border/50 hover:shadow-sm">
                {/* Drag handle */}
                <SortableItemHandle asChild>
                    <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 flex-shrink-0 text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors"
                        aria-label={t('threeDColorRow.reorderColorDragHandle')}
                        title={t('threeDColorRow.dragToReorder')}
                    >
                        <GripVertical className="h-4 w-4" />
                    </Button>
                </SortableItemHandle>

                {/* Color swatch with border */}
                <div
                    className="flex-shrink-0 w-8 h-6 border-2 border-border rounded-md shadow-sm transition-all duration-200 hover:shadow-md hover:border-primary/50 ring-1 ring-black/10"
                    style={{ background: hex }}
                    title={hex}
                    aria-label={t('threeDColorRow.colorSwatch', { hex })}
                />

                {/* Height slider - interactive area */}
                <div className="flex-1">
                    <Slider
                        aria-label={t('threeDColorRow.heightSlider', { hex })}
                        min={lowest}
                        max={10}
                        step={layerHeight}
                        value={[tempValue]}
                        onValueChange={handleChange}
                        onValueCommit={handleValueCommit}
                        className="cursor-pointer"
                    />
                </div>

                {/* An unseen two-digit count reserves the width, so the sliders end in line. In a
                    narrow sidebar an icon stands for the word, which leaves room to slide. */}
                <div
                    data-testid="color-layer-count"
                    title={t('threeDColorRow.layerCount', { count: layers })}
                    className="relative grid shrink-0 text-right text-xs tabular-nums text-muted-foreground *:col-start-1 *:row-start-1"
                >
                    <span className="invisible @max-[22rem]:hidden" aria-hidden>
                        {t('threeDColorRow.layerCount', { count: 88 })}
                    </span>
                    <span className="@max-[22rem]:sr-only">
                        {t('threeDColorRow.layerCount', { count: layers })}
                    </span>
                    <span
                        className="hidden min-w-8 items-center justify-between gap-1 @max-[22rem]:flex"
                        aria-hidden
                    >
                        <Layers className="size-3.5" />
                        {layers}
                    </span>
                </div>

                {/* The unit is part of the field, so a click on it starts typing too. */}
                <label className="flex h-7 shrink-0 cursor-text items-center gap-1 rounded-md border border-input bg-background px-1.5 text-xs font-medium tabular-nums transition-colors hover:border-primary/50 focus-within:ring-1 focus-within:ring-ring">
                    <NumberInput
                        aria-label={t('threeDColorRow.typeHeight', { hex })}
                        min={lowest}
                        max={MAX_COLOR_SLICE_HEIGHT}
                        step={layerHeight}
                        value={draft ?? heightText(tempValue)}
                        onChange={(event) => setDraft(event.target.value)}
                        onFocus={(event) => event.target.select()}
                        onBlur={applyDraft}
                        onKeyDown={(event) => {
                            const up = event.key === 'ArrowUp';
                            if (up || event.key === 'ArrowDown') {
                                // One printed layer at a time.
                                const from = Number(draft?.trim() || tempValue);
                                applyHeight(from + (up ? layerHeight : -layerHeight));
                            } else if (event.key === 'Enter') {
                                applyDraft();
                            } else if (event.key === 'Escape' && draft !== null) {
                                event.stopPropagation();
                                setDraft(null);
                            }
                        }}
                        className="h-auto w-9 rounded-none border-0 p-0 text-right text-xs shadow-none focus-visible:ring-0 md:text-xs"
                    />
                    mm
                </label>
            </div>
        </SortableItem>
    );
}

export default React.memo(ThreeDColorRowInner);
