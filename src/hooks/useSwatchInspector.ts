import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
    closestColors,
    findColorPixels,
    rgbaToHex,
    sameSwatchColor,
    swatchRgba,
    touchingColors,
    type Rgba,
} from '../lib/colorMerge';
import { formatShare, swatchKey } from '../lib/swatchView';
import type { SwatchCanvasPick, SwatchCanvasView } from '../types';
import type { SwatchEntry } from './useSwatches';

/** How many targets each suggestion row offers. */
const SUGGESTIONS = 4;

export interface MergeSuggestion {
    swatch: SwatchEntry;
    /** Perceptual distance for "closest" suggestions; undefined for touching ones. */
    deltaE?: number;
}

export interface SwatchInspector {
    /** "Pick from image": a canvas click selects that pixel's swatch. */
    pickActive: boolean;
    setPickActive: (on: boolean) => void;
    /** The swatch whose "Merge into…" popover is open. */
    selected: SwatchEntry | null;
    select: (swatch: SwatchEntry | null) => void;
    /** Hovered or focused swatch in the panel, dimming the rest of the canvas. */
    setHighlightKey: (key: string | null) => void;
    target: SwatchEntry | null;
    setTarget: (swatch: SwatchEntry | null) => void;
    touching: MergeSuggestion[];
    closest: MergeSuggestion[];
    /** Display props for the 2D canvas. */
    canvasView: SwatchCanvasView | null;
    canvasPick: SwatchCanvasPick | null;
    /** Close the popover, clear the target, and leave pick mode. */
    reset: () => void;
}

const keyOfRgba = (c: Rgba) => `${rgbaToHex([c[0], c[1], c[2], 255])}-${c[3]}`;

/**
 * State shared by the Image colors panel and the 2D canvas: the highlighted color, the swatch
 * being merged and its target, and pick-from-image mode. Lives in App so both sides see it.
 */
export function useSwatchInspector({
    swatches,
    imageCanvas,
    pixelCount,
    enabled,
}: {
    swatches: SwatchEntry[];
    /** The committed image the swatches were counted from. */
    imageCanvas: HTMLCanvasElement | null;
    pixelCount?: number;
    /** False while the 2D Image colors tools can't be used (processing, another mode). */
    enabled: boolean;
}): SwatchInspector {
    const { t, i18n } = useTranslation('workspace');
    const locale = i18n.resolvedLanguage;
    const [pickActive, setPickActiveState] = useState(false);
    const [selectedKey, setSelectedKey] = useState<string | null>(null);
    const [targetKey, setTargetKey] = useState<string | null>(null);
    const [highlightKey, setHighlightKey] = useState<string | null>(null);

    const byKey = useMemo(() => {
        const map = new Map<string, SwatchEntry>();
        for (const s of swatches) map.set(swatchKey(s), s);
        return map;
    }, [swatches]);
    // Keys resolve against the current swatches, so a color an edit removed simply disappears.
    const selected = (selectedKey && byKey.get(selectedKey)) || null;
    const target = (selected && targetKey && byKey.get(targetKey)) || null;
    const highlighted = (highlightKey && byKey.get(highlightKey)) || null;

    const reset = useCallback(() => {
        setPickActiveState(false);
        setSelectedKey(null);
        setTargetKey(null);
        setHighlightKey(null);
    }, []);
    useEffect(() => {
        if (!enabled) reset();
    }, [enabled, reset]);
    // A new image or an applied edit can remove the selected color; close its popover then.
    useEffect(() => {
        if (selectedKey && !byKey.has(selectedKey)) {
            setSelectedKey(null);
            setTargetKey(null);
        }
    }, [byKey, selectedKey]);

    const select = useCallback((swatch: SwatchEntry | null) => {
        setSelectedKey(swatch ? swatchKey(swatch) : null);
        setTargetKey(null);
    }, []);
    const setTarget = useCallback(
        (swatch: SwatchEntry | null) => setTargetKey(swatch ? swatchKey(swatch) : null),
        []
    );

    const nontransparent = useMemo(() => {
        const transparent = swatches.find((s) => s.isTransparent || s.a === 0)?.count ?? 0;
        let listed = 0;
        for (const s of swatches) if (!(s.isTransparent || s.a === 0)) listed += s.count;
        return Math.max(listed, pixelCount ? pixelCount - transparent : 0);
    }, [swatches, pixelCount]);

    const { touching, closest } = useMemo(() => {
        if (!selected) return { touching: [], closest: [] };
        const from = swatchRgba(selected.hex, selected.a);
        const closestList: MergeSuggestion[] = closestColors(
            from,
            swatches.map((s) => swatchRgba(s.hex, s.a)),
            SUGGESTIONS
        )
            .map(({ color, deltaE }) => ({ swatch: byKey.get(keyOfRgba(color))!, deltaE }))
            .filter((s) => !!s.swatch);
        const ctx = imageCanvas?.getContext('2d', { willReadFrequently: true });
        if (!imageCanvas || !ctx || !imageCanvas.width || !imageCanvas.height) {
            return { touching: [], closest: closestList };
        }
        const { width, height } = imageCanvas;
        const data = ctx.getImageData(0, 0, width, height).data;
        const pixels = findColorPixels(data, from);
        const touchingList = touchingColors(data, width, height, pixels, from)
            .map(({ color }) => byKey.get(keyOfRgba(color)))
            .filter((s): s is SwatchEntry => !!s)
            .slice(0, SUGGESTIONS)
            .map((swatch) => ({ swatch }));
        return { touching: touchingList, closest: closestList };
    }, [selected, swatches, byKey, imageCanvas]);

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
                from: swatchRgba(selected.hex, selected.a),
                to: swatchRgba(target.hex, target.a),
                caption: t('swatchesPanel.livePreviewCaption', {
                    from: label(selected),
                    to: label(target),
                }),
            };
        }
        const dim = highlighted ?? selected;
        return dim ? { kind: 'dim', color: swatchRgba(dim.hex, dim.a) } : null;
    }, [enabled, selected, target, highlighted, label, t]);

    const canvasPick = useMemo<SwatchCanvasPick | null>(() => {
        if (!enabled || (!pickActive && !selected)) return null;
        return {
            hint: selected
                ? t('swatchesPanel.pickTargetHint')
                : t('swatchesPanel.pickFromImageHint'),
            onPick: (color) => {
                const swatch = byKey.get(keyOfRgba(color));
                if (!swatch) return;
                if (selected) {
                    // With a popover open, the image picks the merge target.
                    if (!sameSwatchColor(color, swatchRgba(selected.hex, selected.a))) {
                        setTargetKey(swatchKey(swatch));
                    }
                    return;
                }
                setSelectedKey(swatchKey(swatch));
                setTargetKey(null);
            },
            describe: (color) => {
                const swatch = byKey.get(keyOfRgba(color));
                if (!swatch) return null;
                if (swatch.a === 0) return t('swatchesPanel.transparent');
                const share = nontransparent > 0 ? swatch.count / nontransparent : 0;
                return `${label(swatch)} · ${formatShare(share, locale)}`;
            },
            onExit: () => {
                if (selected) {
                    setSelectedKey(null);
                    setTargetKey(null);
                } else setPickActiveState(false);
            },
        };
    }, [enabled, pickActive, selected, byKey, nontransparent, label, locale, t]);

    return {
        pickActive,
        setPickActive: setPickActiveState,
        selected,
        select,
        setHighlightKey,
        target,
        setTarget,
        touching,
        closest,
        canvasView,
        canvasPick,
        reset,
    };
}
