import { useEffect } from 'react';
import { flushSync } from 'react-dom';

/** How far a finger moves sideways, in CSS pixels, before it slides. */
const SLIDE_SLOP = 6;
/** How far a tap may drift up or down. Further, it was a swipe with nothing left to scroll. */
const TAP_SLOP = 12;

/**
 * Lets a finger that lands on a slider still scroll the page. The slider would jump to the finger
 * at once, so it only hears of a finger that moves sideways or taps. One that moves up or down
 * scrolls instead: the browser takes it over and cancels its pointer. The slider needs
 * `touch-pan-y` for that.
 */
export function useScrollableTouch(slider: HTMLElement | null) {
    useEffect(() => {
        if (!slider) return;
        let waiting: PointerEvent | null = null;
        const start = (press: PointerEvent) => {
            waiting = null;
            // Drawn before the event that ends the wait goes on to the slider.
            flushSync(() => press.target?.dispatchEvent(new PointerEvent(press.type, press)));
        };
        const onPointerDown = (event: PointerEvent) => {
            // Untrusted: the press `start` passes on.
            if (event.pointerType !== 'touch' || !event.isTrusted) return;
            event.stopPropagation();
            waiting = event.isPrimary ? event : null;
        };
        const onPointerMove = (event: PointerEvent) => {
            if (event.pointerId !== waiting?.pointerId) return;
            const across = Math.abs(event.clientX - waiting.clientX);
            // A slanted swipe is a scroll too.
            if (across > SLIDE_SLOP && across > Math.abs(event.clientY - waiting.clientY))
                start(waiting);
            else event.stopPropagation();
        };
        const onPointerUp = (event: PointerEvent) => {
            if (event.pointerId !== waiting?.pointerId) return;
            if (Math.abs(event.clientY - waiting.clientY) <= TAP_SLOP) start(waiting);
            waiting = null;
        };
        const onPointerCancel = (event: PointerEvent) => {
            // The slider ignores a cancel, and would keep a value it never reports as final.
            if (!waiting) event.target?.dispatchEvent(new PointerEvent('pointerup', event));
            waiting = null;
        };
        slider.addEventListener('pointerdown', onPointerDown, true);
        slider.addEventListener('pointermove', onPointerMove, true);
        slider.addEventListener('pointerup', onPointerUp, true);
        slider.addEventListener('pointercancel', onPointerCancel, true);
        return () => {
            slider.removeEventListener('pointerdown', onPointerDown, true);
            slider.removeEventListener('pointermove', onPointerMove, true);
            slider.removeEventListener('pointerup', onPointerUp, true);
            slider.removeEventListener('pointercancel', onPointerCancel, true);
        };
    }, [slider]);
}
