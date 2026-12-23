import { STORAGE_KEYS } from './storageKeys.ts';
import { readJsonStorage, writeJsonStorage } from './storedPreference.ts';

/** How many colors the pickers remember: one row of chips. */
export const RECENT_COLOR_LIMIT = 8;

/** `#rrggbb` for a complete hex color, or null while it is still being typed. */
export function completeHexColor(value: string): string | null {
    const digits = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim())?.[1].toLowerCase();
    if (!digits) return null;
    return `#${digits.length === 3 ? digits.replace(/./g, '$&$&') : digits}`;
}

/** `colors` with `color` moved or added to the front, without repeats. */
export function withRecentColor(colors: readonly string[], color: string): string[] {
    const hex = completeHexColor(color);
    if (!hex) return [...colors];
    return [hex, ...colors.filter((other) => other !== hex)].slice(0, RECENT_COLOR_LIMIT);
}

/** The colors used last in any picker, newest first. */
export function loadRecentColors(): string[] {
    const stored = readJsonStorage(STORAGE_KEYS.recentColors);
    if (!Array.isArray(stored)) return [];
    return stored.reduceRight<string[]>(
        (colors, color) => (typeof color === 'string' ? withRecentColor(colors, color) : colors),
        []
    );
}

export function rememberColor(color: string): void {
    if (completeHexColor(color)) {
        writeJsonStorage(STORAGE_KEYS.recentColors, withRecentColor(loadRecentColors(), color));
    }
}
