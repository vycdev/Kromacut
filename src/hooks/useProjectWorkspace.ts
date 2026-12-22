import { useRef, useState } from 'react';
import { canvasToPngBlob } from './canvasTools';
import { saveBlobToFile } from './saveBlobToFile';
import { createImageCanvas, validateCanvasImageFile } from '../lib/imageCanvas';
import { safeFileStem } from '../lib/fileName';
import { messageCode } from '../lib/messageCode.ts';
import { pickProjectFile, type ProjectFolder } from '../lib/projectFolder';
import {
    findEntry,
    openedProjectName,
    saveToShelf,
    shelfEntryFor,
    shelfError,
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
        kept: KeptResult[]
    ) => void;
    /** A save finished; `startedWith` is what `onSaveStart` returned. */
    onSaved?: (startedWith: unknown) => void;
    onSaveStart?: () => unknown;
}

/** Where a save went: a folder's name, or null for a file the user picked or downloaded. */
export type ProjectSave = { folder: string | null };

/** What to do with a project file something else changed since it was opened or saved. */
export type ChangedFileChoice = 'replace' | 'copy' | null;

const projectFileName = (name: string, untitled: string) =>
    `${safeFileStem(name) || untitled}.kproj`;

export function useProjectWorkspace({
    blocked,
    untitled,
    imageCanvas,
    folder,
    captureSettings,
    captureKept,
    captureHistory,
    cancelImport,
    onRestoringChange,
    commit,
    onSaved,
    onSaveStart,
}: Options) {
    const [name, setName] = useState('');
    const inFlight = useRef(false);
    // The project's own file in the folder, which Save replaces. It belongs to that folder only.
    const ownFile = useRef<{ folder: ProjectFolder; file: ShelfFile } | null>(null);
    // Counts the projects the workspace has held. A save can end after another project replaced
    // the one it wrote, which must not get that one's file: its next Save would overwrite it.
    const projectCount = useRef(0);
    const running = useRef<Promise<unknown>>(null);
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

    const capture = async (): Promise<ProjectFile> => {
        if (!imageCanvas) throw new Error('image');
        // Reject an oversized image before encoding all of it.
        if (!fitsProjectImage(imageCanvas.width, imageCanvas.height)) {
            throw new Error('imageTooLarge');
        }
        const state = { ...captureSettings(), name };
        const kept = [...captureKept()];
        const image = await canvasToPngBlob(imageCanvas);
        if (!image) throw new Error('image');
        await inspectProjectImage(image);
        const history = await captureHistory(image.size + keptResultsBytes(kept));
        return { state, image, kept, ...(history ? { history } : {}) };
    };

    const encode = async (): Promise<Blob> => {
        // Hold the workspace while the history is read: an edit or Undo meanwhile could
        // release images the save still needs.
        inFlight.current = true;
        onRestoringChange(true);
        try {
            return await encodeProject(await capture());
        } finally {
            inFlight.current = false;
            onRestoringChange(false);
        }
    };

    const saveInFolder = async (
        into: ProjectFolder,
        replaced: () => boolean
    ): Promise<ProjectSave | null> => {
        // The browser may ask for access again, which it allows only right after the click.
        await into.ensureAccess();
        if (replaced()) return null;
        const blob = await encode();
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
        return { folder: into.shelf.label };
    };

    const saveToFile = async (replaced: () => boolean): Promise<ProjectSave | null> => {
        const fileName = projectFileName(name, untitled);
        const picked = folder
            ? await pickProjectFile(fileName, translate('messages:files.project'))
            : undefined;
        if (picked === null || replaced()) return null;
        const blob = await encode();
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
        return { folder: null };
    };

    /**
     * Saves the project: in the folder when there is one, otherwise, or with `elsewhere`, to a
     * file the user picks. Null when they cancel.
     */
    const save = async ({ elsewhere = false } = {}): Promise<ProjectSave | null> => {
        if (blocked || inFlight.current || !imageCanvas) throw new Error('image');
        const startedWith = onSaveStart?.();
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
            if (saved && !replaced()) onSaved?.(startedWith);
            return saved;
        } finally {
            if (running.current === saving) running.current = null;
        }
    };

    /** The folder's file `source` is, so Save goes back to it. */
    const ownFileFor = async (source: File | undefined) => {
        if (!folder || !source) return null;
        try {
            const entry = await shelfEntryFor(folder.shelf, source);
            return entry && { folder, entry };
        } catch {
            // Without access to the folder the project saves as a new file there.
            return null;
        }
    };

    /** Replaces the workspace with an opened project; `source` is the file it was read from. */
    const restore = async ({ state, image, history, kept = [] }: ProjectFile, source?: File) => {
        if (blocked || inFlight.current) throw new Error('busy');
        inFlight.current = true;
        onRestoringChange(true);
        cancelImport();
        try {
            const file = new File([image], 'image.png', { type: 'image/png' });
            const own = await ownFileFor(source);
            const decoded = await validateCanvasImageFile(file);
            if (!decoded.ok) throw new Error('image');
            let canvas: HTMLCanvasElement | undefined;
            try {
                canvas = createImageCanvas(decoded.image);
                commit(state, decoded.url, canvas, decoded.sourceFile, history, kept);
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

    return {
        name,
        setName,
        save,
        restore,
        /** A new image or an empty workspace is a new project: Save makes it a new file. */
        startNewProject: () => {
            projectCount.current++;
            ownFile.current = null;
        },
        /** Set while a save waits for the user to say what to do with a changed file. */
        changedFile,
    };
}
