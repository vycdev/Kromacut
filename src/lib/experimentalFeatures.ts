export const MULTIPLATE_ENABLED_STORAGE_KEY = 'kromacut:experimental-multiplate';
export const MULTIPLATE_ENABLED_CHANGED_EVENT = 'kromacut:experimental-multiplate-changed';
export const WASM_ENABLED_STORAGE_KEY = 'kromacut:experimental-wasm';
export const WASM_ENABLED_CHANGED_EVENT = 'kromacut:experimental-wasm-changed';

/** A persisted on/off preference that defaults to off and notifies every listener in the app. */
function experimentalFlag(storageKey: string, changedEvent: string) {
    const get = (): boolean => {
        if (typeof window === 'undefined') return false;
        try {
            return window.localStorage.getItem(storageKey) === 'true';
        } catch {
            return false;
        }
    };

    const save = (enabled: boolean) => {
        if (typeof window === 'undefined') return;
        try {
            window.localStorage.setItem(storageKey, String(enabled));
        } catch {
            // The in-session preference should still update if storage is blocked.
        }
        window.dispatchEvent(new CustomEvent<boolean>(changedEvent, { detail: enabled }));
    };

    const subscribe = (onChange: (enabled: boolean) => void) => {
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

const multiPlate = experimentalFlag(
    MULTIPLATE_ENABLED_STORAGE_KEY,
    MULTIPLATE_ENABLED_CHANGED_EVENT
);
export const getMultiPlateEnabled = multiPlate.get;
export const saveMultiPlateEnabled = multiPlate.save;
export const subscribeToMultiPlateEnabled = multiPlate.subscribe;

/** Use WebAssembly kernels for operations that have one; everything else stays JavaScript. */
const wasm = experimentalFlag(WASM_ENABLED_STORAGE_KEY, WASM_ENABLED_CHANGED_EVENT);
export const getWasmEnabled = wasm.get;
export const saveWasmEnabled = wasm.save;
export const subscribeToWasmEnabled = wasm.subscribe;
