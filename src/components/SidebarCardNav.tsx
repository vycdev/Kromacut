import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
    Droplets,
    Grip,
    Layers,
    ListOrdered,
    Palette,
    Printer,
    Scaling,
    SlidersHorizontal,
    SwatchBook,
    Wrench,
} from 'lucide-react';
import { segmentClass } from '@/components/ui/segmented';
import { OPEN_ANIMATION_MS } from '@/components/CollapsibleCard';

const CARDS_2D = [
    { id: 'adjustments', icon: SlidersHorizontal, title: 'adjustmentsPanel.adjustments' },
    { id: 'resize-image', icon: Scaling, title: 'imageResizePanel.resizeImage' },
    { id: 'dedither', icon: Grip, title: 'deditherPanel.dedither' },
    { id: 'quantization', icon: Palette, title: 'controlsPanel.quantizationSettings' },
    { id: 'image-colors', icon: SwatchBook, title: 'swatchesPanel.imageColors' },
    { id: 'tools', icon: Wrench, title: 'toolsCard.title' },
] as const;

const PRINT_SETTINGS = {
    id: 'print-settings',
    icon: Printer,
    title: 'printing:printSettingsCard.3DPrintSettings',
} as const;
const PRINT_INSTRUCTIONS = {
    id: 'print-instructions',
    icon: ListOrdered,
    title: 'printing:threeDControls.printInstructions',
} as const;
const CARDS_3D = {
    autopaint: [
        PRINT_SETTINGS,
        { id: 'autopaint', icon: Droplets, title: 'printing:autoPaintTab.autoPaint' },
        PRINT_INSTRUCTIONS,
    ],
    manual: [
        PRINT_SETTINGS,
        {
            id: 'color-slice-heights',
            icon: Layers,
            title: 'printing:threeDControls.colorSliceHeights',
        },
        PRINT_INSTRUCTIONS,
    ],
} as const;

/** 3D cards mount a moment after the first switch to 3D. */
const MOUNT_CHECK_MS = 50;
const MOUNT_WAIT_MS = 5000;

/** Space left above a card that was jumped to. */
const GAP = 16;

const findCard = (scroller: HTMLElement, id: string) =>
    scroller.querySelector<HTMLElement>(`[data-card="${id}"]`);

/**
 * The card being read: the one crossed by a line that moves from the top of the sidebar to its
 * bottom as it scrolls, so the first and the last card each get their turn.
 */
function cardInView(scroller: HTMLElement, ids: readonly string[]): string {
    const free = scroller.scrollHeight - scroller.clientHeight;
    const progress = free > 0 ? Math.min(1, scroller.scrollTop / free) : 0;
    const line = scroller.getBoundingClientRect().top + progress * scroller.clientHeight;
    let current = ids[0];
    for (const id of ids) {
        const card = findCard(scroller, id);
        // Phones hide the cards until there is an image.
        if (card?.offsetHeight && card.getBoundingClientRect().top <= line) current = id;
    }
    return current;
}

/** Icons that jump to the sidebar's cards and mark the one in view. */
export const SidebarCardNav: React.FC<{
    scrollerRef: React.RefObject<HTMLElement | null>;
    mode: '2d' | '3d';
    paintMode: 'manual' | 'autopaint';
    disabled: boolean;
}> = ({ scrollerRef, mode, paintMode, disabled }) => {
    const { t } = useTranslation('workspace');
    const cards = mode === '2d' ? CARDS_2D : CARDS_3D[paintMode];
    const [current, setCurrent] = useState<string>(cards[0].id);
    // A card jumped to stays marked until the sidebar is scrolled by hand: the last ones cannot
    // reach the top.
    const jumpedToRef = useRef<string | null>(null);
    // Waits for a card to mount or open. Another jump or a scroll by hand replaces it.
    const scrollTimerRef = useRef<number | undefined>(undefined);

    useEffect(() => {
        const scroller = scrollerRef.current;
        if (!scroller) return;
        const ids = cards.map((card) => card.id);
        const update = () => setCurrent(jumpedToRef.current ?? cardInView(scroller, ids));
        const byHand = () => {
            window.clearTimeout(scrollTimerRef.current);
            jumpedToRef.current = null;
        };
        byHand();
        update();
        const hand = ['wheel', 'touchmove', 'pointerdown', 'keydown'] as const;
        scroller.addEventListener('scroll', update, { passive: true });
        for (const type of hand) scroller.addEventListener(type, byHand, { passive: true });
        return () => {
            window.clearTimeout(scrollTimerRef.current);
            scroller.removeEventListener('scroll', update);
            for (const type of hand) scroller.removeEventListener(type, byHand);
        };
        // The first image shows the cards, without a scroll.
    }, [cards, disabled, scrollerRef]);

    const jumpTo = (id: string, until = performance.now() + MOUNT_WAIT_MS) => {
        const scroller = scrollerRef.current;
        if (!scroller) return;
        window.clearTimeout(scrollTimerRef.current);
        const card = findCard(scroller, id);
        if (!card) {
            if (performance.now() < until)
                scrollTimerRef.current = window.setTimeout(jumpTo, MOUNT_CHECK_MS, id, until);
            return;
        }
        jumpedToRef.current = id;
        setCurrent(id);
        const trigger = card.querySelector<HTMLElement>('button[aria-expanded]');
        const closed = trigger?.getAttribute('aria-expanded') === 'false';
        if (closed) trigger?.click();
        trigger?.focus({ preventScroll: true });
        const scroll = () => {
            // The build button stays above the 3D cards.
            const bar = scroller.querySelector<HTMLElement>('[data-sidebar-bar]');
            const covered =
                bar && getComputedStyle(bar).position === 'sticky' ? bar.offsetHeight : 0;
            const top = card.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
            const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
            scroller.scrollTo({
                top: scroller.scrollTop + top - covered - GAP,
                behavior: still ? 'auto' : 'smooth',
            });
        };
        // Opening animates, so a closed card has no room to scroll to its top yet, and any card
        // still opening or closing moves the others.
        const moving = scroller
            .getAnimations({ subtree: true })
            .some(
                (animation) =>
                    animation instanceof CSSAnimation &&
                    animation.animationName.startsWith('collapsible')
            );
        if (closed || moving) scrollTimerRef.current = window.setTimeout(scroll, OPEN_ANIMATION_MS);
        else scroll();
    };

    return (
        <nav aria-label={t('modeTabs.cards')} className="flex gap-1" data-testid="sidebar-card-nav">
            {cards.map(({ id, icon: Icon, title }) => (
                <button
                    key={id}
                    type="button"
                    disabled={disabled}
                    title={t(title)}
                    aria-label={t('modeTabs.goToCard', { card: t(title) })}
                    aria-current={!disabled && current === id ? 'true' : undefined}
                    onClick={() => jumpTo(id)}
                    className={segmentClass(
                        false,
                        'flex h-7 min-w-0 flex-1 cursor-pointer items-center justify-center rounded-md focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40 aria-[current]:bg-muted aria-[current]:text-foreground'
                    )}
                >
                    <Icon className="size-4" aria-hidden />
                </button>
            ))}
        </nav>
    );
};
