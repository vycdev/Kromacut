import { STORAGE_KEYS } from './storageKeys.ts';
import { readJsonStorage, writeJsonStorage } from './storedPreference.ts';

const KEY = STORAGE_KEYS.collapsedGroups;

export function loadCollapsedGroups(): Record<string, boolean> {
    const parsed = readJsonStorage(KEY);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {};
    const groups: Record<string, boolean> = {};
    for (const [id, collapsed] of Object.entries(parsed)) {
        if (typeof collapsed === 'boolean') groups[id] = collapsed;
    }
    return groups;
}

export function isGroupCollapsed(id: string): boolean {
    return loadCollapsedGroups()[id] === true;
}

export function setGroupCollapsed(id: string, collapsed: boolean): void {
    const groups = loadCollapsedGroups();
    if (collapsed) {
        groups[id] = true;
    } else {
        delete groups[id];
    }
    // Storage unavailable: the in-memory React state still tracks the session.
    writeJsonStorage(KEY, groups);
}
