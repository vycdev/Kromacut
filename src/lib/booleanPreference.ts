/**
 * Persisted boolean preference backed by localStorage that notifies same-tab
 * listeners via a CustomEvent and other tabs via the browser storage event.
 */
export function createBooleanPreference(
    storageKey: string,
    changedEvent: string,
    defaultValue = false
) {
    const get = (): boolean => {
        try {
            const raw = globalThis.localStorage?.getItem(storageKey);
            return defaultValue ? raw !== 'false' : raw === 'true';
        } catch {
            return defaultValue;
        }
    };

    const save = (enabled: boolean): void => {
        try {
            globalThis.localStorage?.setItem(storageKey, String(enabled));
        } catch {
            // Same-tab listeners still receive the new value when storage is blocked.
        }
        if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent<boolean>(changedEvent, { detail: enabled }));
        }
    };

    const subscribe = (onChange: (enabled: boolean) => void): (() => void) => {
        if (typeof window === 'undefined') return () => {};
        const handlePreferenceChange = (event: Event) => {
            const detail = (event as CustomEvent<boolean>).detail;
            onChange(typeof detail === 'boolean' ? detail : get());
        };
        const handleStorageChange = (event: StorageEvent) => {
            if (event.key === storageKey) onChange(get());
        };
        window.addEventListener(changedEvent, handlePreferenceChange);
        window.addEventListener('storage', handleStorageChange);
        return () => {
            window.removeEventListener(changedEvent, handlePreferenceChange);
            window.removeEventListener('storage', handleStorageChange);
        };
    };

    return { get, save, subscribe };
}
