import assert from 'node:assert/strict';
import test from 'node:test';

import { parsePaletteText } from '../src/lib/paletteText.ts';

const FIVE = ['#264653', '#2A9D8F', '#E9C46A', '#F4A261', '#E76F51'];

test('coolors.co links and exports give their colors in order', () => {
    for (const text of [
        'https://coolors.co/palette/264653-2a9d8f-e9c46a-f4a261-e76f51',
        'https://coolors.co/264653-2a9d8f-e9c46a-f4a261-e76f51',
        '264653,2a9d8f,e9c46a,f4a261,e76f51',
        '--charcoal: #264653ff;\n--persian-green: #2a9d8fff;\n--saffron: #e9c46aff;\n' +
            '--sandy-brown: #f4a261ff;\n--burnt-sienna: #e76f51ff;',
        '["264653","2a9d8f","e9c46a","f4a261","e76f51"]',
    ]) {
        assert.deepEqual(parsePaletteText(text), FIVE, text);
    }
});

test('short codes expand, repeats are dropped, and other text is ignored', () => {
    assert.deepEqual(parsePaletteText('#F80, #ff8800 and #0f08'), ['#FF8800', '#00FF00']);
    // With marked codes in the text, six-digit numbers and hex-like words are not colors.
    assert.deepEqual(parsePaletteText('Order 123456: facade #101820'), ['#101820']);
    assert.deepEqual(parsePaletteText('My palette 2024, abc, #12345'), []);
});
