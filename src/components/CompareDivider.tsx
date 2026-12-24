import { useEffect, useRef, useState } from 'react';
import { ChevronsLeftRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { isOverlayOpen, isWorkspaceCovered } from '../hooks/shortcutContext';

interface Props {
    /** The original shows on its own for now, without a divider. */
    hidden: boolean;
    /** Where the divider starts, as a share of the canvas width. */
    initial: number;
    onMove: (position: number) => void;
    onClose: () => void;
}

const KEY_STEPS: Record<string, number> = { ArrowLeft: -0.02, ArrowRight: 0.02 };

/** The line over the canvas with the original on its left and the edits on its right. */
export default function CompareDivider({ hidden, initial, onMove, onClose }: Props) {
    const { t } = useTranslation('workspace');
    const [position, setPosition] = useState(initial);
    const dragRef = useRef(0);
    const move = (next: number) => {
        const clamped = Math.min(1, Math.max(0, next));
        setPosition(clamped);
        onMove(clamped);
    };

    const onCloseRef = useRef(onClose);
    onCloseRef.current = onClose;
    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (event.key !== 'Escape' || event.defaultPrevented) return;
            if (isOverlayOpen() || isWorkspaceCovered()) return;
            event.preventDefault();
            onCloseRef.current();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, []);

    if (hidden) return null;
    return (
        <div
            role="slider"
            tabIndex={0}
            aria-label={t('canvasPreview.compareDivider')}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(position * 100)}
            className="group absolute inset-y-0 z-10 w-8 -translate-x-1/2 cursor-ew-resize touch-none select-none outline-none"
            style={{ left: `${position * 100}%` }}
            data-testid="compare-divider"
            onMouseDown={(event) => event.stopPropagation()}
            onPointerDown={(event) => {
                event.stopPropagation();
                if (event.button !== 0) return;
                event.currentTarget.setPointerCapture(event.pointerId);
                const rect = event.currentTarget.getBoundingClientRect();
                dragRef.current = event.clientX - (rect.left + rect.width / 2);
            }}
            onPointerMove={(event) => {
                if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
                const canvas = event.currentTarget.parentElement?.getBoundingClientRect();
                if (canvas?.width)
                    move((event.clientX - dragRef.current - canvas.left) / canvas.width);
            }}
            onKeyDown={(event) => {
                const step = KEY_STEPS[event.key];
                if (step) move(position + step * (event.shiftKey ? 5 : 1));
                else if (event.key === 'Home') move(0);
                else if (event.key === 'End') move(1);
                else return;
                event.preventDefault();
            }}
        >
            <div className="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-white shadow-[0_0_0_1px_rgb(0_0_0/0.45)]" />
            <div className="absolute left-1/2 top-1/2 flex h-8 w-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-border bg-card text-foreground shadow-md group-focus-visible:ring-2 group-focus-visible:ring-ring">
                <ChevronsLeftRight className="h-4 w-4" aria-hidden />
            </div>
            <span
                className="pointer-events-none absolute right-full top-1/2 -translate-y-1/2 whitespace-nowrap rounded-full bg-background/70 px-2 py-1 text-xs font-medium"
                aria-hidden
            >
                {t('canvasPreview.original')}
            </span>
        </div>
    );
}
