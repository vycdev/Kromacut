import { useEffect, useRef } from 'react';
import type { TouchUpTool } from '../types';
import { isOverlayOpen, isTyping } from './shortcutContext';

/** The letter each 2D tool answers to, also shown in its tooltip and the shortcuts list. */
export const TOOL_KEYS: Record<TouchUpTool | 'crop', string> = {
    brush: 'B',
    eraser: 'E',
    fill: 'G',
    text: 'T',
    picker: 'I',
    measure: 'R',
    mark: 'M',
    crop: 'C',
};

/** How much the zoom buttons and the + and - keys zoom at a time. */
export const ZOOM_STEP = 1.25;

const TOOL_BY_KEY = new Map(
    Object.entries(TOOL_KEYS).map(([tool, key]) => [
        key.toLowerCase(),
        tool as keyof typeof TOOL_KEYS,
    ])
);

interface Options {
    /** 2D with an image, outside the guides. */
    enabled: boolean;
    /** Tools can be chosen: not while cropping or while another edit runs. */
    toolsEnabled: boolean;
    onTool: (tool: TouchUpTool | 'crop') => void;
    onFit: () => void;
    /** `+` and `-` zoom one step in or out, and `1` shows the image at 100%. */
    onZoomStep: (step: -1 | 1) => void;
    onActualSize: () => void;
    /** `[` and `]` change the size of the open tool. */
    onSizeStep: (step: -1 | 1) => void;
}

/** Single-key 2D shortcuts: the tools, zooming with + - 0 1, and [ ] for the tool's size. */
export function useCanvasShortcuts(options: Options) {
    const latest = useRef(options);
    latest.current = options;
    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            const { enabled, toolsEnabled, onTool, onFit, onZoomStep, onActualSize, onSizeStep } =
                latest.current;
            if (!enabled || event.defaultPrevented || event.isComposing || event.metaKey) return;
            // Many layouts type brackets with Alt or AltGr; anything else with a modifier is not ours.
            const bracket = event.key === '[' ? -1 : event.key === ']' ? 1 : 0;
            if ((event.ctrlKey || event.altKey) && !(bracket && event.altKey)) return;
            if (isTyping(event) || isOverlayOpen()) return;
            // A focused list picks its options by typing.
            if (event.target instanceof Element && event.target.closest('[role="combobox"]'))
                return;

            // Layouts without brackets use the same two physical keys.
            const plain = !event.altKey && !event.shiftKey;
            const step =
                bracket ||
                (plain && event.code === 'BracketLeft'
                    ? -1
                    : plain && event.code === 'BracketRight'
                      ? 1
                      : 0);
            if (step) {
                if (!toolsEnabled) return;
                event.preventDefault();
                onSizeStep(step as -1 | 1);
                return;
            }
            // + shares its key with = on many layouts, where it would need Shift.
            const zoom = event.key === '-' ? -1 : event.key === '+' || event.key === '=' ? 1 : 0;
            if (zoom) {
                event.preventDefault();
                onZoomStep(zoom);
                return;
            }
            if (event.repeat) return;
            if (event.key === '0') {
                event.preventDefault();
                onFit();
                return;
            }
            if (event.key === '1') {
                event.preventDefault();
                onActualSize();
                return;
            }
            if (event.shiftKey || !toolsEnabled) return;
            // Non-Latin layouts report their own letter in `key`; fall back to the physical key.
            const letter = /^[a-z]$/i.test(event.key)
                ? event.key.toLowerCase()
                : event.code.replace(/^Key/, '').toLowerCase();
            const tool = TOOL_BY_KEY.get(letter);
            if (!tool) return;
            event.preventDefault();
            onTool(tool);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, []);
}
