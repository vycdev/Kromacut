import type { KeyboardEvent, ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** One action in a popover with `role="menu"`. */
export function MenuItem({
    icon,
    onSelect,
    children,
    destructive = false,
    disabled = false,
    title,
    testId,
}: {
    icon: ReactNode;
    onSelect: () => void;
    children: ReactNode;
    destructive?: boolean;
    disabled?: boolean;
    title?: string;
    testId?: string;
}) {
    return (
        <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            disabled={disabled}
            onClick={onSelect}
            title={title}
            data-testid={testId}
            className={cn(
                'flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm outline-none transition-colors cursor-pointer disabled:pointer-events-none disabled:opacity-50 [&_svg]:h-4 [&_svg]:w-4 [&_svg]:flex-shrink-0',
                destructive
                    ? 'text-destructive hover:bg-destructive/10 focus-visible:bg-destructive/10 [&_svg]:text-destructive'
                    : 'text-foreground hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:text-accent-foreground [&_svg]:text-muted-foreground'
            )}
        >
            {icon}
            <span className="min-w-0 flex-1">{children}</span>
        </button>
    );
}

export function MenuSeparator() {
    return <div role="separator" className="-mx-1 my-1 h-px bg-border" />;
}

const enabledItems = (list: HTMLElement | null) =>
    Array.from(list?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:enabled') ?? []);

/** Focuses an enabled item of the menu, wrapping around at both ends. */
// eslint-disable-next-line react-refresh/only-export-components
export function focusMenuItem(list: HTMLElement | null, index: number) {
    const items = enabledItems(list);
    if (items.length === 0) return;
    items[(index + items.length) % items.length].focus();
}

/** Arrow keys, Home and End move through the menu; Tab closes it. */
// eslint-disable-next-line react-refresh/only-export-components
export function handleMenuKeyDown(
    event: KeyboardEvent,
    list: HTMLElement | null,
    close: () => void
) {
    const items = enabledItems(list);
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    const moves: Record<string, () => void> = {
        ArrowDown: () => focusMenuItem(list, current + 1),
        ArrowUp: () => focusMenuItem(list, current < 0 ? -1 : current - 1),
        Home: () => focusMenuItem(list, 0),
        End: () => focusMenuItem(list, -1),
        Tab: close,
    };
    if (!Object.hasOwn(moves, event.key)) return;
    event.preventDefault();
    moves[event.key]();
}
