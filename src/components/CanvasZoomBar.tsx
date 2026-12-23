import { useId, useState } from 'react';
import { Maximize, Maximize2, Minimize2, Minus, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import { ZOOM_STEP } from '../hooks/useCanvasShortcuts';
import { formatFixed } from '../lib/numberFormat';

interface Props {
    /** Screen pixels per image pixel. */
    scale: number;
    /** The whole image is already centered in view. */
    fitted: boolean;
    onZoom: (factor: number) => void;
    /** Zooms to this many screen pixels per image pixel. */
    onZoomTo: (scale: number) => void;
    onFit: () => void;
    pixelGrid: boolean;
    onPixelGridChange?: (on: boolean) => void;
    fullScreen: boolean;
    onFullScreenChange?: (fullScreen: boolean) => void;
}

const LEVELS = [4, 2, 1, 0.5];
const BUTTON = 'h-8 w-8 bg-transparent hover:bg-muted';
const ITEM =
    'flex h-8 w-full cursor-pointer items-center justify-between gap-3 rounded-sm px-2.5 text-left text-sm tabular-nums hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:outline-none';

/** Zoom controls in the corner of the 2D canvas. The canvas also takes the wheel and pinching. */
export default function CanvasZoomBar({
    scale,
    fitted,
    onZoom,
    onZoomTo,
    onFit,
    pixelGrid,
    onPixelGridChange,
    fullScreen,
    onFullScreenChange,
}: Props) {
    const { t, i18n } = useTranslation('workspace');
    const [open, setOpen] = useState(false);
    const gridId = useId();
    const fullScreenLabel = t(
        fullScreen ? 'printing:threeDView.exitFullScreen' : 'printing:threeDView.fullScreen'
    );
    const percent = scale * 100;
    const shown = `${formatFixed(percent, percent < 10 ? 1 : 0, i18n.resolvedLanguage)}%`;
    const choose = (action: () => void) => {
        setOpen(false);
        action();
    };
    return (
        <div
            role="group"
            aria-label={t('canvasPreview.zoom')}
            data-testid="canvas-zoom"
            className="flex cursor-default items-center gap-0.5 rounded-lg border border-border bg-card p-0.5 shadow-sm"
        >
            <Button
                type="button"
                variant="ghost"
                size="icon"
                className={BUTTON}
                onClick={() => onZoom(1 / ZOOM_STEP)}
                title={t('canvasPreview.zoomOut')}
                aria-label={t('canvasPreview.zoomOut')}
                aria-keyshortcuts="-"
            >
                <Minus aria-hidden />
            </Button>
            <Popover open={open} onOpenChange={setOpen}>
                <PopoverTrigger asChild>
                    <button
                        type="button"
                        title={t('canvasPreview.zoomLevel')}
                        aria-label={`${t('canvasPreview.zoomLevel')}: ${shown}`}
                        className="h-8 min-w-12 cursor-pointer rounded-md px-1 text-center text-xs font-medium tabular-nums transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-accent"
                        data-testid="canvas-zoom-value"
                    >
                        {shown}
                    </button>
                </PopoverTrigger>
                <PopoverContent
                    side="top"
                    sideOffset={8}
                    className="w-auto min-w-36 p-1"
                    aria-label={t('canvasPreview.zoomLevel')}
                >
                    {LEVELS.map((level) => {
                        const current = !fitted && Math.abs(scale / level - 1) < 1e-3;
                        return (
                            <button
                                key={level}
                                type="button"
                                aria-current={current || undefined}
                                className={cn(ITEM, current && 'bg-accent')}
                                onClick={() => choose(() => onZoomTo(level))}
                                data-testid={`canvas-zoom-${level * 100}`}
                            >
                                {`${formatFixed(level * 100, 0, i18n.resolvedLanguage)}%`}
                                {level === 1 ? (
                                    <kbd
                                        className="font-sans text-xs text-muted-foreground"
                                        aria-hidden
                                    >
                                        1
                                    </kbd>
                                ) : null}
                            </button>
                        );
                    })}
                    <div className="my-1 h-px bg-border" aria-hidden />
                    <button
                        type="button"
                        aria-current={fitted || undefined}
                        className={cn(ITEM, fitted && 'bg-accent')}
                        onClick={() => choose(onFit)}
                        data-testid="canvas-zoom-fit-item"
                    >
                        {t('canvasPreview.fitShort')}
                        <kbd className="font-sans text-xs text-muted-foreground" aria-hidden>
                            0
                        </kbd>
                    </button>
                    {onPixelGridChange ? (
                        <>
                            <div className="my-1 h-px bg-border" aria-hidden />
                            <label
                                htmlFor={gridId}
                                className="flex cursor-pointer items-center justify-between gap-4 rounded-sm px-2.5 py-1.5 text-sm"
                            >
                                <span>
                                    {t('canvasPreview.pixelGrid')}
                                    <span className="block text-xs text-muted-foreground">
                                        {t('canvasPreview.pixelGridHint')}
                                    </span>
                                </span>
                                <Switch
                                    id={gridId}
                                    checked={pixelGrid}
                                    onCheckedChange={onPixelGridChange}
                                    aria-label={t('canvasPreview.pixelGrid')}
                                    data-testid="pixel-grid-switch"
                                />
                            </label>
                        </>
                    ) : null}
                </PopoverContent>
            </Popover>
            <Button
                type="button"
                variant="ghost"
                size="icon"
                className={BUTTON}
                onClick={() => onZoom(ZOOM_STEP)}
                title={t('canvasPreview.zoomIn')}
                aria-label={t('canvasPreview.zoomIn')}
                aria-keyshortcuts="Plus"
            >
                <Plus aria-hidden />
            </Button>
            <span aria-hidden className="mx-0.5 h-5 w-px bg-border" />
            <Button
                type="button"
                variant="ghost"
                size="icon"
                // The smallest phones have Fit in the zoom menu only.
                className={cn(BUTTON, '@max-[23.5rem]:hidden')}
                onClick={onFit}
                disabled={fitted}
                title={t('canvasPreview.fit')}
                aria-label={t('canvasPreview.fit')}
                aria-keyshortcuts="0"
                data-testid="canvas-zoom-fit"
            >
                <Maximize aria-hidden />
            </Button>
            {onFullScreenChange && (
                <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className={BUTTON}
                    onClick={() => onFullScreenChange(!fullScreen)}
                    title={fullScreenLabel}
                    aria-label={fullScreenLabel}
                    data-testid="full-screen-canvas"
                >
                    {fullScreen ? <Minimize2 aria-hidden /> : <Maximize2 aria-hidden />}
                </Button>
            )}
        </div>
    );
}
