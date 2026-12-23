import { useEffect, useRef, useState, type RefObject } from 'react';
import { isOverlayOpen, isTyping } from './shortcutContext';

/**
 * True while Space is held with the pointer over `area` and `active` set, so a drag moves the
 * view instead of using the tool. Released, or when the window loses focus, it ends.
 */
export function usePanKey(area: RefObject<HTMLElement | null>, active: boolean): boolean {
    const [held, setHeld] = useState(false);
    const latest = useRef(active);
    latest.current = active;
    useEffect(() => {
        let down = false;
        // Asked when the focus moves: by the time Space arrives, a clicked button matches too.
        let keyboardFocus = false;
        const onFocusIn = (event: FocusEvent) => {
            keyboardFocus =
                event.target instanceof Element && event.target.matches(':focus-visible');
        };
        const onPointerDown = () => {
            keyboardFocus = false;
        };
        // Before the button a tool was picked with, which Space would press again.
        const take = (event: KeyboardEvent) => {
            event.preventDefault();
            event.stopPropagation();
        };
        const release = () => {
            down = false;
            setHeld(false);
        };
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.code !== 'Space') return;
            if (down) return take(event);
            if (event.repeat || event.defaultPrevented || event.isComposing) return;
            if (event.ctrlKey || event.metaKey || event.altKey) return;
            if (!latest.current || !area.current?.matches(':hover')) return;
            if (isTyping(event) || isOverlayOpen()) return;
            // A control reached with the keyboard keeps its own Space.
            if (keyboardFocus && event.target !== document.body) return;
            down = true;
            setHeld(true);
            take(event);
        };
        const onKeyUp = (event: KeyboardEvent) => {
            if (!down || event.code !== 'Space') return;
            take(event);
            release();
        };
        window.addEventListener('keydown', onKeyDown, true);
        window.addEventListener('keyup', onKeyUp, true);
        window.addEventListener('blur', release);
        window.addEventListener('focusin', onFocusIn);
        window.addEventListener('pointerdown', onPointerDown, true);
        return () => {
            window.removeEventListener('keydown', onKeyDown, true);
            window.removeEventListener('keyup', onKeyUp, true);
            window.removeEventListener('blur', release);
            window.removeEventListener('focusin', onFocusIn);
            window.removeEventListener('pointerdown', onPointerDown, true);
        };
    }, [area]);
    return held;
}
