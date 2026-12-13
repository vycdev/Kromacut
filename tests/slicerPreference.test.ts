import assert from 'node:assert/strict';
import { testWithStorage } from './helpers/memoryStorage.ts';
import {
    SLICER_PREFERENCE_STORAGE_KEY,
    loadSlicerPreference,
    saveSlicerPreference,
} from '../src/lib/slicerPreference.ts';

const orca = { name: 'Orca Slicer', path: '/Applications/OrcaSlicer.app' };

testWithStorage('no slicer is saved by default, so Open in Slicer asks', () => {
    assert.equal(loadSlicerPreference(), null);
});

testWithStorage('the system default and specific slicers round-trip', () => {
    saveSlicerPreference({ kind: 'system' });
    assert.deepEqual(loadSlicerPreference(), { kind: 'system' });
    assert.deepEqual(JSON.parse(localStorage.getItem(SLICER_PREFERENCE_STORAGE_KEY)!), {
        kind: 'system',
    });

    saveSlicerPreference({ kind: 'app', app: orca });
    assert.deepEqual(loadSlicerPreference(), { kind: 'app', app: orca });
    assert.deepEqual(JSON.parse(localStorage.getItem(SLICER_PREFERENCE_STORAGE_KEY)!), {
        kind: 'app',
        app: orca,
    });
});

testWithStorage('only the slicer name and path are stored', () => {
    saveSlicerPreference({ kind: 'app', app: { ...orca, extra: true } as typeof orca });
    assert.deepEqual(JSON.parse(localStorage.getItem(SLICER_PREFERENCE_STORAGE_KEY)!), {
        kind: 'app',
        app: orca,
    });
});

testWithStorage('forgetting the slicer removes the stored value', () => {
    saveSlicerPreference({ kind: 'app', app: orca });
    saveSlicerPreference(null);
    assert.equal(localStorage.getItem(SLICER_PREFERENCE_STORAGE_KEY), null);
    assert.equal(loadSlicerPreference(), null);
});

testWithStorage('unreadable stored values fall back to asking', () => {
    for (const raw of [
        'not json',
        'null',
        '"system"',
        '{}',
        '{"kind":"other"}',
        '{"kind":"app"}',
        '{"kind":"app","app":null}',
        '{"kind":"app","app":{"name":"Orca Slicer"}}',
        '{"kind":"app","app":{"name":"","path":"/Applications/OrcaSlicer.app"}}',
        '{"kind":"app","app":{"name":"Orca Slicer","path":42}}',
    ]) {
        localStorage.clear();
        localStorage.setItem(SLICER_PREFERENCE_STORAGE_KEY, raw);
        assert.equal(loadSlicerPreference(), null, raw);
    }
});

testWithStorage('blocked storage keeps the app working', (storage) => {
    for (const method of ['getItem', 'setItem', 'removeItem'] as const) {
        storage[method] = () => {
            throw new Error('blocked');
        };
    }
    assert.equal(loadSlicerPreference(), null);
    assert.doesNotThrow(() => saveSlicerPreference({ kind: 'system' }));
    assert.doesNotThrow(() => saveSlicerPreference(null));
});
