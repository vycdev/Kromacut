import { useCallback, useEffect, useRef, useState } from 'react';

function revokeObjectUrl(url: string) {
    if (!url.startsWith('blob:')) return;
    try {
        URL.revokeObjectURL(url);
    } catch {
        /* ignore revoke error */
    }
}

/** `list` with the current image and the steps passed on the way added, unless it ends so already:
 * React may run a state updater twice. */
function appendOnce(list: string[], current: string | null, passed: string[]) {
    const added = current ? [current, ...passed] : passed;
    const start = list.length - added.length;
    if (start >= 0 && added.every((src, index) => list[start + index] === src)) return list;
    return [...list, ...added];
}

// Manages image history (undo/redo) and objectURL revocation.
export function useImageHistory(initial: string | null, onBeforeSet?: () => void) {
    const [imageSrc, setImageSrc] = useState<string | null>(initial);
    const [past, setPast] = useState<string[]>([]);
    const [future, setFuture] = useState<string[]>([]);

    const imageRef = useRef<string | null>(initial);
    useEffect(() => {
        imageRef.current = imageSrc;
    }, [imageSrc]);

    // Release each object URL once no history entry uses it: a discarded redo
    // branch, a removed image, or everything left on unmount.
    const retainedRef = useRef(new Set<string>());
    useEffect(() => {
        const retained = new Set([...past, ...future]);
        if (imageSrc) retained.add(imageSrc);
        retainedRef.current.forEach((url) => {
            if (!retained.has(url)) revokeObjectUrl(url);
        });
        retainedRef.current = retained;
    }, [imageSrc, past, future]);
    useEffect(() => () => retainedRef.current.forEach(revokeObjectUrl), []);

    // Counts new steps: each one starts a new redo branch, which the history lengths alone
    // can't tell from Undo and Redo.
    const editsRef = useRef(0);
    const editCount = useCallback(() => editsRef.current, []);

    const setImage = useCallback(
        (next: string | null, pushHistory = true) => {
            if (onBeforeSet) onBeforeSet();
            editsRef.current++;
            setFuture([]);
            setImageSrc((prev) => {
                if (pushHistory && prev)
                    setPast((p) => {
                        // avoid pushing the same URL twice in a row
                        if (p.length > 0 && p[p.length - 1] === prev) return p;
                        return [...p, prev];
                    });
                return next;
            });
        },
        [onBeforeSet]
    );

    // onBeforeSet runs in the event handler, not inside the state updaters below,
    // which React may run later or twice. Skip it when there is nothing to undo or
    // redo, so a no-op does not count as an image change.
    /** Undoes `steps` steps at once; the ones in between become redo steps. */
    const undo = useCallback(
        (steps = 1) => {
            if (past.length === 0) return;
            if (onBeforeSet) onBeforeSet();
            setPast((p) => {
                const count = Math.min(steps, p.length);
                if (count < 1) return p;
                const passed = p.slice(p.length - count + 1).reverse();
                setFuture((f) => appendOnce(f, imageRef.current, passed));
                setImageSrc(p[p.length - count]);
                return p.slice(0, p.length - count);
            });
        },
        [past.length, onBeforeSet]
    );

    /** Redoes `steps` steps at once; the ones in between become undo steps. */
    const redo = useCallback(
        (steps = 1) => {
            if (future.length === 0) return;
            if (onBeforeSet) onBeforeSet();
            setFuture((f) => {
                const count = Math.min(steps, f.length);
                if (count < 1) return f;
                const passed = f.slice(f.length - count + 1).reverse();
                setPast((p) => appendOnce(p, imageRef.current, passed));
                setImageSrc(f[f.length - count]);
                return f.slice(0, f.length - count);
            });
        },
        [future.length, onBeforeSet]
    );

    const clearCurrent = useCallback(() => {
        if (onBeforeSet) onBeforeSet();
        setImageSrc(null);
    }, [onBeforeSet]);

    // Crash recovery swaps in a stored history; the caller checks nothing has changed yet.
    const restore = useCallback((next: { imageSrc: string; past: string[]; future: string[] }) => {
        setImageSrc(next.imageSrc);
        setPast(next.past);
        setFuture(next.future);
    }, []);

    // A new image, the sample, an empty new project or an opened project replaces the whole
    // history: fresh, or the project's saved steps. The retained-URL effect above releases the
    // replaced images.
    /** Counts opened images and projects, for controls that must start fresh with each. */
    const [workspaceEpoch, setWorkspaceEpoch] = useState(0);
    const replaceWorkspaceImage = useCallback(
        (next: string | null, nextPast: string[] = [], nextFuture: string[] = []) => {
            if (onBeforeSet) onBeforeSet();
            setPast(nextPast);
            setFuture(nextFuture);
            setImageSrc(next);
            setWorkspaceEpoch((epoch) => epoch + 1);
        },
        [onBeforeSet]
    );

    /** Swaps history entries for others, such as rebuilt project steps for their placeholders. */
    const replaceHistoryEntries = useCallback((replacements: ReadonlyMap<string, string>) => {
        const swap = (list: string[]) =>
            list.some((src) => replacements.has(src))
                ? list.map((src) => replacements.get(src) ?? src)
                : list;
        setPast(swap);
        setFuture(swap);
    }, []);

    /** Drops undo and redo entries, such as project steps that could not be rebuilt. */
    const removeHistoryEntries = useCallback((removed: ReadonlySet<string>) => {
        const drop = (list: string[]) =>
            list.some((src) => removed.has(src)) ? list.filter((src) => !removed.has(src)) : list;
        setPast(drop);
        setFuture(drop);
    }, []);

    return {
        imageSrc,
        setImage,
        restore,
        replaceWorkspaceImage,
        workspaceEpoch,
        replaceHistoryEntries,
        removeHistoryEntries,
        clearCurrent,
        editCount,
        undo,
        redo,
        canUndo: past.length > 0,
        canRedo: future.length > 0,
        past,
        future,
    };
}
