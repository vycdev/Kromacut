/**
 * The folder projects are saved in (#328). The desktop app keeps it natively; Chromium browsers
 * give a folder handle, kept in IndexedDB. Firefox and Safari cannot write to folders.
 */
import { invoke, isTauri } from '@tauri-apps/api/core';
import { writeTauriFile } from './tauriFile.ts';
import { KV_STORE, openKromacutDb, requestResult, transactionDone } from './kromacutDb.ts';
import {
    folderHandleShelf,
    PROJECT_EXTENSION,
    shelfError,
    ShelfError,
    type FolderHandle,
    type ProjectShelf,
    type ShelfEntry,
} from './projectShelf.ts';

export interface ProjectFolder {
    shelf: ProjectShelf;
    /**
     * Asks for access when the browser needs it again, which it allows only right after a click or
     * key press. Throws `denied` when the user refuses.
     */
    ensureAccess(): Promise<void>;
    /** The browser's handle, where there is one. */
    handle?: FolderHandle;
}

const HANDLE_KEY = 'projectFolder';

type FolderWindow = Window & {
    showDirectoryPicker?: (options: {
        id?: string;
        mode?: 'readwrite';
        startIn?: 'documents';
    }) => Promise<FolderHandle>;
};

/** Whether this app can save to a folder at all. */
export const supportsProjectFolder = () =>
    isTauri() ||
    (typeof window !== 'undefined' &&
        typeof (window as FolderWindow).showDirectoryPicker === 'function');

interface NativeFolder {
    name: string;
    path: string;
}

async function native<T>(command: string, args?: Record<string, unknown>): Promise<T> {
    try {
        return await invoke<T>(command, args);
    } catch (error) {
        if (error === 'tooLarge') throw new Error(error);
        throw shelfError(error);
    }
}

function nativeFolder({ name, path }: NativeFolder): ProjectFolder {
    const stamp = ({ modified, size }: ShelfEntry) => ({ modified, size });
    // Each call names the folder it means: the user can choose another while a save runs.
    const inFolder = <T>(command: string, args?: Record<string, unknown>) =>
        native<T>(command, { folder: path, ...args });
    return {
        ensureAccess: () => Promise.resolve(),
        shelf: {
            label: name,
            location: path,
            list: () => inFolder<ShelfEntry[]>('list_projects'),
            // Tauri falls back to a number array when its IPC protocol is unavailable. A Blob would
            // store that as text, so turn both forms into bytes.
            read: async (file, limit) => {
                const bytes = await inFolder<ArrayBuffer | number[]>('read_project', {
                    name: file,
                    limit,
                });
                return new Blob([new Uint8Array(bytes)]);
            },
            write: async (file, blob, expected) => {
                const temp = await inFolder<string>('begin_project_save', {
                    name: file,
                    expected: expected && stamp(expected),
                });
                try {
                    await writeTauriFile(temp, blob);
                } catch (error) {
                    throw shelfError(error);
                }
                return inFolder<ShelfEntry>('project_entry', { name: file });
            },
            rename: (from, to) =>
                inFolder<ShelfEntry>('rename_project', {
                    from: from.name,
                    expected: stamp(from),
                    to,
                }),
            removesTo: 'trash',
            remove: (entry) =>
                inFolder('delete_project', { name: entry.name, expected: stamp(entry) }),
            reveal: (file) => inFolder('reveal_project', { name: file }),
        },
    };
}

function handleFolder(handle: FolderHandle): ProjectFolder {
    return {
        handle,
        shelf: folderHandleShelf(handle),
        ensureAccess: async () => {
            const mode = { mode: 'readwrite' } as const;
            try {
                if ((await handle.queryPermission(mode)) === 'granted') return;
                if ((await handle.requestPermission(mode)) === 'granted') return;
            } catch (error) {
                throw shelfError(error);
            }
            throw new ShelfError('denied');
        },
    };
}

async function storeHandle(handle: FolderHandle | null): Promise<void> {
    const db = await openKromacutDb();
    // Without IndexedDB the folder lasts for this session.
    if (!db) return;
    const transaction = db.transaction(KV_STORE, 'readwrite');
    const store = transaction.objectStore(KV_STORE);
    if (handle) store.put(handle, HANDLE_KEY);
    else store.delete(HANDLE_KEY);
    await transactionDone(transaction);
}

/** The saved folder, or null. Its files are not touched, so a missing folder still loads. */
export async function loadProjectFolder(): Promise<ProjectFolder | null> {
    if (!supportsProjectFolder()) return null;
    try {
        if (isTauri()) {
            const folder = await native<NativeFolder | null>('project_folder');
            return folder && nativeFolder(folder);
        }
        const db = await openKromacutDb();
        if (!db) return null;
        const handle = await requestResult<FolderHandle | undefined>(
            db.transaction(KV_STORE).objectStore(KV_STORE).get(HANDLE_KEY)
        );
        return handle?.kind === 'directory' ? handleFolder(handle) : null;
    } catch (error) {
        console.warn('The project folder could not be loaded', error);
        return null;
    }
}

/**
 * Shows the folder picker and saves the choice. Null when the user cancels, and `current` when
 * they choose the same folder again, so the open project keeps its file there.
 */
export async function chooseProjectFolder(
    title: string,
    current: ProjectFolder | null
): Promise<ProjectFolder | null> {
    if (isTauri()) {
        const folder = await native<NativeFolder | null>('choose_project_folder', { title });
        return folder && (folder.path === current?.shelf.location ? current : nativeFolder(folder));
    }
    let handle: FolderHandle;
    try {
        handle = await (window as FolderWindow).showDirectoryPicker!({
            id: 'kromacut-projects',
            mode: 'readwrite',
            startIn: 'documents',
        });
    } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') return null;
        throw shelfError(error);
    }
    const folder = handleFolder(handle);
    await folder.ensureAccess();
    await storeHandle(handle).catch((error: unknown) =>
        console.warn('The project folder lasts only for this session', error)
    );
    return current?.handle && (await handle.isSameEntry(current.handle)) ? current : folder;
}

/** A file the user picked in the browser's own save dialog. */
export interface PickedFile {
    name: string;
    write(blob: Blob): Promise<void>;
}

type PickerWindow = Window & {
    showSaveFilePicker?: (options: {
        id?: string;
        suggestedName: string;
        types: { description: string; accept: Record<string, string[]> }[];
    }) => Promise<FileSystemFileHandle>;
};

/**
 * Asks where to save, in browsers with a save dialog. Null when the user cancels, undefined when
 * the browser has none and downloads instead. Call it right after the click that asked for it.
 */
export async function pickProjectFile(
    suggestedName: string,
    description: string
): Promise<PickedFile | null | undefined> {
    const picker = isTauri() ? undefined : (window as PickerWindow).showSaveFilePicker;
    if (!picker) return undefined;
    try {
        const handle = await picker.call(window, {
            id: 'kromacut-project-file',
            suggestedName,
            types: [{ description, accept: { 'application/zip': [PROJECT_EXTENSION] } }],
        });
        return {
            name: handle.name,
            write: async (blob) => {
                const stream = await handle.createWritable();
                try {
                    await stream.write(blob);
                    await stream.close();
                } catch (error) {
                    await stream.abort().catch(() => undefined);
                    throw error;
                }
            },
        };
    } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') return null;
        // Blocked, such as after a long wait: download instead.
        return undefined;
    }
}

/** Forgets the folder. Its files stay where they are. */
export async function forgetProjectFolder(): Promise<void> {
    if (isTauri()) await native('forget_project_folder');
    else await storeHandle(null);
}
