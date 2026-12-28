/**
 * What Kromacut keeps in this browser or desktop app, for "Your data" in Settings: its size, and
 * deleting all of it. Only Kromacut's own keys and databases are read or removed, never the rest of
 * the site's storage, nor saved files, nor the desktop app's slicer choice and diagnostics files.
 *
 * The open app saves again when the page closes, so a deletion also runs at the next start, before
 * anything is read. The request for it lives in this tab's sessionStorage and is used up there.
 */
import { PROJECT_COPIES_DB, PROJECT_COPY_ENTRIES } from './browserShelf.ts';
import {
    emptyStore,
    IMAGE_BLOB_STORE,
    IMAGE_SESSION_STORE,
    KV_STORE,
    openKromacutDb,
    requestResult,
    transactionDone,
} from './kromacutDb.ts';
import { removeOfflineCopy } from './offlineCopy.ts';
import { STORAGE_KEYS } from './storageKeys.ts';

const DATABASE_STORES = [KV_STORE, IMAGE_BLOB_STORE, IMAGE_SESSION_STORE];
/** Every database besides the main one. They may not exist, and are never created here. */
const OTHER_DATABASES = [PROJECT_COPIES_DB];
const OPEN_TIMEOUT_MS = 3000;
const REQUEST_KEY = STORAGE_KEYS.deleteStoredData;

function storageOrNull(name: 'localStorage' | 'sessionStorage'): Storage | null {
    try {
        return globalThis[name] ?? null;
    } catch {
        return null;
    }
}

/** Kromacut's keys in `storage`: the listed ones, and any other release's under its prefix. */
export function kromacutKeys(storage: Storage): string[] {
    const listed = new Set<string>(Object.values(STORAGE_KEYS));
    return Array.from({ length: storage.length }, (_, index) => storage.key(index)).filter(
        (key): key is string => key !== null && (listed.has(key) || /^kromacut[.:]/.test(key))
    );
}

const textBytes = (text: string) => new Blob([text]).size;

function valueBytes(value: unknown): number {
    if (value instanceof Blob) return value.size;
    if (value instanceof ArrayBuffer) return value.byteLength;
    if (typeof value === 'string') return textBytes(value);
    if (typeof value !== 'object' || value === null) return 8;
    return Object.values(value).reduce((sum: number, part) => sum + valueBytes(part), 0);
}

/** Reads one record at a time, so a long undo history is not loaded all at once. */
function storeBytes(db: IDBDatabase, name: string): Promise<number> {
    return new Promise((resolve, reject) => {
        let bytes = 0;
        const request = db.transaction(name).objectStore(name).openCursor();
        request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
        request.onsuccess = () => {
            const cursor = request.result;
            if (!cursor) {
                resolve(bytes);
                return;
            }
            bytes += valueBytes(cursor.value);
            cursor.continue();
        };
    });
}

/** Opens a database at the version it has; null when it does not exist. */
function openExisting(name: string): Promise<IDBDatabase | null> {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(name);
        let missing = false;
        let late = false;
        const timer = globalThis.setTimeout(() => {
            late = true;
            reject(new Error(`${name} did not open`));
        }, OPEN_TIMEOUT_MS);
        request.onupgradeneeded = () => {
            // Only a new database starts without a version. Aborting leaves none behind.
            missing = true;
            request.transaction?.abort();
        };
        request.onsuccess = () => {
            globalThis.clearTimeout(timer);
            if (late) request.result.close();
            else resolve(request.result);
        };
        request.onerror = (event) => {
            globalThis.clearTimeout(timer);
            event.preventDefault();
            if (missing) resolve(null);
            else reject(request.error ?? new Error(`${name} did not open`));
        };
    });
}

/** Runs `work` with a database that may not exist, and closes it again; null when there is none. */
async function withExisting<T>(
    name: string,
    work: (db: IDBDatabase) => Promise<T>
): Promise<T | null> {
    if (typeof indexedDB === 'undefined') return null;
    const db = await openExisting(name);
    if (!db) return null;
    try {
        return await work(db);
    } finally {
        db.close();
    }
}

async function databaseBytes(db: IDBDatabase): Promise<number> {
    const names = Array.from(db.objectStoreNames);
    const sizes = await Promise.all(names.map((name) => storeBytes(db, name)));
    return sizes.reduce((sum, size) => sum + size, 0);
}

/** Copies of saved projects this browser holds. */
export async function countProjectCopies(): Promise<number> {
    const count = await withExisting(PROJECT_COPIES_DB, async (db) =>
        db.objectStoreNames.contains(PROJECT_COPY_ENTRIES)
            ? requestResult(
                  db.transaction(PROJECT_COPY_ENTRIES).objectStore(PROJECT_COPY_ENTRIES).count()
              )
            : 0
    );
    return count ?? 0;
}

/** The stored bytes, about: what the browser adds around them is not counted. */
export async function measureStoredData(): Promise<number> {
    const storage = storageOrNull('localStorage');
    let bytes = 0;
    if (storage) {
        for (const key of kromacutKeys(storage)) {
            bytes += textBytes(key) + textBytes(storage.getItem(key) ?? '');
        }
    }
    const db = await openKromacutDb();
    if (!db) return bytes;
    bytes += await databaseBytes(db);
    for (const name of OTHER_DATABASES) bytes += (await withExisting(name, databaseBytes)) ?? 0;
    return bytes;
}

function clearLocalData(): void {
    const storage = storageOrNull('localStorage');
    if (storage) for (const key of kromacutKeys(storage)) storage.removeItem(key);
}

// Emptied, not removed: removing it would wait for every other tab that has it open.
async function clearStores(db: IDBDatabase, names: string[]): Promise<void> {
    if (!names.length) return;
    const transaction = db.transaction(names, 'readwrite');
    const done = transactionDone(transaction);
    for (const name of names) emptyStore(transaction.objectStore(name));
    await done;
}

/** The app's own files hold nothing of the user's, so a failure here stops nothing. */
async function clearOfflineCopy(): Promise<void> {
    try {
        await removeOfflineCopy();
    } catch (error) {
        console.warn('Could not remove the kept app files', error);
    }
}

/** Rejects when a database could not be cleared. */
async function clearDatabases(): Promise<void> {
    if (typeof indexedDB === 'undefined') return;
    const db = await openKromacutDb();
    if (!db) throw new Error('IndexedDB did not open');
    await clearStores(db, DATABASE_STORES);
    for (const name of OTHER_DATABASES) {
        await withExisting(name, (other) => clearStores(other, Array.from(other.objectStoreNames)));
    }
}

/**
 * Deletes everything Kromacut stored, then calls `restart`, which must reload the page: the start
 * after it deletes once more. Rejects, with local storage untouched, when a database fails.
 */
export async function deleteStoredData(restart: () => void): Promise<void> {
    await clearDatabases();
    await clearOfflineCopy();
    clearLocalData();
    try {
        storageOrNull('sessionStorage')?.setItem(REQUEST_KEY, '1');
    } catch {
        // Where storage is blocked there was nothing to delete either.
    }
    restart();
}

/**
 * Finishes a deletion this tab asked for before it reloaded. Local storage is cleared before this
 * returns, so the start then reads defaults. Never rejects.
 */
export async function finishRequestedDeletion(): Promise<void> {
    try {
        const session = storageOrNull('sessionStorage');
        if (session?.getItem(REQUEST_KEY) !== '1') return;
        session.removeItem(REQUEST_KEY);
        clearLocalData();
        await clearOfflineCopy();
        await clearDatabases();
    } catch (error) {
        console.warn('Deleting stored data did not finish', error);
    }
}
