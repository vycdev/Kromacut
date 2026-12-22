/**
 * What Kromacut keeps in this browser or desktop app, for "Your data" in Settings: its size, and
 * deleting all of it. Only Kromacut's own keys and database are read or removed, never the rest of
 * the site's storage, nor saved files, nor the desktop app's slicer choice and diagnostics files.
 *
 * The open app saves again when the page closes, so a deletion also runs at the next start, before
 * anything is read. The request for it lives in this tab's sessionStorage and is used up there.
 */
import {
    IMAGE_BLOB_STORE,
    IMAGE_SESSION_STORE,
    KV_STORE,
    openKromacutDb,
    transactionDone,
} from './kromacutDb.ts';
import { STORAGE_KEYS } from './storageKeys.ts';

const DATABASE_STORES = [KV_STORE, IMAGE_BLOB_STORE, IMAGE_SESSION_STORE];
const REQUEST_KEY = 'kromacut.deleteStoredData';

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
    const stores = await Promise.all(DATABASE_STORES.map((name) => storeBytes(db, name)));
    return stores.reduce((sum, size) => sum + size, bytes);
}

function clearLocalData(): void {
    const storage = storageOrNull('localStorage');
    if (storage) for (const key of kromacutKeys(storage)) storage.removeItem(key);
}

/** Rejects when the database could not be cleared. */
async function clearDatabase(): Promise<void> {
    if (typeof indexedDB === 'undefined') return;
    const db = await openKromacutDb();
    if (!db) throw new Error('IndexedDB did not open');
    // Emptied, not removed: removing it would wait for every other tab that has it open.
    const transaction = db.transaction(DATABASE_STORES, 'readwrite');
    const done = transactionDone(transaction);
    for (const name of DATABASE_STORES) transaction.objectStore(name).clear();
    await done;
}

/**
 * Deletes everything Kromacut stored, then calls `restart`, which must reload the page: the start
 * after it deletes once more. Rejects, with local storage untouched, when the database fails.
 */
export async function deleteStoredData(restart: () => void): Promise<void> {
    await clearDatabase();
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
        await clearDatabase();
    } catch (error) {
        console.warn('Deleting stored data did not finish', error);
    }
}
