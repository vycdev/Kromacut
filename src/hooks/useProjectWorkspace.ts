import { useRef, useState } from 'react';
import { canvasToPngBlob } from './canvasTools';
import { saveBlobToFile } from './saveBlobToFile';
import { createImageCanvas, validateCanvasImageFile } from '../lib/imageCanvas';
import { messageCode } from '../lib/messageCode.ts';
import {
    encodeProject,
    fitsProjectImage,
    inspectProjectImage,
    type ProjectFile,
    type ProjectHistory,
    type ProjectState,
} from '../lib/projectFile';

interface Options {
    blocked: boolean;
    /** File name for a project without a name. */
    untitled: string;
    imageCanvas: HTMLCanvasElement | null;
    captureSettings: () => ProjectState;
    /** The undo history to save, or undefined for none. */
    captureHistory: (imageBytes: number) => Promise<ProjectHistory | undefined>;
    cancelImport: () => void;
    /** True while opening, or while saving reads the image and its history; edits wait. */
    onRestoringChange: (restoring: boolean) => void;
    commit: (
        settings: ProjectState,
        src: string,
        canvas: HTMLCanvasElement,
        file: File,
        history: ProjectHistory | undefined
    ) => void;
    /** A save finished; `startedWith` is what `onSaveStart` returned. */
    onSaved?: (startedWith: unknown) => void;
    onSaveStart?: () => unknown;
}

/**
 * The name old projects carry when nobody chose one. New ones store an empty name, which shows as
 * "Untitled" in the reader's language.
 */
const LEGACY_DEFAULT_NAME = 'Kromacut';

/** A file name from the project name, without characters file systems refuse. */
function projectFileName(name: string, untitled: string) {
    return `${
        Array.from(name)
            .filter((c) => c.charCodeAt(0) >= 32)
            .join('')
            .replace(/[<>:"/\\|?*]/g, '_')
            .trim() || untitled
    }.kproj`;
}

export function useProjectWorkspace({
    blocked,
    untitled,
    imageCanvas,
    captureSettings,
    captureHistory,
    cancelImport,
    onRestoringChange,
    commit,
    onSaved,
    onSaveStart,
}: Options) {
    const [name, setName] = useState('');
    const inFlight = useRef(false);

    const capture = async (): Promise<ProjectFile> => {
        if (!imageCanvas) throw new Error('image');
        // Reject an oversized image before encoding all of it.
        if (!fitsProjectImage(imageCanvas.width, imageCanvas.height)) {
            throw new Error('imageTooLarge');
        }
        const state = { ...captureSettings(), name };
        const image = await canvasToPngBlob(imageCanvas);
        if (!image) throw new Error('image');
        await inspectProjectImage(image);
        const history = await captureHistory(image.size);
        return { state, image, ...(history ? { history } : {}) };
    };

    /** Saves the project to a file the user picks. False when they cancel. */
    const saveToFile = async (): Promise<boolean> => {
        if (blocked || inFlight.current || !imageCanvas) throw new Error('image');
        const startedWith = onSaveStart?.();
        // Hold the workspace while the history is read: an edit or Undo meanwhile could
        // release images the save still needs.
        inFlight.current = true;
        onRestoringChange(true);
        let archive: Blob;
        try {
            archive = await encodeProject(await capture());
        } finally {
            inFlight.current = false;
            onRestoringChange(false);
        }
        const saved = await saveBlobToFile(archive, {
            defaultFileName: projectFileName(name, untitled),
            extension: 'kproj',
            filterName: messageCode('messages:files.project'),
        });
        if (saved) onSaved?.(startedWith);
        return !!saved;
    };

    const restore = async ({ state, image, history }: ProjectFile) => {
        if (blocked || inFlight.current) throw new Error('busy');
        inFlight.current = true;
        onRestoringChange(true);
        cancelImport();
        try {
            const file = new File([image], 'image.png', { type: 'image/png' });
            const decoded = await validateCanvasImageFile(file);
            if (!decoded.ok) throw new Error('image');
            let canvas: HTMLCanvasElement | undefined;
            try {
                canvas = createImageCanvas(decoded.image);
                commit(state, decoded.url, canvas, decoded.sourceFile, history);
                setName(state.name === LEGACY_DEFAULT_NAME ? '' : state.name);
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

    return { name, setName, saveToFile, restore };
}
