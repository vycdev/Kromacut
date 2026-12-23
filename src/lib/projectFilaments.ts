/**
 * Filaments an opened project brought that the user has not said they own. The filament library
 * lists what the user has, so it leaves these out until they are saved in a profile or opened in
 * the library. Only their identities are kept, so a project's own filaments stay as they are.
 */
import type { Filament } from '../types';
import { loadAutoPaintPersisted } from './autoPaintStorage.ts';
import { filamentKey } from './filamentLibrary.ts';
import { loadFilamentLibrary, loadProfiles } from './profileManager.ts';
import { STORAGE_KEYS } from './storageKeys.ts';

interface ProjectFilaments {
    /** Identities (`filamentKey`) of filaments opened projects brought, not only the latest one. */
    keys: string[];
    /** The ones whose note the user put away. */
    dismissed: string[];
}

const NONE: ProjectFilaments = { keys: [], dismissed: [] };

const strings = (value: unknown): string[] =>
    Array.isArray(value) ? value.filter((item) => typeof item === 'string') : [];

/** What storage had no room for, kept until this tab closes. */
let unsaved: ProjectFilaments | null = null;

function save(next: ProjectFilaments) {
    try {
        localStorage.setItem(STORAGE_KEYS.autoPaintProjectFilaments, JSON.stringify(next));
        unsaved = null;
    } catch {
        unsaved = next;
    }
}

export function loadProjectFilaments(): ProjectFilaments {
    if (unsaved) return unsaved;
    try {
        const stored = JSON.parse(
            localStorage.getItem(STORAGE_KEYS.autoPaintProjectFilaments) ?? 'null'
        ) as Partial<ProjectFilaments> | null;
        return { keys: strings(stored?.keys), dismissed: strings(stored?.dismissed) };
    } catch {
        return NONE;
    }
}

/** Call when a project opens, before its filaments become the working ones. */
export function noteProjectFilaments(filaments: readonly Filament[]) {
    const before = loadProjectFilaments();
    // The saved working list joins the library only once the 3D controls open.
    const working = (loadAutoPaintPersisted()?.filaments ?? []).filter(
        (filament) => !before.keys.includes(filamentKey(filament))
    );
    const ownedKeys = new Set(
        [...loadFilamentLibrary(), ...loadProfiles().flatMap((p) => p.filaments), ...working].map(
            filamentKey
        )
    );
    const missing = filaments.map(filamentKey).filter((key) => !ownedKeys.has(key));
    // Another tab, or the saved defaults, can still work with an earlier project's filaments.
    save({
        keys: [...new Set([...before.keys.filter((key) => !ownedKeys.has(key)), ...missing])],
        dismissed: before.dismissed.filter((key) => !ownedKeys.has(key) && !missing.includes(key)),
    });
}

/** Puts the note about these filaments away until a project brings them again. */
export function dismissProjectFilaments(filaments: readonly Filament[]) {
    const before = loadProjectFilaments();
    save({
        ...before,
        dismissed: [...new Set([...before.dismissed, ...filaments.map(filamentKey)])],
    });
}
