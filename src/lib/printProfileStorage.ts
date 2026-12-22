/** The user's saved print profiles (#330), in local storage. */
import type { PrintProfile } from '../types/index.ts';
import { readPrintProfile } from './printProfile.ts';
import { STORAGE_KEYS } from './storageKeys.ts';
import { readStorage, writeJsonStorage, writeStorage } from './storedPreference.ts';

const VERSION = 1;

function readRecord(raw: string | null): { version: number; profiles: unknown[] } | null {
    if (raw === null) return null;
    try {
        const record = JSON.parse(raw) as { version?: unknown; profiles?: unknown } | null;
        if (typeof record?.version !== 'number' || !Array.isArray(record.profiles)) return null;
        return { version: record.version, profiles: record.profiles };
    } catch {
        return null;
    }
}

/** Saved profiles in the order they were added; unusable and repeated ones are left out. */
export function loadPrintProfiles(): PrintProfile[] {
    const record = readRecord(readStorage(STORAGE_KEYS.printProfiles));
    const profiles = (record?.profiles ?? [])
        .map(readPrintProfile)
        .filter((profile) => profile !== null);
    return profiles.filter(({ id }, index) => profiles.findIndex((p) => p.id === id) === index);
}

/**
 * Saves the whole list; false when it could not be kept. A list written by a newer Kromacut is
 * never overwritten, and one that cannot be read is set aside first.
 */
export function savePrintProfiles(profiles: readonly PrintProfile[]): boolean {
    const raw = readStorage(STORAGE_KEYS.printProfiles);
    const stored = readRecord(raw);
    if (stored && stored.version > VERSION) return false;
    if (raw !== null && !stored && !writeStorage(STORAGE_KEYS.printProfilesUnreadable, raw)) {
        return false;
    }
    return writeJsonStorage(STORAGE_KEYS.printProfiles, { version: VERSION, profiles });
}
