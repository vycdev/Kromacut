import { useCallback, useEffect, useRef, useState } from 'react';
import type { DesktopFileRequest } from '../lib/desktopFileInbox';
import { useDesktopFileOpen } from './useDesktopFileOpen';

interface UseOpenedFilesOptions {
    /** A project is opening or an editor has a draft: files wait, before changing anything. */
    held: boolean;
    paletteSelectionGeneration: () => number;
    importPaletteText: (text: string, select: boolean, generation?: number) => boolean;
    /** Leaves the guides or the Projects page for the workspace. */
    showWorkspace: () => void;
    showMode: (mode: '2d' | '3d') => void;
}

/**
 * Filament profiles and palettes opened from the desktop, one at a time, and profiles dropped on
 * the window. Palettes are imported here; the Auto-paint panel imports `profile`.
 */
export function useOpenedFiles({
    held,
    paletteSelectionGeneration,
    importPaletteText,
    showWorkspace,
    showMode,
}: UseOpenedFilesOptions) {
    const { file: openedFile, finish: finishOpenedFile } = useDesktopFileOpen();
    // A filament profile dropped on the window imports like one opened from the desktop. Its ID is
    // negative, so it never matches one of the desktop queue's.
    const [droppedProfile, setDroppedProfile] = useState<DesktopFileRequest | null>(null);
    const droppedProfiles = useRef(0);
    const queued = openedFile ?? droppedProfile;
    const finish = useCallback(
        (id: number) => {
            if (id < 0) setDroppedProfile((file) => (file?.id === id ? null : file));
            else finishOpenedFile(id);
        },
        [finishOpenedFile]
    );
    const file = held ? null : queued;
    const handledPalette = useRef<number | null>(null);
    // When each OS palette open arrived, so one whose content lands after a project opens
    // imports without replacing the project's palette.
    const paletteArrivals = useRef(new Map<number, number>());
    if (queued?.kind === 'palette' && !paletteArrivals.current.has(queued.id)) {
        paletteArrivals.current.set(queued.id, paletteSelectionGeneration());
    }
    const [failedPaletteId, setFailedPaletteId] = useState<number | null>(null);
    const [completedPaletteId, setCompletedPaletteId] = useState<number | null>(null);

    useEffect(() => {
        if (!file || file.content === null) return;
        showWorkspace();
        if (file.kind === 'profile') {
            showMode('3d');
        } else if (handledPalette.current !== file.id) {
            handledPalette.current = file.id;
            showMode('2d');
            try {
                if (importPaletteText(file.content, true, paletteArrivals.current.get(file.id)))
                    setCompletedPaletteId(file.id);
                else setFailedPaletteId(file.id);
            } catch (error) {
                console.error('Could not import the opened palette', error);
                setFailedPaletteId(file.id);
            }
        }
    }, [file, showMode, importPaletteText, showWorkspace]);
    useEffect(() => {
        if (completedPaletteId !== null) finish(completedPaletteId);
    }, [completedPaletteId, finish]);

    return {
        /** The filament profile the Auto-paint panel imports next. */
        profile: file?.kind === 'profile' && file.content !== null ? file : null,
        finish,
        /** A file that could not be read or imported, until it is dismissed. */
        failed: file && (file.content === null || failedPaletteId === file.id) ? file : null,
        dismissFailed: () => {
            setFailedPaletteId(null);
            if (file) finish(file.id);
        },
        dropProfile: async (dropped: File) => {
            const id = -++droppedProfiles.current;
            const content = await dropped.text().catch(() => null);
            setDroppedProfile({ id, name: dropped.name, kind: 'profile', content, error: null });
        },
    };
}
