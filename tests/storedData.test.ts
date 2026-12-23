import assert from 'node:assert/strict';
import test from 'node:test';

import { finishRequestedDeletion, kromacutKeys } from '../src/lib/storedData.ts';
import { STORAGE_KEYS } from '../src/lib/storageKeys.ts';
import { createMemoryStorage, testWithStorage } from './helpers/memoryStorage.ts';

const foreign = { 'other-app.theme': 'x', themes: 'x', 'my.kromacut.copy': 'x', kromacutish: 'x' };

test('Kromacut owns every listed key and older ones under its prefix, and nothing else', () => {
    const listed = Object.values(STORAGE_KEYS);
    const storage = createMemoryStorage({
        ...foreign,
        ...Object.fromEntries(
            [...listed, 'kromacut.old.v0', 'kromacut:old'].map((key) => [key, '1'])
        ),
    });
    assert.deepEqual(
        kromacutKeys(storage).sort(),
        [...listed, 'kromacut.old.v0', 'kromacut:old'].sort()
    );
});

testWithStorage('a start only deletes when this tab asked for it', async (storage) => {
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
    const session = createMemoryStorage();
    Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: session });
    try {
        storage.setItem(STORAGE_KEYS.palettes, '[]');
        storage.setItem('other-app.theme', 'x');
        await finishRequestedDeletion();
        assert.equal(storage.getItem(STORAGE_KEYS.palettes), '[]');

        session.setItem('kromacut.deleteStoredData', '1');
        const done = finishRequestedDeletion();
        // Before anything else of the start reads it.
        assert.equal(storage.getItem(STORAGE_KEYS.palettes), null);
        await done;
        assert.equal(storage.getItem('other-app.theme'), 'x');
        assert.equal(session.length, 0);
    } finally {
        if (previous) Object.defineProperty(globalThis, 'sessionStorage', previous);
        else delete (globalThis as { sessionStorage?: Storage }).sessionStorage;
    }
});
