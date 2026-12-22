import { useTranslation } from 'react-i18next';
import React, { useState, useEffect } from 'react';
import { Slider } from '@/components/ui/slider';
import { GripVertical } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SortableItem, SortableItemHandle } from '@/components/ui/sortable';
import { printLayerStartingAt } from '../lib/colorSliceHeight';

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

    // Sync tempValue when the value prop changes (e.g., when layerHeight changes)
    useEffect(() => {
        setTempValue(value);
    }, [value]);

    const handleChange = (v: number[]) => {
        setTempValue(v[0]);
    };

    const handleValueCommit = (v: number[]) => {
        onChange(fi, v[0]);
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
                        min={typeof minHeight === 'number' ? minHeight : layerHeight}
                        max={10}
                        step={layerHeight}
                        value={[tempValue]}
                        onValueChange={handleChange}
                        onValueCommit={handleValueCommit}
                        className="cursor-pointer"
                    />
                </div>

                {/* An unseen two-digit count reserves the width, so the sliders end in line. */}
                <div
                    data-testid="color-layer-count"
                    className="grid shrink-0 text-right text-xs tabular-nums text-muted-foreground *:col-start-1 *:row-start-1"
                >
                    <span className="invisible" aria-hidden>
                        {t('threeDColorRow.layerCount', { count: 88 })}
                    </span>
                    <span>{t('threeDColorRow.layerCount', { count: layers })}</span>
                </div>

                <div className="shrink-0 px-1 text-xs font-medium tabular-nums">
                    {tempValue.toFixed(2)} mm
                </div>
            </div>
        </SortableItem>
    );
}

export default React.memo(ThreeDColorRowInner);
