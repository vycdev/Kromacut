/**
 * Filaments an opened project brought that the user has not said they own. The filament library
 * lists what the user has, so it leaves these out until they are saved in a profile or opened in
 * the library. Only their identities are kept, so a project's own filaments stay as they are.
 */
import type { Filament } from '../types';
import { filamentKey, findLibraryFilament } from './filamentLibrary.ts';
import { loadFilamentLibrary, loadProfiles } from './profileManager.ts';
import { STORAGE_KEYS } from './storageKeys.ts';

interface ProjectFilaments {
    keys: string[];
    /** The user put the note about them away. */
    dismissed: boolean;
}

const NONE: ProjectFilaments = { keys: [], dismissed: true };

function save(next: ProjectFilaments) {
    try {
        localStorage.setItem(STORAGE_KEYS.autoPaintProjectFilaments, JSON.stringify(next));
    } catch {
        // Without storage the project's filaments join the library, as other working ones do.
    }
}

export function loadProjectFilaments(): ProjectFilaments {
    try {
        const stored = JSON.parse(
            localStorage.getItem(STORAGE_KEYS.autoPaintProjectFilaments) ?? 'null'
        ) as Partial<ProjectFilaments> | null;
        if (!Array.isArray(stored?.keys)) return NONE;
        return {
            keys: stored.keys.filter((key) => typeof key === 'string'),
            dismissed: stored.dismissed === true,
        };
    } catch {
        return NONE;
    }
}

/** Call when a project opens, before its filaments become the working ones. */
export function noteProjectFilaments(filaments: readonly Filament[]) {
    const owned = [...loadFilamentLibrary(), ...loadProfiles().flatMap((p) => p.filaments)];
    const missing = filaments.filter((filament) => !findLibraryFilament(owned, filament));
    save({ keys: [...new Set(missing.map(filamentKey))], dismissed: false });
}

export function dismissProjectFilaments() {
    save({ ...loadProjectFilaments(), dismissed: true });
}
