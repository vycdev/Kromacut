import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, RotateCcw } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { cn } from '@/lib/utils';
import { scrollToTopWithin } from '@/lib/scrollWithin';
import { isGroupCollapsed, setGroupCollapsed } from '@/lib/collapsedGroups';

/** A little longer than the collapsible-down animation. */
const OPEN_ANIMATION_MS = 250;

interface CollapsibleCardProps {
    /** Stable identifier used to persist the collapsed state across sessions. */
    id: string;
    title: React.ReactNode;
    subtitle?: React.ReactNode;
    /** Preserve the heading hierarchy of the panel being wrapped. */
    headingLevel?: 3 | 4;
    /**
     * Right side of the header. Always visible, so status badges, counts,
     * warnings, and quick actions stay discoverable while collapsed.
     */
    actions?: React.ReactNode;
    /** Extra indicators rendered in the header only while the card is collapsed. */
    collapsedSummary?: React.ReactNode;
    className?: string;
    /** Opens the card, scrolls to it and focuses it each time this number changes. */
    openRequest?: number;
    children: React.ReactNode;
}

/** Small amber dot for "this group has non-default/dirty settings" while collapsed. */
export const DirtyDot: React.FC<{ title: string }> = ({ title }) => (
    <span
        role="status"
        aria-label={title}
        title={title}
        className="w-2 h-2 rounded-full bg-amber-500 flex-shrink-0"
    />
);

/** What a closed card is set to, in blue once it differs from the defaults. */
export const CardSummary: React.FC<{
    /** Set when the card differs from its defaults; read out after the summary. */
    modified?: string | false;
    title?: string;
    children: React.ReactNode;
}> = ({ modified, title, children }) => (
    <span
        title={title}
        data-testid="card-summary"
        className={cn(
            'max-w-36 truncate text-xs tabular-nums sm:max-w-44',
            modified ? 'font-medium text-primary' : 'text-muted-foreground'
        )}
    >
        {children}
        {modified && <span className="sr-only"> {modified}</span>}
    </span>
);

/** Standard amber-hover reset icon button used in collapsible card headers and slider rows. */
export const ResetButton: React.FC<{
    onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
    disabled?: boolean;
    title: string;
    ariaLabel: string;
    size?: 'md' | 'sm';
}> = ({ onClick, disabled, title, ariaLabel, size = 'md' }) => (
    <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        title={title}
        aria-label={ariaLabel}
        className={cn(
            size === 'sm' ? 'h-5 w-5' : 'h-7 w-7',
            'flex-shrink-0 flex items-center justify-center rounded-md text-muted-foreground hover:text-amber-600 hover:bg-amber-600/15 transition-colors disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent disabled:hover:text-muted-foreground select-none cursor-pointer'
        )}
    >
        <RotateCcw className={size === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4'} />
    </button>
);

export const CollapsibleCard: React.FC<CollapsibleCardProps> = ({
    id,
    title,
    subtitle,
    headingLevel = 3,
    actions,
    collapsedSummary,
    className,
    openRequest,
    children,
}) => {
    const [open, setOpen] = useState(() => !isGroupCollapsed(id));
    const Heading = headingLevel === 4 ? 'h4' : 'h3';

    const handleOpenChange = useCallback(
        (next: boolean) => {
            setOpen(next);
            setGroupCollapsed(id, !next);
        },
        [id]
    );

    const cardRef = useRef<HTMLDivElement>(null);
    const handledRequestRef = useRef(openRequest);
    useEffect(() => {
        if (openRequest === handledRequestRef.current) return;
        handledRequestRef.current = openRequest;
        handleOpenChange(true);
        // Opening animates, so a closed card has no room to scroll to its top yet.
        const timer = window.setTimeout(
            () => {
                if (!cardRef.current) return;
                cardRef.current.focus({ preventScroll: true });
                scrollToTopWithin(cardRef.current, 'smooth');
            },
            open ? 0 : OPEN_ANIMATION_MS
        );
        return () => window.clearTimeout(timer);
        // Only a new request scrolls, not opening or closing the card by hand.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [openRequest]);

    return (
        <Card
            ref={cardRef}
            tabIndex={openRequest === undefined ? undefined : -1}
            className={cn(
                'p-4 border-border/50 dark:border-border',
                // Clears the build button that stays above the scrolled settings.
                openRequest !== undefined &&
                    'scroll-mt-20 outline-none [@media(max-height:560px)]:scroll-mt-4',
                !open && 'py-3',
                className
            )}
        >
            <Collapsible open={open} onOpenChange={handleOpenChange}>
                <div
                    className={cn(
                        '@container/card-header flex justify-between gap-2',
                        open ? 'items-start' : 'items-center'
                    )}
                >
                    {/* Beside a closed card's title, the summary is cut short first. */}
                    <Heading className={cn('flex-1', open ? 'min-w-0' : 'min-w-min')}>
                        <CollapsibleTrigger asChild>
                            <button
                                type="button"
                                className="group flex w-full items-start gap-1.5 text-left select-none cursor-pointer min-w-0"
                            >
                                <ChevronDown className="w-4 h-4 mt-0.5 flex-shrink-0 text-muted-foreground transition-transform duration-200 group-data-[state=closed]:-rotate-90" />
                                <span className="space-y-1 min-w-0">
                                    <span className="block text-sm font-semibold text-foreground">
                                        {title}
                                    </span>
                                    {open && subtitle && (
                                        <span className="block text-xs text-muted-foreground">
                                            {subtitle}
                                        </span>
                                    )}
                                </span>
                            </button>
                        </CollapsibleTrigger>
                    </Heading>
                    {(actions || collapsedSummary) && (
                        <div
                            className={cn(
                                'flex items-center gap-2',
                                open ? 'flex-shrink-0' : 'min-w-0'
                            )}
                        >
                            {!open && collapsedSummary}
                            {actions}
                        </div>
                    )}
                </div>
                <CollapsibleContent className="overflow-hidden data-[state=open]:animate-collapsible-down data-[state=closed]:animate-collapsible-up">
                    <div className="h-px bg-border/50 my-4" />
                    {children}
                </CollapsibleContent>
            </Collapsible>
        </Card>
    );
};
