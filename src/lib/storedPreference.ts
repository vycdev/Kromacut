/**
 * Small preferences kept in local storage. Reads fall back when storage is missing (Node, the
 * CLI), blocked (private modes, sandboxed frames) or holds an unusable value; writes are best
 * effort, so the in-memory choice still holds for the session. Keys live in `storageKeys.ts`.
 * Toggles that other tabs and components follow use `createBooleanPreference`.
 */

function localStorageOrNull(): Storage | null {
    try {
        // Reading `localStorage` itself throws where the browser blocks storage.
        return globalThis.localStorage ?? null;
    } catch {
        return null;
    }
}

/** The text stored under `key`, or null when there is none or storage cannot be read. */
export function readStorage(key: string): string | null {
    try {
        return localStorageOrNull()?.getItem(key) ?? null;
    } catch {
        return null;
    }
}

/** Stores `value` under `key`; false when storage is unavailable or full. */
export function writeStorage(key: string, value: string): boolean {
    try {
        const storage = localStorageOrNull();
        if (!storage) return false;
        storage.setItem(key, value);
        return true;
    } catch {
        return false;
    }
}

/** Forgets `key`; false when storage is unavailable. */
export function removeStorage(key: string): boolean {
    try {
        const storage = localStorageOrNull();
        if (!storage) return false;
        storage.removeItem(key);
        return true;
    } catch {
        return false;
    }
}

/**
 * The JSON value stored under `key`, or undefined when there is none, it is not JSON, or storage
 * cannot be read. Callers validate the shape.
 */
export function readJsonStorage(key: string): unknown {
    const raw = readStorage(key);
    if (raw === null) return undefined;
    try {
        return JSON.parse(raw) as unknown;
    } catch {
        return undefined;
    }
}

/** Stores `value` as JSON under `key`; false when it cannot be stored. */
export function writeJsonStorage(key: string, value: unknown): boolean {
    let raw: string;
    try {
        raw = JSON.stringify(value);
    } catch {
        return false;
    }
    return writeStorage(key, raw);
}

/**
 * A preference stored as one of a fixed set of strings, given as a list or a type guard. An
 * unknown stored value reads as `defaultValue`.
 */
export function createEnumPreference<T extends string>(
    key: string,
    values: readonly T[] | ((value: string | null) => value is T),
    defaultValue: T
) {
    const isValue =
        typeof values === 'function'
            ? values
            : (value: string | null): value is T => values.includes(value as T);
    return {
        load: (): T => {
            const stored = readStorage(key);
            return isValue(stored) ? stored : defaultValue;
        },
        save: (value: T): void => {
            writeStorage(key, value);
        },
    };
}
