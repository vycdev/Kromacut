import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
    choicesForImage,
    filamentBrands,
    filamentChoicePalette,
    filamentMaterials,
    filamentReplacements,
    normalizeImageHex,
    rankFilaments,
    resolveFilamentChoices,
    setFilamentChoice,
    updateFilamentMatchState,
    type FilamentChoices,
    type FilamentFilters,
    type FilamentMatchState,
} from '../lib/filamentMatch';
import type { ColorReplacementPreview, ReferenceFilament } from '../types';
import type { FilamentMatch } from '../types/workspace';

/** Defined in src/types so components never import types from hooks. */
export type { FilamentMatch };

/**
 * The filament matcher's state, shared by the Image colors panel and the 2D canvas. Choices are
 * stored by stable filament ID and belong to the committed image they were made on: a new image,
 * an edit, or Undo drops them, so neither a late preview nor Apply touches other pixels.
 */
export function useFilamentMatch({
    imageCanvas,
    enabled: available,
    busy = false,
    previewPaused = false,
    catalog,
}: {
    /** The committed image the swatches were counted from. */
    imageCanvas: HTMLCanvasElement | null;
    /** False while the 2D Image colors tools can't be used (processing, crop, another mode). */
    enabled: boolean;
    /** An Apply or another color edit is being saved: keep the preview, pause the controls. */
    busy?: boolean;
    /** A touch-up or shape-edge tool draws over the canvas instead of the preview. */
    previewPaused?: boolean;
    /** Reference colors to search: the downloaded supplier palettes. */
    catalog: readonly ReferenceFilament[];
}): FilamentMatch {
    const { t } = useTranslation('workspace');
    const enabled = available && !busy;
    const [state, setState] = useState<FilamentMatchState<HTMLCanvasElement | null> | null>(null);
    const [focusRequest, setFocusRequest] = useState(0);
    const focusHandledRef = useRef(0);
    const [filters, setFilters] = useState<FilamentFilters>({});
    const current = state && state.image === imageCanvas ? state : null;
    // Free a previous image's state so it doesn't keep that canvas alive.
    useEffect(() => {
        if (state && state.image !== imageCanvas) setState(null);
    }, [state, imageCanvas]);
    const imageRef = useRef(imageCanvas);
    imageRef.current = imageCanvas;
    const enabledRef = useRef(enabled);
    enabledRef.current = enabled;

    const update = useCallback(
        (
            change: (prev: { choices: FilamentChoices; open: string | null }) => {
                choices: FilamentChoices;
                open: string | null;
            }
        ) => setState((prev) => updateFilamentMatchState(prev, imageRef.current, change)),
        []
    );

    const choices = choicesForImage(current, imageCanvas);
    const openColor = available && current?.open ? current.open : null;

    const openFor = useCallback(
        (hex: string) => {
            const color = normalizeImageHex(hex);
            if (!color || !enabledRef.current) return;
            update((prev) => ({ ...prev, open: color }));
            setFocusRequest((n) => n + 1);
        },
        [update]
    );
    const takeFocusRequest = useCallback(() => {
        if (focusHandledRef.current === focusRequest) return false;
        focusHandledRef.current = focusRequest;
        return true;
    }, [focusRequest]);
    const close = useCallback(() => update((prev) => ({ ...prev, open: null })), [update]);
    const toggle = useCallback(
        (hex: string, filamentId: string) => {
            if (!enabledRef.current) return;
            const color = normalizeImageHex(hex);
            if (!color) return;
            update((prev) => ({
                ...prev,
                choices: setFilamentChoice(
                    prev.choices,
                    color,
                    prev.choices[color] === filamentId ? null : filamentId
                ),
            }));
        },
        [update]
    );
    const remove = useCallback(
        (hex: string) => {
            if (!enabledRef.current) return;
            update((prev) => ({ ...prev, choices: setFilamentChoice(prev.choices, hex, null) }));
        },
        [update]
    );
    const clear = useCallback(() => {
        if (!enabledRef.current) return;
        update((prev) => ({ ...prev, choices: {} }));
    }, [update]);

    const brands = useMemo(() => filamentBrands(catalog), [catalog]);
    const materials = useMemo(() => filamentMaterials(catalog), [catalog]);
    const suggestions = useMemo(
        () => (openColor ? rankFilaments(openColor, catalog, filters) : []),
        [openColor, catalog, filters]
    );
    const resolved = useMemo(() => resolveFilamentChoices(choices, catalog), [choices, catalog]);
    const replacements = useMemo(() => filamentReplacements(choices, catalog), [choices, catalog]);
    const palette = useMemo(() => filamentChoicePalette(choices, catalog), [choices, catalog]);
    const choiceFor = useCallback(
        (hex: string) => {
            const color = normalizeImageHex(hex);
            return color ? resolved.find((c) => c.from === color)?.filament : undefined;
        },
        [resolved]
    );

    const changed = Object.keys(replacements).length;
    const canvasPreview = useMemo<ColorReplacementPreview | null>(
        () =>
            available && !previewPaused && changed > 0
                ? {
                      replacements,
                      caption: t('filamentMatch.previewCaption'),
                  }
                : null,
        [available, previewPaused, changed, replacements, t]
    );

    return {
        enabled,
        openColor,
        openFor,
        focusRequest,
        takeFocusRequest,
        close,
        filters,
        setFilters,
        brands,
        materials,
        suggestions,
        choices: resolved,
        choiceFor,
        toggle,
        remove,
        clear,
        replacements,
        palette,
        previewPaused,
        canvasPreview,
    };
}
