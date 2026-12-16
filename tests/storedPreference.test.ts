import assert from 'node:assert/strict';
import test from 'node:test';

import {
    createEnumPreference,
    readJsonStorage,
    readStorage,
    removeStorage,
    writeJsonStorage,
    writeStorage,
} from '../src/lib/storedPreference.ts';
import { testWithStorage } from './helpers/memoryStorage.ts';

function withLocalStorage(descriptor: PropertyDescriptor, run: () => void) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, ...descriptor });
    try {
        run();
    } finally {
        if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
        else Reflect.deleteProperty(globalThis, 'localStorage');
    }
}

testWithStorage('values and JSON round-trip, and unreadable JSON reads as nothing', (storage) => {
    assert.equal(readStorage('k'), null);
    assert.equal(writeStorage('k', 'v'), true);
    assert.equal(readStorage('k'), 'v');
    assert.equal(writeJsonStorage('j', { a: [1, 2] }), true);
    assert.deepEqual(readJsonStorage('j'), { a: [1, 2] });
    assert.equal(readJsonStorage('missing'), undefined);
    storage.setItem('bad', '{not json');
    assert.equal(readJsonStorage('bad'), undefined);
    assert.equal(removeStorage('k'), true);
    assert.equal(readStorage('k'), null);
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    assert.equal(writeJsonStorage('cyclic', cyclic), false);
});

test('missing or blocked storage falls back without throwing', () => {
    withLocalStorage({ value: undefined }, () => {
        assert.equal(readStorage('k'), null);
        assert.equal(writeStorage('k', 'v'), false);
        assert.equal(removeStorage('k'), false);
    });
    withLocalStorage(
        {
            get() {
                throw new Error('SecurityError');
            },
        },
        () => {
            assert.equal(readStorage('k'), null);
            assert.equal(readJsonStorage('k'), undefined);
            assert.equal(writeStorage('k', 'v'), false);
        }
    );
    withLocalStorage(
        {
            value: {
                getItem: () => {
                    throw new Error('denied');
                },
                setItem: () => {
                    throw new Error('QuotaExceededError');
                },
                removeItem: () => {
                    throw new Error('denied');
                },
            },
        },
        () => {
            assert.equal(readStorage('k'), null);
            assert.equal(writeStorage('k', 'v'), false);
            assert.equal(removeStorage('k'), false);
        }
    );
});

testWithStorage('an enum preference reads only its known values', (storage) => {
    const mode = createEnumPreference('mode', ['a', 'b'] as const, 'a');
    assert.equal(mode.load(), 'a');
    mode.save('b');
    assert.equal(storage.getItem('mode'), 'b');
    assert.equal(mode.load(), 'b');
    storage.setItem('mode', 'c');
    assert.equal(mode.load(), 'a');

    const guarded = createEnumPreference(
        'guarded',
        (value): value is 'x' | 'y' => value === 'x' || value === 'y',
        'y'
    );
    storage.setItem('guarded', 'x');
    assert.equal(guarded.load(), 'x');
    storage.setItem('guarded', 'z');
    assert.equal(guarded.load(), 'y');
});
