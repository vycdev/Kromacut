import { useCallback, useEffect, useRef, useState } from 'react';
import type { BuildSettings, Filament } from '../types';
import { sameBuildSettings } from '../lib/buildSettings';

interface ProjectState {
    imageSrc: string | null;
    past: readonly string[];
    future: readonly string[];
    settings: BuildSettings;
    /** Filaments of the last profile, loaded in place of an empty list when 3D first opens. */
    startupFilaments: Filament[] | null;
}

interface ProjectMarker {
    imageSrc: string | null;
    past: number;
    future: number;
    /** New steps made so far; an edit after Undo replaces the redo steps with others. */
    edits: number;
    settings: BuildSettings;
}

/**
 * Tracks whether the image, its history or the 3D settings changed since the project was last
 * saved or opened, or since a new image started it. Every edit, Undo and Redo changes the current
 * image, so the current image and the history lengths tell a change apart from rebuilding saved
 * steps.
 */
export function useUnsavedProject(
    { imageSrc, past, future, settings, startupFilaments }: ProjectState,
    editCount: () => number
) {
    const latest = useRef({ imageSrc, past: past.length, future: future.length, settings });
    // null: never saved, so any history is unsaved.
    const clean = useRef<Omit<ProjectMarker, 'settings'> | null>(null);
    // The settings a start loads are saved defaults, so they count as saved from the beginning.
    const cleanSettings = useRef(settings);
    /** `hasUnsavedChanges`, for display. */
    const [unsaved, setUnsaved] = useState(false);

    const hasUnsavedChanges = useCallback(() => {
        const now = latest.current;
        const marker = clean.current;
        // Without an image there is no project to save, and the settings stay in use.
        if (now.imageSrc && !sameBuildSettings(cleanSettings.current, now.settings)) return true;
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
        if (startupFilaments) {
            cleanSettings.current = { ...cleanSettings.current, filaments: startupFilaments };
        }
    }, [startupFilaments]);
    useEffect(() => {
        latest.current = { imageSrc, past: past.length, future: future.length, settings };
        setUnsaved(hasUnsavedChanges());
    }, [imageSrc, past, future, settings, startupFilaments, hasUnsavedChanges]);

    /** The state a save starts from; pass it to `markClean` when the save lands. */
    const snapshot = useCallback(
        (): ProjectMarker => ({ ...latest.current, edits: editCount() }),
        [editCount]
    );
    /** The project matches `marker`: what a save started from. */
    const markClean = useCallback(
        (marker: unknown) => {
            if (marker && typeof marker === 'object') {
                const { settings, ...steps } = marker as ProjectMarker;
                clean.current = steps;
                cleanSettings.current = settings;
            }
            setUnsaved(hasUnsavedChanges());
        },
        [hasUnsavedChanges]
    );
    /**
     * A workspace just replaced with this image and step counts is the saved state, with the
     * settings an opened project brought or the ones in use.
     */
    const markReplaced = useCallback(
        (
            imageSrc: string | null,
            past: number,
            future: number,
            settings: BuildSettings = latest.current.settings
        ) => {
            clean.current = { imageSrc, past, future, edits: editCount() };
            cleanSettings.current = settings;
        },
        [editCount]
    );

    return { unsaved, hasUnsavedChanges, snapshot, markClean, markReplaced };
}
