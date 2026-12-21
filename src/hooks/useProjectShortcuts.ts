import { useEffect, useRef } from 'react';

interface Options {
    enabled: boolean;
    onSave: () => void;
    onOpen: () => void;
}

/** Apple platforms use Command; the others use Ctrl. */
const isApple = () =>
    typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.platform);

/**
 * Ctrl/Cmd+S saves the project and Ctrl/Cmd+O opens one, instead of the browser's own page
 * commands. Returns how to write both in a menu.
 */
export function useProjectShortcuts(options: Options) {
    const latest = useRef(options);
    latest.current = options;
    const apple = isApple();
    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            const { enabled, onSave, onOpen } = latest.current;
            const modifier = apple
                ? event.metaKey && !event.ctrlKey
                : event.ctrlKey && !event.metaKey;
            if (!enabled || !modifier || event.shiftKey || event.altKey || event.defaultPrevented)
                return;
            // Non-Latin layouts report their own letter in `key`; fall back to the physical key.
            const key = /^[a-z]$/i.test(event.key) ? `Key${event.key.toUpperCase()}` : event.code;
            if (key !== 'KeyS' && key !== 'KeyO') return;
            // Never the browser's Save page or Open file, even while a dialog holds the workspace.
            event.preventDefault();
            if (
                event.repeat ||
                // The project menu itself advertises these shortcuts.
                document.querySelector(
                    'dialog[open], [role="dialog"]:not([data-project-menu]), [role="alertdialog"]'
                )
            )
                return;
            if (key === 'KeyS') onSave();
            else onOpen();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [apple]);
    return apple ? { save: '⌘S', open: '⌘O' } : { save: 'Ctrl+S', open: 'Ctrl+O' };
}
