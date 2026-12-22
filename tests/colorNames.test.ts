import assert from 'node:assert/strict';
import test from 'node:test';

import { COLOR_NAME_REFERENCES, colorNameKey } from '../src/lib/colorNames.ts';
import { filamentDisplayName } from '../src/lib/filamentNames.ts';

test('every reference color gets its own name', () => {
    for (const [key, hexes] of Object.entries(COLOR_NAME_REFERENCES)) {
        for (const hex of hexes) assert.equal(colorNameKey(hex), key, hex);
    }
});

test('common filament colors get the name a person would use', () => {
    const expected = {
        '#787453': 'olive',
        '#8b7658': 'mocha',
        '#c8c1aa': 'sand',
        '#111111': 'black',
        '#F4F4F4': 'white',
        '#808080': 'gray',
        '#ff0000': 'red',
        '#00ff00': 'lime',
        '#0000ff': 'blue',
        '#0a2989': 'navy',
        '#00ae42': 'green',
        '#fff': 'white',
        // Muted photo colors that sit near olive.
        '#534936': 'darkBrown',
        '#475e14': 'darkGreen',
        '#67832b': 'green',
    };
    for (const [hex, key] of Object.entries(expected)) assert.equal(colorNameKey(hex), key, hex);
    assert.equal(colorNameKey('not a color'), null);
});

test('a filament without a name shows the suggestion, never replacing a real name', () => {
    assert.equal(filamentDisplayName({ color: '#787453' }), 'Olive');
    assert.equal(filamentDisplayName({ color: '#787453', name: '  ' }), 'Olive');
    assert.equal(filamentDisplayName({ color: '#787453', name: 'Army PLA' }), 'Army PLA');
    assert.equal(filamentDisplayName({ color: 'transparent' }), 'transparent');
});
