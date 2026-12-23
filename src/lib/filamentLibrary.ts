/**
 * The filament library (#53): one entry per real filament, shared by every Auto-paint profile.
 *
 * The library owns what belongs to the filament itself: its name, brand and color, plus one plain
 * hiding distance new profiles start from. A profile keeps its own copy of the first three, so
 * profile files stay complete on their own, and it alone owns the hiding distance it prints with
 * and every calibration. An entry and a profile's filament are the same filament when name, brand
 * and color match, so no link is stored and older profiles need no migration.
 */
import type { Filament } from '../types';
import { estimateHidingDistanceFromColor, toHex6 } from './colorUtils.ts';
import { colorEditUpdateForFilament } from './filamentUpdates.ts';
import { deduplicateName } from './nameUtils.ts';
import { randomUuid } from './uuid.ts';

/** `td` is the starting hiding distance, frontlit in mm like every stored `td`. */
export type LibraryFilament = Omit<Filament, 'calibration'>;

/** What identifies a filament; edits to these reach every profile that uses it. */
export type FilamentIdentity = Pick<Filament, 'name' | 'brand' | 'color'>;

const cleanText = (value: string | undefined) => value?.trim() || undefined;
const cleanColor = (color: string) => toHex6(color) ?? color.toLowerCase();

/** Equal for the same filament, whatever its hiding distance or calibration. */
export function filamentKey({ name, brand, color }: FilamentIdentity): string {
    return JSON.stringify([cleanText(name) ?? '', cleanText(brand) ?? '', cleanColor(color)]);
}

export const sameFilament = (a: FilamentIdentity, b: FilamentIdentity) =>
    filamentKey(a) === filamentKey(b);

export function findLibraryFilament(
    library: readonly LibraryFilament[],
    filament: FilamentIdentity
): LibraryFilament | undefined {
    const key = filamentKey(filament);
    return library.find((entry) => filamentKey(entry) === key);
}

/** A library entry without the fields only a profile holds. */
export function toLibraryFilament(filament: Filament, id: string = filament.id): LibraryFilament {
    const entry: LibraryFilament = { id, color: filament.color, td: filament.td };
    const name = cleanText(filament.name);
    const brand = cleanText(filament.brand);
    if (name) entry.name = name;
    if (brand) entry.brand = brand;
    return entry;
}

/** One entry per filament and per id, in order; what loading does to a stored library. */
export function normalizeLibrary(filaments: readonly Filament[]): LibraryFilament[] {
    const keys = new Set<string>();
    const ids = new Set<string>();
    const library: LibraryFilament[] = [];
    for (const filament of filaments) {
        const key = filamentKey(filament);
        if (keys.has(key)) continue;
        keys.add(key);
        const id = ids.has(filament.id) ? randomUuid() : filament.id;
        ids.add(id);
        library.push(toLibraryFilament(filament, id));
    }
    return library;
}

/**
 * The library with an entry for every filament in `sources`. New entries start from the first
 * calibrated copy's hiding distance, or the first copy's. Returns `library` itself when nothing
 * is missing.
 */
export function withFilaments(
    library: LibraryFilament[],
    sources: Iterable<readonly Filament[]>
): LibraryFilament[] {
    const known = new Set(library.map(filamentKey));
    const missing = new Map<string, Filament>();
    for (const filaments of sources) {
        for (const filament of filaments) {
            const key = filamentKey(filament);
            if (known.has(key)) continue;
            const found = missing.get(key);
            if (!found || (!found.calibration && filament.calibration)) missing.set(key, filament);
        }
    }
    if (missing.size === 0) return library;
    return [
        ...library,
        ...[...missing.values()].map((filament) => toLibraryFilament(filament, randomUuid())),
    ];
}

/**
 * What a new color changes. A measured filament keeps its measurements for the old color, and a
 * hiding distance that was only estimated from the old color is estimated again.
 */
function recolor(filament: Filament, color: string): Partial<Filament> {
    // The same color stays as written: a calibration doesn't take `#eee` for `#eeeeee`.
    if (cleanColor(filament.color) === cleanColor(color)) return {};
    if (!filament.calibration && filament.td === estimateHidingDistanceFromColor(filament.color)) {
        return { color, td: estimateHidingDistanceFromColor(color) };
    }
    return colorEditUpdateForFilament(filament, color);
}

/**
 * An entry's new name, brand, color or starting hiding distance. If the change would make it the
 * same filament as another entry, or one of `unlisted` that has none, its name gets a number, as
 * `displayName` shows it.
 */
export function editLibraryFilament(
    library: readonly LibraryFilament[],
    id: string,
    changes: Partial<Omit<LibraryFilament, 'id'>>,
    displayName: (filament: FilamentIdentity) => string,
    unlisted: readonly FilamentIdentity[] = []
): LibraryFilament[] {
    return library.map((entry) => {
        if (entry.id !== id) return entry;
        const edited = toLibraryFilament({
            ...entry,
            ...(changes.color ? recolor(entry, changes.color) : {}),
            ...changes,
        });
        const others = [
            ...library.filter((other) => other.id !== id),
            ...unlisted.filter((other) => !sameFilament(other, entry)),
        ];
        if (!others.some((other) => sameFilament(other, edited))) return edited;
        return {
            ...edited,
            name: deduplicateName(displayName(edited), others.map(displayName)),
        };
    });
}

/**
 * A profile's filaments after a library edit turned `before` into `after`. Hiding distance and
 * calibration stay the profile's own, apart from what a new color means for them (`recolor`).
 * Returns `filaments` itself when none is affected.
 */
export function applyLibraryEdit(
    filaments: Filament[],
    before: FilamentIdentity,
    after: FilamentIdentity
): Filament[] {
    const key = filamentKey(before);
    if (key === filamentKey(after) || !filaments.some((entry) => filamentKey(entry) === key)) {
        return filaments;
    }
    return filaments.map((filament) => {
        if (filamentKey(filament) !== key) return filament;
        const edited: Filament = {
            ...filament,
            ...recolor(filament, after.color),
        };
        for (const field of ['name', 'brand'] as const) {
            const value = cleanText(after[field]);
            if (value) edited[field] = value;
            else delete edited[field];
        }
        return edited;
    });
}

/**
 * A profile's filaments after any number of edits turned `before` into `after`. Each filament
 * follows its own entry once, because an edit can give an entry the name another one had.
 */
export function applyLibraryEdits(
    filaments: Filament[],
    before: readonly LibraryFilament[],
    after: readonly LibraryFilament[]
): Filament[] {
    const old = new Map(before.map((entry) => [filamentKey(entry), entry]));
    const byId = new Map(after.map((entry) => [entry.id, entry]));
    const edited = filaments.map((filament) => {
        const from = old.get(filamentKey(filament));
        const to = from && byId.get(from.id);
        return to ? applyLibraryEdit([filament], from, to)[0] : filament;
    });
    return edited.some((filament, index) => filament !== filaments[index]) ? edited : filaments;
}
