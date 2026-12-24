import { useRef } from 'react';
import { Eye } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';

interface Props {
    /** The original is showing on its own. */
    active: boolean;
    /** The divider between the original and the edits is open. */
    split: boolean;
    onChange: (active: boolean) => void;
    onSplitChange: (split: boolean) => void;
}

/** A longer press only shows the original for as long as it lasts. */
const HOLD_MS = 300;

const isPressKey = (key: string) => key === ' ' || key === 'Enter';

/**
 * Compares the edits with the opened image: a click opens and closes a divider between the two,
 * and holding shows the opened image instead of the edits.
 */
export default function CanvasCompareButton({ active, split, onChange, onSplitChange }: Props) {
    const { t } = useTranslation('workspace');
    const pressedAtRef = useRef<number | null>(null);
    const press = () => {
        pressedAtRef.current = performance.now();
        onChange(true);
    };
    /** A press that ended; short ones, and clicks without one such as a screen reader's, count. */
    const click = () => {
        const pressedAt = pressedAtRef.current;
        pressedAtRef.current = null;
        if (pressedAt === null || performance.now() - pressedAt < HOLD_MS) onSplitChange(!split);
    };
    return (
        <button
            type="button"
            title={t('canvasPreview.holdForOriginal')}
            aria-label={t('canvasPreview.holdForOriginal')}
            aria-pressed={active || split}
            data-testid="canvas-compare"
            className={cn(
                'flex h-9.5 cursor-pointer touch-none select-none items-center gap-2 rounded-lg border px-3 text-xs font-medium shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                active || split
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border bg-card text-foreground hover:bg-muted'
            )}
            onPointerDown={(event) => {
                if (event.button !== 0) return;
                event.currentTarget.setPointerCapture(event.pointerId);
                press();
            }}
            onPointerUp={() => onChange(false)}
            onPointerCancel={() => onChange(false)}
            onLostPointerCapture={() => onChange(false)}
            onClick={click}
            // A long press must not open the browser's menu.
            onContextMenu={(event) => event.preventDefault()}
            onKeyDown={(event) => {
                if (!isPressKey(event.key)) return;
                event.preventDefault();
                if (!event.repeat) press();
            }}
            onKeyUp={(event) => {
                if (!isPressKey(event.key)) return;
                // Space would click on its own here.
                event.preventDefault();
                onChange(false);
                if (pressedAtRef.current !== null) click();
            }}
            onBlur={() => {
                pressedAtRef.current = null;
                onChange(false);
            }}
        >
            <Eye className="h-4 w-4 shrink-0" aria-hidden />
            <span className={active ? undefined : 'max-sm:hidden'}>
                {active ? t('canvasPreview.showingOriginal') : t('canvasPreview.original')}
            </span>
        </button>
    );
}
