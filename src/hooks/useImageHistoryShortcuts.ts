import { useEffect, useRef } from 'react';
import { isApplePlatform } from '../lib/utils';
import { isOverlayOpen, isTyping } from './shortcutContext';

export function useImageHistoryShortcuts(options: {
    undo: () => void;
    redo: () => void;
    /** Also true while only a stroke still being saved can be taken back. */
    canUndo: () => boolean;
    canRedo: () => boolean;
    disabled: boolean;
}) {
    const latest = useRef(options);
    latest.current = options;
    useEffect(() => {
        // Ctrl+Y also redoes on Windows and Linux; Apple platforms redo only with Shift+Z.
        const apple = isApplePlatform();
        const onKey = (event: KeyboardEvent) => {
            const { undo, redo, canUndo, canRedo, disabled } = latest.current;
            // Non-Latin layouts report their own letter in `key`; fall back to the physical key.
            const key = /^[a-z]$/i.test(event.key) ? event.key.toLowerCase() : event.code;
            const redoKey =
                !apple &&
                event.ctrlKey &&
                !event.metaKey &&
                !event.shiftKey &&
                (key === 'y' || key === 'KeyY');
            if (
                disabled ||
                event.defaultPrevented ||
                event.isComposing ||
                event.altKey ||
                !(event.ctrlKey || event.metaKey) ||
                (key !== 'z' && key !== 'KeyZ' && !redoKey)
            )
                return;
            // Dialogs, popovers, menus and open select lists keep their own edits;
            // do not undo the image behind them.
            if (isTyping(event) || isOverlayOpen()) return;
            event.preventDefault();
            if (redoKey || event.shiftKey) {
                if (canRedo()) redo();
            } else if (canUndo()) undo();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, []);
}
