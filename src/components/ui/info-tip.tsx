import * as React from 'react';
import { Info } from 'lucide-react';

import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

const HOVER_CLOSE_DELAY_MS = 120;

interface InfoTipProps {
    /** Accessible name of the ⓘ button. */
    label: string;
    children: React.ReactNode;
}

/**
 * Small ⓘ button that reveals help text. A mouse opens it on hover; a click,
 * tap, Enter or Space pins it open until it is dismissed.
 */
export function InfoTip({ label, children }: InfoTipProps) {
    const [open, setOpen] = React.useState(false);
    const pinnedRef = React.useRef(false);
    const closeTimerRef = React.useRef<number | null>(null);
    const textId = React.useId();

    const cancelClose = React.useCallback(() => {
        if (closeTimerRef.current === null) return;
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
    }, []);

    React.useEffect(() => cancelClose, [cancelClose]);

    const handlePointerEnter = (event: React.PointerEvent) => {
        if (event.pointerType !== 'mouse') return;
        cancelClose();
        setOpen(true);
    };

    const handlePointerLeave = (event: React.PointerEvent) => {
        if (event.pointerType !== 'mouse' || pinnedRef.current) return;
        cancelClose();
        closeTimerRef.current = window.setTimeout(() => {
            closeTimerRef.current = null;
            setOpen(false);
        }, HOVER_CLOSE_DELAY_MS);
    };

    return (
        <Popover
            open={open}
            onOpenChange={(next) => {
                cancelClose();
                if (!next) pinnedRef.current = false;
                setOpen(next);
            }}
        >
            <PopoverTrigger asChild>
                <button
                    type="button"
                    aria-label={label}
                    // Screen readers announce the text with the button while it is shown.
                    aria-describedby={open ? textId : undefined}
                    className="inline-flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring cursor-pointer"
                    onPointerEnter={handlePointerEnter}
                    onPointerLeave={handlePointerLeave}
                    onClick={(event) => {
                        // A click on a hover-opened tip pins it instead of closing it.
                        if (open && !pinnedRef.current) {
                            event.preventDefault();
                            pinnedRef.current = true;
                            return;
                        }
                        if (!open) pinnedRef.current = true;
                    }}
                >
                    <Info className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
            </PopoverTrigger>
            <PopoverContent
                side="top"
                hideWhenDetached
                aria-label={label}
                className="w-64 p-3 text-xs leading-relaxed text-muted-foreground"
                onOpenAutoFocus={(event) => event.preventDefault()}
                onPointerEnter={handlePointerEnter}
                onPointerLeave={handlePointerLeave}
            >
                <div id={textId}>{children}</div>
            </PopoverContent>
        </Popover>
    );
}
