import { useRef, useState } from 'react';
import { delay } from '../lib/yield';
import { canvasToPngBlob } from './canvasTools';
import { saveBlobToFile } from './saveBlobToFile';
import { createImageCanvas, validateCanvasImageFile } from '../lib/imageCanvas';
import { areaForSize, type ImportantArea } from '../lib/importantArea';
import { safeFileStem } from '../lib/fileName';
import { messageCode } from '../lib/messageCode.ts';
import { browserProjects } from '../lib/browserShelf';
import { pickProjectFile, type ProjectFolder } from '../lib/projectFolder';
import { renderThumbnail } from '../lib/projectThumbnail';
import {
    findEntry,
    openedProjectName,
    projectStem,
    sameEntry,
    saveToShelf,
    shelfEntryFor,
    shelfError,
    type ShelfEntry,
    type ShelfFile,
} from '../lib/projectShelf';
import { translate } from '../lib/i18n';
import {
    encodeProject,
    fitsProjectImage,
    inspectProjectImage,
    keptResultsBytes,
    type ProjectFile,
    type ProjectHistory,
    type ProjectState,
} from '../lib/projectFile';
import type { KeptResult } from '../lib/keptResults';

interface Options {
    blocked: boolean;
    /** File name for a project without a name. */
    untitled: string;
    imageCanvas: HTMLCanvasElement | null;
    /** The important area over the current image. */
    importantArea: ImportantArea | null;
    /** Where Save puts projects; without one it asks for a file or downloads. */
    folder: ProjectFolder | null;
    captureSettings: () => ProjectState;
    /** The results set aside to compare, saved with the project. */
    captureKept: () => readonly KeptResult[];
    /** The undo history to save beside this many bytes, or undefined for none. */
    captureHistory: (otherBytes: number) => Promise<ProjectHistory | undefined>;
    cancelImport: () => void;
    /** True while opening, or while saving reads the image and its history; edits wait. */
    onRestoringChange: (restoring: boolean) => void;
    commit: (
        settings: ProjectState,
        src: string,
        canvas: HTMLCanvasElement,
        file: File,
        history: ProjectHistory | undefined,
        importantArea: ImportantArea | null,
        kept: KeptResult[]
    ) => void;
    /** A save finished; `startedWith` is what `onSaveStart` returned. */
    onSaved?: (startedWith: unknown) => void;
    /** Runs as a save reads the workspace. */
    onSaveStart?: () => unknown;
}

/** A project file on a shelf: the folder or the browser's copies. */
export interface ShelfSource {
    folder: ProjectFolder;
    entry: ShelfEntry;
}

/** Where a save went: a folder's name, or null for a file the user picked or downloaded. */
export type ProjectSave = { folder: string | null };

type FinishedSave = ProjectSave & { startedWith: unknown };

interface EncodedProject {
    blob: Blob;
    /** The project's name in it. */
    name: string;
    /** What `onSaveStart` returned as the workspace was read. */
    startedWith: unknown;
}

function requireStorable({ width, height }: HTMLCanvasElement) {
    if (!fitsProjectImage(width, height)) throw new Error('imageTooLarge');
}

/** What to do with a project file something else changed since it was opened or saved. */
export type ChangedFileChoice = 'replace' | 'copy' | null;

const projectFileName = (name: string, untitled: string) =>
    `${safeFileStem(name) || untitled}.kproj`;

/** The kept results whose picture opens; a damaged one is left out like any damaged entry. */
async function withReadablePictures(kept: KeptResult[]): Promise<KeptResult[]> {
    const readable = await Promise.all(
        kept.map((result) =>
            createImageBitmap(result.picture.png).then(
                (bitmap) => {
                    bitmap.close();
                    return true;
                },
                () => false
            )
        )
    );
    return kept.filter((_, index) => readable[index]);
}

// An edit that lands during a save's prompt decodes in a moment.
const IMAGE_WAITS = 300;

export function useProjectWorkspace(options: Options) {
    const { blocked, untitled, imageCanvas, folder, cancelImport, onRestoringChange, commit } =
        options;
    const [name, setName] = useState('');
    // A save can wait for a folder prompt or another save, and must then write the workspace as it
    // is by that time, not as it was at the click.
    const latest = useRef({ ...options, name });
    latest.current = { ...options, name };
    const inFlight = useRef(false);
    // The project's own file in the folder, which Save replaces. It belongs to that folder only.
    const ownFile = useRef<{ folder: ProjectFolder; file: ShelfFile } | null>(null);
    // Counts the projects the workspace has held. A save can end after another project replaced
    // the one it wrote, which must not get that one's file: its next Save would overwrite it.
    const projectCount = useRef(0);
    const running = useRef<Promise<unknown>>(null);
    const [saves, setSaves] = useState(0);
    const [changedFile, setChangedFile] = useState<{
        answer: (choice: ChangedFileChoice) => void;
    } | null>(null);
    const askAboutChangedFile = () =>
        new Promise<ChangedFileChoice>((resolve) =>
            setChangedFile({
                answer: (choice) => {
                    setChangedFile(null);
                    resolve(choice);
                },
            })
        );

    const capture = async (imageCanvas: HTMLCanvasElement): Promise<ProjectFile> => {
        // Reject an oversized image before encoding all of it.
        requireStorable(imageCanvas);
        const { captureSettings, captureKept, captureHistory, importantArea, name } =
            latest.current;
        const state = { ...captureSettings(), name };
        const kept = [...captureKept()];
        const image = await canvasToPngBlob(imageCanvas);
        if (!image) throw new Error('image');
        await inspectProjectImage(image);
        const thumbnail = await renderThumbnail(imageCanvas);
        const history = await captureHistory(image.size + keptResultsBytes(kept));
        const area = areaForSize(importantArea, imageCanvas);
        return {
            state,
            image,
            ...(area ? { area } : {}),
            kept,
            ...(history ? { history } : {}),
            ...(thumbnail ? { thumbnail } : {}),
        };
    };

    /** The project as it is now, or null when another one replaced it. */
    const encode = async (replaced: () => boolean): Promise<EncodedProject | null> => {
        // A project may have started to open while the save waited for the user.
        while (inFlight.current) await delay(16);
        if (replaced()) return null;
        // Hold the workspace while the history is read: an edit or Undo meanwhile could
        // release images the save still needs.
        inFlight.current = true;
        onRestoringChange(true);
        try {
            for (let waits = 0; waits < IMAGE_WAITS; waits++) {
                const { imageCanvas, onSaveStart, name } = latest.current;
                if (imageCanvas) {
                    const startedWith = onSaveStart?.();
                    const captured = await capture(imageCanvas);
                    // An edit already running can still land, and the image, its settings and its
                    // history must belong together.
                    if (latest.current.imageCanvas === imageCanvas) {
                        return { blob: await encodeProject(captured), name, startedWith };
                    }
                }
                await delay(16);
                if (replaced()) return null;
            }
            throw new Error('image');
        } finally {
            inFlight.current = false;
            onRestoringChange(false);
        }
    };

    const saveInFolder = async (
        into: ProjectFolder,
        replaced: () => boolean
    ): Promise<FinishedSave | null> => {
        // The browser may ask for access again, which it allows only right after the click.
        await into.ensureAccess();
        const encoded = await encode(replaced);
        if (!encoded) return null;
        const { blob, name, startedWith } = encoded;
        const own = ownFile.current?.folder === into ? ownFile.current.file : null;
        const write = async (target: ShelfFile | null): Promise<ShelfFile | null> => {
            try {
                return await saveToShelf(into.shelf, {
                    blob,
                    projectName: name,
                    untitled,
                    file: target,
                });
            } catch (error) {
                if (!target || shelfError(error).problem !== 'changed') throw error;
                // Replace covers the version the user is asked about, not a still newer one.
                const seen = findEntry(await into.shelf.list(), target.entry.name);
                const choice = await askAboutChangedFile();
                if (!choice) return null;
                return write(choice === 'copy' ? null : { ...target, entry: seen ?? target.entry });
            }
        };
        const file = await write(own);
        if (!file) return null;
        if (!replaced()) {
            ownFile.current = { folder: into, file };
            // A numbered file names the project too, unless it was renamed meanwhile. A file that
            // could not be renamed keeps its old name, and the project its new one.
            if (file.projectName !== own?.projectName) {
                setName((current) => (current === name ? file.projectName : current));
            }
        }
        return { folder: into.shelf.label, startedWith };
    };

    const saveToFile = async (replaced: () => boolean): Promise<FinishedSave | null> => {
        const fileName = projectFileName(name, untitled);
        const picked = folder
            ? await pickProjectFile(fileName, translate('messages:files.project'))
            : undefined;
        if (picked === null) return null;
        const encoded = await encode(replaced);
        if (!encoded) return null;
        const { blob, name: savedName, startedWith } = encoded;
        const copy = ownFile.current?.folder === browserProjects ? ownFile.current.file : null;
        if (picked) await picked.write(blob);
        else if (
            !(await saveBlobToFile(blob, {
                defaultFileName: fileName,
                extension: 'kproj',
                filterName: messageCode('messages:files.project'),
            }))
        ) {
            return null;
        }
        if (!folder) await keepBrowserCopy(blob, savedName, copy, replaced);
        return { folder: null, startedWith };
    };

    /**
     * Without a folder the Projects page (#329) shows copies the browser keeps. The file itself is
     * already saved, so a copy that cannot be kept is not an error. `own` is the project's last
     * copy; one another tab changed since is left alone.
     */
    const keepBrowserCopy = async (
        blob: Blob,
        name: string,
        own: ShelfFile | null,
        replaced: () => boolean
    ) => {
        const write = (file: ShelfFile | null) =>
            saveToShelf(browserProjects.shelf, { blob, projectName: name, untitled, file });
        try {
            const file = await write(own).catch((error: unknown) => {
                if (shelfError(error).problem !== 'changed') throw error;
                return write(null);
            });
            if (replaced()) return;
            // The download has the project's own name, so a numbered copy does not rename it.
            ownFile.current = {
                folder: browserProjects,
                file: { ...file, projectName: name },
            };
        } catch (error) {
            console.warn('No copy of the project was kept for the Projects page', error);
        }
    };

    /**
     * Saves the project: in the folder when there is one, otherwise, or with `elsewhere`, to a
     * file the user picks. Null when they cancel.
     */
    const save = async ({ elsewhere = false } = {}): Promise<ProjectSave | null> => {
        if (blocked || inFlight.current || !imageCanvas) throw new Error('image');
        // Before the file dialog, which empties an existing file as soon as it is picked.
        requireStorable(imageCanvas);
        const started = projectCount.current;
        const replaced = () => projectCount.current !== started;
        // One save at a time: a second one goes back to the file the first one makes.
        while (running.current) {
            await running.current.catch(() => undefined);
            if (replaced()) return null;
        }
        const saving = folder && !elsewhere ? saveInFolder(folder, replaced) : saveToFile(replaced);
        running.current = saving;
        try {
            const saved = await saving;
            if (!saved) return null;
            if (!replaced()) latest.current.onSaved?.(saved.startedWith);
            return { folder: saved.folder };
        } finally {
            if (running.current === saving) running.current = null;
            setSaves((count) => count + 1);
        }
    };

    /** The folder's file `source` is, so Save goes back to it. */
    const ownFileFor = async (
        source: File | ShelfSource | undefined
    ): Promise<ShelfSource | null> => {
        if (source && 'entry' in source) return source;
        if (!folder || !source) return null;
        try {
            const entry = await shelfEntryFor(folder.shelf, source);
            return entry && { folder, entry };
        } catch {
            // Without access to the folder the project saves as a new file there.
            return null;
        }
    };

    /**
     * Replaces the workspace with an opened project, unless `cancelled` by then; `source` is the
     * file it was read from.
     */
    const restore = async (
        { state, image, history, area, kept = [] }: ProjectFile,
        source?: File | ShelfSource,
        cancelled?: () => boolean
    ) => {
        if (blocked || inFlight.current) throw new Error('busy');
        inFlight.current = true;
        onRestoringChange(true);
        cancelImport();
        try {
            const file = new File([image], 'image.png', { type: 'image/png' });
            const own = await ownFileFor(source);
            const readable = await withReadablePictures(kept);
            const decoded = await validateCanvasImageFile(file);
            if (!decoded.ok) throw new Error('image');
            let canvas: HTMLCanvasElement | undefined;
            try {
                if (cancelled?.()) throw new Error('cancelled');
                canvas = createImageCanvas(decoded.image);
                commit(
                    state,
                    decoded.url,
                    canvas,
                    decoded.sourceFile,
                    history,
                    areaForSize(area, canvas),
                    readable
                );
                projectCount.current++;
                const projectName = own
                    ? openedProjectName(own.entry, state.name, untitled)
                    : state.name;
                ownFile.current = own && {
                    folder: own.folder,
                    file: { entry: own.entry, projectName },
                };
                setName(projectName);
            } catch (error) {
                URL.revokeObjectURL(decoded.url);
                if (canvas) canvas.width = canvas.height = 1;
                throw error;
            }
        } finally {
            inFlight.current = false;
            onRestoringChange(false);
        }
    };

    /** Whether `source` is the project's own file, and not one whose accents only look the same. */
    const isOwnFile = ({ folder, entry }: ShelfSource) => {
        const own = ownFile.current;
        return (
            own?.folder === folder &&
            (own.file.entry.name === entry.name || sameEntry(own.file.entry, entry))
        );
    };

    return {
        name,
        setName,
        save,
        /** Counts finished saves, so the Projects page can list their files. */
        saves,
        restore,
        /** A new image or an empty workspace is a new project: Save makes it a new file. */
        startNewProject: () => {
            projectCount.current++;
            ownFile.current = null;
        },
        /** The project's own file, so the Projects page can mark it. */
        isOwnFile,
        /**
         * The Projects page renamed a file, or with null deleted it. By now another project may
         * be open, so this asks again whether the file is the project's own.
         */
        fileChanged: (source: ShelfSource, renamed: ShelfEntry | null) => {
            const own = ownFile.current;
            if (!own || !isOwnFile(source)) return;
            if (!renamed) {
                ownFile.current = null;
                return;
            }
            const projectName = projectStem(renamed.name);
            ownFile.current = {
                folder: own.folder,
                file: {
                    // A version this workspace has not seen stays one, so Save still asks.
                    entry: sameEntry(own.file.entry, source.entry)
                        ? renamed
                        : { ...own.file.entry, name: renamed.name },
                    projectName,
                },
            };
            setName(projectName);
        },
        /** Set while a save waits for the user to say what to do with a changed file. */
        changedFile,
    };
}
