import { useCallback, useEffect, useState } from 'react';
import {
    applyResolvedTheme,
    applyThemeMode,
    getStoredThemeMode,
    saveThemeMode,
    subscribeToSystemTheme,
    THEME_STORAGE_KEY,
    type ThemeMode,
} from '@/lib/theme';

/**
 * Manages the persisted theme mode, applies it to the document, and tracks
 * system theme and cross-tab storage updates.
 */
export function useThemeMode() {
    const [themeMode, setThemeMode] = useState<ThemeMode>(() => getStoredThemeMode());

    useEffect(() => {
        applyThemeMode(themeMode);
        if (themeMode !== 'system') return;
        return subscribeToSystemTheme(applyResolvedTheme);
    }, [themeMode]);

    useEffect(() => {
        const handleStorageChange = (event: StorageEvent) => {
            if (event.key === THEME_STORAGE_KEY) {
                setThemeMode(getStoredThemeMode());
            }
        };
        window.addEventListener('storage', handleStorageChange);
        return () => window.removeEventListener('storage', handleStorageChange);
    }, []);

    const setTheme = useCallback((nextThemeMode: ThemeMode) => {
        saveThemeMode(nextThemeMode);
        setThemeMode(nextThemeMode);
    }, []);

    return [themeMode, setTheme] as const;
}

/** Keeps read-only public pages in sync with the stored and system theme. */
export function useSyncTheme() {
    useEffect(() => {
        const syncTheme = () => applyThemeMode(getStoredThemeMode());
        syncTheme();
        const unsubscribe = subscribeToSystemTheme(() => {
            if (getStoredThemeMode() === 'system') syncTheme();
        });
        window.addEventListener('storage', syncTheme);
        return () => {
            unsubscribe();
            window.removeEventListener('storage', syncTheme);
        };
    }, []);
}
