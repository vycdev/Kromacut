/**
 * Copies of saved projects in the browser's own storage (#329), so the Projects page has something
 * to show without a projects folder: the saved files themselves are downloads the page cannot
 * list. Only copies: the browser may clear them, and the oldest make room for new ones.
 */
import { requestResult, transactionDone } from './kromacutDb.ts';
import type { ProjectFolder } from './projectFolder.ts';
import { sameEntry, ShelfError, type ProjectShelf, type ShelfEntry } from './projectShelf.ts';

/**
 * A database of its own: a new store in the main one would raise its version, and an earlier
 * Kromacut could then no longer open it and would lose sight of the saved profiles.
 */
export const PROJECT_COPIES_DB = 'kromacut-projects';
/** Name, time and size of each copy, so listing them does not load the projects. */
export const PROJECT_COPY_ENTRIES = 'entries';
/** The projects' bytes: Safari cannot store a Blob in a private window. */
const FILES = 'files';
/**
 * The browser loads a stored project whole even for its first bytes, so a large one has its start
 * stored beside it, where its thumbnail is. The key is `[name]`, which no file name equals and
 * earlier versions never read; a start those left behind no longer matches its entry.
 */
interface ProjectStart {
    modified: number;
    size: number;
    bytes: ArrayBuffer;
}
const START_BYTES = 1024 * 1024;
const MIN_BYTES_WITH_START = 4 * START_BYTES;
const OPEN_TIMEOUT_MS = 3000;
const MAX_COPIES = 50;
const MAX_COPIES_BYTES = 1024 * 1024 * 1024;

let opening: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
    opening ??= new Promise<IDBDatabase>((resolve, reject) => {
        const fail = (cause?: unknown) => reject(new ShelfError('failed', cause));
        const timer = globalThis.setTimeout(fail, OPEN_TIMEOUT_MS);
        const request = indexedDB.open(PROJECT_COPIES_DB, 1);
        request.onupgradeneeded = () => {
            request.result.createObjectStore(PROJECT_COPY_ENTRIES, { keyPath: 'name' });
            request.result.createObjectStore(FILES);
        };
        request.onblocked = () => fail();
        request.onerror = () => fail(request.error);
        request.onsuccess = () => {
            globalThis.clearTimeout(timer);
            const db = request.result;
            db.onversionchange = () => {
                db.close();
                opening = null;
            };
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

const storesOf = (transaction: IDBTransaction): Stores => ({
    entries: transaction.objectStore(PROJECT_COPY_ENTRIES),
    files: transaction.objectStore(FILES),
});

/** The projects with a stored start; plain names sort before the starts' array keys. */
async function startNames({ files }: Stores): Promise<string[]> {
    const keys = await requestResult(files.getAllKeys(IDBKeyRange.lowerBound([])));
    return keys.map((key) => (key as [string])[0]);
}

/** The projects with a start when last listed: looking for one in vain would hold up a read. */
let withStart: ReadonlySet<string> = new Set();

async function list(): Promise<ShelfEntry[]> {
    const db = await openDb();
    const stores = storesOf(db.transaction([PROJECT_COPY_ENTRIES, FILES]));
    const [entries, names] = await Promise.all([
        requestResult<ShelfEntry[]>(stores.entries.getAll()),
        startNames(stores),
    ]);
    withStart = new Set(names);
    return entries;
}

/** Runs `change` in one transaction, so its checks and writes cannot interleave. */
async function update<T>(change: (stores: Stores) => Promise<T>): Promise<T> {
    const db = await openDb();
    const transaction = db.transaction([PROJECT_COPY_ENTRIES, FILES], 'readwrite');
    const done = transactionDone(transaction);
    done.catch(() => undefined);
    let result: T;
    try {
        result = await change(storesOf(transaction));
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

const findStart = ({ files }: Stores, name: string) =>
    requestResult(files.get([name]) as IDBRequest<ProjectStart | undefined>);

const drop = async ({ entries, files }: Stores, name: string) => {
    await requestResult(entries.delete(name));
    await requestResult(files.delete(name));
    await requestResult(files.delete([name]));
};

/** Stores the start of a large project, or makes sure that a small one has none. */
const putStart = async (
    { files }: Stores,
    { name, modified, size }: ShelfEntry,
    bytes: ArrayBuffer
) => {
    if (size < MIN_BYTES_WITH_START) await requestResult(files.delete([name]));
    else {
        const start: ProjectStart = { modified, size, bytes: bytes.slice(0, START_BYTES) };
        await requestResult(files.put(start, [name]));
    }
};

/** Deletes the oldest copies past the limits once `name` takes `bytes`, but never `keep`. */
async function makeRoom(stores: Stores, name: string, bytes: number, keep?: string) {
    const listed = await requestResult(stores.entries.getAll() as IDBRequest<ShelfEntry[]>);
    const copies = listed
        .filter((copy) => copy.name !== name)
        // The one to keep first, then the newest.
        .sort(
            (a, b) => Number(b.name === keep) - Number(a.name === keep) || b.modified - a.modified
        );
    // Starts an earlier version left when it deleted or renamed their projects.
    const names = new Set(listed.map((copy) => copy.name));
    for (const start of await startNames(stores)) {
        if (!names.has(start)) await requestResult(stores.files.delete([start]));
    }
    let total = bytes;
    for (const [index, copy] of copies.entries()) {
        total += copy.size;
        if (copy.name === keep) continue;
        if (index >= MAX_COPIES - 1 || total > MAX_COPIES_BYTES) await drop(stores, copy.name);
    }
}

async function write(
    name: string,
    blob: Blob,
    expected: ShelfEntry | null,
    keep?: string
): Promise<ShelfEntry> {
    const bytes = await blob.arrayBuffer();
    // One transaction, so a copy that cannot be stored costs no older one.
    return update(async (stores) => {
        const found = await find(stores, name);
        if (!expected && found) throw new ShelfError('exists');
        if (expected && !found) throw new ShelfError('notFound');
        if (expected && found && !sameEntry(found, expected)) throw new ShelfError('changed');
        await makeRoom(stores, name, bytes.byteLength, keep);
        const entry: ShelfEntry = {
            name,
            // Always later than the copy it replaces, so a change is never missed.
            modified: Math.max(Date.now(), (found?.modified ?? 0) + 1),
            size: bytes.byteLength,
        };
        await requestResult(stores.entries.put(entry));
        await requestResult(stores.files.put(bytes, name));
        await putStart(stores, entry, bytes);
        return entry;
    });
}

const shelf: ProjectShelf = {
    label: '',
    list,
    read: async (name, limit = Infinity) => {
        const db = await openDb();
        const stores = storesOf(db.transaction([PROJECT_COPY_ENTRIES, FILES]));
        if (limit <= START_BYTES && withStart.has(name)) {
            const [entry, start] = await Promise.all([find(stores, name), findStart(stores, name)]);
            if (entry && start?.modified === entry.modified && start.size === entry.size) {
                return new Blob([start.bytes]);
            }
        }
        const bytes = await requestResult(
            stores.files.get(name) as IDBRequest<ArrayBuffer | undefined>
        );
        if (!bytes) throw new ShelfError('notFound');
        return new Blob([bytes]);
    },
    write,
    rename: (seen, to) =>
        update(async (stores) => {
            const from = seen.name;
            const entry = await find(stores, from);
            if (!entry) throw new ShelfError('notFound');
            if (!sameEntry(entry, seen)) throw new ShelfError('changed');
            if (await find(stores, to)) throw new ShelfError('exists');
            const bytes: unknown = await requestResult(stores.files.get(from));
            const start = await findStart(stores, from);
            await drop(stores, from);
            const renamed = { ...entry, name: to };
            await requestResult(stores.entries.put(renamed));
            await requestResult(stores.files.put(bytes, to));
            if (start) await requestResult(stores.files.put(start, [to]));
            return renamed;
        }),
    remove: (entry) =>
        update(async (stores) => {
            const found = await find(stores, entry.name);
            if (!found) throw new ShelfError('notFound');
            if (!sameEntry(found, entry)) throw new ShelfError('changed');
            await drop(stores, entry.name);
        }),
    removesTo: 'nowhere',
};

/** The browser copies, in the shape of a folder. */
export const browserProjects: ProjectFolder = { shelf, ensureAccess: () => Promise.resolve() };
