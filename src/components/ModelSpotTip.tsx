import { useEffect, useRef, useState, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { filamentNameForColor } from '../lib/filamentNames';
import { formatFixed } from '../lib/numberFormat';
import { layerOfSpot, type ModelSpot } from '../lib/previewPick';
import type { Filament } from '@/types';

interface ModelSpotTipProps {
    /** The pane whose pointer it follows. */
    paneRef: RefObject<HTMLElement | null>;
    pickSpot: (clientX: number, clientY: number) => Promise<ModelSpot | null>;
    /** Top of each printed layer in mm, after the bed at 0. */
    layerHeights: number[];
    filaments?: Filament[];
}

const REST_MS = 200;
/** Space between the pointer and the tip, in pixels. */
const GAP = 14;

/** The layer, height and filament under a mouse that rests on the print, and then moves over it. */
export default function ModelSpotTip({
    paneRef,
    pickSpot,
    layerHeights,
    filaments,
}: ModelSpotTipProps) {
    const { t, i18n } = useTranslation('printing');
    const [shown, setShown] = useState<(ModelSpot & { x: number; y: number }) | null>(null);
    const shownRef = useRef(false);
    shownRef.current = shown !== null;

    useEffect(() => {
        const pane = paneRef.current;
        if (!pane) return;
        let wanted: { x: number; y: number } | null = null;
        let timer: number | undefined;
        let picking = false;

        const pick = async () => {
            if (picking) return;
            picking = true;
            while (wanted) {
                const at = wanted;
                const spot = await pickSpot(at.x, at.y).catch(() => null);
                // Left, pressed or scrolled meanwhile.
                if (!wanted) break;
                const box = pane.getBoundingClientRect();
                setShown(spot && { ...spot, x: at.x - box.left, y: at.y - box.top });
                if (wanted === at) break;
            }
            picking = false;
        };
        const hide = () => {
            wanted = null;
            window.clearTimeout(timer);
            setShown(null);
        };
        const move = (event: PointerEvent) => {
            if (event.pointerType === 'touch' || event.buttons !== 0) return hide();
            wanted = { x: event.clientX, y: event.clientY };
            window.clearTimeout(timer);
            if (shownRef.current) void pick();
            else timer = window.setTimeout(() => void pick(), REST_MS);
        };
        pane.addEventListener('pointermove', move);
        pane.addEventListener('pointerdown', hide);
        pane.addEventListener('pointerleave', hide);
        pane.addEventListener('wheel', hide, { passive: true });
        // The view keys move the model from under a mouse that stays put.
        window.addEventListener('keydown', hide);
        return () => {
            hide();
            pane.removeEventListener('pointermove', move);
            pane.removeEventListener('pointerdown', hide);
            pane.removeEventListener('pointerleave', hide);
            pane.removeEventListener('wheel', hide);
            window.removeEventListener('keydown', hide);
        };
    }, [paneRef, pickSpot]);

    if (!shown) return null;
    const pane = paneRef.current;
    const toLeft = !!pane && shown.x > pane.clientWidth / 2;
    const toTop = !!pane && shown.y > pane.clientHeight / 2;
    return (
        <div
            className="pointer-events-none absolute z-10 w-max rounded-md border border-border/70 bg-popover px-2.5 py-2 text-popover-foreground shadow-lg"
            style={{
                left: shown.x + (toLeft ? -GAP : GAP),
                top: shown.y + (toTop ? -GAP : GAP),
                transform: `translate(${toLeft ? '-100%' : '0'}, ${toTop ? '-100%' : '0'})`,
            }}
            data-testid="model-spot"
            aria-hidden
        >
            <div className="text-xs font-semibold leading-tight tabular-nums">
                {t('threeDView.layerOf', {
                    layer: layerOfSpot(shown, layerHeights),
                    total: layerHeights.length - 1,
                })}
            </div>
            <div className="mt-1 text-[11px] text-muted-foreground tabular-nums">
                {t('threeDView.height', {
                    height: formatFixed(shown.height, 2, i18n.resolvedLanguage),
                })}
            </div>
            <div className="mt-1 flex items-center gap-1.5 text-[11px] font-semibold">
                <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full border border-border/70 shadow-sm"
                    style={{ backgroundColor: shown.color }}
                />
                <span className="max-w-40 truncate">
                    {filamentNameForColor(shown.color, filaments)}
                </span>
            </div>
        </div>
    );
}
