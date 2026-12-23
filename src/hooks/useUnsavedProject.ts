import { useCallback, useEffect, useRef, useState } from 'react';
import type { BuildSettings, Filament } from '../types';
import { sameBuildSettings } from '../lib/buildSettings';
import type { KeptResult } from '../lib/keptResults';

type KeptItem = Pick<KeptResult, 'id' | 'settings'>;

interface ProjectState {
    imageSrc: string | null;
    past: readonly string[];
    future: readonly string[];
    settings: BuildSettings;
    /** Results set aside to compare, which a project keeps. */
    kept: readonly KeptItem[];
    /** One more is being set aside. */
    keeping: boolean;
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
    kept: readonly KeptItem[];
}

const NOTHING_KEPT: readonly KeptItem[] = [];
// Only a library edit changes a kept result, and it can be taken back.
const sameItems = (a: readonly KeptItem[], b: readonly KeptItem[]) =>
    a.length === b.length &&
    a.every(
        (item, index) =>
            item === b[index] ||
            (item.id === b[index].id && sameBuildSettings(item.settings, b[index].settings))
    );

/**
 * Tracks whether the image, its history, the 3D settings or the kept results changed since the
 * project was last saved or opened, or since a new image started it. Every edit, Undo and Redo
 * changes the current image, so the current image and the history lengths tell a change apart from
 * rebuilding saved steps.
 */
export function useUnsavedProject(
    { imageSrc, past, future, settings, kept, keeping, startupFilaments }: ProjectState,
    editCount: () => number
) {
    const latest = useRef({
        imageSrc,
        past: past.length,
        future: future.length,
        settings,
        kept,
        keeping,
    });
    // null: never saved, so any history is unsaved.
    const clean = useRef<Omit<ProjectMarker, 'settings' | 'kept'> | null>(null);
    // The settings a start loads are saved defaults, so they count as saved from the beginning.
    const cleanSettings = useRef(settings);
    const cleanKept = useRef(NOTHING_KEPT);
    /** `hasUnsavedChanges`, for display. */
    const [unsaved, setUnsaved] = useState(false);

    const hasUnsavedChanges = useCallback(() => {
        const now = latest.current;
        const marker = clean.current;
        // Without an image there is no project to save, and the settings stay in use.
        if (now.imageSrc && !sameBuildSettings(cleanSettings.current, now.settings)) return true;
        const keptChanged = now.keeping || !sameItems(cleanKept.current, now.kept);
        if (now.imageSrc && keptChanged) return true;
        if (!marker) return now.past > 0 || now.future > 0;
        const sameSteps =
            marker.past === now.past &&
            marker.future === now.future &&
            marker.edits === editCount();
        // Remove image keeps the undo steps, so they are still unsaved changes; removing the
        // saved image itself loses nothing, nor does an empty workspace.
        if (!now.imageSrc) return (!sameSteps || keptChanged) && (now.past > 0 || now.future > 0);
        return marker.imageSrc !== now.imageSrc || !sameSteps;
    }, [editCount]);
    useEffect(() => {
        if (startupFilaments) {
            cleanSettings.current = { ...cleanSettings.current, filaments: startupFilaments };
        }
    }, [startupFilaments]);
    useEffect(() => {
        latest.current = {
            imageSrc,
            past: past.length,
            future: future.length,
            settings,
            kept,
            keeping,
        };
        setUnsaved(hasUnsavedChanges());
    }, [imageSrc, past, future, settings, kept, keeping, startupFilaments, hasUnsavedChanges]);

    /** The state a save starts from; pass it to `markClean` when the save lands. */
    const snapshot = useCallback((): ProjectMarker => {
        const { imageSrc, past, future, settings, kept } = latest.current;
        return { imageSrc, past, future, settings, kept, edits: editCount() };
    }, [editCount]);
    /** The project matches `marker`: what a save started from. */
    const markClean = useCallback(
        (marker: unknown) => {
            if (marker && typeof marker === 'object') {
                const { settings, kept, ...steps } = marker as ProjectMarker;
                clean.current = steps;
                cleanSettings.current = settings;
                cleanKept.current = kept;
            }
            setUnsaved(hasUnsavedChanges());
        },
        [hasUnsavedChanges]
    );
    /**
     * A workspace just replaced with this image and step counts is the saved state, with the
     * settings and kept results an opened project brought, or the settings in use and none kept.
     */
    const markReplaced = useCallback(
        (
            imageSrc: string | null,
            past: number,
            future: number,
            settings: BuildSettings = latest.current.settings,
            kept: readonly KeptItem[] = NOTHING_KEPT
        ) => {
            clean.current = { imageSrc, past, future, edits: editCount() };
            cleanSettings.current = settings;
            cleanKept.current = kept;
        },
        [editCount]
    );

    return { unsaved, hasUnsavedChanges, snapshot, markClean, markReplaced };
}
