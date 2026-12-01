import { useTranslation } from 'react-i18next';
import React, { useEffect, useRef } from 'react';
import { Eye, Pipette } from 'lucide-react';

interface Inset {
    before: HTMLCanvasElement;
    after: HTMLCanvasElement;
}

interface Props {
    /** Pill text at the top of the canvas: the pick hint or the merge preview caption. */
    caption: string | null;
    /** The canvas shows a preview (eye icon) rather than waiting for a pick (pipette icon). */
    previewing?: boolean;
    /** Bottom keeps a tool preview's note clear of the tool options under the toolbar. */
    placement?: 'top' | 'bottom';
    /** Zoomed crops of the same area before and after a previewed merge. */
    inset: Inset | null;
    insetSize: number;
}

/** Copies a small crop canvas into a visible one, scaled up with crisp pixels. */
const InsetCanvas: React.FC<{ source: HTMLCanvasElement; size: number; label: string }> = ({
    source,
    size,
    label,
}) => {
    const ref = useRef<HTMLCanvasElement | null>(null);
    useEffect(() => {
        const c = ref.current;
        if (!c) return;
        c.width = source.width;
        c.height = source.height;
        const ctx = c.getContext('2d');
        if (!ctx) return;
        ctx.clearRect(0, 0, c.width, c.height);
        ctx.drawImage(source, 0, 0);
    }, [source]);
    return (
        <figure className="flex flex-col gap-1">
            <canvas
                ref={ref}
                className="rounded-sm bg-muted"
                style={{ width: size, height: size, imageRendering: 'pixelated' }}
                aria-hidden
            />
            <figcaption className="text-[11px] text-muted-foreground">{label}</figcaption>
        </figure>
    );
};

/**
 * Captions over the 2D canvas (the pick hint, the merge or tool preview note) and the merge
 * preview's before/after inset.
 */
export const SwatchCanvasOverlay: React.FC<Props> = ({
    caption,
    previewing = false,
    placement = 'top',
    inset,
    insetSize,
}) => {
    const { t } = useTranslation('workspace');
    return (
        <>
            {caption ? (
                <div
                    className={`absolute ${placement === 'bottom' ? 'bottom-4' : 'top-14'} left-1/2 z-30 -translate-x-1/2 max-w-[calc(100%-1rem)] flex items-center gap-2 rounded-full border border-border/60 bg-card/95 px-3 py-1 text-xs text-foreground shadow-md pointer-events-none`}
                    data-testid="swatch-canvas-caption"
                    role="status"
                >
                    {previewing || inset ? (
                        <Eye className="h-3.5 w-3.5 shrink-0" aria-hidden />
                    ) : (
                        <Pipette className="h-3.5 w-3.5 shrink-0" aria-hidden />
                    )}
                    <span className="truncate">{caption}</span>
                </div>
            ) : null}
            {inset ? (
                <div
                    className="absolute bottom-2 right-2 z-30 flex gap-2 rounded-lg border border-border/60 bg-card/95 p-2 shadow-lg pointer-events-none"
                    data-testid="swatch-merge-inset"
                    aria-hidden
                >
                    <InsetCanvas
                        source={inset.before}
                        size={insetSize}
                        label={t('swatchesPanel.insetBefore')}
                    />
                    <InsetCanvas
                        source={inset.after}
                        size={insetSize}
                        label={t('swatchesPanel.insetMerged')}
                    />
                </div>
            ) : null}
        </>
    );
};
