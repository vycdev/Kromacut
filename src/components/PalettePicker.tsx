import { useTranslation } from 'react-i18next';
import React, { useId, useRef, useState } from 'react';
import { Check, ChevronDown, CloudDownload } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { paletteDisplayName } from '@/lib/paletteNames';
import type { MergedPalette } from '../types/workspace';

interface Props {
    /** The trigger's id, for the field label. */
    id: string;
    allPalettes: MergedPalette[];
    /** The checked palettes; [] is Auto. */
    selectedPaletteIds: string[];
    /** The enabled colors of the checked palettes, combined. */
    checkedPaletteColors: string[];
    onSelectionChange: (ids: string[]) => void;
}

/** Up to five color chips, then "+N". */
function ColorChips({ colors, names }: { colors: string[]; names?: string[] }) {
    return (
        <div className="flex shrink-0 items-center gap-1 group-data-[palette-id]/option:ml-auto group-data-[palette-id]/option:w-32">
            {colors.slice(0, 5).map((c, i) => (
                <div
                    key={i}
                    title={names?.[i] ? `${names[i]} (${c})` : c}
                    className="rounded border border-border/70 select-none"
                    style={{ background: c, width: '15px', height: '15px', aspectRatio: '1' }}
                />
            ))}
            {colors.length > 5 && (
                <div className="ml-auto text-xs tabular-nums text-muted-foreground">
                    +{colors.length - 5}
                </div>
            )}
        </div>
    );
}

/**
 * A palette's name and chips, as the picker lists it and as the trigger shows one palette. The
 * trigger beside the palette buttons is a single line: the name is cut short, and chips that
 * don't fit are left out.
 */
function PaletteLabel({
    palette,
    inTrigger = false,
}: {
    palette: MergedPalette;
    inTrigger?: boolean;
}) {
    const { t } = useTranslation('workspace');
    if (palette.id === 'auto') return <span>{t('controlsPanel.auto')}</span>;
    if (palette.missing) {
        return (
            <span className="flex min-w-0 items-center gap-2 whitespace-normal text-left">
                <CloudDownload className="size-4 shrink-0" aria-hidden />
                <span
                    className={cn('min-w-0 wrap-anywhere', inTrigger && TRIGGER_LINE)}
                    title={palette.label}
                >
                    {palette.label}
                </span>
            </span>
        );
    }
    const name = paletteDisplayName(palette, t);
    const count =
        palette.custom && palette.totalColors !== undefined && palette.totalColors > palette.size
            ? `${palette.size}/${palette.totalColors}`
            : palette.size;
    return (
        <div
            className={cn(
                'flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1',
                inTrigger && TRIGGER_CHIPS
            )}
        >
            <span
                className={cn(
                    'flex min-w-0 grow items-center',
                    inTrigger ? '@min-[16.5rem]:max-w-full' : 'basis-32 max-sm:basis-auto'
                )}
            >
                <span
                    className={cn(
                        'min-w-0 text-left whitespace-normal wrap-anywhere',
                        inTrigger ? TRIGGER_LINE : 'sm:truncate'
                    )}
                    title={name}
                >
                    {name}
                </span>
                <span className="shrink-0 whitespace-pre"> ({count})</span>
            </span>
            <ColorChips colors={palette.colors} names={palette.colorNames} />
        </div>
    );
}

/** Beside the palette buttons: one line of text. In a very narrow panel the field wraps instead. */
const TRIGGER_LINE = '@min-[16.5rem]:truncate';
/** One line high: chips that wrap to a second line are hidden rather than cut. */
const TRIGGER_CHIPS = '@min-[16.5rem]:h-5 @min-[16.5rem]:overflow-hidden @min-[16.5rem]:gap-y-2';

const groupHeading =
    'px-2 py-1.5 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider select-none border-t border-border/50 mt-1 pt-2';

/**
 * The Palette field: Auto, or one or more fixed palettes checked at once. An Apply maps to the
 * enabled colors of every checked palette. Checking Auto unchecks the rest.
 */
export const PalettePicker: React.FC<Props> = ({
    id,
    allPalettes,
    selectedPaletteIds,
    checkedPaletteColors,
    onSelectionChange,
}) => {
    const { t } = useTranslation('workspace');
    const [open, setOpen] = useState(false);
    const listboxId = useId();
    const disclaimerId = useId();
    const listRef = useRef<HTMLDivElement>(null);
    const triggerRef = useRef<HTMLButtonElement>(null);
    // Set while Tab leaves the list, so closing it does not pull focus back to the trigger.
    const tabbingOut = useRef(false);
    const checked = new Set(selectedPaletteIds);
    const isAuto = selectedPaletteIds.length === 0;

    const generic = allPalettes.filter((p) => !p.custom && p.group !== 'supplier');
    // Supplier palettes are downloaded from the community catalog into the user's palettes.
    const supplier = allPalettes.filter((p) => p.group === 'supplier');
    const custom = allPalettes.filter((p) => p.custom && p.group !== 'supplier');
    const checkedPalettes = allPalettes.filter((p) => p.id !== 'auto' && checked.has(p.id));
    const listOptions = () =>
        Array.from(listRef.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? []);

    const toggle = (paletteId: string) => {
        if (paletteId === 'auto') {
            onSelectionChange([]);
        } else if (checked.has(paletteId)) {
            // A missing row disappears when unchecked. Move focus before React removes it.
            if (checkedPalettes.some((p) => p.id === paletteId && p.missing)) {
                const options = listOptions();
                const index = options.findIndex((row) => row.dataset.paletteId === paletteId);
                const next =
                    checked.size === 1 ? options[0] : (options[index + 1] ?? options[index - 1]);
                next?.focus();
            }
            onSelectionChange(selectedPaletteIds.filter((selected) => selected !== paletteId));
        } else {
            onSelectionChange([...selectedPaletteIds, paletteId]);
        }
    };

    // Arrow keys, Home and End move between rows; Space and Enter check or uncheck one; Tab closes.
    // Handled on the whole popup, so it also works after a click on its padding or a heading.
    const onListKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
        const options = listOptions();
        const index = options.indexOf(document.activeElement as HTMLElement);
        let next: number | null = null;
        if (e.key === 'Tab') {
            // The list renders at the end of the page. Focus the trigger and let Tab (or
            // Shift+Tab) move on from there, so it reaches the controls around Palette.
            tabbingOut.current = true;
            triggerRef.current?.focus();
            setOpen(false);
            return;
        }
        if (e.key === 'ArrowDown') next = Math.min(options.length - 1, index + 1);
        else if (e.key === 'ArrowUp') next = Math.max(0, index - 1);
        else if (e.key === 'Home') next = 0;
        else if (e.key === 'End') next = options.length - 1;
        else if ((e.key === ' ' || e.key === 'Enter') && index >= 0) {
            e.preventDefault();
            const paletteId = options[index].dataset.paletteId;
            if (paletteId) toggle(paletteId);
            return;
        }
        if (next !== null && options[next]) {
            e.preventDefault();
            options[next].focus();
        }
    };

    const option = (palette: MergedPalette) => {
        const selected = palette.id === 'auto' ? isAuto : checked.has(palette.id);
        return (
            <div
                key={palette.id}
                role="option"
                aria-selected={selected}
                tabIndex={-1}
                data-palette-id={palette.id}
                onClick={() => toggle(palette.id)}
                className="group/option relative flex w-full cursor-default select-none items-center gap-2 rounded-sm py-1.5 px-2 text-sm outline-none hover:bg-accent hover:text-accent-foreground focus:bg-accent focus:text-accent-foreground"
            >
                <span
                    aria-hidden
                    className={cn(
                        'flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border border-primary',
                        selected ? 'bg-primary text-primary-foreground' : 'bg-transparent'
                    )}
                >
                    {selected && <Check className="h-3 w-3" />}
                </span>
                <PaletteLabel palette={palette} />
            </div>
        );
    };

    let triggerContent: React.ReactNode;
    if (checkedPalettes.length === 0 || isAuto) {
        triggerContent = <span>{t('controlsPanel.auto')}</span>;
    } else if (checkedPalettes.length === 1) {
        triggerContent = <PaletteLabel palette={checkedPalettes[0]} inTrigger />;
    } else if (checkedPalettes.some((palette) => palette.missing)) {
        triggerContent = t('controlsPanel.paletteCount', { count: checkedPalettes.length });
    } else {
        triggerContent = (
            <div
                className={cn('flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1', TRIGGER_CHIPS)}
            >
                <span className={cn('max-w-full whitespace-normal text-left', TRIGGER_LINE)}>
                    {t('controlsPanel.paletteCount', { count: checkedPalettes.length })}
                    {' · '}
                    {t('controlsPanel.colorCount', { count: checkedPaletteColors.length })}
                </span>
                <ColorChips colors={checkedPaletteColors} />
            </div>
        );
    }

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <button
                    ref={triggerRef}
                    id={id}
                    type="button"
                    role="combobox"
                    aria-haspopup="listbox"
                    aria-expanded={open}
                    // Radix would point this at the popover; the listbox inside is what it controls.
                    aria-controls={open ? listboxId : undefined}
                    onKeyDown={(e) => {
                        // Like a select: the arrow keys open the list.
                        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                            e.preventDefault();
                            setOpen(true);
                        }
                    }}
                    className="flex min-h-9 w-full min-w-0 items-center justify-between gap-2 whitespace-nowrap rounded-md border border-input bg-transparent px-3 py-1.5 text-sm shadow-sm ring-offset-background @min-[16.5rem]:h-9 focus:outline-none focus:ring-1 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                >
                    <span className="min-w-0 flex-1 overflow-hidden text-left">
                        {triggerContent}
                    </span>
                    <ChevronDown className="h-4 w-4 shrink-0 opacity-50" />
                </button>
            </PopoverTrigger>
            <PopoverContent
                align="start"
                className="relative max-h-[min(16rem,var(--radix-popover-content-available-height))] w-[max(var(--radix-popover-trigger-width),min(364px,calc(100vw-2rem)))] overflow-y-auto p-1"
                onCloseAutoFocus={(e) => {
                    if (tabbingOut.current) e.preventDefault();
                    tabbingOut.current = false;
                }}
                onKeyDown={onListKeyDown}
                onOpenAutoFocus={(e) => {
                    // Start on the first checked row, like a select opens on its value.
                    e.preventDefault();
                    tabbingOut.current = false;
                    const first =
                        listRef.current?.querySelector<HTMLElement>(
                            '[role="option"][aria-selected="true"]'
                        ) ?? listRef.current?.querySelector<HTMLElement>('[role="option"]');
                    if (!first) return;
                    first.focus({ preventScroll: true });
                    // Radix sizes the popover after autofocus. Scroll only its own viewport.
                    requestAnimationFrame(() => {
                        const viewport = listRef.current?.parentElement;
                        if (viewport && document.activeElement === first) {
                            viewport.scrollTop =
                                first.offsetTop - (viewport.clientHeight - first.offsetHeight) / 2;
                        }
                    });
                }}
            >
                <div
                    ref={listRef}
                    id={listboxId}
                    role="listbox"
                    aria-multiselectable
                    aria-label={t('controlsPanel.palette')}
                >
                    {generic.map(option)}
                    {supplier.length > 0 && (
                        <div
                            role="group"
                            aria-label={t('controlsPanel.supplierPalettes')}
                            aria-describedby={disclaimerId}
                        >
                            <div className={groupHeading} aria-hidden>
                                {t('controlsPanel.supplierPalettes')}
                            </div>
                            {/* Read out as the group's description: a listbox holds only options. */}
                            <div
                                id={disclaimerId}
                                aria-hidden
                                className="px-2 pb-1.5 text-[9px] leading-snug whitespace-normal text-muted-foreground/70 select-none"
                            >
                                {t(
                                    'controlsPanel.unofficialReferencePalettesOfFilamentColorNamesAndHex'
                                )}
                            </div>
                            {supplier.map(option)}
                        </div>
                    )}
                    {custom.length > 0 && (
                        <div role="group" aria-label={t('controlsPanel.customPalettes')}>
                            <div className={groupHeading} aria-hidden>
                                {t('controlsPanel.customPalettes')}
                            </div>
                            {custom.map(option)}
                        </div>
                    )}
                </div>
            </PopoverContent>
        </Popover>
    );
};
