/**
 * Where the stored filament profile list lives.
 *
 * Profiles carry calibration evidence and outgrow localStorage's per-site cap,
 * so they are kept in IndexedDB. The list is stored as the same JSON text that
 * localStorage held, under the same key name, so parsing, sanitizing and
 * `.kfil` files are unchanged.
 *
 * Reads stay synchronous: startup loads the stored text into memory, and saves
 * update that copy at once and write it to IndexedDB in order behind it. When
 * IndexedDB cannot be opened or read, or a write fails, storage falls back to
 * localStorage, which is the behavior before this module existed.
 */

import {
    isQuotaExceeded,
    KV_STORE,
    openKromacutDb,
    requestResult,
    transactionDone,
} from './kromacutDb.ts';
import { deduplicateName } from './nameUtils.ts';
import { FILAMENT_LIBRARY_ID, FILAMENT_LIBRARY_NAME } from './reservedIds.ts';
import { STORAGE_KEYS } from './storageKeys.ts';

export const PROFILES_STORAGE_KEY = STORAGE_KEYS.autoPaintProfiles;
/**
 * Set once profiles live in IndexedDB. A later session that cannot use
 * IndexedDB then knows the empty localStorage list is not the real one.
 */
export const PROFILES_MOVED_KEY = STORAGE_KEYS.autoPaintProfilesInIndexedDb;
/**
 * Says how a localStorage list written after the move relates to IndexedDB:
 * `fallback` lists were saved from the complete list after an IndexedDB write
 * failed, so they replace it; `degraded` lists were saved by a session that
 * never saw the IndexedDB list, so they are added beside it. Each entry
 * carries a checksum of the list it describes (`fallback:<list>:<base>`), so a
 * marker left over from a failed or older write never applies to a different
 * list. While a list write is in progress the value holds two entries
 * (`new|previous`), so the list already there keeps its own meaning if the
 * write fails.
 */
export const PROFILES_SOURCE_KEY = STORAGE_KEYS.autoPaintProfilesSource;

type LocalSource = 'fallback' | 'degraded';
/** A localStorage list's source; a fallback also names the IndexedDB list it was based on. */
export interface LocalMarker {
    source: LocalSource;
    base?: string;
}

/** One stored text value; the IndexedDB adapter is swapped for a fake in tests. */
export interface ProfileRecordStore {
    read(): Promise<string | null>;
    write(raw: string): Promise<void>;
    /**
     * Reads and replaces the value in one transaction, so no other tab's write
     * can land in between. `transform` returns null to leave it unchanged.
     * Resolves to the value stored afterwards.
     */
    update(transform: (current: string | null) => string | null): Promise<string | null>;
}

export type ProfileStorageBackend = 'indexedDB' | 'localStorage';

type StorageMode =
    | { kind: 'localStorage'; marker?: LocalMarker }
    | {
          kind: 'indexedDB';
          store: ProfileRecordStore;
          raw: string | null;
          // The list IndexedDB last confirmed holding (shares the string; no copy).
          confirmed: string | null;
      };

let mode: StorageMode = { kind: 'localStorage' };
let queuedRaw: string | null = null;
// Whether everything waiting in `queuedRaw` can be made again, so it must not cost anything else.
let queuedOptional = false;
// Set when a save could not be stored anywhere; another tab's list must not replace it.
let unsavedLocalChanges = false;
let flushing: Promise<void> | null = null;
let quotaRelief: (() => Promise<void>) | null = null;
const failureListeners = new Set<() => void>();
const changeListeners = new Set<() => void>();

let testStorage: Storage | null = null;

function localStore(): Storage | null {
    if (testStorage) return testStorage;
    try {
        return globalThis.localStorage ?? null;
    } catch {
        return null;
    }
}

function profilesMoved(storage: Storage | null): boolean {
    try {
        return storage?.getItem(PROFILES_MOVED_KEY) === '1';
    } catch {
        return false;
    }
}

export function profileStorageBackend(): ProfileStorageBackend {
    return mode.kind;
}

/**
 * True when profiles live in IndexedDB but this session could not read them,
 * so the list shown is not the user's saved list.
 */
export function profileStorageDegraded(): boolean {
    if (mode.kind !== 'localStorage') return false;
    const storage = localStore();
    return localMarker(storage)?.source !== 'fallback' && profilesMoved(storage);
}

/**
 * cyrb53 (a 53-bit hash) over UTF-16 code units, prefixed with the length:
 * cheap, and unrelated lists never share one in practice.
 */
export function profileListChecksum(raw: string): string {
    let h1 = 0xdeadbeef;
    let h2 = 0x41c6ce57;
    for (let i = 0; i < raw.length; i++) {
        const code = raw.charCodeAt(i);
        h1 = Math.imul(h1 ^ code, 2654435761);
        h2 = Math.imul(h2 ^ code, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    const hash = 4294967296 * (2097151 & h2) + (h1 >>> 0);
    return `${raw.length.toString(36)}-${hash.toString(36)}`;
}

/** One marker entry: `source:checksum[:base]`. */
function formatMarker(marker: LocalMarker, listRaw: string): string {
    const parts = [marker.source, profileListChecksum(listRaw)];
    if (marker.base) parts.push(marker.base);
    return parts.join(':');
}

/** The entry of `value` written for exactly this list, if any. */
function matchingEntry(value: string | null, listRaw: string | null): string | undefined {
    if (!value || listRaw === null) return undefined;
    const checksum = profileListChecksum(listRaw);
    return value.split('|').find((entry) => entry.split(':')[1] === checksum);
}

/** The marker for the localStorage list, if it was written for exactly that list. */
function readMarker(value: string | null, listRaw: string | null): LocalMarker | undefined {
    const entry = matchingEntry(value, listRaw);
    if (!entry) return undefined;
    const [source, , base] = entry.split(':');
    if (source !== 'fallback' && source !== 'degraded') return undefined;
    return base ? { source, base } : { source };
}

/** This session's localStorage marker, kept across restarts that still lack IndexedDB. */
function localMarker(storage: Storage | null): LocalMarker | undefined {
    if (mode.kind === 'localStorage' && mode.marker) return mode.marker;
    try {
        // Read the (small) marker first; the list is only read when there is one.
        const value = storage?.getItem(PROFILES_SOURCE_KEY) ?? null;
        if (!value) return undefined;
        return readMarker(value, storage?.getItem(PROFILES_STORAGE_KEY) ?? null);
    } catch {
        return undefined;
    }
}

/** The stored profile list text, or null when nothing is stored. May throw in localStorage mode. */
export function readStoredProfiles(): string | null {
    if (mode.kind === 'indexedDB') return mode.raw;
    const storage = localStore();
    if (!storage) throw new Error('Browser storage is unavailable');
    return storage.getItem(PROFILES_STORAGE_KEY);
}

function writeLocalList(storage: Storage, raw: string, marker: LocalMarker | undefined) {
    if (!marker) {
        storage.setItem(PROFILES_STORAGE_KEY, raw);
        return;
    }
    // The marker names its list's checksum, so a failed marker write stops the
    // save before the list changes. Until the new list is written, the marker
    // also keeps the entry of the list already there (whatever its source or
    // base, perhaps another tab's), so a failed list write leaves it as it was.
    const entry = formatMarker(marker, raw);
    const previous = matchingEntry(
        storage.getItem(PROFILES_SOURCE_KEY),
        storage.getItem(PROFILES_STORAGE_KEY)
    );
    storage.setItem(PROFILES_SOURCE_KEY, previous ? `${entry}|${previous}` : entry);
    storage.setItem(PROFILES_STORAGE_KEY, raw);
    if (previous) {
        try {
            storage.setItem(PROFILES_SOURCE_KEY, entry);
        } catch {
            // Still valid: it covers the list just written.
        }
    }
}

/**
 * Stores the profile list text. In localStorage mode a full quota throws, as
 * before. In IndexedDB mode the in-memory copy changes at once and the write
 * completes later; a failed write is retried in localStorage and reported to
 * `subscribeToProfileSaveFailures` listeners only if that fails too.
 *
 * An `optional` list adds only what the app can make again. When storage is full
 * it stays in memory until the next save, and the image recovery copy is kept.
 */
export function writeStoredProfiles(raw: string, optional = false): void {
    if (mode.kind === 'indexedDB') {
        mode.raw = raw;
        // The list also holds every earlier save that is not stored yet.
        queuedOptional = optional && !unsavedLocalChanges && (queuedRaw === null || queuedOptional);
        queuedRaw = raw;
        if (!flushing) flushing = flushQueuedWrites(mode.store);
        return;
    }
    const storage = localStore();
    if (!storage) throw new Error('Browser storage is unavailable');
    const marker =
        localMarker(storage) ??
        (profilesMoved(storage) ? ({ source: 'degraded' } as const) : undefined);
    writeLocalList(storage, raw, marker);
    if (marker) mode = { kind: 'localStorage', marker };
}

async function flushQueuedWrites(store: ProfileRecordStore): Promise<void> {
    try {
        // Only the latest list matters; skip lists that a newer save replaced.
        while (queuedRaw !== null) {
            const raw = queuedRaw;
            const optional = queuedOptional;
            queuedRaw = null;
            try {
                const base = mode.kind === 'indexedDB' ? mode.confirmed : null;
                const written = await writeWithQuotaRelief(store, raw, base, optional);
                if (mode.kind === 'indexedDB' && mode.store === store) {
                    mode.confirmed = written;
                    if (written !== raw) {
                        // Profiles another tab added are now in this tab's list too,
                        // including a save already queued from the list without them.
                        if (queuedRaw !== null) {
                            queuedRaw = keepProfilesAddedElsewhere(queuedRaw, written, raw);
                            mode.raw = queuedRaw;
                        } else {
                            mode.raw = written;
                        }
                        for (const listener of changeListeners) listener();
                    }
                }
                unsavedLocalChanges = false;
                announceProfilesChanged();
            } catch (error) {
                if (optional && isQuotaExceeded(error)) continue;
                console.warn('Saving profiles to IndexedDB failed', error);
                fallBackToLocalStorage(queuedRaw ?? raw);
                queuedRaw = null;
            }
        }
    } finally {
        flushing = null;
    }
}

/**
 * The list to store when this tab saves `ours` but IndexedDB no longer holds
 * `base`, the list this tab last confirmed: another tab saved in between, for
 * instance a migration that merged an older version's profiles. This tab's
 * edits and deletions win, as whole-list saves did in localStorage. A profile
 * this tab left as it was in `base` follows the stored list (another tab's
 * newer version, or its deletion), and profiles the other tab added (absent
 * from both `base` and `ours`) are kept, not erased. A damaged list, or one
 * not made `fromBase`, shows no deletions: a profile missing there stays.
 */
export function keepProfilesAddedElsewhere(
    ours: string,
    current: string | null,
    base: string | null,
    fromBase = parseList(current) !== null
): string {
    if (current === base || current === null) return ours;
    const [mine, stored, before] = [ours, current, base].map(parseStoredRecords);
    const merged = mergeListEdits(mine, stored, fromBase ? before : deletedRecords(mine, before));
    return merged ? JSON.stringify(merged) : ours;
}

/** What this tab deleted since `before`: records, and filaments of the library. */
function deletedRecords(mine: RawProfile[], before: RawProfile[]): RawProfile[] {
    const kept = new Map(mine.map((record) => [identity(record), record]));
    return before.flatMap((record): RawProfile[] => {
        const own = kept.get(identity(record));
        if (own === undefined) return [record];
        if (record?.id !== FILAMENT_LIBRARY_ID) return [];
        const filaments = deletedRecords(filamentsOf(own), filamentsOf(record));
        return filaments.length > 0 ? [{ ...record, filaments } as RawProfile] : [];
    });
}

/** The merged list, or null when `mine` can be stored as it is. */
function mergeListEdits(
    mine: RawProfile[],
    stored: RawProfile[],
    before: RawProfile[],
    normalize = normalizeProfile,
    mergeRecords = mergeRecordEdits
): RawProfile[] | null {
    // Stored lists can be in an older form than the loaded ones this tab saves,
    // so profiles are compared in the form loading gives them.
    const key = (profile: RawProfile) => JSON.stringify(normalize(profile) ?? profile);
    // Identical text needs no sanitizing, which keeps the usual case cheap.
    const same = (a: RawProfile, b: RawProfile) =>
        JSON.stringify(a) === JSON.stringify(b) || key(a) === key(b);
    const byId = (list: RawProfile[]) => {
        const map = new Map<string, RawProfile>();
        for (const profile of list) {
            if (typeof profile?.id === 'string' && !map.has(profile.id)) {
                map.set(profile.id, profile);
            }
        }
        return map;
    };
    const baseById = byId(before);
    const storedById = byId(stored);
    let changed = false;
    const merged: RawProfile[] = [];
    for (const profile of mine) {
        const id = typeof profile?.id === 'string' ? profile.id : undefined;
        const original = id === undefined ? undefined : baseById.get(id);
        const untouched = original !== undefined && same(original, profile);
        if (!untouched) {
            // A library edit reaches many profiles, so a record both tabs changed keeps both edits.
            const other = id === undefined ? undefined : storedById.get(id);
            // Two tabs can both start the library, each with its own filaments.
            const before =
                original ?? (id === FILAMENT_LIBRARY_ID ? { ...other, filaments: [] } : undefined);
            const both = other && before && mergeRecords(profile, other, before, normalize);
            if (both) changed = true;
            merged.push(both ?? profile);
            continue;
        }
        const other = storedById.get(id!);
        if (!other) {
            // Deleted in another tab, and left alone here: the deletion stands.
            changed = true;
        } else {
            // Changed in another tab (a migrated, newer calibration): keep that.
            // Unchanged, the stored copy still keeps fields this version drops.
            if (!same(other, original)) changed = true;
            merged.push(other);
        }
    }
    const known = new Set([...before, ...mine].map(identity));
    const added = stored.filter((profile) => !known.has(identity(profile)));
    if (!changed && added.length === 0) return null;
    return [...merged, ...added];
}

type Fields = Record<string, unknown>;

/**
 * `mine` with what another tab changed in the same profile, library or filament. For a field both
 * changed, this tab's value wins. Null when the other tab changed nothing.
 */
function mergeRecordEdits(
    mine: RawProfile,
    stored: RawProfile,
    before: RawProfile,
    normalize: (record: unknown) => unknown
): RawProfile | null {
    // One form for all three, so only real edits differ.
    const ours = (normalize(mine) ?? mine) as Fields;
    const theirs = normalize(stored) as Fields | null;
    const base = normalize(before) as Fields | null;
    if (!theirs || !base || JSON.stringify(theirs) === JSON.stringify(base)) return null;
    const merged = { ...theirs };
    const changed = (key: string) => JSON.stringify(ours[key]) !== JSON.stringify(base[key]);
    // A hiding distance and the calibration it came from only make sense together.
    const measured = changed('td') || changed('calibration');
    for (const key of new Set([...Object.keys(theirs), ...Object.keys(ours)])) {
        const together = measured && (key === 'td' || key === 'calibration');
        if (!changed(key) && !together) continue;
        if (key in ours) merged[key] = ours[key];
        else delete merged[key];
    }
    if (Array.isArray(ours.filaments)) {
        merged.filaments =
            mergeListEdits(
                ours.filaments,
                filamentsOf(theirs),
                filamentsOf(base),
                (filament) => filament
            ) ?? ours.filaments;
    }
    if (changed('appearance') && isFields(ours.appearance) && isFields(theirs.appearance)) {
        merged.appearance = mergeAppearanceEdits(
            ours.appearance,
            theirs.appearance,
            isFields(base.appearance) ? base.appearance : {}
        );
    }
    return merged;
}

const isFields = (value: unknown): value is Fields =>
    !!value && typeof value === 'object' && !Array.isArray(value);

/** Palette Proof and Stack Matrix records two tabs added or changed in the same profile. */
function mergeAppearanceEdits(ours: Fields, theirs: Fields, base: Fields): Fields {
    const list = (fields: Fields, key: string) =>
        (Array.isArray(fields[key]) ? fields[key] : []) as RawProfile[];
    const merged = { ...ours };
    for (const key of ['proofs', 'viewingSessions', 'targetJudgments', 'stackMatrices']) {
        const mine = list(ours, key);
        merged[key] =
            mergeListEdits(
                mine,
                list(theirs, key),
                list(base, key),
                (record) => record,
                laterCompletion
            ) ?? mine;
    }
    return merged;
}

/**
 * For a record this tab changed, the other tab's if it was completed there since `before`:
 * downloading a board again must not undo the photo another tab saved for it. Null, which keeps
 * this tab's record, also when it was completed later here or only reopened.
 */
function laterCompletion(
    mine: RawProfile,
    stored: RawProfile,
    before: RawProfile
): RawProfile | null {
    const completed = (record: Fields) => Date.parse(String(record.completedAt ?? '')) || 0;
    const [ours, theirs] = [mine as Fields, stored as Fields];
    if (completed(theirs) <= Math.max(completed(ours), completed(before as Fields))) return null;
    const merged: Fields = { ...theirs };
    if ('exportedAt' in ours) merged.exportedAt = ours.exportedAt;
    return merged as RawProfile;
}

const filamentsOf = (record: RawProfile): RawProfile[] => {
    const { filaments } = record as { filaments?: unknown };
    return Array.isArray(filaments) ? filaments : [];
};

/** Both libraries' filaments; the library saved last wins for one that is in both. */
function joinLibraries(a: RawProfile, b: RawProfile): RawProfile {
    const [first, second] = updatedAt(b) > updatedAt(a) ? [b, a] : [a, b];
    const ids = new Set(filamentsOf(first).map((filament) => filament?.id));
    const added = filamentsOf(second).filter((filament) => !ids.has(filament?.id));
    return added.length === 0
        ? first
        : ({ ...first, filaments: [...filamentsOf(first), ...added] } as RawProfile);
}

let normalizeProfile: (profile: unknown) => unknown = (profile) => profile;

/** Registers how loading sanitizes a stored profile (profileManager does this). */
export function setStoredProfileNormalizer(normalize: (profile: unknown) => unknown): void {
    normalizeProfile = normalize;
}

/**
 * Writes in one transaction against what IndexedDB holds at that moment, so
 * profiles another tab added are kept. Profiles outrank the image recovery
 * copy: its space is freed before giving up, unless the list is optional.
 * Resolves to the stored list.
 */
async function writeWithQuotaRelief(
    store: ProfileRecordStore,
    raw: string,
    base: string | null,
    optional: boolean
): Promise<string> {
    let written = raw;
    const write = () =>
        store.update((current) => {
            written = keepProfilesAddedElsewhere(raw, current, base);
            return written;
        });
    try {
        await write();
    } catch (error) {
        if (optional || !isQuotaExceeded(error) || !quotaRelief) throw error;
        await quotaRelief().catch(() => {});
        await write();
    }
    return written;
}

/** Registers what to delete when a profile save runs out of space. */
export function setProfileQuotaRelief(relief: (() => Promise<void>) | null): void {
    quotaRelief = relief;
}

function fallBackToLocalStorage(raw: string): void {
    try {
        const storage = localStore();
        if (!storage) throw new Error('Browser storage is unavailable');
        // This is the complete list. The next startup replaces IndexedDB with it,
        // unless IndexedDB has changed since (another tab saved): then both are kept.
        const base = mode.kind === 'indexedDB' ? (mode.confirmed ?? '') : '';
        const marker: LocalMarker = { source: 'fallback', base: profileListChecksum(base) };
        // Keep what localStorage holds already: another tab's fallback list, or a list or damaged
        // text startup left there. Only a fallback from the same list shows what it deleted.
        const left = storage.getItem(PROFILES_STORAGE_KEY);
        const other = readMarker(storage.getItem(PROFILES_SOURCE_KEY), left);
        const fromBase = other?.source === 'fallback' && other.base === marker.base;
        const list = keepProfilesAddedElsewhere(raw, left, base, fromBase);
        writeLocalList(storage, list, marker);
        mode = { kind: 'localStorage', marker };
        unsavedLocalChanges = false;
        if (list !== raw) for (const listener of changeListeners) listener();
    } catch (error) {
        // Keep the in-memory list and try IndexedDB again on the next save.
        console.warn('Saving profiles to localStorage failed', error);
        unsavedLocalChanges = true;
        for (const listener of failureListeners) listener();
    }
}

/** Notifies when a save already shown as done could not be stored anywhere. */
export function subscribeToProfileSaveFailures(listener: () => void): () => void {
    failureListeners.add(listener);
    return () => failureListeners.delete(listener);
}

/** Notifies when another tab saved profiles and the stored list was reloaded. */
export function subscribeToStoredProfileChanges(listener: () => void): () => void {
    changeListeners.add(listener);
    return () => changeListeners.delete(listener);
}

/** Resolves once queued IndexedDB writes have finished (for tests and shutdown paths). */
export async function flushStoredProfiles(): Promise<void> {
    while (flushing) await flushing;
}

type RawProfile = { id?: unknown; name?: unknown; updatedAt?: unknown };

function parseList(raw: string | null): RawProfile[] | null {
    if (raw === null) return [];
    try {
        const parsed: unknown = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : null;
    } catch {
        return null;
    }
}

function updatedAt(profile: RawProfile): number {
    return typeof profile?.updatedAt === 'number' && Number.isFinite(profile.updatedAt)
        ? profile.updatedAt
        : -Infinity;
}

/**
 * The stored records. Text that is not a list becomes one entry nothing can read, which every
 * save then carries along instead of erasing it. So does a library record this build cannot read:
 * as text it stays beside the library this build saves, instead of being taken for it. One that
 * has filaments can be read; its name is always the same, so a lost one is filled in.
 */
export function parseStoredRecords(raw: string | null): RawProfile[] {
    const records: unknown[] = raw ? (parseList(raw) ?? [raw]) : [];
    return (records as (RawProfile & { filaments?: unknown })[]).map((record) => {
        if (record?.id !== FILAMENT_LIBRARY_ID) return record;
        return Array.isArray(record.filaments)
            ? { ...record, name: FILAMENT_LIBRARY_NAME }
            : (JSON.stringify(record) as RawProfile);
    });
}

/** What tells records apart: the id, or the content of an entry that has none. */
const identity = (profile: RawProfile): string =>
    typeof profile?.id === 'string' ? `id ${profile.id}` : JSON.stringify(profile);

/**
 * Combines a localStorage list with the IndexedDB list without dropping either
 * side's profiles. Without a source marker, localStorage holds data from before
 * the move or from an older app version: for a profile in both lists the newer
 * `updatedAt` wins, and localStorage wins a tie. A `fallback` list replaces
 * IndexedDB, since it was saved from the complete list, but only if IndexedDB
 * still holds the list it was based on; otherwise it is treated like a
 * `degraded` list so another tab's later save is kept. A `degraded` list was
 * saved without seeing IndexedDB: its new profiles are added, and a profile
 * that differs from the IndexedDB one with the same id is kept as a renamed
 * copy rather than replacing it. Returns null when the localStorage text is not
 * a profile list.
 */
export function mergeStoredProfileLists(
    localRaw: string,
    indexedRaw: string | null,
    marker?: LocalMarker
): string | null {
    if (!parseList(localRaw)) return null;
    const local = parseStoredRecords(localRaw);
    let source = marker?.source;
    if (source === 'fallback') {
        if (marker?.base === profileListChecksum(indexedRaw ?? '')) return localRaw;
        source = 'degraded';
    }
    const indexed = parseStoredRecords(indexedRaw);
    if (indexed.length === 0) return localRaw;
    const indexedById = new Map<string, RawProfile>();
    for (const profile of indexed) {
        if (!indexedById.has(identity(profile))) indexedById.set(identity(profile), profile);
    }
    let merged: RawProfile[];
    if (source === 'degraded') {
        merged = [...indexed];
        const names = new Set(
            indexed.flatMap((profile) => (typeof profile?.name === 'string' ? [profile.name] : []))
        );
        for (const profile of local) {
            const other = indexedById.get(identity(profile));
            if (!indexedById.has(identity(profile))) {
                merged.push(profile);
            } else if (other && profile.id === FILAMENT_LIBRARY_ID) {
                merged[merged.indexOf(other)] = joinLibraries(other, profile);
            } else if (JSON.stringify(other) !== JSON.stringify(profile)) {
                // The copy's id comes from its content, so a repeated or concurrent
                // migration of the same list adds it only once. A different profile
                // whose checksum collides gets its own id.
                const content = JSON.stringify({ ...profile, id: undefined, name: undefined });
                const baseId = `recovered-${profileListChecksum(JSON.stringify(profile))}`;
                let id = baseId;
                let duplicate = false;
                for (let n = 2; ; n++) {
                    const existing = merged.find((candidate) => candidate?.id === id);
                    if (!existing) break;
                    const existingContent = JSON.stringify({
                        ...existing,
                        id: undefined,
                        name: undefined,
                    });
                    if (existingContent === content) {
                        duplicate = true;
                        break;
                    }
                    id = `${baseId}-${n}`;
                }
                if (duplicate) continue;
                const base = typeof profile.name === 'string' ? profile.name : 'Profile';
                const name = deduplicateName(`${base} (recovered)`, names);
                names.add(name);
                merged.push({ ...profile, id, name });
            }
        }
    } else {
        const localIds = new Set(local.map(identity));
        merged = local.map((profile) => {
            const other = indexedById.get(identity(profile));
            if (other && profile.id === FILAMENT_LIBRARY_ID) {
                return joinLibraries(profile, other);
            }
            return other && updatedAt(other) > updatedAt(profile) ? other : profile;
        });
        for (const profile of indexed) {
            if (!localIds.has(identity(profile))) merged.push(profile);
        }
    }
    const mergedRaw = JSON.stringify(merged);
    return mergedRaw === indexedRaw ? indexedRaw : mergedRaw;
}

export interface InitProfileStorageOptions {
    /** Opens the IndexedDB record, or resolves null when IndexedDB cannot be used. */
    openStore: () => Promise<ProfileRecordStore | null>;
    storage?: Storage | null;
    /** Returns false once startup stopped waiting, so a late result changes nothing. */
    isCurrent?: () => boolean;
}

/**
 * Returns whether the moved flag is stored. Without it, a later session that
 * cannot use IndexedDB would not know its empty list is not the real one. The
 * migrated copy is removed either way (keeping it would keep localStorage
 * full, usually the reason the flag failed); a false result only means the
 * flag is written again once that space is free.
 */
function switchToIndexedDb(
    store: ProfileRecordStore,
    raw: string | null,
    storage: Storage | null
): boolean {
    mode = { kind: 'indexedDB', store, raw, confirmed: raw };
    try {
        storage?.setItem(PROFILES_MOVED_KEY, '1');
        return storage?.getItem(PROFILES_MOVED_KEY) === '1';
    } catch {
        return false;
    }
}

/**
 * Chooses the profile backend for this session and moves a localStorage list
 * into IndexedDB. The merge reads and writes IndexedDB in one transaction, and
 * the localStorage copy is removed only after that write has committed and
 * reads back identical, and only if no other tab has changed it meanwhile.
 * Any failure leaves localStorage untouched and keeps using it, so running
 * this again (after an interruption) is always safe.
 */
export async function initProfileStorage({
    openStore,
    storage = localStore(),
    isCurrent = () => true,
}: InitProfileStorageOptions): Promise<ProfileStorageBackend> {
    try {
        const store = await openStore();
        if (!store || !isCurrent()) return mode.kind;
        let localRaw: string | null = null;
        try {
            localRaw = storage?.getItem(PROFILES_STORAGE_KEY) ?? null;
        } catch {
            localRaw = null;
        }
        let markerRaw: string | null = null;
        try {
            markerRaw = storage?.getItem(PROFILES_SOURCE_KEY) ?? null;
        } catch {
            markerRaw = null;
        }
        const marker = readMarker(markerRaw, localRaw);
        // Removes our localStorage copy only if no other tab has written since.
        const removeIfUnchanged = (key: string, expected: string | null) => {
            try {
                if (expected !== null && storage?.getItem(key) === expected) {
                    storage.removeItem(key);
                }
            } catch {
                // A copy left behind merges again on the next startup.
            }
        };
        if (localRaw === null) {
            const indexedRaw = await store.read();
            if (!isCurrent()) return mode.kind;
            switchToIndexedDb(store, indexedRaw, storage);
            // A marker whose list never got written means nothing, unless a list
            // has appeared since (another tab's fallback).
            try {
                if (storage?.getItem(PROFILES_STORAGE_KEY) === null) {
                    removeIfUnchanged(PROFILES_SOURCE_KEY, markerRaw);
                }
            } catch {
                // Harmless: a stale marker never matches another list.
            }
            return mode.kind;
        }
        let unreadable = false;
        let before: string | null = null;
        const stored = await store.update((indexedRaw) => {
            before = indexedRaw;
            // Past the startup deadline the session already runs on localStorage,
            // so this list must stay there until the next start.
            if (!isCurrent()) return null;
            const merged = mergeStoredProfileLists(localRaw, indexedRaw, marker);
            unreadable = merged === null;
            return merged === indexedRaw ? null : merged;
        });
        if (unreadable) {
            // Unreadable localStorage text loads as no profiles; leave it alone.
            if (stored !== null && isCurrent()) switchToIndexedDb(store, stored, storage);
            return mode.kind;
        }
        if ((await store.read()) !== stored) {
            throw new Error('Migrated profiles did not read back intact');
        }
        if (!isCurrent()) return mode.kind;
        const flagged = switchToIndexedDb(store, stored, storage);
        // Open tabs reload, so none saves over the profiles merged in here.
        listenForProfileChangesInOtherTabs();
        if (stored !== before) announceProfilesChanged();
        try {
            // Only the exact copy merged here goes: another tab may have saved
            // the same list with a different marker (a different base).
            if (
                storage?.getItem(PROFILES_STORAGE_KEY) === localRaw &&
                storage.getItem(PROFILES_SOURCE_KEY) === markerRaw
            ) {
                storage.removeItem(PROFILES_STORAGE_KEY);
                if (markerRaw !== null) storage.removeItem(PROFILES_SOURCE_KEY);
                // A full localStorage, usually filled by this very list, is the
                // likely reason the flag failed; with the space freed, retry it.
                if (!flagged) storage.setItem(PROFILES_MOVED_KEY, '1');
            }
        } catch {
            // A copy left behind merges again on the next startup. Without the
            // flag, a later session lacking IndexedDB shows no warning, but
            // nothing is lost: the profiles are in IndexedDB.
        }
        return mode.kind;
    } catch (error) {
        console.warn('Profile storage stays in localStorage', error);
        return mode.kind;
    }
}

/** Returns to localStorage mode and drops queued state (tests only). */
export function resetProfileStorageForTests(storage: Storage | null = null): void {
    testStorage = storage;
    mode = { kind: 'localStorage' };
    queuedRaw = null;
    queuedOptional = false;
    flushing = null;
    quotaRelief = null;
    unsavedLocalChanges = false;
    channel?.close();
    channel = null;
}

const PROFILE_CHANNEL = 'kromacut.autopaint.profiles';
let channel: BroadcastChannel | null = null;

function announceProfilesChanged(): void {
    try {
        channel?.postMessage('changed');
    } catch {
        // Other tabs refresh on their next startup instead.
    }
}

/**
 * Keeps the in-memory copy in step with saves from other tabs, and tells open
 * profile panels to reload, so the next save here builds on the other tab's list.
 */
export function listenForProfileChangesInOtherTabs(): void {
    if (channel || typeof BroadcastChannel === 'undefined') return;
    channel = new BroadcastChannel(PROFILE_CHANNEL);
    // Node (tests) would otherwise keep running for the open channel.
    (channel as BroadcastChannel & { unref?: () => void }).unref?.();
    channel.onmessage = () => {
        const current = mode;
        if (current.kind !== 'indexedDB') return;
        void current.store.read().then(
            (raw) => {
                // A local save since then is newer than what the other tab wrote.
                if (mode !== current || queuedRaw !== null || flushing || unsavedLocalChanges) {
                    return;
                }
                current.confirmed = raw;
                if (current.raw === raw) return;
                current.raw = raw;
                for (const listener of changeListeners) listener();
            },
            () => {}
        );
    };
}

/** The profile list record in the app database, under the localStorage key name. */
export async function openIndexedDbProfileStore(): Promise<ProfileRecordStore | null> {
    const db = await openKromacutDb();
    if (!db) return null;
    return {
        async read() {
            const transaction = db.transaction(KV_STORE, 'readonly');
            const value = await requestResult(
                transaction.objectStore(KV_STORE).get(PROFILES_STORAGE_KEY)
            );
            return typeof value === 'string' ? value : null;
        },
        async write(raw) {
            const transaction = db.transaction(KV_STORE, 'readwrite');
            transaction.objectStore(KV_STORE).put(raw, PROFILES_STORAGE_KEY);
            await transactionDone(transaction);
        },
        async update(transform) {
            const transaction = db.transaction(KV_STORE, 'readwrite');
            const done = transactionDone(transaction);
            const store = transaction.objectStore(KV_STORE);
            let result: string | null = null;
            let failure: { error: unknown } | null = null;
            const get = store.get(PROFILES_STORAGE_KEY);
            get.onsuccess = () => {
                // A put can throw at once (a full disk); end the transaction and report that
                // error to the caller instead of an uncaught one from this handler.
                try {
                    const current = typeof get.result === 'string' ? get.result : null;
                    const next = transform(current);
                    result = next ?? current;
                    if (next !== null) store.put(next, PROFILES_STORAGE_KEY);
                } catch (error) {
                    failure = { error };
                    try {
                        transaction.abort();
                    } catch {
                        // Already ending; `done` settles either way.
                    }
                }
            };
            try {
                await done;
            } catch (error) {
                throw failure ? (failure as { error: unknown }).error : error;
            }
            return result;
        },
    };
}
