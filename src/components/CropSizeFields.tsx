import { useRef, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { NumberInput } from '@/components/ui/input';
import { sizeCrop, type CropRect, type CropShape } from '../lib/cropBox';

const PIXEL_UNIT = 'px';

interface Props {
    selection: CropRect;
    image: { width: number; height: number };
    shape: CropShape;
    style: CSSProperties;
    onChange: (selection: CropRect) => void;
}

/** The size of the crop selection next to its box, with both sides open for typing. */
export function CropSizeFields({ selection, image, shape, style, onChange }: Props) {
    const { t } = useTranslation('workspace');
    // Every typed digit starts from the box as it was: 1 on the way to 120 must not move it.
    // Once the box changes in another way, such as a drag, typing starts from there.
    const startRef = useRef(selection);
    const typedRef = useRef<CropRect | null>(null);
    const field = (side: 'width' | 'height') => (
        <NumberInput
            value={selection[side]}
            min={1}
            max={image[side]}
            step={1}
            inputMode="numeric"
            aria-label={t(`imageResizePanel.${side}`)}
            data-testid={`crop-${side}`}
            className="h-6 w-13 rounded border-0 bg-background/15 px-1 text-center text-[13px] font-semibold shadow-none focus-visible:ring-2 md:text-[13px]"
            onFocus={(event) => {
                typedRef.current = null;
                event.target.select();
            }}
            onChange={(event) => {
                const typed = Math.round(Number(event.target.value));
                if (typed < 1) return;
                if (selection !== typedRef.current) startRef.current = selection;
                typedRef.current = sizeCrop(startRef.current, side, typed, image, shape);
                onChange(typedRef.current);
            }}
            onKeyDown={(event) => {
                if (event.key === 'Enter') (document.activeElement as HTMLElement | null)?.blur();
            }}
        />
    );
    return (
        <div
            className="crop-size bg-foreground text-background"
            style={style}
            // The overlay keeps presses from the canvas, and with that from fields too.
            onMouseDown={(event) => event.stopPropagation()}
        >
            {field('width')}
            <span aria-hidden>×</span>
            {field('height')}
            <span aria-hidden>{PIXEL_UNIT}</span>
            <span className="sr-only" role="status" data-testid="crop-size">
                {t('canvasPreview.imageDimensions', {
                    width: selection.width,
                    height: selection.height,
                })}
            </span>
        </div>
    );
}
