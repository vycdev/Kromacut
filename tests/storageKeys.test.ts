import assert from 'node:assert/strict';
import test from 'node:test';

import { STORAGE_KEYS } from '../src/lib/storageKeys.ts';
import { AUTOPAINT_STORAGE_KEY } from '../src/lib/autoPaintStorage.ts';
import { PRINT_SETTINGS_STORAGE_KEY } from '../src/lib/printSettingsStorage.ts';
import {
    PROFILES_MOVED_KEY,
    PROFILES_SOURCE_KEY,
    PROFILES_STORAGE_KEY,
} from '../src/lib/profileStorage.ts';
import { LANGUAGE_STORAGE_KEY } from '../src/lib/languagePreferences.ts';
import { THEME_STORAGE_KEY } from '../src/lib/theme.ts';

test('every storage key is distinct', () => {
    const keys = Object.values(STORAGE_KEYS);
    assert.equal(new Set(keys).size, keys.length);
});

test('stored keys keep the names earlier releases wrote', () => {
    // Renaming one of these loses user data unless a migration moves it.
    assert.equal(AUTOPAINT_STORAGE_KEY, 'kromacut.autopaint.v1');
    assert.equal(PRINT_SETTINGS_STORAGE_KEY, 'kromacut:3d-print-settings');
    assert.equal(PROFILES_STORAGE_KEY, 'kromacut.autopaint.profiles');
    assert.equal(PROFILES_MOVED_KEY, 'kromacut.autopaint.profilesInIndexedDB');
    assert.equal(PROFILES_SOURCE_KEY, 'kromacut.autopaint.profiles.source');
    assert.equal(STORAGE_KEYS.palettes, 'kromacut.palettes');
    assert.equal(STORAGE_KEYS.palettesSelected, 'kromacut.palettes.selected');
    assert.equal(STORAGE_KEYS.palettesSelectedIds, 'kromacut.palettes.selectedIds');
    assert.equal(LANGUAGE_STORAGE_KEY, 'kromacut.language.v1');
    assert.equal(STORAGE_KEYS.language, LANGUAGE_STORAGE_KEY);
    assert.equal(THEME_STORAGE_KEY, 'theme');
});
