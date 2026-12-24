import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { phonePreviewCss, phonePreviewLimits } from '../lib/phonePreviewHeight';

const KEY_STEP = 5;

interface Props {
    /** Percent of the window, or null for the default height. */
    value: number | null;
    /** Null goes back to the default height. */
    onChange: (value: number | null) => void;
}

/**
 * The strip under the picture on phones. Dragging it gives the picture more or less room; the
 * element before it takes the height from `--phone-preview`.
 */
export default function PhonePreviewHandle({ value, onChange }: Props) {
    const { t } = useTranslation('workspace');
    const handleRef = useRef<HTMLDivElement>(null);
    const dragRef = useRef<{ startY: number; startHeight: number; percent: number | null } | null>(
        null
    );
    const picture = () => handleRef.current!.previousElementSibling as HTMLElement;
    const limits = phonePreviewLimits(window.innerHeight);
    const clamp = (percent: number) => {
        const { min, max } = phonePreviewLimits(window.innerHeight);
        return Math.min(max, Math.max(min, percent));
    };
    const shownPercent = () => (picture().offsetHeight / window.innerHeight) * 100;
    const finish = () => {
        const drag = dragRef.current;
        dragRef.current = null;
        if (drag && drag.percent !== null) onChange(drag.percent);
    };
    return (
        <div
            ref={handleRef}
            role="separator"
            aria-orientation="horizontal"
            aria-label={t('canvasPreview.previewHeight')}
            aria-valuenow={Math.round(value ?? 45)}
            aria-valuemin={Math.round(limits.min)}
            aria-valuemax={Math.round(limits.max)}
            tabIndex={0}
            data-testid="phone-preview-handle"
            // The touch area reaches past the strip on both sides.
            className="group relative z-40 flex h-4 shrink-0 cursor-row-resize touch-none items-center justify-center border-t border-border bg-sidebar outline-none before:absolute before:inset-x-0 before:-inset-y-1 before:content-[''] sm:hidden"
            onPointerDown={(event) => {
                if (event.button !== 0) return;
                event.currentTarget.setPointerCapture(event.pointerId);
                dragRef.current = {
                    startY: event.clientY,
                    startHeight: picture().offsetHeight,
                    percent: null,
                };
            }}
            onPointerMove={(event) => {
                const drag = dragRef.current;
                if (!drag || (drag.percent === null && event.clientY === drag.startY)) return;
                const height = drag.startHeight + event.clientY - drag.startY;
                drag.percent = clamp((height / window.innerHeight) * 100);
                // A height set by hand lets the controls shrink further, which needs a render.
                if (value === null) onChange(drag.percent);
                // The rest of the app only hears the final height.
                else picture().style.setProperty('--phone-preview', phonePreviewCss(drag.percent));
            }}
            onPointerUp={finish}
            onPointerCancel={finish}
            onDoubleClick={() => onChange(null)}
            onKeyDown={(event) => {
                const step = { ArrowUp: -KEY_STEP, ArrowDown: KEY_STEP }[event.key];
                if (!step) return;
                event.preventDefault();
                onChange(clamp(shownPercent() + step));
            }}
        >
            <span
                aria-hidden
                className="h-1 w-9 rounded-full bg-muted-foreground/40 transition-colors group-hover:bg-muted-foreground group-active:bg-primary group-focus-visible:ring-2 group-focus-visible:ring-ring"
            />
        </div>
    );
}
