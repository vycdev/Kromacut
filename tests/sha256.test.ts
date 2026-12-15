import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { sha256, sha256Plain } from '../src/lib/sha256.ts';

test('the plain SHA-256 matches Node at every padding boundary', async () => {
    for (const length of [0, 1, 55, 56, 57, 63, 64, 65, 119, 120, 127, 128, 129, 1000, 100_003]) {
        const bytes = new Uint8Array(length).map((_, i) => (i * 31 + 7) & 255);
        const expected = createHash('sha256').update(bytes).digest('hex');
        assert.equal(Buffer.from(sha256Plain(bytes)).toString('hex'), expected, `${length} bytes`);
        // Web Crypto, where present, gives the same digest.
        assert.equal(Buffer.from(await sha256(bytes)).toString('hex'), expected);
    }
});

test('without Web Crypto, as on a plain-HTTP page, the digest is the same', async () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'crypto')!;
    Object.defineProperty(globalThis, 'crypto', { value: {}, configurable: true });
    try {
        const bytes = new TextEncoder().encode('kromacut');
        assert.equal(
            Buffer.from(await sha256(bytes)).toString('hex'),
            createHash('sha256').update(bytes).digest('hex')
        );
    } finally {
        Object.defineProperty(globalThis, 'crypto', original);
    }
});
