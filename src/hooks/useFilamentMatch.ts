import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { REFERENCE_FILAMENTS } from '../data/supplierFilaments';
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
    type FilamentChoices,
    type FilamentFilters,
    type FilamentSuggestion,
    type ResolvedFilamentChoice,
} from '../lib/filamentMatch';
import type { ColorReplacementPreview, FilamentMaterial, ReferenceFilament } from '../types';

export interface FilamentMatch {
    /** Whether the matcher can be used right now. */
    enabled: boolean;
    /** The image color whose suggestions are shown (`#rrggbb`), or null. */
    openColor: string | null;
    openFor: (hex: string) => void;
    close: () => void;
    filters: FilamentFilters;
    setFilters: (filters: FilamentFilters) => void;
    brands: string[];
    materials: FilamentMaterial[];
    /** The closest reference filaments for `openColor`, closest first. */
    suggestions: FilamentSuggestion[];
    /** Chosen filaments on this image, by stable filament ID. */
    choices: ResolvedFilamentChoice[];
    /** The filament chosen for an image color, if any. */
    choiceFor: (hex: string) => ReferenceFilament | undefined;
    /** Choose a filament for an image color; choosing the current one again clears it. */
    toggle: (hex: string, filamentId: string) => void;
    remove: (hex: string) => void;
    clear: () => void;
    /** Image RGB → filament RGB, for Apply. */
    replacements: Record<string, string>;
    /** The chosen filaments once each, for Save as palette. */
    palette: { colors: string[]; names: string[] };
    /** What the 2D canvas previews; null while nothing is chosen or the tools are paused. */
    canvasPreview: ColorReplacementPreview | null;
}

/**
 * The filament matcher's state, shared by the Image colors panel and the 2D canvas. Choices are
 * stored by stable filament ID and belong to the committed image they were made on: a new image,
 * an edit, or Undo drops them, so neither a late preview nor Apply touches other pixels.
 */
export function useFilamentMatch({
    imageCanvas,
    enabled: available,
    busy = false,
    catalog = REFERENCE_FILAMENTS,
}: {
    /** The committed image the swatches were counted from. */
    imageCanvas: HTMLCanvasElement | null;
    /** False while the 2D Image colors tools can't be used (processing, crop, another mode). */
    enabled: boolean;
    /** An Apply or another color edit is being saved: keep the preview, pause the controls. */
    busy?: boolean;
    catalog?: readonly ReferenceFilament[];
}): FilamentMatch {
    const { t } = useTranslation('workspace');
    const enabled = available && !busy;
    const [state, setState] = useState<{
        image: HTMLCanvasElement | null;
        choices: FilamentChoices;
        open: string | null;
    } | null>(null);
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
        ) =>
            setState((prev) => {
                const image = imageRef.current;
                const base =
                    prev && prev.image === image
                        ? prev
                        : { image, choices: {} as FilamentChoices, open: null };
                return { image, ...change(base) };
            }),
        []
    );

    const choices = choicesForImage(current, imageCanvas);
    const openColor = available && current?.open ? current.open : null;

    const openFor = useCallback(
        (hex: string) => {
            const color = normalizeImageHex(hex);
            if (!color || !enabledRef.current) return;
            update((prev) => ({ ...prev, open: color }));
        },
        [update]
    );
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
            available && changed > 0
                ? {
                      replacements,
                      caption: t('filamentMatch.previewCaption'),
                  }
                : null,
        [available, changed, replacements, t]
    );

    return {
        enabled,
        openColor,
        openFor,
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
        canvasPreview,
    };
}
