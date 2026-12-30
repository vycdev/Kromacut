import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { fingerprintJson } from '../src/lib/fingerprint.ts';

/** The plain definition: 64-bit FNV-1a over the UTF-16 code units of the whole JSON text. */
function referenceFingerprint(prefix: string, value: unknown): string {
    let hash = 0xcbf29ce484222325n;
    for (const unit of unitsOf(JSON.stringify(value))) {
        hash = BigInt.asUintN(64, (hash ^ BigInt(unit)) * 0x100000001b3n);
    }
    return `${prefix}-${hash.toString(16).padStart(16, '0')}`;
}

function* unitsOf(text: string): Generator<number> {
    for (let index = 0; index < text.length; index++) yield text.charCodeAt(index);
}

function assertSameFingerprint(value: unknown, message?: string): void {
    assert.equal(fingerprintJson('x', value), referenceFingerprint('x', value), message);
}

function seededRandom(seed: number): () => number {
    let state = seed;
    return () => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return state / 0x100000000;
    };
}

/** Plan and palette ids are saved in projects, so these must never change. */
test('fingerprints keep the values that are already saved', () => {
    const golden: Array<[unknown, string]> = [
        ['', '07cc7607b4949e25'],
        [null, '5b9bc4ba528108e4'],
        [[], '09612b07b5ecb5a5'],
        [{}, '08f44b07b5901a25'],
        ['Kromacut', 'a9bdd45c51ca6dd1'],
        ['é€😀', '515ffd00939336fd'],
        ['\ud800', '7e204daf27ad4f4c'],
        [{ hex: '#ff8800', count: 12, share: 0.1 }, '5dbdc1dcd316ab7b'],
        [Array.from({ length: 5000 }, (_, index) => ({ index })), '70c66bb2306e8793'],
    ];
    for (const [value, hash] of golden) {
        assert.equal(fingerprintJson('x', value), `x-${hash}`);
    }
});

test('every UTF-16 code unit hashes like the 64-bit definition', () => {
    for (let unit = 0; unit < 0x10000; unit++) {
        const text = String.fromCharCode(unit);
        if (fingerprintJson('x', text) !== referenceFingerprint('x', text)) {
            assert.fail(`code unit ${unit} differs`);
        }
    }
    const all = Array.from({ length: 0x10000 }, (_, unit) => String.fromCharCode(unit)).join('');
    assertSameFingerprint(all);
});

test('random text hashes like the 64-bit definition', () => {
    const random = seededRandom(449);
    for (let run = 0; run < 20_000; run++) {
        const range = run % 2 ? 0x10000 : 0x80;
        const text = Array.from({ length: Math.floor(random() * 40) }, () =>
            String.fromCharCode(Math.floor(random() * range))
        ).join('');
        assertSameFingerprint(text);
    }
});

test('long lists hash like their whole JSON text', () => {
    const holes: unknown[] = [];
    holes[1300] = 'last';
    const items: unknown[] = [0, -0, NaN, undefined, null, '], [', { a: undefined }, [], () => 1];
    for (const length of [511, 512, 513, 1024, 1025, 1537]) {
        const list = Array.from({ length }, (_, index) => items[index % items.length]);
        assertSameFingerprint(list, `list of ${length}`);
        assertSameFingerprint({ list }, `only member, ${length}`);
        assertSameFingerprint(
            { skipped: undefined, before: 1, list, 'a "key"': list, also: () => 1, 7: { list } },
            `one of several members, ${length}`
        );
        assertSameFingerprint([list, { list }], `inside a short list, ${length}`);
    }
    assertSameFingerprint(holes);
    assertSameFingerprint({ holes, last: undefined });
    assertSameFingerprint({ list: holes, toJSON: () => 'something else' });
});

test('a plan with many colors is never one long text', () => {
    const targetMappings = Array.from({ length: 40_000 }, (_, index) => ({
        id: `target-${index}`,
        targetLab: [index / 7, index / 11, index / 13],
    }));
    const plan = { schemaVersion: 1, targetMappings, totalHeight: 2.4 };
    const whole = JSON.stringify(plan).length;
    const stringify = JSON.stringify;
    let longest = 0;
    let total = 0;
    const spy = mock.method(JSON, 'stringify', (value: unknown) => {
        const text = stringify(value);
        longest = Math.max(longest, text.length);
        total += text.length;
        return text;
    });
    const actual = fingerprintJson('x', plan);
    spy.mock.restore();

    assert.equal(actual, referenceFingerprint('x', plan));
    assert.ok(longest < whole / 50, `longest text ${longest} of ${whole}`);
    assert.ok(total < whole * 1.01, `texts add up to ${total} of ${whole}`);
});

test('hashing does not go back to one BigInt per character', () => {
    const { BigInt: original } = globalThis;
    let calls = 0;
    globalThis.BigInt = new Proxy(original, {
        apply(target, self, args) {
            calls++;
            return Reflect.apply(target, self, args);
        },
    });
    try {
        fingerprintJson('x', 'some text that is long enough to notice');
    } finally {
        globalThis.BigInt = original;
    }
    assert.equal(calls, 0);
});
