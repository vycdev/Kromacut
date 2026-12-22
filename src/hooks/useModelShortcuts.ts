import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';
import type { CameraView } from '../lib/cameraProjection';
import { isOverlayOpen, isTyping } from './shortcutContext';

/** The key of each quick view, also shown in its tooltip and the shortcuts list. */
export const VIEW_KEYS: Record<CameraView, string> = {
    tilted: '1',
    top: '2',
    front: '3',
    bottom: '4',
};
export const FIT_MODEL_KEY = 'F';

const VIEW_BY_KEY = new Map(
    Object.entries(VIEW_KEYS).map(([view, key]) => [key, view as CameraView])
);

/** The control around an event's target, which Space or a click presses. */
const controlOf = (target: EventTarget | null) =>
    target instanceof Element ? target.closest('button, a[href], summary') : null;

interface Options {
    /** The 3D pane; the keys rest while it is hidden, as behind the guides. */
    paneRef: RefObject<HTMLElement | null>;
    /** A finished model is on screen. */
    enabled: boolean;
    onPlay: () => void;
    onStep: (step: -1 | 1) => void;
    onFit: () => void;
    onView: (view: CameraView) => void;
}

/** Single-key 3D shortcuts: Space plays, the arrows step a layer, F fits and 1–4 turn the view. */
export function useModelShortcuts(options: Options) {
    const latest = useRef(options);
    latest.current = options;
    useEffect(() => {
        // A clicked button keeps the focus, but Space should then play, not click it again.
        let clicked: Element | null = null;
        const onPointerDown = (event: PointerEvent) => {
            clicked = controlOf(event.target);
        };
        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Tab') clicked = null;
            const { paneRef, enabled, onPlay, onStep, onFit, onView } = latest.current;
            if (!enabled || event.defaultPrevented || event.isComposing) return;
            if (event.ctrlKey || event.metaKey || event.altKey || isTyping(event)) return;
            if (isOverlayOpen() || !paneRef.current?.getClientRects().length) return;
            // A focused list picks its options by typing.
            if (event.target instanceof Element && event.target.closest('[role="combobox"]'))
                return;

            if (event.key === ' ') {
                const control = controlOf(event.target);
                if (event.shiftKey || (control && control !== clicked)) return;
                event.preventDefault();
                // Firefox would still press a clicked button when the key comes up.
                window.addEventListener('keyup', (up) => up.preventDefault(), {
                    once: true,
                    capture: true,
                });
                if (!event.repeat) onPlay();
                return;
            }
            if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                if (event.shiftKey) return;
                event.preventDefault();
                onStep(event.key === 'ArrowLeft' ? -1 : 1);
                return;
            }
            if (event.repeat) return;
            // Layouts that type digits with Shift, or other letters, use the same physical keys.
            const view =
                VIEW_BY_KEY.get(event.key) ?? VIEW_BY_KEY.get(event.code.replace(/^Digit/, ''));
            if (view) {
                event.preventDefault();
                onView(view);
                return;
            }
            if (event.shiftKey) return;
            const letter = /^[a-z]$/i.test(event.key)
                ? event.key.toUpperCase()
                : event.code.replace(/^Key/, '');
            if (letter !== FIT_MODEL_KEY) return;
            event.preventDefault();
            onFit();
        };
        window.addEventListener('pointerdown', onPointerDown, true);
        window.addEventListener('keydown', onKey);
        return () => {
            window.removeEventListener('pointerdown', onPointerDown, true);
            window.removeEventListener('keydown', onKey);
        };
    }, []);
}
