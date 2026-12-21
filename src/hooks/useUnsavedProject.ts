import { useCallback, useEffect, useRef, useState } from 'react';

interface ProjectMarker {
    imageSrc: string | null;
    past: number;
    future: number;
    /** New steps made so far; an edit after Undo replaces the redo steps with others. */
    edits: number;
}

/**
 * Tracks whether the image or its history changed since the project was last saved or opened,
 * or since a new image started it. Every edit, Undo and Redo changes the current image, so the
 * current image and the history lengths tell a change apart from rebuilding saved steps.
 */
export function useUnsavedProject(
    imageSrc: string | null,
    past: readonly string[],
    future: readonly string[],
    editCount: () => number
) {
    const latest = useRef({ imageSrc, past: past.length, future: future.length });
    // null: never saved, so any history is unsaved.
    const clean = useRef<ProjectMarker | null>(null);
    /** `hasUnsavedChanges`, for display. */
    const [unsaved, setUnsaved] = useState(false);

    const hasUnsavedChanges = useCallback(() => {
        const now = latest.current;
        const marker = clean.current;
        if (!marker) return now.past > 0 || now.future > 0;
        const sameSteps =
            marker.past === now.past &&
            marker.future === now.future &&
            marker.edits === editCount();
        // Remove image keeps the undo steps, so they are still unsaved changes; removing the
        // saved image itself loses nothing, nor does an empty workspace.
        if (!now.imageSrc) return !sameSteps && (now.past > 0 || now.future > 0);
        return marker.imageSrc !== now.imageSrc || !sameSteps;
    }, [editCount]);
    useEffect(() => {
        latest.current = { imageSrc, past: past.length, future: future.length };
        setUnsaved(hasUnsavedChanges());
    }, [imageSrc, past, future, hasUnsavedChanges]);

    /** The state a save starts from; pass it to `markClean` when the save lands. */
    const snapshot = useCallback(
        (): ProjectMarker => ({ ...latest.current, edits: editCount() }),
        [editCount]
    );
    /** The project matches `marker`: what a save started from. */
    const markClean = useCallback(
        (marker: unknown) => {
            if (marker && typeof marker === 'object') clean.current = marker as ProjectMarker;
            setUnsaved(hasUnsavedChanges());
        },
        [hasUnsavedChanges]
    );
    /** A workspace just replaced with this image and step counts is the saved state. */
    const markReplaced = useCallback(
        (imageSrc: string, past: number, future: number) => {
            clean.current = { imageSrc, past, future, edits: editCount() };
        },
        [editCount]
    );

    return { unsaved, hasUnsavedChanges, snapshot, markClean, markReplaced };
}
