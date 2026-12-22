import { createContext, use, useRef, useState, type ReactNode } from 'react';
import { Ellipsis } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { MenuItem, focusMenuItem, handleMenuKeyDown } from '@/components/ui/menu-item';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

const ActionMenuContext = createContext<(action: () => void) => void>((action) => action());

/** An action of an {@link ActionMenu}. It runs once the menu has closed, so it can take focus. */
export function ActionMenuItem({
    onSelect,
    ...props
}: Omit<Parameters<typeof MenuItem>[0], 'onSelect'> & { onSelect: () => void }) {
    const run = use(ActionMenuContext);
    return <MenuItem {...props} onSelect={() => run(onSelect)} />;
}

/** A ⋯ button with a menu of `ActionMenuItem`s and `MenuSeparator`s. */
export function ActionMenu({
    label,
    testId,
    className,
    contentClassName,
    disabled,
    children,
}: {
    label: string;
    testId?: string;
    className?: string;
    contentClassName?: string;
    disabled?: boolean;
    children: ReactNode;
}) {
    const [open, setOpen] = useState(false);
    const triggerRef = useRef<HTMLButtonElement>(null);
    const listRef = useRef<HTMLDivElement>(null);
    const pendingRef = useRef<(() => void) | null>(null);
    const focusLastRef = useRef(false);
    return (
        <Popover
            open={open}
            onOpenChange={(next) => {
                if (next) pendingRef.current = null;
                setOpen(next);
            }}
        >
            <PopoverTrigger asChild>
                <Button
                    ref={triggerRef}
                    variant="outline"
                    size="icon"
                    className={cn('shrink-0', className)}
                    disabled={disabled}
                    aria-haspopup="menu"
                    aria-label={label}
                    title={label}
                    data-testid={testId}
                    onKeyDown={(event) => {
                        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
                        event.preventDefault();
                        focusLastRef.current = event.key === 'ArrowUp';
                        pendingRef.current = null;
                        setOpen(true);
                    }}
                >
                    <Ellipsis aria-hidden />
                </Button>
            </PopoverTrigger>
            <PopoverContent
                role="menu"
                aria-label={label}
                align="end"
                className={cn('w-52 p-1', contentClassName)}
                onOpenAutoFocus={(event) => {
                    event.preventDefault();
                    focusMenuItem(listRef.current, focusLastRef.current ? -1 : 0);
                    focusLastRef.current = false;
                }}
                onCloseAutoFocus={(event) => {
                    const action = pendingRef.current;
                    pendingRef.current = null;
                    if (!action) return;
                    event.preventDefault();
                    triggerRef.current?.focus();
                    action();
                }}
                onKeyDown={(event) =>
                    handleMenuKeyDown(event, listRef.current, () => setOpen(false))
                }
            >
                <ActionMenuContext
                    value={(action) => {
                        pendingRef.current = action;
                        setOpen(false);
                    }}
                >
                    <div ref={listRef} className="flex flex-col">
                        {children}
                    </div>
                </ActionMenuContext>
            </PopoverContent>
        </Popover>
    );
}
