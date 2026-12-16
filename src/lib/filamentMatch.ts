/**
 * Closest reference filaments for an image color, by CIEDE2000 on sRGB reference swatches.
 *
 * Reference colors come from supplier charts. They are approximate display colors, not measured
 * or calibrated print predictions, so this module only ranks and maps colors; it never touches
 * hiding distances or Auto-paint profiles.
 */
import { deltaE2000Lab, srgbChannelsToLab, type Lab } from './colorDifference.ts';
import { toHex6 } from './colorUtils.ts';
import { kebabSlug } from './nameUtils.ts';
import type { CustomPalette, FilamentMaterial, ReferenceFilament } from '../types/index.ts';

/**
 * The matcher's catalog: every enabled color of the supplier palettes the user downloaded from
 * the community catalog. A color's ID is its set (the palette ID without `sup_`) and its name,
 * such as `bambu-pla-basic/red`, the IDs the built-in catalog used, so a choice never depends
 * on where a color sits in its palette.
 */
export function referenceFilamentsFromPalettes(
    palettes: readonly CustomPalette[]
): ReferenceFilament[] {
    return palettes.flatMap((palette) => {
        const supplier = palette.supplier;
        if (!supplier) return [];
        const set = palette.id.replace(/^sup_/, '');
        const disabled = new Set(palette.disabledColors ?? []);
        const used = new Set<string>();
        return palette.colors.flatMap((color, index) => {
            const hex = toHex6(color);
            const name = palette.colorNames?.[index] ?? '';
            let id = `${set}/${kebabSlug(name) || index}`;
            if (used.has(id)) id = `${set}/${index}`;
            used.add(id);
            if (!hex || disabled.has(index)) return [];
            return [
                { id, name: name || hex, hex, brand: supplier.brand, line: supplier.line, material: supplier.material },
            ];
        });
    });
}

/** How many suggestions the matcher shows for one image color. */
export const FILAMENT_SUGGESTION_LIMIT = 10;

export interface FilamentFilters {
    /** Only this brand; null or undefined for every brand. */
    brand?: string | null;
    /** Only this material; null or undefined for every material. */
    material?: FilamentMaterial | null;
}

export interface FilamentSuggestion {
    filament: ReferenceFilament;
    /** CIEDE2000 between the image color and the reference swatch. */
    deltaE: number;
}

/**
 * Image color (`#rrggbb`, lowercase) → chosen filament's stable ID. IDs, never catalog
 * positions: reordering or extending the catalog must not change what a choice points at.
 */
export type FilamentChoices = Record<string, string>;

export interface ResolvedFilamentChoice {
    /** Image color, `#rrggbb` lowercase. */
    from: string;
    filament: ReferenceFilament;
}

/** `#rrggbb` lowercase for a 6- or 8-digit hex (any alpha digits dropped); null otherwise. */
export function normalizeImageHex(hex: string): string | null {
    const match = /^#?([0-9a-f]{6})(?:[0-9a-f]{2})?$/i.exec(hex.trim());
    return match ? `#${match[1].toLowerCase()}` : null;
}

function hexToLab(hex: string): Lab {
    const value = parseInt(hex.replace(/^#/, '').slice(0, 6), 16);
    return srgbChannelsToLab((value >> 16) & 255, (value >> 8) & 255, value & 255);
}

const labCache = new WeakMap<ReferenceFilament, Lab>();
function filamentLab(filament: ReferenceFilament): Lab {
    let lab = labCache.get(filament);
    if (!lab) {
        lab = hexToLab(filament.hex);
        labCache.set(filament, lab);
    }
    return lab;
}

export function matchesFilters(filament: ReferenceFilament, filters: FilamentFilters): boolean {
    return (
        (!filters.brand || filament.brand === filters.brand) &&
        (!filters.material || filament.material === filters.material)
    );
}

/**
 * The `limit` reference filaments closest to `hex` by CIEDE2000, closest first. Equal distances
 * (such as the same color in two product lines) are ordered by stable ID, so the ranking never
 * depends on catalog order.
 */
export function rankFilaments(
    hex: string,
    catalog: readonly ReferenceFilament[],
    filters: FilamentFilters = {},
    limit = FILAMENT_SUGGESTION_LIMIT
): FilamentSuggestion[] {
    const normalized = normalizeImageHex(hex);
    if (!normalized || limit <= 0) return [];
    const target = hexToLab(normalized);
    const ranked: FilamentSuggestion[] = [];
    for (const filament of catalog) {
        if (!matchesFilters(filament, filters)) continue;
        ranked.push({ filament, deltaE: deltaE2000Lab(target, filamentLab(filament)) });
    }
    ranked.sort(
        (a, b) =>
            a.deltaE - b.deltaE ||
            (a.filament.id < b.filament.id ? -1 : a.filament.id > b.filament.id ? 1 : 0)
    );
    return ranked.slice(0, limit);
}

/** Distinct values in first-seen catalog order, for the filter menus. */
export function filamentBrands(catalog: readonly ReferenceFilament[]): string[] {
    return [...new Set(catalog.map((f) => f.brand))];
}

export function filamentMaterials(catalog: readonly ReferenceFilament[]): FilamentMaterial[] {
    return [...new Set(catalog.map((f) => f.material))];
}

const indexCache = new WeakMap<readonly ReferenceFilament[], Map<string, ReferenceFilament>>();
export function findFilament(
    catalog: readonly ReferenceFilament[],
    id: string
): ReferenceFilament | undefined {
    let index = indexCache.get(catalog);
    if (!index) {
        index = new Map(catalog.map((f) => [f.id, f]));
        indexCache.set(catalog, index);
    }
    return index.get(id);
}

/** Choose (or with null, clear) the filament for one image color. Returns a new object. */
export function setFilamentChoice(
    choices: FilamentChoices,
    imageHex: string,
    filamentId: string | null
): FilamentChoices {
    const from = normalizeImageHex(imageHex);
    if (!from) return choices;
    const next = { ...choices };
    if (filamentId) next[from] = filamentId;
    else delete next[from];
    return next;
}

/** Choices whose IDs are in the catalog, in the order they were made. Unknown IDs are dropped. */
export function resolveFilamentChoices(
    choices: FilamentChoices,
    catalog: readonly ReferenceFilament[]
): ResolvedFilamentChoice[] {
    const resolved: ResolvedFilamentChoice[] = [];
    for (const [from, id] of Object.entries(choices)) {
        const filament = findFilament(catalog, id);
        if (filament && normalizeImageHex(from) === from) resolved.push({ from, filament });
    }
    return resolved;
}

/**
 * The image-worker replacement map for the choices. Choices are made on opaque swatches, so each
 * key is that exact opaque RGBA (`#rrggbbff`): semi-transparent pixels of the same RGB are other
 * swatches and stay as they are, as with Recolor and Merge.
 */
export function filamentReplacements(
    choices: FilamentChoices,
    catalog: readonly ReferenceFilament[]
): Record<string, string> {
    const replacements: Record<string, string> = {};
    for (const { from, filament } of resolveFilamentChoices(choices, catalog)) {
        if (from !== filament.hex.toLowerCase()) replacements[`${from}ff`] = filament.hex;
    }
    return replacements;
}

/** "Bambu Lab PLA Basic · Jade White": brand, product line and color name. */
export function filamentDisplayName(filament: ReferenceFilament): string {
    return `${filament.brand} ${filament.line} · ${filament.name}`;
}

/**
 * The chosen filaments as palette colors and names, in the order chosen. Each color is listed
 * once: the same filament twice, or two filaments with the same hex (black in two brands), keep
 * the first one's name.
 */
export function filamentChoicePalette(
    choices: FilamentChoices,
    catalog: readonly ReferenceFilament[]
): { colors: string[]; names: string[] } {
    const seen = new Set<string>();
    const colors: string[] = [];
    const names: string[] = [];
    for (const { filament } of resolveFilamentChoices(choices, catalog)) {
        const hex = filament.hex.toLowerCase();
        if (seen.has(hex)) continue;
        seen.add(hex);
        colors.push(filament.hex);
        names.push(filamentDisplayName(filament));
    }
    return { colors, names };
}

/**
 * Choices belong to the image they were made on. Any other image (a new file, an edit, Undo)
 * sees none, so a late preview or Apply can never recolor different pixels.
 */
export function choicesForImage<Image>(
    state: { image: Image; choices: FilamentChoices } | null,
    image: Image
): FilamentChoices {
    return state && state.image === image ? state.choices : {};
}

/** The matcher's per-image state: choices and the color whose suggestions are open. */
export interface FilamentMatchState<Image> {
    image: Image;
    choices: FilamentChoices;
    open: string | null;
}

/**
 * Apply a change to the matcher state for `image`. State left from another image (a new file, an
 * edit, Undo) is dropped first, so a change never carries old choices onto different pixels.
 */
export function updateFilamentMatchState<Image>(
    prev: FilamentMatchState<Image> | null,
    image: Image,
    change: (base: { choices: FilamentChoices; open: string | null }) => {
        choices: FilamentChoices;
        open: string | null;
    }
): FilamentMatchState<Image> {
    const base = prev && prev.image === image ? prev : { choices: {}, open: null };
    return { image, ...change(base) };
}
