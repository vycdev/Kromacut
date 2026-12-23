import type { CustomPalette, SupplierPaletteInfo } from '../types';
import { mergeImport, parseCollectionFile, type ImportSummary } from './collectionImport.ts';
import { underscoredFileStem } from './fileName.ts';
import { stableHash32 } from './fingerprint.ts';
import { deduplicateName } from './nameUtils.ts';
import { toHex6 } from './colorUtils.ts';
import { normalizePaletteSelection } from './paletteSelection.ts';
import { STORAGE_KEYS } from './storageKeys.ts';
import { randomUuid } from './uuid.ts';

/**
 * Palette record versions. Each change so far has been additive, so no migration runs on load:
 * - v1: id, name and colors.
 * - v2: optional `disabledColors` (and later `colorNames` and `supplier`); a v1 palette loads with
 *   every color enabled.
 * A palette keeps the version and any fields it was stored with, so a newer build's palette is
 * saved back with them rather than downgraded.
 */
export const CURRENT_PALETTE_VERSION = 2;
/** Most colors an imported palette may hold, the limit projects and undo history use. */
export const MAX_IMPORTED_PALETTE_COLORS = 4096;

const PALETTES_STORAGE_KEY = STORAGE_KEYS.palettes;
const LAST_PALETTE_KEY = STORAGE_KEYS.palettesLastId;
const SELECTED_PALETTE_KEY = STORAGE_KEYS.palettesSelected;
const SELECTED_PALETTE_IDS_KEY = STORAGE_KEYS.palettesSelectedIds;
/** Where stored palettes that could not be parsed are kept before a save replaces them. */
export const UNREADABLE_PALETTES_KEY = STORAGE_KEYS.palettesUnreadable;

/** Stored entries the last load could not read; saving keeps them rather than dropping them. */
let unreadablePaletteEntries: unknown[] = [];
/** Stored text the last load could not parse as a list; backed up before the next save. */
let unreadablePalettesRaw: string | null = null;

/* ---------------------------------------------------------------------------
 * localStorage helpers
 * --------------------------------------------------------------------------- */

/**
 * Normalize a raw `disabledColors` value against a color list: keep unique
 * in-range integer indices, sorted ascending. Returns undefined (all enabled)
 * when the value is missing/invalid, empty, or would disable every color.
 */
export function normalizeDisabledColors(colors: string[], disabled: unknown): number[] | undefined {
    if (!Array.isArray(disabled)) return undefined;
    const indices = [
        ...new Set(
            disabled.filter((i): i is number => Number.isInteger(i) && i >= 0 && i < colors.length)
        ),
    ].sort((a, b) => a - b);
    if (indices.length === 0 || indices.length >= colors.length) return undefined;
    return indices;
}

/** Longest accepted per-color display name; anything longer is truncated. */
const MAX_COLOR_NAME_LENGTH = 100;

/**
 * Normalize a raw `colorNames` value against a color list: trimmed strings
 * parallel to `colors` ('' = unnamed), padded/truncated to the same length.
 * Returns undefined when the value is missing/invalid or every name is empty.
 */
export function normalizeColorNames(colors: string[], names: unknown): string[] | undefined {
    if (!Array.isArray(names)) return undefined;
    const normalized = colors.map((_, i) => {
        const raw = names[i];
        if (typeof raw !== 'string') return '';
        return raw.trim().slice(0, MAX_COLOR_NAME_LENGTH);
    });
    if (normalized.every((n) => n === '')) return undefined;
    return normalized;
}

const SUPPLIER_MATERIALS = new Set(['PLA', 'PETG']);

/** Keep a downloaded supplier palette's brand, line and material when they are well formed. */
export function normalizeSupplierInfo(value: unknown): SupplierPaletteInfo | undefined {
    if (!value || typeof value !== 'object') return undefined;
    const { brand, line, material } = value as Record<string, unknown>;
    if (
        typeof brand !== 'string' ||
        !brand.trim() ||
        typeof line !== 'string' ||
        !line.trim() ||
        typeof material !== 'string' ||
        !SUPPLIER_MATERIALS.has(material)
    ) {
        return undefined;
    }
    return {
        brand: brand.trim().slice(0, 60),
        line: line.trim().slice(0, 60),
        material: material as SupplierPaletteInfo['material'],
    };
}

/** Apply normalized disabled indices / color names / supplier info, dropping empty fields. */
function normalizeCustomPalette(palette: CustomPalette): CustomPalette {
    const disabled = normalizeDisabledColors(palette.colors, palette.disabledColors);
    const names = normalizeColorNames(palette.colors, palette.colorNames);
    const supplier = normalizeSupplierInfo(palette.supplier);
    const normalized = { ...palette };
    if (disabled) normalized.disabledColors = disabled;
    else delete normalized.disabledColors;
    if (names) normalized.colorNames = names;
    else delete normalized.colorNames;
    if (supplier) normalized.supplier = supplier;
    else delete normalized.supplier;
    return normalized;
}

/** The colors of a palette that participate in quantization. */
export function enabledColors(palette: CustomPalette): string[] {
    if (!palette.disabledColors || palette.disabledColors.length === 0) return palette.colors;
    const disabled = new Set(palette.disabledColors);
    return palette.colors.filter((_, i) => !disabled.has(i));
}

/** A stored palette this build can use, or null. Optional fields are normalized afterwards. */
function readStoredPalette(value: unknown): CustomPalette | null {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const palette = value as Record<string, unknown>;
    if (
        typeof palette.id !== 'string' ||
        typeof palette.name !== 'string' ||
        !Array.isArray(palette.colors) ||
        !palette.colors.every((color) => typeof color === 'string')
    ) {
        return null;
    }
    return palette as unknown as CustomPalette;
}

/**
 * The stored custom palettes. An entry that cannot be read is skipped and kept aside, and stored
 * text that is not a list is kept aside whole, so the next save never loses them.
 */
export function loadCustomPalettes(reservedIds?: Set<string>): CustomPalette[] {
    unreadablePaletteEntries = [];
    unreadablePalettesRaw = null;
    try {
        const raw = localStorage.getItem(PALETTES_STORAGE_KEY);
        if (!raw) return [];
        let parsed: unknown;
        try {
            parsed = JSON.parse(raw);
        } catch {
            parsed = undefined;
        }
        if (!Array.isArray(parsed)) {
            unreadablePalettesRaw = raw;
            return [];
        }
        let migrated = false;
        const reassignedPaletteIds = new Map<string, string>();
        const readable = parsed.flatMap((entry: unknown) => {
            const palette = readStoredPalette(entry);
            if (!palette) unreadablePaletteEntries.push(entry);
            return palette ? [palette] : [];
        });
        const usedIds = new Set(readable.map((p) => p.id));
        const palettes = readable
            // A reserved (built-in) id in storage would shadow the built-in and
            // be undeletable — re-assign such palettes a fresh user id. Supplier
            // (`sup_`) ids are no longer built in: downloaded community palettes keep them.
            // The new id comes from the palette's content, so another read or tab finds the
            // same palette even when it could not be saved.
            .map((p) => {
                if (reservedIds?.has(p.id)) {
                    migrated = true;
                    let id = `${p.id}-${stableHash32(JSON.stringify(p)).toString(36)}`;
                    while (usedIds.has(id)) id += '-2';
                    usedIds.add(id);
                    // Preserve the palette that a duplicated id resolved to
                    // before migration: custom palettes retain array-order
                    // precedence among themselves.
                    if (!reassignedPaletteIds.has(p.id)) reassignedPaletteIds.set(p.id, id);
                    return { ...p, id };
                }
                return p;
            })
            .map(normalizeCustomPalette);
        // Persist re-assigned ids so they stay stable across reloads, then move
        // stored references to the same custom palette. Never update a
        // reference when the primary migration was rejected by storage.
        if (migrated && saveCustomPalettes(palettes)) {
            const selectedIds = loadSelectedPaletteIds();
            const reassignedSelectedIds = selectedIds.map(
                (id) => reassignedPaletteIds.get(id) ?? id
            );
            if (reassignedSelectedIds.some((id, i) => id !== selectedIds[i])) {
                saveSelectedPaletteIds(reassignedSelectedIds);
            }

            // This legacy pointer is not used by the current hook, but remains
            // a public compatibility key and must not be left dangling.
            const lastPaletteId = loadLastCustomPaletteId();
            const reassignedLastPaletteId = lastPaletteId
                ? reassignedPaletteIds.get(lastPaletteId)
                : undefined;
            if (reassignedLastPaletteId) saveLastCustomPaletteId(reassignedLastPaletteId);
        }
        return palettes;
    } catch {
        return [];
    }
}

/**
 * Persist custom palettes, returning false when browser storage rejects the write. Stored entries
 * the last load could not read are written back after them, and stored text it could not parse is
 * first copied to `UNREADABLE_PALETTES_KEY`.
 */
export function saveCustomPalettes(palettes: CustomPalette[]): boolean {
    try {
        if (unreadablePalettesRaw !== null) {
            localStorage.setItem(UNREADABLE_PALETTES_KEY, unreadablePalettesRaw);
            unreadablePalettesRaw = null;
        }
        localStorage.setItem(
            PALETTES_STORAGE_KEY,
            JSON.stringify([...palettes, ...unreadablePaletteEntries])
        );
        return true;
    } catch {
        return false;
    }
}

function loadLastCustomPaletteId(): string | null {
    try {
        return localStorage.getItem(LAST_PALETTE_KEY);
    } catch {
        return null;
    }
}

function saveLastCustomPaletteId(id: string | null) {
    try {
        if (id) {
            localStorage.setItem(LAST_PALETTE_KEY, id);
        } else {
            localStorage.removeItem(LAST_PALETTE_KEY);
        }
    } catch {
        // ignore
    }
}

function loadSelectedPalette(): string | null {
    try {
        return localStorage.getItem(SELECTED_PALETTE_KEY);
    } catch {
        return null;
    }
}

/** The single choice an older Kromacut reads for a selection: the first checked palette, or Auto. */
function singlePaletteChoice(ids: readonly string[]): string {
    return ids[0] ?? 'auto';
}

/**
 * The checked palettes; [] is Auto. Kromacut used to save one palette under
 * `kromacut.palettes.selected`; that value is read as a one-palette list until a list is saved.
 * Saving a list also keeps the single key, so an older Kromacut opens with the first checked
 * palette. If the single key no longer matches the list, an older Kromacut changed it since,
 * and that newer choice wins.
 */
export function loadSelectedPaletteIds(): string[] {
    const single = loadSelectedPalette();
    const fromSingle = single && single !== 'auto' ? [single] : [];
    let list: string[] | null = null;
    try {
        const raw = localStorage.getItem(SELECTED_PALETTE_IDS_KEY);
        if (raw !== null) list = normalizePaletteSelection(JSON.parse(raw));
    } catch {
        list = null;
    }
    if (!list) return fromSingle;
    if (single !== null && single !== singlePaletteChoice(list)) return fromSingle;
    return list;
}

/**
 * Save both keys. A reload never shows palettes that were not checked together: when the list
 * cannot be written, the last saved list is removed (and the write tried once more in the space
 * it held), so the single choice, the first checked palette, is read instead. A single choice
 * that cannot be written after the list was saved is removed, so a stale one never outvotes
 * that list. When neither can be written, the old list is gone and the last saved single choice
 * loads alone.
 */
export function saveSelectedPaletteIds(ids: readonly string[]) {
    const list = JSON.stringify(ids);
    let listSaved = false;
    try {
        localStorage.setItem(SELECTED_PALETTE_IDS_KEY, list);
        listSaved = true;
    } catch {
        try {
            localStorage.removeItem(SELECTED_PALETTE_IDS_KEY);
            localStorage.setItem(SELECTED_PALETTE_IDS_KEY, list);
            listSaved = true;
        } catch {
            // The list is gone or was never there: the single choice below is what loads.
        }
    }
    try {
        localStorage.setItem(SELECTED_PALETTE_KEY, singlePaletteChoice(ids));
    } catch {
        if (!listSaved) return;
        try {
            localStorage.removeItem(SELECTED_PALETTE_KEY);
        } catch {
            // ignore
        }
    }
}

/* ---------------------------------------------------------------------------
 * CRUD
 * --------------------------------------------------------------------------- */

export function createCustomPalette(
    name: string,
    colors: string[],
    disabledColors?: number[],
    colorNames?: string[]
): CustomPalette {
    const now = Date.now();
    return normalizeCustomPalette({
        id: randomUuid(),
        name: name.trim(),
        version: CURRENT_PALETTE_VERSION,
        colors: [...colors],
        disabledColors,
        colorNames,
        createdAt: now,
        updatedAt: now,
    });
}

export function updateCustomPalette(
    palettes: CustomPalette[],
    id: string,
    patch: { name?: string; colors?: string[]; disabledColors?: number[]; colorNames?: string[] }
): CustomPalette[] {
    return palettes.map((p) => {
        if (p.id !== id) return p;
        const updated: CustomPalette = {
            ...p,
            ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
            ...(patch.colors !== undefined ? { colors: [...patch.colors] } : {}),
            ...(patch.disabledColors !== undefined
                ? { disabledColors: [...patch.disabledColors] }
                : {}),
            ...(patch.colorNames !== undefined ? { colorNames: [...patch.colorNames] } : {}),
            version: CURRENT_PALETTE_VERSION,
            updatedAt: Date.now(),
        };
        return normalizeCustomPalette(updated);
    });
}

/**
 * Clone a palette (built-in or custom) into a new custom palette.
 * Colors are normalized to `#RRGGBB` hex (built-ins may use hsl() strings);
 * colors that cannot be converted are dropped, with disabled indices and
 * per-color names remapped. Returns null when no colors survive conversion.
 */
export function clonePalette(
    source: {
        label: string;
        colors: string[];
        disabledColors?: number[];
        colorNames?: string[];
    },
    existing: CustomPalette[]
): CustomPalette | null {
    const disabled = new Set(source.disabledColors ?? []);
    const converted = source.colors
        .map((c, i) => ({
            hex: toHex6(c),
            wasDisabled: disabled.has(i),
            name: source.colorNames?.[i] ?? '',
        }))
        .filter((c): c is { hex: string; wasDisabled: boolean; name: string } => c.hex !== null);
    if (converted.length === 0) return null;

    const colors = converted.map((c) => c.hex);
    const now = Date.now();
    return normalizeCustomPalette({
        id: randomUuid(),
        name: deduplicateName(
            `${source.label} (copy)`,
            existing.map((p) => p.name)
        ),
        version: CURRENT_PALETTE_VERSION,
        colors,
        disabledColors: converted.flatMap((c, i) => (c.wasDisabled ? [i] : [])),
        colorNames: converted.map((c) => c.name),
        createdAt: now,
        updatedAt: now,
    });
}

/**
 * The stored palettes, and the checked ones of this tab that another tab deleted. They stay in this
 * tab's order, which decides between two equally close colors; new ones come last.
 */
export function keepCheckedPalettes(
    stored: CustomPalette[],
    shown: CustomPalette[],
    checkedIds: readonly string[]
): CustomPalette[] {
    const deleted = shown.filter(
        (palette) => checkedIds.includes(palette.id) && !stored.some((p) => p.id === palette.id)
    );
    const place = ({ id }: CustomPalette) => {
        const index = shown.findIndex((palette) => palette.id === id);
        return index < 0 ? shown.length : index;
    };
    return [...stored, ...deleted].sort((a, b) => place(a) - place(b));
}

export function deleteCustomPalette(palettes: CustomPalette[], id: string): CustomPalette[] {
    return palettes.filter((p) => p.id !== id);
}

/* ---------------------------------------------------------------------------
 * Import / export
 * --------------------------------------------------------------------------- */

/** Check if two color arrays are identical (order-sensitive). */
function colorsEqual(a: string[], b: string[]): boolean {
    if (a.length !== b.length) return false;
    return a.every((c, i) => c.toLowerCase() === b[i].toLowerCase());
}

/** Content equality: same colors, same disabled indices, same color names. */
function paletteContentEqual(a: CustomPalette, b: CustomPalette): boolean {
    if (!colorsEqual(a.colors, b.colors)) return false;
    const da = a.disabledColors ?? [];
    const db = b.disabledColors ?? [];
    if (da.length !== db.length || !da.every((v, i) => v === db[i])) return false;
    const na = a.colorNames ?? [];
    const nb = b.colorNames ?? [];
    return na.length === nb.length && na.every((v, i) => v === nb[i]);
}

const KNOWN_PALETTE_FIELDS = new Set([
    'id',
    'name',
    'version',
    'colors',
    'disabledColors',
    'colorNames',
    'supplier',
    'createdAt',
    'updatedAt',
]);

/** The fields of a palette this build does not know, as stable JSON. */
function unknownPaletteFields(palette: CustomPalette): string {
    const record = palette as unknown as Record<string, unknown>;
    return JSON.stringify(
        Object.keys(record)
            .filter((key) => !KNOWN_PALETTE_FIELDS.has(key))
            .sort()
            .map((key) => [key, record[key]])
    );
}

interface ImportPaletteResult extends ImportSummary<CustomPalette> {
    palettes: CustomPalette[];
}

/**
 * Import palettes with duplicate prevention:
 * - ID match: overwrite
 * - Content match (same colors + disabled set + names): skip
 * - Name match (different content): rename with numeric suffix
 *
 * Ids in `reservedIds` (built-in palette ids) are never accepted
 * from a file; such palettes get a fresh UUID instead.
 */
export function importCustomPalettes(
    existing: CustomPalette[],
    incoming: CustomPalette[],
    reservedIds?: Set<string>
): ImportPaletteResult {
    const result: ImportPaletteResult = {
        palettes: [...existing],
        imported: [],
        resolved: [],
        skipped: [],
        rejected: [],
        overwritten: [],
        renamed: [],
    };

    for (const raw of incoming) {
        if (!raw || typeof raw.name !== 'string' || !Array.isArray(raw.colors)) continue;
        // Projects and undo history keep at most this many; a larger palette would freeze the
        // editor and drop out of saved projects.
        if (raw.colors.length > MAX_IMPORTED_PALETTE_COLORS) {
            result.rejected!.push(`${raw.name} (too many colors)`);
            continue;
        }

        // Filter invalid color entries and remap disabled indices / names with
        // them so per-color data stays attached to the right color.
        const disabledSet = new Set(Array.isArray(raw.disabledColors) ? raw.disabledColors : []);
        const rawNames: unknown[] = Array.isArray(raw.colorNames) ? raw.colorNames : [];
        const validEntries = raw.colors.flatMap((candidate, index) => {
            if (typeof candidate !== 'string') return [];
            const color = toHex6(candidate);
            if (!color) return [];
            return [
                {
                    color,
                    wasDisabled: disabledSet.has(index),
                    name: typeof rawNames[index] === 'string' ? rawNames[index] : '',
                },
            ];
        });
        if (validEntries.length === 0) {
            result.rejected!.push(`${raw.name} (no usable colors)`);
            continue;
        }

        const now = Date.now();
        const incomingId =
            raw.id && typeof raw.id === 'string' && !reservedIds?.has(raw.id)
                ? raw.id
                : randomUuid();
        // Like a stored palette, a newer build's palette keeps the fields this build cannot read.
        const newer = typeof raw.version === 'number' && raw.version > CURRENT_PALETTE_VERSION;
        const palette: CustomPalette = normalizeCustomPalette({
            ...(newer ? structuredClone(raw) : {}),
            id: incomingId,
            name: raw.name,
            version: typeof raw.version === 'number' ? raw.version : CURRENT_PALETTE_VERSION,
            colors: validEntries.map((e) => e.color),
            disabledColors: validEntries.flatMap((e, i) => (e.wasDisabled ? [i] : [])),
            colorNames: validEntries.map((e) => e.name),
            supplier: raw.supplier,
            createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : now,
            updatedAt: now,
        });

        // A newer palette matches a saved one only when the fields this build cannot read match too.
        mergeImport(
            result.palettes,
            result,
            palette,
            newer
                ? (saved, incoming) =>
                      paletteContentEqual(saved, incoming) &&
                      unknownPaletteFields(saved) === unknownPaletteFields(incoming)
                : paletteContentEqual
        );
    }

    return result;
}

/**
 * Add a supplier palette downloaded from the community catalog or restored from a project. While
 * its catalog id is free it is saved under that id, which older projects and the filament matcher
 * rely on, even beside an ordinary palette with the same colors. When the id is taken (the user
 * edited an earlier download, which is never overwritten) an identical copy of the same supplier
 * line is reused, or else the palette is added as a copy.
 */
export function importSupplierPalette(
    existing: CustomPalette[],
    palette: CustomPalette,
    reservedIds?: Set<string>
): ImportPaletteResult {
    const taken = existing.some((saved) => saved.id === palette.id);
    const sameLine = (saved: CustomPalette) =>
        !!saved.supplier &&
        saved.supplier.brand === palette.supplier?.brand &&
        saved.supplier.line === palette.supplier?.line;
    const result = importCustomPalettes(
        taken ? existing.filter(sameLine) : [],
        [taken ? { ...palette, id: '' } : palette],
        reservedIds
    );
    return { ...result, palettes: [...existing, ...result.imported] };
}

/**
 * Parse a JSON string into an array of custom palettes.
 * Accepts a single palette object or an array.
 */
export function parseCustomPaletteFile(json: string): CustomPalette[] | null {
    return parseCollectionFile<CustomPalette>(json, 'colors');
}

/** Build an export blob for a custom palette. */
export function exportCustomPaletteBlob(palette: CustomPalette): Blob {
    return new Blob([JSON.stringify(palette, null, 2)], {
        type: 'application/json',
    });
}

export function customPaletteFileName(name: string): string {
    return `${underscoredFileStem(name)}.kpal`;
}
