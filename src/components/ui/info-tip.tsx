import * as React from 'react';
import { useTranslation } from 'react-i18next';
import { isTauri } from '@tauri-apps/api/core';
import { BookOpen, Info } from 'lucide-react';

import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { buildDocsPath, openDocsAt } from '@/lib/docs/navigation';

const HOVER_CLOSE_DELAY_MS = 120;

interface InfoTipProps {
    /** Accessible name of the ⓘ button. */
    label: string;
    /** The guide section about this, as `page#heading`. Adds a Learn more link. */
    guide?: string;
    children: React.ReactNode;
}

/**
 * Small ⓘ button that reveals help text. A mouse opens it on hover; a click,
 * tap, Enter or Space pins it open until it is dismissed. Opened from the
 * keyboard, a tip with a guide moves the focus to its link.
 */
export function InfoTip({ label, guide, children }: InfoTipProps) {
    const { t } = useTranslation('common');
    const [open, setOpen] = React.useState(false);
    const [guideHidden, setGuideHidden] = React.useState(false);
    const pinnedRef = React.useRef(false);
    const keyboardRef = React.useRef(false);
    const linkRef = React.useRef<HTMLAnchorElement>(null);
    const closeTimerRef = React.useRef<number | null>(null);
    const textId = React.useId();
    const [page, heading] = guide && !guideHidden ? guide.split('#') : [];

    const cancelClose = React.useCallback(() => {
        if (closeTimerRef.current === null) return;
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
    }, []);

    React.useEffect(() => cancelClose, [cancelClose]);

    // The desktop app has no tabs: a guide would open behind the dialog the tip is in.
    const checkGuide = (button: HTMLElement) =>
        setGuideHidden(isTauri() && !!button.closest('[role$="dialog"]'));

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
                    onPointerEnter={(event) => {
                        keyboardRef.current = false;
                        checkGuide(event.currentTarget);
                        handlePointerEnter(event);
                    }}
                    onPointerLeave={handlePointerLeave}
                    onClick={(event) => {
                        checkGuide(event.currentTarget);
                        keyboardRef.current = event.detail === 0;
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
                aria-describedby={textId}
                className="w-64 p-3 text-xs leading-relaxed text-muted-foreground"
                onOpenAutoFocus={(event) => {
                    event.preventDefault();
                    if (keyboardRef.current) linkRef.current?.focus();
                }}
                onPointerEnter={handlePointerEnter}
                onPointerLeave={handlePointerLeave}
            >
                <div id={textId}>{children}</div>
                {page && (
                    <a
                        ref={linkRef}
                        href={buildDocsPath(page, heading)}
                        target="_blank"
                        rel="noopener"
                        className="mt-2 inline-flex items-center gap-1.5 rounded-sm font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                        onClick={(event) => {
                            pinnedRef.current = false;
                            setOpen(false);
                            if (!isTauri()) return;
                            event.preventDefault();
                            openDocsAt(page, heading);
                        }}
                    >
                        <BookOpen className="h-3.5 w-3.5" aria-hidden />
                        {t('navigation.learnMore')}
                    </a>
                )}
            </PopoverContent>
        </Popover>
    );
}
