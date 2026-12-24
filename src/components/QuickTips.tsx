import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { shortcutKeys } from '../lib/shortcutKeys';

const SHOW_DELAY_MS = 350;
/** Moving on to the next control this soon shows its tip at once. */
const FOLLOW_ON_MS = 400;
const GAP = 8;
const MARGIN = 8;

interface Tip {
    target: HTMLElement;
    text: string;
    keys: string[];
}

/** Whether the element has an accessible name besides its title. */
function hasOwnName(element: HTMLElement): boolean {
    return (
        ['aria-label', 'aria-labelledby', 'alt', 'placeholder'].some((name) =>
            element.getAttribute(name)
        ) ||
        !!(element as Partial<HTMLInputElement>).labels?.length ||
        !!element.textContent?.trim() ||
        !!element.querySelector('[alt]:not([alt=""]), [aria-label]')
    );
}

/**
 * Shows every `title` in the app as a styled tip, with the keys from `aria-keyshortcuts`. While
 * the pointer rests on an element its `title` is emptied, so the browser doesn't add its own.
 */
export function QuickTips() {
    const [tip, setTip] = useState<Tip | null>(null);
    const bubbleRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        let target: HTMLElement | null = null;
        let title = '';
        // Keeps the title's text for screen readers while the title is empty.
        let standIn: 'aria-label' | 'aria-description' | null = null;
        // The element whose tip shows because the keyboard moved to it.
        let focused: HTMLElement | null = null;
        let dismissed = false;
        let timer = 0;
        let hiddenAt = -Infinity;
        let shown = false;
        let tabbedAt = -Infinity;

        const show = (element: HTMLElement, text: string) => {
            shown = true;
            setTip({ target: element, text, keys: shortcutKeys(element) });
        };
        const hide = () => {
            if (shown) hiddenAt = performance.now();
            shown = false;
            setTip(null);
        };
        // React may change the title of the element under the pointer, as Undo does after a click.
        const titleObserver = new MutationObserver(() => {
            if (!target) return;
            const next = target.getAttribute('title');
            if (next === '') return;
            title = next ?? '';
            if (next) take();
            else dropStandIn();
            if (!shown) return;
            if (focused) showFocused();
            else if (title) show(target, title);
            else hide();
        });
        const dropStandIn = () => {
            if (standIn) target?.removeAttribute(standIn);
            standIn = null;
        };
        const take = () => {
            if (!target || !title) return;
            if (!standIn) {
                if (!hasOwnName(target)) standIn = 'aria-label';
                else if (
                    target.getAttribute('aria-label') !== title &&
                    !target.hasAttribute('aria-describedby') &&
                    !target.hasAttribute('aria-description')
                )
                    standIn = 'aria-description';
            }
            if (standIn) target.setAttribute(standIn, title);
            target.setAttribute('title', '');
        };
        const release = () => {
            window.clearTimeout(timer);
            hide();
            titleObserver.disconnect();
            if (target) {
                if (title && target.getAttribute('title') === '')
                    target.setAttribute('title', title);
                dropStandIn();
            }
            target = null;
            title = '';
            dismissed = false;
        };

        const showFocused = () => {
            if (!focused) return;
            const text = focused === target ? title : focused.title;
            if (text) show(focused, text);
            else hide();
        };
        const wait = (ms: number) => {
            window.clearTimeout(timer);
            timer = window.setTimeout(() => {
                if (target && !target.isConnected) release();
                take();
                if (focused) return showFocused();
                // Not beside the menu the element opened.
                if (
                    target &&
                    title &&
                    !dismissed &&
                    target.getAttribute('aria-expanded') !== 'true'
                )
                    show(target, title);
            }, ms);
        };

        // Moving the mouse takes over from the keyboard. Scrolling also sends pointer events, at
        // the same place.
        let pointer = { x: NaN, y: NaN };
        const onPointerMove = ({ clientX: x, clientY: y }: PointerEvent) => {
            const still = x === pointer.x && y === pointer.y;
            pointer = { x, y };
            if (still || !focused) return;
            focused = null;
            hide();
        };
        const onPointerOver = (event: PointerEvent) => {
            onPointerMove(event);
            if (event.pointerType === 'touch' || !(event.target instanceof Element)) return;
            const next = event.target.closest<HTMLElement>('[title]');
            if (next === target) return;
            release();
            showFocused();
            if (!next?.title || next.tagName === 'IFRAME') return;
            target = next;
            title = next.title;
            titleObserver.observe(next, { attributes: true, attributeFilter: ['title'] });
            wait(performance.now() - hiddenAt < FOLLOW_ON_MS ? 0 : SHOW_DELAY_MS);
        };
        const onPointerOut = (event: PointerEvent) => {
            onPointerMove(event);
            if (
                target &&
                !(event.relatedTarget instanceof Node && target.contains(event.relatedTarget))
            ) {
                release();
                showFocused();
            }
        };
        // After a click or a key, the tip stays away until the pointer comes back.
        const dismiss = () => {
            dismissed = true;
            focused = null;
            hide();
            hiddenAt = -Infinity;
        };
        // Scrolling moves the element away from its tip, which returns once it rests.
        const onScroll = () => {
            hide();
            if (target || focused) wait(SHOW_DELAY_MS);
        };
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Tab') tabbedAt = performance.now();
            else dismiss();
        };
        const onFocusIn = (event: FocusEvent) => {
            // Only when the keyboard moved there: a dialog that opens focuses its first control.
            if (performance.now() - tabbedAt > 100 || !(event.target instanceof HTMLElement))
                return;
            // The pointer's own tip stays away from here on.
            dismissed = true;
            focused = event.target;
            showFocused();
        };
        const onFocusOut = () => {
            if (!focused) return;
            focused = null;
            hide();
        };
        document.addEventListener('pointerover', onPointerOver);
        document.addEventListener('pointermove', onPointerMove);
        document.addEventListener('pointerout', onPointerOut);
        document.addEventListener('pointerdown', dismiss, true);
        document.addEventListener('keydown', onKeyDown, true);
        document.addEventListener('focusin', onFocusIn);
        document.addEventListener('focusout', onFocusOut);
        document.addEventListener('scroll', onScroll, true);
        window.addEventListener('blur', dismiss);
        return () => {
            release();
            document.removeEventListener('pointerover', onPointerOver);
            document.removeEventListener('pointermove', onPointerMove);
            document.removeEventListener('pointerout', onPointerOut);
            document.removeEventListener('pointerdown', dismiss, true);
            document.removeEventListener('keydown', onKeyDown, true);
            document.removeEventListener('focusin', onFocusIn);
            document.removeEventListener('focusout', onFocusOut);
            document.removeEventListener('scroll', onScroll, true);
            window.removeEventListener('blur', dismiss);
        };
    }, []);

    // Below its element, or above when there is no room, and never outside the window.
    useLayoutEffect(() => {
        const bubble = bubbleRef.current;
        if (!bubble || !tip) return;
        const anchor = tip.target.getBoundingClientRect();
        const { width, height } = bubble.getBoundingClientRect();
        const below = anchor.bottom + GAP + height + MARGIN <= window.innerHeight;
        const center = anchor.left + anchor.width / 2;
        const left = Math.max(
            MARGIN,
            Math.min(center - width / 2, document.documentElement.clientWidth - width - MARGIN)
        );
        const top = below ? anchor.bottom + GAP : Math.max(MARGIN, anchor.top - GAP - height);
        bubble.style.left = `${left}px`;
        bubble.style.top = `${top}px`;
        bubble.dataset.side = below ? 'bottom' : 'top';
        bubble.style.setProperty(
            '--arrow-x',
            `${Math.max(10, Math.min(center - left, width - 10))}px`
        );
    }, [tip]);

    if (!tip) return null;
    return createPortal(
        <div
            ref={bubbleRef}
            role="tooltip"
            data-testid="quick-tip"
            className="group pointer-events-none fixed left-0 top-0 z-[200] flex max-w-72 items-center gap-2 rounded-md bg-foreground px-2.5 py-1.5 text-xs font-medium text-background shadow-md"
        >
            <span
                aria-hidden
                className="absolute left-[var(--arrow-x)] size-2 -translate-x-1/2 rotate-45 bg-foreground group-data-[side=bottom]:-top-1 group-data-[side=top]:-bottom-1"
            />
            <span className="min-w-0 whitespace-pre-line break-words">{tip.text}</span>
            {tip.keys.length > 0 && (
                <span className="flex shrink-0 gap-0.5">
                    {tip.keys.map((key) => (
                        <kbd
                            key={key}
                            className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded bg-background/20 px-1 font-sans text-[11px] font-semibold"
                        >
                            {key}
                        </kbd>
                    ))}
                </span>
            )}
        </div>,
        document.body
    );
}
