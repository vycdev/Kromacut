import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
    createImageHistory,
    imageHistoryReducer,
    type ImageHistorySteps,
} from '../lib/imageHistory';

function revokeObjectUrl(url: string) {
    if (!url.startsWith('blob:')) return;
    try {
        URL.revokeObjectURL(url);
    } catch {
        /* ignore revoke error */
    }
}

// Manages image history (undo/redo) and objectURL revocation.
export function useImageHistory(initial: string | null, onBeforeSet?: () => void) {
    const [history, dispatch] = useReducer(imageHistoryReducer, initial, createImageHistory);
    const { imageSrc, past, future, removed } = history;
    /** The removed image and its steps, whose data must stay readable meanwhile. */
    const removedEntries = useMemo(
        () => (removed ? [removed.imageSrc, ...removed.past, ...removed.future] : []),
        [removed]
    );

    // Release each object URL once no history entry uses it: a discarded redo
    // branch, a removed image, or everything left on unmount.
    const retainedRef = useRef(new Set<string>());
    useEffect(() => {
        const retained = new Set([...past, ...future, ...removedEntries]);
        if (imageSrc) retained.add(imageSrc);
        retainedRef.current.forEach((url) => {
            if (!retained.has(url)) revokeObjectUrl(url);
        });
        retainedRef.current = retained;
    }, [imageSrc, past, future, removedEntries]);
    useEffect(() => () => retainedRef.current.forEach(revokeObjectUrl), []);

    // Counts new steps: each one starts a new redo branch, which the history lengths alone
    // can't tell from Undo and Redo.
    const editsRef = useRef(0);
    const editCount = useCallback(() => editsRef.current, []);

    const setImage = useCallback(
        (next: string | null, pushHistory = true) => {
            if (onBeforeSet) onBeforeSet();
            editsRef.current++;
            dispatch({ type: 'set', next, pushHistory });
        },
        [onBeforeSet]
    );

    // onBeforeSet is skipped when there is nothing to undo or redo, so a no-op does not count as
    // an image change.
    const canUndo = past.length > 0;
    const canRedo = future.length > 0;
    /** Undoes `steps` steps at once; the ones in between become redo steps. */
    const undo = useCallback(
        (steps = 1) => {
            if (!canUndo) return;
            if (onBeforeSet) onBeforeSet();
            dispatch({ type: 'undo', steps });
        },
        [canUndo, onBeforeSet]
    );

    /** Redoes `steps` steps at once; the ones in between become undo steps. */
    const redo = useCallback(
        (steps = 1) => {
            if (!canRedo) return;
            if (onBeforeSet) onBeforeSet();
            dispatch({ type: 'redo', steps });
        },
        [canRedo, onBeforeSet]
    );

    /** Remove image, with the redo steps in `forget` that need it. */
    const clearCurrent = useCallback(
        (forget: ReadonlySet<string>) => {
            if (onBeforeSet) onBeforeSet();
            dispatch({ type: 'clear', forget });
        },
        [onBeforeSet]
    );

    // Crash recovery swaps in a stored history; the caller checks nothing has changed yet.
    const restore = useCallback(
        (next: ImageHistorySteps) => dispatch({ type: 'load', ...next }),
        []
    );

    /** Takes back Remove image: the same image, with the same undo and redo steps. */
    const canRestoreRemoved = removed !== null;
    const restoreRemoved = useCallback(() => {
        if (!canRestoreRemoved) return;
        if (onBeforeSet) onBeforeSet();
        dispatch({ type: 'restoreRemoved' });
    }, [canRestoreRemoved, onBeforeSet]);
    const forgetRemoved = useCallback(() => dispatch({ type: 'forgetRemoved' }), []);

    // A new image, the sample, an empty new project or an opened project replaces the whole
    // history: fresh, or the project's saved steps. The retained-URL effect above releases the
    // replaced images.
    /** Counts opened images and projects, for controls that must start fresh with each. */
    const [workspaceEpoch, setWorkspaceEpoch] = useState(0);
    const replaceWorkspaceImage = useCallback(
        (next: string | null, nextPast: string[] = [], nextFuture: string[] = []) => {
            if (onBeforeSet) onBeforeSet();
            dispatch({ type: 'load', imageSrc: next, past: nextPast, future: nextFuture });
            setWorkspaceEpoch((epoch) => epoch + 1);
        },
        [onBeforeSet]
    );

    /** Swaps history entries for others, such as rebuilt project steps for their placeholders. */
    const replaceHistoryEntries = useCallback(
        (replacements: ReadonlyMap<string, string>) =>
            dispatch({ type: 'replaceEntries', replacements }),
        []
    );

    /** Drops undo and redo entries, such as project steps that could not be rebuilt. */
    const removeHistoryEntries = useCallback(
        (entries: ReadonlySet<string>) => dispatch({ type: 'removeEntries', entries }),
        []
    );

    return {
        imageSrc,
        setImage,
        restore,
        replaceWorkspaceImage,
        workspaceEpoch,
        replaceHistoryEntries,
        removeHistoryEntries,
        clearCurrent,
        canRestoreRemoved,
        restoreRemoved,
        forgetRemoved,
        removedEntries,
        editCount,
        undo,
        redo,
        canUndo,
        canRedo,
        past,
        future,
    };
}
