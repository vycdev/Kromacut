import { useRef, useState } from 'react';
import { ArrowDownUp, ChartBarDecreasing, Moon, Sun } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { focusMenuItem, handleMenuKeyDown, MenuItem } from '@/components/ui/menu-item';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { SliceSort } from '../lib/colorSliceReconciliation';

const SORTS = [
    ['darkFirst', Moon],
    ['lightFirst', Sun],
    ['mostUsed', ChartBarDecreasing],
] as const;

/** Puts the Manual colors in a common order. Each color keeps its number of layers. */
export function SliceSortMenu({
    onSort,
    disabled,
}: {
    onSort: (sort: SliceSort) => void;
    disabled: boolean;
}) {
    const { t } = useTranslation('printing');
    const [open, setOpen] = useState(false);
    const listRef = useRef<HTMLDivElement>(null);
    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <button
                    type="button"
                    disabled={disabled}
                    title={t('threeDControls.sortColors')}
                    aria-label={t('threeDControls.sortColors')}
                    aria-haspopup="menu"
                    data-testid="slice-sort-menu"
                    className="flex h-8 w-8 flex-shrink-0 cursor-pointer select-none items-center justify-center rounded-md border border-input bg-background text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-background disabled:hover:text-muted-foreground data-[state=open]:bg-accent"
                >
                    <ArrowDownUp className="h-4 w-4" aria-hidden />
                </button>
            </PopoverTrigger>
            <PopoverContent
                ref={listRef}
                role="menu"
                aria-label={t('threeDControls.sortColors')}
                align="end"
                collisionPadding={8}
                className="w-auto min-w-44 p-1"
                onOpenAutoFocus={(event) => {
                    event.preventDefault();
                    focusMenuItem(listRef.current, 0);
                }}
                onKeyDown={(event) =>
                    handleMenuKeyDown(event, listRef.current, () => setOpen(false))
                }
            >
                {SORTS.map(([sort, Icon]) => (
                    <MenuItem
                        key={sort}
                        icon={<Icon aria-hidden />}
                        onSelect={() => {
                            setOpen(false);
                            onSort(sort);
                        }}
                    >
                        {t(`threeDControls.sort.${sort}`)}
                    </MenuItem>
                ))}
            </PopoverContent>
        </Popover>
    );
}
