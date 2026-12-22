import { Eye } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';

interface Props {
    /** The original is showing. */
    active: boolean;
    onChange: (active: boolean) => void;
}

const isPressKey = (key: string) => key === ' ' || key === 'Enter';

/** Shows the opened image instead of the edits for as long as it is pressed. */
export default function CanvasCompareButton({ active, onChange }: Props) {
    const { t } = useTranslation('workspace');
    return (
        <button
            type="button"
            title={t('canvasPreview.holdForOriginal')}
            aria-label={t('canvasPreview.holdForOriginal')}
            aria-pressed={active}
            data-testid="canvas-compare"
            className={cn(
                'flex h-9.5 cursor-pointer touch-none select-none items-center gap-2 rounded-lg border px-3 text-xs font-medium shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                active
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border bg-card text-foreground hover:bg-muted'
            )}
            onPointerDown={(event) => {
                if (event.button !== 0) return;
                event.currentTarget.setPointerCapture(event.pointerId);
                onChange(true);
            }}
            onPointerUp={() => onChange(false)}
            onPointerCancel={() => onChange(false)}
            onLostPointerCapture={() => onChange(false)}
            // A long press must not open the browser's menu.
            onContextMenu={(event) => event.preventDefault()}
            onKeyDown={(event) => {
                if (!isPressKey(event.key)) return;
                event.preventDefault();
                if (!event.repeat) onChange(true);
            }}
            onKeyUp={(event) => {
                if (isPressKey(event.key)) onChange(false);
            }}
            onBlur={() => onChange(false)}
        >
            <Eye className="h-4 w-4 shrink-0" aria-hidden />
            <span className={active ? undefined : 'max-sm:hidden'}>
                {active ? t('canvasPreview.showingOriginal') : t('canvasPreview.original')}
            </span>
        </button>
    );
}
