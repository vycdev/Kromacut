/**
 * Display order and remembered view for the Image colors panel.
 *
 * Ordering is presentation only: it never reorders the `swatches` array that the rest of the app
 * shares, because 3D color heights and order are tied to swatch positions. Both orders are
 * computed from the colors themselves, so the panel shows the same order whether the swatches
 * came from a quantize, an import, or a reload.
 */
import { rgbToHsl } from './color.ts';
import { STORAGE_KEYS } from './storageKeys.ts';

export type SwatchSort = 'share' | 'hue';
export type SwatchLayout = 'grid' | 'list';

export interface SwatchViewPrefs {
    sort: SwatchSort;
    layout: SwatchLayout;
}

export const SWATCH_VIEW_STORAGE_KEY = STORAGE_KEYS.imageColorsView;
export const DEFAULT_SWATCH_VIEW: SwatchViewPrefs = { sort: 'share', layout: 'grid' };

export interface ViewSwatch {
    hex: string;
    a: number;
    count: number;
    isTransparent?: boolean;
}

export interface OrderedSwatch<T extends ViewSwatch> {
    swatch: T;
    /** Share of all nontransparent pixels (0–1); 0 for the transparent bucket. */
    share: number;
    /** Bar length 0–1 relative to the most used color, on a square-root scale. */
    bar: number;
}

export interface OrderOptions {
    /**
     * Nontransparent pixels in the whole image. Swatch lists are capped, so summing the listed
     * counts would overstate every share on photos with many colors.
     */
    nontransparentPixels?: number;
    /** Keep at most this many opaque colors: the most used ones, whatever the sort. */
    cap?: number;
}

/** Stable identity of a swatch in the panel: hex plus alpha. */
export const swatchKey = (s: ViewSwatch) => `${s.hex}-${s.a}`;

const isTransparent = (s: ViewSwatch) => s.isTransparent === true || s.a === 0;

const hexKey = (s: ViewSwatch) => `${s.hex.toLowerCase()}:${s.a}`;

const byShare = (x: ViewSwatch, y: ViewSwatch) => {
    if (x.count !== y.count) return y.count - x.count;
    const a = hexKey(x);
    const b = hexKey(y);
    return a < b ? -1 : a > b ? 1 : 0;
};

function hueSorted<T extends ViewSwatch>(list: T[]): T[] {
    const hsl = new Map<T, { h: number; s: number; l: number }>();
    for (const s of list) {
        const n = parseInt(s.hex.slice(1, 7), 16) || 0;
        hsl.set(s, rgbToHsl((n >> 16) & 255, (n >> 8) & 255, n & 255));
    }
    // Dark-to-light hue order, as the panel showed after loading an image.
    return list.slice().sort((x, y) => {
        const a = hsl.get(x)!;
        const b = hsl.get(y)!;
        if (a.h !== b.h) return b.h - a.h;
        if (a.s !== b.s) return a.s - b.s;
        if (a.l !== b.l) return a.l - b.l;
        return hexKey(x) < hexKey(y) ? 1 : hexKey(x) > hexKey(y) ? -1 : 0;
    });
}

/**
 * Swatches in display order. "share" puts the most used color first (ties by hex, then alpha);
 * "hue" groups by hue. With a cap, the most used colors are kept in either order. The transparent
 * bucket is always last. The input array is never reordered.
 */
export function orderSwatches<T extends ViewSwatch>(
    swatches: readonly T[],
    sort: SwatchSort,
    options: OrderOptions = {}
): OrderedSwatch<T>[] {
    let opaque = swatches.filter((s) => !isTransparent(s)).sort(byShare);
    const transparent = swatches.filter(isTransparent);
    let listed = 0;
    for (const s of opaque) listed += s.count;
    const total = Math.max(listed, options.nontransparentPixels ?? 0);
    const max = opaque.length > 0 ? opaque[0].count : 0;
    if (options.cap !== undefined) opaque = opaque.slice(0, Math.max(0, options.cap));
    const ordered = sort === 'share' ? opaque : hueSorted(opaque);
    return [
        ...ordered.map((swatch) => ({
            swatch,
            share: total > 0 ? swatch.count / total : 0,
            bar: max > 0 ? Math.sqrt(swatch.count / max) : 0,
        })),
        ...transparent.map((swatch) => ({ swatch, share: 0, bar: 0 })),
    ];
}

const formatters = new Map<string, Intl.NumberFormat>();
function percent(value: number, digits: number, locale?: string) {
    const key = `${locale ?? ''}|${digits}`;
    let format = formatters.get(key);
    if (!format) {
        format = new Intl.NumberFormat(locale, {
            style: 'percent',
            minimumFractionDigits: digits,
            maximumFractionDigits: digits,
        });
        formatters.set(key, format);
    }
    return format.format(value);
}

/**
 * A share as a short localized percentage: whole numbers from 10%, one decimal from 1%, two from
 * 0.1%, and "<0.1%" below that (never "0%" for a color that is present). The precision is chosen
 * after rounding, so 9.99% reads "10%", not "10.0%".
 */
export function formatShare(share: number, locale?: string): string {
    if (!(share > 0)) return percent(0, 0, locale);
    const p = share * 100;
    if (Math.round(p) >= 10) return percent(share, 0, locale);
    if (Math.round(p * 10) / 10 >= 1) return percent(share, 1, locale);
    if (Math.round(p * 100) / 100 >= 0.1) return percent(share, 2, locale);
    return `<${percent(0.001, 1, locale)}`;
}

export function loadSwatchViewPrefs(): SwatchViewPrefs {
    try {
        const raw = localStorage.getItem(SWATCH_VIEW_STORAGE_KEY);
        if (!raw) return { ...DEFAULT_SWATCH_VIEW };
        const parsed: unknown = JSON.parse(raw);
        if (typeof parsed !== 'object' || parsed === null) return { ...DEFAULT_SWATCH_VIEW };
        const { sort, layout } = parsed as Record<string, unknown>;
        return {
            sort: sort === 'share' || sort === 'hue' ? sort : DEFAULT_SWATCH_VIEW.sort,
            layout: layout === 'grid' || layout === 'list' ? layout : DEFAULT_SWATCH_VIEW.layout,
        };
    } catch {
        return { ...DEFAULT_SWATCH_VIEW };
    }
}

export function saveSwatchViewPrefs(prefs: SwatchViewPrefs): void {
    try {
        localStorage.setItem(
            SWATCH_VIEW_STORAGE_KEY,
            JSON.stringify({ sort: prefs.sort, layout: prefs.layout })
        );
    } catch {
        // Storage unavailable; the panel keeps the choice for this session.
    }
}
