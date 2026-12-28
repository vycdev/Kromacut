import { useCallback, useEffect, useRef, useState } from 'react';
import { browserProjects, dropPictures } from '../lib/browserShelf';
import { messageCode } from '../lib/messageCode';
import type { ProjectFolder } from '../lib/projectFolder';
import { projectProblem, type ProjectProblem } from '../lib/projectProblem';
import {
    duplicateOnShelf,
    PROJECT_EXTENSION,
    renameOnShelf,
    shelfError,
    type ShelfEntry,
} from '../lib/projectShelf';
import { loadThumbnail } from '../lib/projectThumbnail';
import { saveBlobToFile } from './saveBlobToFile';

/** Whole older projects are read for their pictures, so only a few at a time. */
const THUMBNAILS_AT_ONCE = 3;

function freePictures(
    pictures: Map<ShelfEntry, Promise<string | null>>,
    shown: ReadonlySet<ShelfEntry>
) {
    for (const [entry, url] of pictures) {
        if (shown.has(entry)) continue;
        pictures.delete(entry);
        void url.then((value) => value && URL.revokeObjectURL(value));
    }
}

/**
 * The projects in the chosen folder, or without one the copies the browser keeps, for the
 * Projects page (#329). Re-reads them when the window gets the focus back and when `saves`, the
 * count of finished saves, changes. `onAction` runs as the user starts to change something.
 */
export function useProjectList(chosen: ProjectFolder | null, saves: number, onAction: () => void) {
    const folder = chosen ?? browserProjects;
    const [entries, setEntries] = useState<ShelfEntry[]>([]);
    const [loading, setLoading] = useState(true);
    const [problem, setProblem] = useState<ProjectProblem | 'actionFailed' | null>(null);
    /** The browser wants a click before it lets the page read the folder again. */
    const [needsAccess, setNeedsAccess] = useState(false);
    const current = useRef(folder);
    current.current = folder;
    /** Only the newest listing counts, also when an older one ends later. */
    const newest = useRef(0);

    const refresh = useCallback(async () => {
        // Called for the folder the page showed before another one was chosen.
        if (current.current !== folder) return;
        const request = ++newest.current;
        setLoading(true);
        try {
            const listed = await folder.shelf.list();
            if (request !== newest.current) return;
            setEntries((before) => {
                // Unchanged entries keep their identity, and so their pictures.
                const known = new Map(before.map((entry) => [entry.name, entry]));
                return listed.map((entry) => {
                    const same = known.get(entry.name);
                    return same?.modified === entry.modified && same.size === entry.size
                        ? same
                        : entry;
                });
            });
            setNeedsAccess(false);
            setProblem(null);
        } catch (error) {
            if (request !== newest.current) return;
            setEntries([]);
            const denied = shelfError(error).problem === 'denied';
            setNeedsAccess(denied);
            setProblem(denied ? null : (projectProblem(error) ?? 'actionFailed'));
            if (!denied) console.warn('The projects could not be listed', error);
        } finally {
            if (request === newest.current) setLoading(false);
        }
    }, [folder]);

    useEffect(() => {
        setEntries([]);
        setProblem(null);
        void refresh();
        const onFocus = () => void refresh();
        window.addEventListener('focus', onFocus);
        return () => window.removeEventListener('focus', onFocus);
    }, [refresh]);
    const listedSaves = useRef(saves);
    useEffect(() => {
        if (listedSaves.current === saves) return;
        listedSaves.current = saves;
        void refresh();
    }, [refresh, saves]);

    /** Runs a change, then shows the folder as it is now; null when it failed. */
    const act = async <T>(action: () => Promise<T>): Promise<T | null> => {
        onAction();
        try {
            await folder.ensureAccess();
            const result = await action();
            await refresh();
            return result;
        } catch (error) {
            console.warn('A project could not be changed', error);
            await refresh();
            setProblem(projectProblem(error) ?? 'actionFailed');
            return null;
        }
    };

    const listed = useRef(entries);
    listed.current = entries;
    const thumbnails = useRef(new Map<ShelfEntry, Promise<string | null>>());
    const waiting = useRef<(() => void)[]>([]);
    const running = useRef(0);
    // Frees the pictures of projects that are gone or changed, and all of them with the page.
    useEffect(() => freePictures(thumbnails.current, new Set(entries)), [entries]);
    useEffect(() => {
        const made = thumbnails.current;
        return () => freePictures(made, new Set());
    }, []);
    const thumbnail = useCallback(
        (entry: ShelfEntry): Promise<string | null> => {
            const known = thumbnails.current.get(entry);
            if (known) return known;
            const made = (async () => {
                if (running.current >= THUMBNAILS_AT_ONCE) {
                    await new Promise<void>((resolve) => waiting.current.push(resolve));
                }
                running.current++;
                try {
                    const blob = await loadThumbnail(folder.shelf, entry, () => listed.current);
                    return blob && URL.createObjectURL(blob);
                } catch {
                    // Not a readable project; opening it says why.
                    return null;
                } finally {
                    running.current--;
                    waiting.current.shift()?.();
                }
            })();
            thumbnails.current.set(entry, made);
            return made;
        },
        [folder]
    );

    return {
        folder,
        isBrowserCopies: folder === browserProjects,
        entries,
        loading,
        problem,
        needsAccess,
        refresh,
        thumbnail,
        /** Asks the browser for access; call it from a click. */
        allow: async () => {
            onAction();
            try {
                await folder.ensureAccess();
            } catch (error) {
                setProblem(projectProblem(error) ?? 'actionFailed');
                return;
            }
            await refresh();
        },
        rename: (entry: ShelfEntry, name: string) =>
            act(() => renameOnShelf(folder.shelf, entry, name)),
        duplicate: (entry: ShelfEntry) => act(() => duplicateOnShelf(folder.shelf, entry.name)),
        remove: async (entry: ShelfEntry) =>
            (await act(async () => {
                await folder.shelf.remove(entry);
                // Browser copies take their pictures along.
                if (chosen) void dropPictures(entry.name).catch(() => undefined);
                return true;
            })) === true,
        reveal: (entry: ShelfEntry) => act(async () => folder.shelf.reveal?.(entry.name)),
        download: (entry: ShelfEntry) =>
            act(async () =>
                saveBlobToFile(await folder.shelf.read(entry.name), {
                    defaultFileName: entry.name,
                    extension: PROJECT_EXTENSION.slice(1),
                    filterName: messageCode('messages:files.project'),
                })
            ),
    };
}
