import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
    closestColors,
    findColorPixels,
    rgbaToHex,
    sameSwatchColor,
    swatchDistance,
    swatchRgba,
    touchingColors,
    type Rgba,
} from '../lib/colorMerge';
import { formatShare, swatchKey } from '../lib/swatchView';
import type { SwatchCanvasPick, SwatchCanvasView } from '../types';
import type { MergeSuggestion, SwatchEntry, SwatchInspector } from '../types/workspace';

/** Defined in src/types so components never import types from hooks. */
export type { MergeSuggestion, SwatchInspector };

/** How many closest colors, and how many touching ones, are suggested. */
const SUGGESTIONS = 4;

const keyOfRgba = (c: Rgba) => `${rgbaToHex([c[0], c[1], c[2], 255])}-${c[3]}`;

/**
 * State shared by the Image colors panel and the 2D canvas: the highlighted color, the swatch
 * being merged and its target, and pick-from-image mode. Lives in App so both sides see it.
 */
export function useSwatchInspector({
    swatches,
    imageCanvas,
    pixelCount,
    enabled: available,
    busy = false,
}: {
    swatches: SwatchEntry[];
    /** The committed image the swatches were counted from. */
    imageCanvas: HTMLCanvasElement | null;
    pixelCount?: number;
    /** False while the 2D Image colors tools can't be used (processing, crop, another mode). */
    enabled: boolean;
    /** A merge is being saved: pause the tools, but keep pick mode for afterwards. */
    busy?: boolean;
}): SwatchInspector {
    const enabled = available && !busy;
    const { t, i18n } = useTranslation('workspace');
    const locale = i18n.resolvedLanguage;
    const [pickActive, setPickActiveState] = useState(false);
    // Colors, not swatch entries: a color picked on the image counts even when it is beyond the
    // swatch list's cap.
    // Bound to the committed image they were chosen on: a new image, an edit, or Undo drops
    // them, so a merge never carries over to other pixels.
    const [selection, setSelection] = useState<{
        image: HTMLCanvasElement | null;
        color: Rgba;
        target: Rgba | null;
    } | null>(null);
    const current = selection && selection.image === imageCanvas ? selection : null;
    // Drop a selection made on an earlier image, so it doesn't keep that image's pixels alive.
    useEffect(() => {
        if (selection && selection.image !== imageCanvas) setSelection(null);
    }, [selection, imageCanvas]);
    const selectedColor = current?.color ?? null;
    const targetColor = current?.target ?? null;
    const imageRef = useRef(imageCanvas);
    imageRef.current = imageCanvas;
    const setSelectedColor = useCallback((color: Rgba | null) => {
        setSelection(color ? { image: imageRef.current, color, target: null } : null);
    }, []);
    const setTargetColor = useCallback((target: Rgba | null) => {
        setSelection((sel) => (sel ? { ...sel, target } : sel));
    }, []);
    // Several swatches to merge into one, bound to their image as the selection is.
    const [groupState, setGroupState] = useState<{
        image: HTMLCanvasElement | null;
        keys: string[];
        target?: string;
    } | null>(null);
    useEffect(() => {
        if (groupState && groupState.image !== imageCanvas) setGroupState(null);
    }, [groupState, imageCanvas]);
    const [highlightKey, setHighlightKey] = useState<string | null>(null);
    const enabledRef = useRef(enabled);
    enabledRef.current = enabled;

    const byKey = useMemo(() => {
        const map = new Map<string, SwatchEntry>();
        for (const s of swatches) map.set(swatchKey(s), s);
        return map;
    }, [swatches]);
    /** The listed swatch for a color, or a stand-in with `count` for one beyond the list. */
    const entryFor = useCallback(
        (color: Rgba, count = 0): SwatchEntry =>
            byKey.get(keyOfRgba(color)) ?? {
                hex: rgbaToHex([color[0], color[1], color[2], 255]),
                a: color[3],
                count,
                isTransparent: color[3] === 0,
            },
        [byKey]
    );

    const reset = useCallback(() => {
        setPickActiveState(false);
        setSelectedColor(null);
        setTargetColor(null);
        setGroupState(null);
        setHighlightKey(null);
    }, [setSelectedColor, setTargetColor]);
    useEffect(() => {
        if (!available) reset();
    }, [available, reset]);

    // One scan of the committed image per selection: its pixel count and the colors touching it.
    const scan = useMemo(() => {
        if (!selectedColor) return null;
        const ctx = imageCanvas?.getContext('2d', { willReadFrequently: true });
        if (!imageCanvas || !ctx || !imageCanvas.width || !imageCanvas.height) return null;
        const { width, height } = imageCanvas;
        let data: Uint8ClampedArray;
        try {
            data = ctx.getImageData(0, 0, width, height).data;
        } catch (err) {
            // A full-size readback can fail on a very large image; the popover just stays shut.
            console.warn('swatch scan failed', err);
            return null;
        }
        const pixels = findColorPixels(data, selectedColor);
        const closest = closestColors(
            selectedColor,
            swatches.map((s) => swatchRgba(s.hex, s.a)),
            SUGGESTIONS
        ).map(({ color }) => color);
        return {
            count: pixels.length,
            closest,
            touching: touchingColors(
                data,
                width,
                height,
                pixels,
                selectedColor,
                SUGGESTIONS,
                closest
            ).map(({ color }) => color),
        };
    }, [selectedColor, imageCanvas, swatches]);
    const selected =
        enabled && selectedColor && scan && scan.count > 0
            ? entryFor(selectedColor, scan.count)
            : null;
    const target = selected && targetColor ? entryFor(targetColor) : null;
    const highlighted = (enabled && highlightKey && byKey.get(highlightKey)) || null;

    const select = useCallback(
        (swatch: SwatchEntry | null) => {
            if (swatch && !enabledRef.current) return;
            if (swatch) setGroupState(null);
            setSelectedColor(swatch ? swatchRgba(swatch.hex, swatch.a) : null);
            setTargetColor(null);
        },
        [setSelectedColor, setTargetColor]
    );
    const setTarget = useCallback(
        (swatch: SwatchEntry | null) =>
            setTargetColor(swatch ? swatchRgba(swatch.hex, swatch.a) : null),
        [setTargetColor]
    );
    const setPickActive = useCallback((on: boolean) => {
        setPickActiveState(on && enabledRef.current);
        if (on) setGroupState(null);
    }, []);
    const setGroup = useCallback(
        (keys: string[] | null, target?: string) => {
            if (keys && !enabledRef.current) return;
            setGroupState(
                (now) => keys && { image: imageRef.current, keys, target: target ?? now?.target }
            );
            if (!keys) return;
            // The canvas picks one color at a time, and so does the popover.
            setPickActiveState(false);
            setSelectedColor(null);
        },
        [setSelectedColor]
    );
    const group = useMemo(() => {
        if (!enabled || !groupState || groupState.image !== imageCanvas) return null;
        const chosen = groupState.keys
            .map((key) => byKey.get(key))
            .filter((s): s is SwatchEntry => !!s);
        // The most used color stays unless another is chosen.
        const kept =
            chosen.find((s) => swatchKey(s) === groupState.target) ??
            chosen.reduce<SwatchEntry | null>(
                (top, s) => (s.a !== 0 && (!top || s.count > top.count) ? s : top),
                null
            );
        return { swatches: chosen, target: chosen.length > 1 ? kept : null };
    }, [enabled, groupState, imageCanvas, byKey]);

    const nontransparent = useMemo(() => {
        const transparent = swatches.find((s) => s.isTransparent || s.a === 0)?.count ?? 0;
        let listed = 0;
        for (const s of swatches) if (!(s.isTransparent || s.a === 0)) listed += s.count;
        return Math.max(listed, pixelCount ? pixelCount - transparent : 0);
    }, [swatches, pixelCount]);
    const selectedShare =
        selected && selected.a !== 0 && nontransparent > 0 ? selected.count / nontransparent : 0;

    const suggestions = useMemo<MergeSuggestion[]>(() => {
        if (!selectedColor || !scan) return [];
        const touches = (color: Rgba) => scan.touching.some((c) => sameSwatchColor(c, color));
        const unique = new Map(
            [...scan.closest, ...scan.touching].map((color) => [keyOfRgba(color), color])
        );
        return Array.from(unique.values(), (color) => ({
            swatch: entryFor(color),
            deltaE: swatchDistance(selectedColor, color),
            touching: touches(color),
        })).sort((x, y) => (x.deltaE === y.deltaE ? 0 : x.deltaE - y.deltaE));
    }, [selectedColor, scan, entryFor]);

    const label = useCallback(
        (s: SwatchEntry) =>
            s.a === 0 ? t('swatchesPanel.transparent') : rgbaToHex(swatchRgba(s.hex, s.a)),
        [t]
    );

    const canvasView = useMemo<SwatchCanvasView | null>(() => {
        if (!enabled) return null;
        if (selected && target) {
            return {
                kind: 'merge',
                from: [swatchRgba(selected.hex, selected.a)],
                to: swatchRgba(target.hex, target.a),
                caption: t('swatchesPanel.livePreviewCaption', {
                    from: label(selected),
                    to: label(target),
                }),
            };
        }
        if (group?.target) {
            const kept = group.target;
            const from = group.swatches.filter((s) => s !== kept);
            const names = from.slice(0, 3).map(label);
            return {
                kind: 'merge',
                from: from.map((s) => swatchRgba(s.hex, s.a)),
                to: swatchRgba(kept.hex, kept.a),
                caption: t('swatchesPanel.livePreviewCaption', {
                    from:
                        names.join(', ') +
                        (from.length > names.length ? ` +${from.length - names.length}` : ''),
                    to: label(kept),
                }),
            };
        }
        const dim = highlighted ?? selected;
        return dim ? { kind: 'dim', color: swatchRgba(dim.hex, dim.a) } : null;
    }, [enabled, selected, target, group, highlighted, label, t]);

    const canvasPick = useMemo<SwatchCanvasPick | null>(() => {
        if (!enabled || (!pickActive && !selected)) return null;
        return {
            hint: selected
                ? t('swatchesPanel.pickTargetHint')
                : t('swatchesPanel.pickFromImageHint'),
            onPick: (color) => {
                if (selected) {
                    // With a popover open, the image picks the merge target: any color in it.
                    if (!sameSwatchColor(color, swatchRgba(selected.hex, selected.a))) {
                        setTargetColor(color);
                    }
                    return;
                }
                setSelectedColor(color);
                setTargetColor(null);
            },
            describe: (color) => {
                if (color[3] === 0) return t('swatchesPanel.transparent');
                const swatch = byKey.get(keyOfRgba(color));
                const hex = rgbaToHex(color);
                // Beyond the swatch list's cap the share is not counted; show the hex alone.
                if (!swatch || nontransparent <= 0) return hex;
                return `${hex} · ${formatShare(swatch.count / nontransparent, locale)}`;
            },
            onExit: () => {
                if (selected) {
                    setSelectedColor(null);
                    setTargetColor(null);
                } else setPickActiveState(false);
            },
        };
    }, [
        enabled,
        pickActive,
        selected,
        byKey,
        nontransparent,
        locale,
        t,
        setSelectedColor,
        setTargetColor,
    ]);

    return {
        enabled,
        pickActive: enabled && pickActive,
        setPickActive,
        selected,
        selectedShare,
        select,
        setHighlightKey,
        group,
        setGroup,
        target,
        setTarget,
        suggestions,
        canvasView,
        canvasPick,
        reset,
    };
}
