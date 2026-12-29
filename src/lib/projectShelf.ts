/**
 * The place projects are saved in (#328): the folder the user chose, reached through the desktop
 * app or a Chromium folder handle. Every backend names files, never paths, and writes only over
 * the file the caller last saw, so a project is never replaced by accident. React-free.
 */
import { safeFileStem } from './fileName.ts';

export const PROJECT_EXTENSION = '.kproj';

/** A project file. Its time and size tell whether something else changed it. */
export interface ShelfEntry {
    /** The file name, with its extension. */
    name: string;
    /** Milliseconds since the Unix epoch. */
    modified: number;
    size: number;
    /** The project's picture (PNG), where the listing already has it. */
    picture?: ArrayBuffer;
}

export type ShelfProblem =
    /** The folder is gone or unreachable, such as an unplugged drive. */
    | 'missing'
    /** The browser did not allow access to the folder. */
    | 'denied'
    /** The folder or the file cannot be written. */
    | 'readOnly'
    | 'full'
    /** The project file is gone. */
    | 'notFound'
    /** Another file already has the name. */
    | 'exists'
    /** Something else changed the file since it was last read or saved here. */
    | 'changed'
    | 'failed';

const PROBLEMS: ReadonlySet<string> = new Set<ShelfProblem>([
    'missing',
    'denied',
    'readOnly',
    'full',
    'notFound',
    'exists',
    'changed',
    'failed',
]);

export class ShelfError extends Error {
    readonly problem: ShelfProblem;

    constructor(problem: ShelfProblem, cause?: unknown) {
        super(problem, { cause });
        this.name = 'ShelfError';
        this.problem = problem;
    }
}

export interface ProjectShelf {
    /** The folder's name, as shown to the user. */
    label: string;
    /** The full path, where one is known. */
    location?: string;
    list(): Promise<ShelfEntry[]>;
    /** The file, or with `limit` at least its first bytes. */
    read(name: string, limit?: number): Promise<Blob>;
    /**
     * Writes the whole file or leaves it as it was. `expected` is the entry it replaces, or null
     * for a new file: anything else in its place fails with `changed`, `exists` or `notFound`.
     * Browser copies make room by dropping the oldest, but never `keep`.
     */
    write(
        name: string,
        blob: Blob,
        expected: ShelfEntry | null,
        keep?: string
    ): Promise<ShelfEntry>;
    /** Renames the file while it is still `from`, without replacing another. */
    rename(from: ShelfEntry, to: string): Promise<ShelfEntry>;
    /** Removes the file while it is still `entry`, the one the user saw. */
    remove(entry: ShelfEntry): Promise<void>;
    /** Where removed projects go. */
    removesTo: 'trash' | 'nowhere';
    /** Shows a project in the system's file manager, where that is possible. */
    reveal?(name: string): Promise<void>;
}

/** Any backend error as a ShelfError. The desktop app rejects with a problem's name. */
export function shelfError(error: unknown): ShelfError {
    if (error instanceof ShelfError) return error;
    if (typeof error === 'string') {
        // The disk filled up while the file was written: ENOSPC, or ERROR_DISK_FULL on Windows.
        if (/\(os error (28|112)\)/.test(error)) return new ShelfError('full', error);
        return new ShelfError(PROBLEMS.has(error) ? (error as ShelfProblem) : 'failed', error);
    }
    const name = error instanceof Error ? error.name : '';
    if (name === 'NotAllowedError' || name === 'SecurityError') {
        return new ShelfError('denied', error);
    }
    if (name === 'NoModificationAllowedError') return new ShelfError('readOnly', error);
    if (name === 'QuotaExceededError') return new ShelfError('full', error);
    if (name === 'NotFoundError') return new ShelfError('notFound', error);
    return new ShelfError('failed', error);
}

const isProjectFile = (name: string) =>
    !name.startsWith('.') && name.toLowerCase().endsWith(PROJECT_EXTENSION);

/** A file name without its extension: the project name a saved file shows. */
export const projectStem = (fileName: string) =>
    isProjectFile(fileName) ? fileName.slice(0, -PROJECT_EXTENSION.length) : fileName;

/** File names that differ only in case or in how accents are stored clash on macOS and Windows. */
const clashKey = (name: string) => name.normalize('NFC').toLowerCase();

/** The same name; some drives list accents in another form than the one a file was saved with. */
export const sameName = (a: string, b: string) => a.normalize('NFC') === b.normalize('NFC');

/** The entry with this name; one that only stores its accents another way stands in. */
export const findEntry = (entries: readonly ShelfEntry[], wanted: string): ShelfEntry | null =>
    entries.find(({ name }) => name === wanted) ??
    entries.find(({ name }) => sameName(name, wanted)) ??
    null;

export const sameEntry = (a: ShelfEntry | null, b: ShelfEntry | null) =>
    a === b ||
    (!!a && !!b && sameName(a.name, b.name) && a.modified === b.modified && a.size === b.size);

/** Saves a copy of a project beside it, and returns the copy. */
export async function duplicateOnShelf(shelf: ProjectShelf, name: string): Promise<ShelfEntry> {
    const blob = await shelf.read(name);
    // "Fox (2)" is copied as "Fox (3)", not "Fox (2) (2)".
    const stem = projectStem(name).replace(/ \(\d+\)$/, '') || projectStem(name);
    return createFree(shelf, stem, blob, await shelf.list(), name);
}

/** Renames the file the user saw to a new project name; a taken name gets a number. */
export async function renameOnShelf(
    shelf: ProjectShelf,
    seen: ShelfEntry,
    projectName: string
): Promise<ShelfEntry> {
    const { name } = seen;
    const entries = await shelf.list();
    const current = entries.find((entry) => entry.name === name);
    if (!current) throw new ShelfError('notFound');
    if (!sameEntry(current, seen)) throw new ShelfError('changed');
    const stem = fileStem(projectName);
    const renamed = stem ? freeFileName(stem, entries, name) : name;
    return renamed === name ? current : shelf.rename(seen, renamed);
}

/** A project name as a file name, or '' when nothing usable is left of it. */
const fileStem = (projectName: string) => safeFileStem(projectName).replace(/^\.+/, '');

/** The first free file name for `stem`: "Fox", then "Fox (2)", "Fox (3)" and so on. */
export function freeFileName(stem: string, entries: readonly ShelfEntry[], own?: string): string {
    const taken = new Set(
        entries.filter(({ name }) => name !== own).map(({ name }) => clashKey(name))
    );
    // Most file systems allow 255 bytes for a whole name.
    const base = shorten(stem, 200);
    for (let count = 1; ; count++) {
        const name = `${count === 1 ? base : `${base} (${count})`}${PROJECT_EXTENSION}`;
        if (!taken.has(clashKey(name))) return name;
    }
}

/** `text` cut to at most `bytes` of UTF-8, between whole characters. */
function shorten(text: string, bytes: number): string {
    const encoder = new TextEncoder();
    if (encoder.encode(text).length <= bytes) return text;
    let kept = '';
    let size = 0;
    for (const character of text) {
        size += encoder.encode(character).length;
        if (size > bytes) break;
        kept += character;
    }
    return kept.trim();
}

/** The project's file on the shelf, and the project name it was saved under. */
export interface ShelfFile {
    entry: ShelfEntry;
    projectName: string;
}

export interface ShelfSave {
    blob: Blob;
    /** Empty for a project nobody has named. */
    projectName: string;
    /** File name for a project without a name. */
    untitled: string;
    /** The file the project was opened from or last saved to; null for a new project. */
    file: ShelfFile | null;
}

/**
 * Saves a project to its own file, or to a new one with a free name. A project renamed since its
 * last save renames its file. Never replaces a file that is not the project's, and fails with
 * `changed` when something else changed the project's own.
 */
export async function saveToShelf(
    shelf: ProjectShelf,
    { blob, projectName, untitled, file }: ShelfSave
): Promise<ShelfFile> {
    const stem = fileStem(projectName) || untitled;
    const entries = await shelf.list();
    const current = file && findEntry(entries, file.entry.name);
    if (file && current && !sameEntry(current, file.entry)) throw new ShelfError('changed');
    const saved = (entry: ShelfEntry): ShelfFile => ({
        entry,
        // A numbered file names the project too, so both show the same name.
        projectName:
            projectName && projectStem(entry.name) !== shorten(stem, 200)
                ? projectStem(entry.name)
                : projectName,
    });
    if (!current || !file) return saved(await createFree(shelf, stem, blob, entries));
    if (projectName !== file.projectName) {
        const renamed = freeFileName(stem, entries, current.name);
        if (renamed !== current.name) {
            // Write first: a failed save leaves the old file under its old name.
            const written = await shelf.write(current.name, blob, current);
            try {
                return saved(await shelf.rename(written, renamed));
            } catch (error) {
                // Another program replaced or removed what was just written.
                const { problem } = shelfError(error);
                if (problem === 'changed' || problem === 'notFound') throw error;
                console.warn('The project was saved but its file could not be renamed', error);
                // Still under its old name, so the next save tries again.
                return { entry: written, projectName: file.projectName };
            }
        }
    }
    const entry = await shelf.write(current.name, blob, current);
    return { entry, projectName };
}

/** Writes a new file, moving on to the next free name when another program took this one. */
async function createFree(
    shelf: ProjectShelf,
    stem: string,
    blob: Blob,
    entries: readonly ShelfEntry[],
    keep?: string
): Promise<ShelfEntry> {
    let listed = entries;
    for (let attempt = 0; ; attempt++) {
        try {
            return await shelf.write(freeFileName(stem, listed), blob, null, keep);
        } catch (error) {
            if (shelfError(error).problem !== 'exists' || attempt >= 5) throw error;
            listed = await shelf.list();
        }
    }
}

/**
 * The entry an opened file is, so saving goes back to it: the same name, time and size as a file
 * on the shelf. Null for a file from anywhere else.
 */
export async function shelfEntryFor(
    shelf: ProjectShelf,
    file: Pick<File, 'name' | 'lastModified' | 'size'>
): Promise<ShelfEntry | null> {
    const opened = { name: file.name, modified: file.lastModified, size: file.size };
    const entry = findEntry(await shelf.list(), file.name);
    return sameEntry(entry, opened) ? entry : null;
}

/**
 * The project name an opened shelf file shows: its own, unless the file was renamed since. A
 * project without a name stays unnamed while its file is called Untitled.
 */
export function openedProjectName(entry: ShelfEntry, savedName: string, untitled: string): string {
    const stem = projectStem(entry.name);
    if (!savedName) return stem.replace(/ \(\d+\)$/, '') === untitled ? '' : stem;
    return safeFileStem(savedName) !== stem ? stem : savedName;
}

/** The parts of the File System Access API used here; TypeScript's DOM types lack some. */
export interface FolderHandle extends FileSystemDirectoryHandle {
    queryPermission(options: { mode: 'readwrite' }): Promise<PermissionState>;
    requestPermission(options: { mode: 'readwrite' }): Promise<PermissionState>;
    values(): AsyncIterableIterator<FileSystemHandle>;
}

const isNotFound = (error: unknown) => error instanceof Error && error.name === 'NotFoundError';

/** Runs one change at a time over all tabs, so two cannot take the same name or file. */
const exclusively = <T>(action: () => Promise<T>): Promise<T> =>
    typeof navigator !== 'undefined' && navigator.locks
        ? navigator.locks.request('kromacut-project-folder', action)
        : action();

/** Projects in a folder a Chromium browser was given access to. */
export function folderHandleShelf(folder: FolderHandle): ProjectShelf {
    /** Runs `action`; a folder that is gone reads as `missing`, not as a missing file. */
    const guarded = async <T>(action: () => Promise<T>): Promise<T> => {
        try {
            return await action();
        } catch (error) {
            if (shelfError(error).problem === 'notFound') {
                // Listing a deleted or unplugged folder fails with the same error.
                try {
                    await folder.values().next();
                } catch (listing) {
                    throw new ShelfError(isNotFound(listing) ? 'missing' : 'failed', error);
                }
            }
            throw shelfError(error);
        }
    };
    const entryOf = (file: File): ShelfEntry => ({
        name: file.name,
        modified: file.lastModified,
        size: file.size,
    });
    const find = async (name: string): Promise<File | null> => {
        try {
            return await (await folder.getFileHandle(name)).getFile();
        } catch (error) {
            if (isNotFound(error)) return null;
            // A folder has the name.
            if (error instanceof Error && error.name === 'TypeMismatchError') {
                throw new ShelfError('exists', error);
            }
            throw error;
        }
    };
    const shelf: ProjectShelf = {
        label: folder.name,
        removesTo: 'nowhere',
        remove: (entry) =>
            guarded(async () => {
                const found = await find(entry.name);
                if (!found) throw new ShelfError('notFound');
                if (!sameEntry(entryOf(found), entry)) throw new ShelfError('changed');
                await folder.removeEntry(entry.name);
            }),
        list: () =>
            guarded(async () => {
                const entries: ShelfEntry[] = [];
                for await (const handle of folder.values()) {
                    if (handle.kind !== 'file' || !isProjectFile(handle.name)) continue;
                    try {
                        entries.push(entryOf(await (handle as FileSystemFileHandle).getFile()));
                    } catch (error) {
                        // Deleted while the folder was listed.
                        if (!isNotFound(error)) throw error;
                    }
                }
                return entries;
            }),
        read: (name) =>
            guarded(async () => {
                const file = await find(name);
                if (!file) throw new ShelfError('notFound');
                return file;
            }),
        write: (name, blob, expected) =>
            guarded(async () => {
                const found = await find(name);
                if (!expected && found) throw new ShelfError('exists');
                if (expected && !found) throw new ShelfError('notFound');
                if (expected && found && !sameEntry(entryOf(found), expected)) {
                    throw new ShelfError('changed');
                }
                const handle = await folder.getFileHandle(name, { create: true });
                const before = entryOf(found ?? (await handle.getFile()));
                // Another program made it since the check above.
                if (!found && before.size) throw new ShelfError('exists');
                const unchanged = async () => {
                    const now = await find(name);
                    return !!now && sameEntry(entryOf(now), before);
                };
                try {
                    // The browser writes a temporary file and swaps it in when the stream closes.
                    const stream = await handle.createWritable();
                    try {
                        await stream.write(blob);
                        // Another program may have written the file meanwhile.
                        if (!(await unchanged())) {
                            throw new ShelfError(expected ? 'changed' : 'exists');
                        }
                        await stream.close();
                    } catch (error) {
                        await stream.abort().catch(() => undefined);
                        throw error;
                    }
                } catch (error) {
                    // `create` left an empty file behind.
                    if (!expected && (await unchanged().catch(() => false))) {
                        await folder.removeEntry(name).catch(() => undefined);
                    }
                    throw error;
                }
                return entryOf(await handle.getFile());
            }),
        rename: (seen, to) =>
            guarded(async () => {
                const from = seen.name;
                const found = await find(from);
                if (!found) throw new ShelfError('notFound');
                if (!sameEntry(entryOf(found), seen)) throw new ShelfError('changed');
                const handle = (await folder.getFileHandle(from)) as FileSystemFileHandle & {
                    move?: (name: string) => Promise<void>;
                };
                const target = await find(to);
                if (target && clashKey(from) !== clashKey(to)) throw new ShelfError('exists');
                if (handle.move) {
                    try {
                        await handle.move(to);
                        return entryOf(await (await folder.getFileHandle(to)).getFile());
                    } catch (error) {
                        // Some browsers have `move` only for their private file system.
                        if (target || !(await find(from))) throw error;
                    }
                }
                // Only the case changes and both names are one file, which a copy would replace.
                if (target) throw new ShelfError('failed');
                const entry = await shelf.write(to, await handle.getFile(), null);
                // Another program may have written either file since.
                const copy = await find(to);
                const copied = !!copy && sameEntry(entryOf(copy), entry);
                const left = await find(from);
                if (!copied || (left && !sameEntry(entryOf(left), seen))) {
                    if (copied) await folder.removeEntry(to);
                    throw new ShelfError('changed');
                }
                if (left) await folder.removeEntry(from);
                return entry;
            }),
    };
    return {
        ...shelf,
        write: (...args) => exclusively(() => shelf.write(...args)),
        rename: (...args) => exclusively(() => shelf.rename(...args)),
        remove: (entry) => exclusively(() => shelf.remove(entry)),
    };
}
