/**
 * Copies of saved projects in the browser's own storage (#329), so the Projects page has something
 * to show without a projects folder: the saved files themselves are downloads the page cannot
 * list. Only copies: the browser may clear them, and the oldest make room for new ones.
 */
import { isQuotaExceeded, requestResult, transactionDone } from './kromacutDb.ts';
import type { ProjectFolder } from './projectFolder.ts';
import { projectThumbnail } from './projectHead.ts';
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
 * Pictures of projects lie beside the projects' bytes, so the Projects page need not load whole
 * projects to show them. Their keys are arrays, which no file name equals: earlier versions never
 * see them, and still delete them with all other data. Each can be made again from its project.
 */
const PICTURE = 'thumbnail';
/** A picture belongs to one version of a project. Its own size is last, to add up without it. */
type PictureKey = [typeof PICTURE, name: string, modified: number, size: number, bytes: number];
const MAX_PICTURES_BYTES = 128 * 1024 * 1024;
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

async function list(): Promise<ShelfEntry[]> {
    const db = await openDb();
    return requestResult<ShelfEntry[]>(
        db.transaction(PROJECT_COPY_ENTRIES).objectStore(PROJECT_COPY_ENTRIES).getAll()
    );
}

/** Runs `change` in one transaction, so its checks and writes cannot interleave. */
async function update<T>(change: (stores: Stores) => Promise<T>): Promise<T> {
    const db = await openDb();
    const transaction = db.transaction([PROJECT_COPY_ENTRIES, FILES], 'readwrite');
    const done = transactionDone(transaction);
    done.catch(() => undefined);
    let result: T;
    try {
        result = await change({
            entries: transaction.objectStore(PROJECT_COPY_ENTRIES),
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

/** The keys that start with these parts; an array sorts after every string and number. */
const pictureKeys = (...start: (string | number)[]) =>
    IDBKeyRange.bound([PICTURE, ...start], [PICTURE, ...start, []]);

const pictureKey = ({ name, modified, size }: ShelfEntry, picture: ArrayBuffer): PictureKey => [
    PICTURE,
    name,
    modified,
    size,
    picture.byteLength,
];

async function findPicture(files: IDBObjectStore, entry: ShelfEntry): Promise<ArrayBuffer | null> {
    const found: unknown = await requestResult(
        files.get(pictureKeys(entry.name, entry.modified, entry.size))
    );
    return found instanceof ArrayBuffer ? found : null;
}

const drop = async ({ entries, files }: Stores, name: string) => {
    await requestResult(entries.delete(name));
    await requestResult(files.delete(name));
    await requestResult(files.delete(pictureKeys(name)));
};

/** The picture kept for this version of a project, or null. Its bytes are not checked. */
export async function keptPicture(entry: ShelfEntry): Promise<ArrayBuffer | null> {
    const db = await openDb();
    return findPicture(db.transaction(FILES).objectStore(FILES), entry);
}

/** The picture of one project; `isCopy` when the project is one of the browser's copies. */
export interface ProjectPicture {
    entry: ShelfEntry;
    picture: Blob;
    isCopy: boolean;
}

/**
 * Keeps projects' pictures. Past the limit the pictures of the projects changed last stay, which
 * the page shows first. `listed` are the projects there are now: pictures of others go.
 */
export async function keepPictures(
    pictures: readonly ProjectPicture[],
    listed?: readonly ShelfEntry[]
): Promise<void> {
    const bytes = await Promise.all(pictures.map(({ picture }) => picture.arrayBuffer()));
    const current = listed && new Map(listed.map((entry) => [entry.name, entry]));
    await update(async (stores) => {
        const { files } = stores;
        const added = new Map<PictureKey, ArrayBuffer>();
        for (const [index, { entry, isCopy }] of pictures.entries()) {
            // Another tab may have replaced or deleted the copy meanwhile.
            if (isCopy && !sameEntry((await find(stores, entry.name)) ?? null, entry)) continue;
            await requestResult(files.delete(pictureKeys(entry.name)));
            added.set(pictureKey(entry, bytes[index]), bytes[index]);
        }
        const kept = (await requestResult(files.getAllKeys(pictureKeys()))) as PictureKey[];
        let total = 0;
        for (const key of [...added.keys(), ...kept].sort((a, b) => b[2] - a[2])) {
            const [, name, modified, size, length] = key;
            const project = current?.get(name);
            const gone = current && (project?.modified !== modified || project.size !== size);
            const picture = added.get(key);
            if (!gone && total + length <= MAX_PICTURES_BYTES) {
                total += length;
                if (picture) await requestResult(files.put(picture, key));
            } else if (!picture) await requestResult(files.delete(key));
        }
    });
}

/** Deletes the pictures of the project file `name`, or all of them; false when there were none. */
export const dropPictures = (name?: string): Promise<boolean> =>
    update(async ({ files }) => {
        const keys = name === undefined ? pictureKeys() : pictureKeys(name);
        if (!(await requestResult(files.count(keys)))) return false;
        await requestResult(files.delete(keys));
        return true;
    });

/** Pictures must not take the room a project needs: once storage is full they go first. */
const withRoom = <T>(store: () => Promise<T>): Promise<T> =>
    store().catch(async (error: unknown) => {
        if (!isQuotaExceeded(error) || !(await dropPictures().catch(() => false))) throw error;
        return store();
    });

/** Deletes the oldest copies past the limits once `name` takes `bytes`, but never `keep`. */
async function makeRoom(stores: Stores, name: string, bytes: number, keep?: string) {
    const listed = await requestResult(stores.entries.getAll() as IDBRequest<ShelfEntry[]>);
    const copies = listed
        .filter((copy) => copy.name !== name)
        // The one to keep first, then the newest.
        .sort(
            (a, b) => Number(b.name === keep) - Number(a.name === keep) || b.modified - a.modified
        );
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
    const store = () =>
        update(async (stores) => {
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
            await requestResult(stores.files.delete(pictureKeys(name)));
            return entry;
        });
    const entry = await withRoom(store);
    const picture = projectThumbnail(new Uint8Array(bytes));
    // Not waited for: the copy is stored, and the page can get the picture from it.
    if (picture) void keepPictures([{ entry, picture, isCopy: true }]).catch(() => undefined);
    return entry;
}

/** The bytes of a stored copy, which can only be read whole. */
export async function readCopy(name: string): Promise<ArrayBuffer> {
    const db = await openDb();
    const bytes = await requestResult(
        db.transaction(FILES).objectStore(FILES).get(name) as IDBRequest<ArrayBuffer | undefined>
    );
    if (!bytes) throw new ShelfError('notFound');
    return bytes;
}

const shelf: ProjectShelf = {
    label: '',
    list,
    read: async (name) => new Blob([await readCopy(name)]),
    write,
    rename: (seen, to) =>
        withRoom(() =>
            update(async (stores) => {
                const from = seen.name;
                const entry = await find(stores, from);
                if (!entry) throw new ShelfError('notFound');
                if (!sameEntry(entry, seen)) throw new ShelfError('changed');
                if (await find(stores, to)) throw new ShelfError('exists');
                const bytes: unknown = await requestResult(stores.files.get(from));
                const picture = await findPicture(stores.files, entry);
                await drop(stores, from);
                const renamed = { ...entry, name: to };
                await requestResult(stores.entries.put(renamed));
                await requestResult(stores.files.put(bytes, to));
                if (picture)
                    await requestResult(stores.files.put(picture, pictureKey(renamed, picture)));
                return renamed;
            })
        ),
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
