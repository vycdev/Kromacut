/**
 * The 2D image with its undo and redo steps, as plain state. Entries are the images' URLs;
 * `useImageHistory` holds the state and releases the ones no longer used. React-free.
 */

export interface ImageHistorySteps {
    imageSrc: string;
    /** Oldest first: the last one is what Undo shows. */
    past: string[];
    /** The last one is what Redo shows. */
    future: string[];
}

export interface ImageHistoryState {
    imageSrc: string | null;
    past: string[];
    future: string[];
    /** What Remove image took away, until it is brought back or something else takes its place. */
    removed: ImageHistorySteps | null;
}

export type ImageHistoryAction =
    /** A new image: an edit, which Undo takes back, or with `pushHistory` off a silent swap. */
    | { type: 'set'; next: string | null; pushHistory: boolean }
    /** Several steps at once; the ones in between become redo or undo steps. */
    | { type: 'undo' | 'redo'; steps: number }
    /**
     * Remove image. `forget` are redo steps that need the image: they go with it, and come back
     * when that is taken back.
     */
    | { type: 'clear'; forget: ReadonlySet<string> }
    /** Takes back Remove image: the same image, with the same undo and redo steps. */
    | { type: 'restoreRemoved' }
    | { type: 'forgetRemoved' }
    /** Another image or project, with its own steps. */
    | { type: 'load'; imageSrc: string | null; past: string[]; future: string[] }
    /** Entries swapped for others, such as rebuilt project steps for their placeholders. */
    | { type: 'replaceEntries'; replacements: ReadonlyMap<string, string> }
    /** Undo and redo entries dropped, such as project steps that could not be rebuilt. */
    | { type: 'removeEntries'; entries: ReadonlySet<string> };

export const createImageHistory = (imageSrc: string | null): ImageHistoryState => ({
    imageSrc,
    past: [],
    future: [],
    removed: null,
});

/** Moves `steps` entries from the end of `from`: the image there, and both lists after it. */
function step(from: string[], to: string[], imageSrc: string | null, steps: number) {
    const start = from.length - Math.min(steps, from.length);
    const passed = from.slice(start + 1).reverse();
    return {
        imageSrc: from[start],
        from: from.slice(0, start),
        // Undo after Remove image has no current image to keep.
        to: imageSrc ? [...to, imageSrc, ...passed] : [...to, ...passed],
    };
}

/** `state` with `change` applied to every list of steps, the same lists when nothing changes. */
function mapSteps(
    state: ImageHistoryState,
    change: (list: string[]) => string[]
): ImageHistoryState {
    const { removed } = state;
    return {
        ...state,
        past: change(state.past),
        future: change(state.future),
        removed: removed && {
            ...removed,
            past: change(removed.past),
            future: change(removed.future),
        },
    };
}

export function imageHistoryReducer(
    state: ImageHistoryState,
    action: ImageHistoryAction
): ImageHistoryState {
    const { imageSrc, past, future, removed } = state;
    switch (action.type) {
        case 'set':
            return {
                imageSrc: action.next,
                // Never the same entry twice in a row.
                past:
                    action.pushHistory && imageSrc && past[past.length - 1] !== imageSrc
                        ? [...past, imageSrc]
                        : past,
                future: [],
                removed: null,
            };
        case 'undo': {
            if (past.length === 0 || action.steps < 1) return state;
            const moved = step(past, future, imageSrc, action.steps);
            return {
                imageSrc: moved.imageSrc,
                past: moved.from,
                future: moved.to,
                removed: null,
            };
        }
        case 'redo': {
            if (future.length === 0 || action.steps < 1) return state;
            const moved = step(future, past, imageSrc, action.steps);
            return {
                imageSrc: moved.imageSrc,
                past: moved.to,
                future: moved.from,
                removed: null,
            };
        }
        case 'clear':
            return {
                imageSrc: null,
                past,
                future: action.forget.size
                    ? future.filter((src) => !action.forget.has(src))
                    : future,
                removed: imageSrc ? { imageSrc, past, future } : null,
            };
        case 'restoreRemoved':
            return removed ? { ...removed, removed: null } : state;
        case 'forgetRemoved':
            return removed ? { ...state, removed: null } : state;
        case 'load':
            return {
                imageSrc: action.imageSrc,
                past: action.past,
                future: action.future,
                removed: null,
            };
        case 'replaceEntries': {
            const { replacements } = action;
            return mapSteps(state, (list) =>
                list.some((src) => replacements.has(src))
                    ? list.map((src) => replacements.get(src) ?? src)
                    : list
            );
        }
        case 'removeEntries': {
            const { entries } = action;
            return mapSteps(state, (list) =>
                list.some((src) => entries.has(src))
                    ? list.filter((src) => !entries.has(src))
                    : list
            );
        }
    }
}
