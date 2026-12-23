import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { ariaCommandKey, ariaRedoKeys, shortcutKeys } from '../src/lib/shortcutKeys.ts';

const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
const onPlatform = (platform: string) =>
    Object.defineProperty(globalThis, 'navigator', { value: { platform }, configurable: true });
const keysOf = (shortcut: string | null) =>
    shortcutKeys({ getAttribute: () => shortcut } as unknown as Element);

afterEach(() => {
    if (original) Object.defineProperty(globalThis, 'navigator', original);
});

test('shortcuts read the way each platform writes them', () => {
    onPlatform('MacIntel');
    assert.deepEqual(keysOf(ariaRedoKeys()), ['⇧', '⌘', 'Z']);
    assert.deepEqual(keysOf(`${ariaCommandKey()}+Z`), ['⌘', 'Z']);
    onPlatform('Win32');
    assert.deepEqual(keysOf(ariaRedoKeys()), ['Ctrl', 'Y']);
    assert.deepEqual(keysOf('B'), ['B']);
    assert.deepEqual(keysOf('Plus'), ['+']);
    assert.deepEqual(keysOf('-'), ['-']);
    assert.deepEqual(keysOf(null), []);
    assert.deepEqual(keysOf('ArrowLeft'), ['←']);
    assert.deepEqual(keysOf('Space'), ['Space']);
});
