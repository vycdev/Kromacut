import { useCallback, useEffect, useRef } from 'react';

export interface ProjectMarker {
    imageSrc: string | null;
    past: number;
    future: number;
}

/**
 * Tracks whether the image or its history changed since the project was last saved or opened,
 * or since a new image started it. Every edit, Undo and Redo changes the current image, so the
 * current image and the history lengths tell a change apart from rebuilding saved steps.
 */
export function useUnsavedProject(
    imageSrc: string | null,
    past: readonly string[],
    future: readonly string[]
) {
    const latest = useRef<ProjectMarker>({ imageSrc, past: past.length, future: future.length });
    // null: never saved, so any history is unsaved.
    const clean = useRef<ProjectMarker | null>(null);
    useEffect(() => {
        latest.current = { imageSrc, past: past.length, future: future.length };
    }, [imageSrc, past, future]);

    const hasUnsavedChanges = useCallback(() => {
        const now = latest.current;
        const marker = clean.current;
        if (!marker) return now.past > 0 || now.future > 0;
        const sameSteps = marker.past === now.past && marker.future === now.future;
        // Remove image keeps the undo steps, so they are still unsaved changes; removing the
        // saved image itself loses nothing.
        if (!now.imageSrc) return !sameSteps;
        return marker.imageSrc !== now.imageSrc || !sameSteps;
    }, []);

    /** The state a save starts from; pass it to `markClean` when the save lands. */
    const snapshot = useCallback(() => latest.current, []);
    /** The project matches `marker`: what a save started from, or a workspace just replaced. */
    const markClean = useCallback((marker: unknown) => {
        if (marker && typeof marker === 'object') clean.current = marker as ProjectMarker;
    }, []);

    return { hasUnsavedChanges, snapshot, markClean };
}
