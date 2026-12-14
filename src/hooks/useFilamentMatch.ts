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
    updateFilamentMatchState,
    type FilamentChoices,
    type FilamentFilters,
    type FilamentMatchState,
    type FilamentSuggestion,
    type ResolvedFilamentChoice,
} from '../lib/filamentMatch';
import type { ColorReplacementPreview, FilamentMaterial, ReferenceFilament } from '../types';

export interface FilamentMatch {
    /** Whether the matcher can be used right now. */
    enabled: boolean;
    /** The opaque image color whose suggestions are shown (`#rrggbb`), or null. */
    openColor: string | null;
    /** Opens the suggestions for an opaque image color and asks the panel to take focus. */
    openFor: (hex: string) => void;
    /**
     * Counts `openFor` calls. The panel takes focus only when this grows, never because the
     * suggestions reappear after crop mode, the guide or another pause.
     */
    focusRequest: number;
    /** True once per new `focusRequest`, for whichever panel instance asks first. */
    takeFocusRequest: () => boolean;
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
    /** Exact opaque image color (`#rrggbbff`) → filament RGB, for the preview and Apply. */
    replacements: Record<string, string>;
    /** The chosen filament colors, each hex once, for Save as palette. */
    palette: { colors: string[]; names: string[] };
    /**
     * A touch-up or shape-edge tool covers the canvas, so the choices can't be previewed: Apply
     * waits until the tool closes instead of baking in colors the user can't see.
     */
    previewPaused: boolean;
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
    previewPaused = false,
    catalog = REFERENCE_FILAMENTS,
}: {
    /** The committed image the swatches were counted from. */
    imageCanvas: HTMLCanvasElement | null;
    /** False while the 2D Image colors tools can't be used (processing, crop, another mode). */
    enabled: boolean;
    /** An Apply or another color edit is being saved: keep the preview, pause the controls. */
    busy?: boolean;
    /** A touch-up or shape-edge tool draws over the canvas instead of the preview. */
    previewPaused?: boolean;
    catalog?: readonly ReferenceFilament[];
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
