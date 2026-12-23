import assert from 'node:assert/strict';
import test from 'node:test';

import { COLOR_NAME_REFERENCES, colorNameKey } from '../src/lib/colorNames.ts';
import { filamentDisplayName, filamentNameForColor } from '../src/lib/filamentNames.ts';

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

test('the layer bar names a color after its filament, unless two filaments share it', () => {
    const filaments = [
        { color: '#787453', name: 'Army PLA' },
        { color: '#000000', name: 'Black PLA' },
        { color: '#000000', name: 'Black PETG' },
    ];
    assert.equal(filamentNameForColor('#787453', filaments), 'Army PLA');
    assert.equal(filamentNameForColor('#000000', filaments), 'Black');
    // Manual mode has image colors only.
    assert.equal(filamentNameForColor('#C8C1AA'), 'Sand');
});
