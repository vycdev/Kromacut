/**
 * Copies of saved projects in the browser's own storage (#329), so the Projects page has something
 * to show without a projects folder: the saved files themselves are downloads the page cannot
 * list. Only copies: the browser may clear them, and the oldest make room for new ones.
 */
import { isQuotaExceeded, requestResult, transactionDone } from './kromacutDb.ts';
import type { ProjectFolder } from './projectFolder.ts';
import { sameEntry, ShelfError, type ProjectShelf, type ShelfEntry } from './projectShelf.ts';

/**
 * A database of its own: a new store in the main one would raise its version, and an earlier
 * Kromacut could then no longer open it and would lose sight of the saved profiles.
 */
const DB_NAME = 'kromacut-projects';
/** Name, time and size of each copy, so listing them does not load the projects. */
const ENTRIES = 'entries';
/** The projects' bytes: Safari cannot store a Blob in a private window. */
const FILES = 'files';
const OPEN_TIMEOUT_MS = 3000;
const MAX_COPIES = 50;
const MAX_COPIES_BYTES = 1024 * 1024 * 1024;

let opening: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
    opening ??= new Promise<IDBDatabase>((resolve, reject) => {
        const fail = (cause?: unknown) => reject(new ShelfError('failed', cause));
        const timer = globalThis.setTimeout(fail, OPEN_TIMEOUT_MS);
        const request = indexedDB.open(DB_NAME, 1);
        request.onupgradeneeded = () => {
            request.result.createObjectStore(ENTRIES, { keyPath: 'name' });
            request.result.createObjectStore(FILES);
        };
        request.onblocked = () => fail();
        request.onerror = () => fail(request.error);
        request.onsuccess = () => {
            globalThis.clearTimeout(timer);
            const db = request.result;
            db.onversionchange = () => db.close();
            db.onclose = () => {
                opening = null;
            };
            resolve(db);
        };
    }).catch((error: unknown) => {
        opening = null;
        throw error;
    });
    return opening;
}

interface Stores {
    entries: IDBObjectStore;
    files: IDBObjectStore;
}

async function list(): Promise<ShelfEntry[]> {
    const db = await openDb();
    return requestResult<ShelfEntry[]>(db.transaction(ENTRIES).objectStore(ENTRIES).getAll());
}

/** Runs `change` in one transaction, so its checks and writes cannot interleave. */
async function update<T>(change: (stores: Stores) => Promise<T>): Promise<T> {
    const db = await openDb();
    const transaction = db.transaction([ENTRIES, FILES], 'readwrite');
    const done = transactionDone(transaction);
    done.catch(() => undefined);
    let result: T;
    try {
        result = await change({
            entries: transaction.objectStore(ENTRIES),
            files: transaction.objectStore(FILES),
        });
    } catch (error) {
        try {
            transaction.abort();
        } catch {
            // The failed request already ended it.
        }
        throw error;
    }
    await done;
    return result;
}

const find = ({ entries }: Stores, name: string) =>
    requestResult(entries.get(name) as IDBRequest<ShelfEntry | undefined>);

const drop = async ({ entries, files }: Stores, name: string) => {
    await requestResult(entries.delete(name));
    await requestResult(files.delete(name));
};

/**
 * Deletes the oldest copies past the limits, with room for `bytes` more, and at least `atLeast`
 * of them. Returns how many went.
 */
async function makeRoom(keep: string, bytes: number, atLeast = 0): Promise<number> {
    const copies = (await list())
        .filter(({ name }) => name !== keep)
        .sort((a, b) => b.modified - a.modified);
    let total = bytes;
    const extra = copies.filter(({ size }, index) => {
        total += size;
        return (
            index >= MAX_COPIES - 1 || total > MAX_COPIES_BYTES || index >= copies.length - atLeast
        );
    });
    if (extra.length) {
        await update(async (stores) => {
            for (const { name } of extra) await drop(stores, name);
        });
    }
    return extra.length;
}

async function write(name: string, blob: Blob, expected: ShelfEntry | null): Promise<ShelfEntry> {
    const bytes = await blob.arrayBuffer();
    const put = () =>
        update(async (stores) => {
            const found = await find(stores, name);
            if (!expected && found) throw new ShelfError('exists');
            if (expected && !found) throw new ShelfError('notFound');
            if (expected && found && !sameEntry(found, expected)) throw new ShelfError('changed');
            const entry: ShelfEntry = {
                name,
                // Always later than the copy it replaces, so a change is never missed.
                modified: Math.max(Date.now(), (found?.modified ?? 0) + 1),
                size: bytes.byteLength,
            };
            await requestResult(stores.entries.put(entry));
            await requestResult(stores.files.put(bytes, name));
            return entry;
        });
    await makeRoom(name, bytes.byteLength);
    for (;;) {
        try {
            return await put();
        } catch (error) {
            if (!isQuotaExceeded(error)) throw error;
            if ((await makeRoom(name, bytes.byteLength, 1)) === 0) {
                throw new ShelfError('full', error);
            }
        }
    }
}

const shelf: ProjectShelf = {
    label: '',
    list,
    read: async (name) => {
        const db = await openDb();
        const bytes = await requestResult(
            db.transaction(FILES).objectStore(FILES).get(name) as IDBRequest<
                ArrayBuffer | undefined
            >
        );
        if (!bytes) throw new ShelfError('notFound');
        return new Blob([bytes]);
    },
    write,
    rename: (from, to) =>
        update(async (stores) => {
            const entry = await find(stores, from);
            if (!entry) throw new ShelfError('notFound');
            if (await find(stores, to)) throw new ShelfError('exists');
            const bytes: unknown = await requestResult(stores.files.get(from));
            await drop(stores, from);
            const renamed = { ...entry, name: to };
            await requestResult(stores.entries.put(renamed));
            await requestResult(stores.files.put(bytes, to));
            return renamed;
        }),
    remove: (name) => update((stores) => drop(stores, name)),
    removesTo: 'nowhere',
};

/** The browser copies, in the shape of a folder. */
export const browserProjects: ProjectFolder = { shelf, ensureAccess: () => Promise.resolve() };
