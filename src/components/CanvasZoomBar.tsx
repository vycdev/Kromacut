import { Maximize, Minus, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { formatFixed } from '../lib/numberFormat';

interface Props {
    /** Screen pixels per image pixel. */
    scale: number;
    /** The whole image is already centered in view. */
    fitted: boolean;
    onZoom: (factor: number) => void;
    onFit: () => void;
    className?: string;
}

const STEP = 1.25;
const BUTTON = 'h-8 w-8 bg-transparent hover:bg-muted';

/** Zoom controls in the corner of the 2D canvas. The canvas also takes the wheel and pinching. */
export default function CanvasZoomBar({ scale, fitted, onZoom, onFit, className }: Props) {
    const { t, i18n } = useTranslation('workspace');
    const percent = scale * 100;
    return (
        <div
            role="group"
            aria-label={t('canvasPreview.zoom')}
            data-testid="canvas-zoom"
            className={cn(
                'absolute bottom-2 right-2 z-40 flex cursor-default items-center gap-0.5 rounded-lg border border-border bg-card p-0.5 shadow-sm sm:bottom-4 sm:right-4',
                className
            )}
            // The canvas pans, paints and picks colors on presses; these are not for it.
            onPointerDown={(event) => event.stopPropagation()}
            onMouseDown={(event) => event.stopPropagation()}
        >
            <Button
                type="button"
                variant="ghost"
                size="icon"
                className={BUTTON}
                onClick={() => onZoom(1 / STEP)}
                title={t('canvasPreview.zoomOut')}
                aria-label={t('canvasPreview.zoomOut')}
            >
                <Minus aria-hidden />
            </Button>
            <span
                className="min-w-11 text-center text-xs font-medium tabular-nums"
                data-testid="canvas-zoom-value"
            >
                {`${formatFixed(percent, percent < 10 ? 1 : 0, i18n.resolvedLanguage)}%`}
            </span>
            <Button
                type="button"
                variant="ghost"
                size="icon"
                className={BUTTON}
                onClick={() => onZoom(STEP)}
                title={t('canvasPreview.zoomIn')}
                aria-label={t('canvasPreview.zoomIn')}
            >
                <Plus aria-hidden />
            </Button>
            <span aria-hidden className="mx-0.5 h-5 w-px bg-border" />
            <Button
                type="button"
                variant="ghost"
                size="icon"
                className={BUTTON}
                onClick={onFit}
                disabled={fitted}
                title={t('canvasPreview.fit')}
                aria-label={t('canvasPreview.fit')}
                data-testid="canvas-zoom-fit"
            >
                <Maximize aria-hidden />
            </Button>
        </div>
    );
}
