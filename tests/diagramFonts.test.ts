import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import {
    createDiagramFonts,
    diagramText,
    readDiagramFont,
    type DiagramFont,
} from '../scripts/shrink-diagram-font.mjs';
import { selectDiagramFontFaces } from '../src/lib/docs/diagramFonts.ts';
import { localizeDiagramSvg } from '../src/lib/docs/diagramLocalization.ts';
import { SUPPORTED_LANGUAGES } from '../src/lib/languagePreferences.ts';

const root = join(import.meta.dirname, '..');
const read = (path: string) => readFileSync(join(root, path));
const stylesheet = read('src/styles/language-fonts.css').toString();
const readFont = (url: string) => read(`public${url}`);
const whole = new Map<string, DiagramFont>();
function wholeFont(url: string) {
    if (!whole.has(url)) whole.set(url, readDiagramFont(readFont(url)));
    return whole.get(url)!;
}
const table = (font: DiagramFont, tag: string) => font.tables.find((entry) => entry.tag === tag)!;

/** How the outline of a glyph changes with the weight, or nothing. */
function variation(font: DiagramFont, glyph: number) {
    const { data } = table(font, 'gvar');
    const long = (data.readUInt16BE(14) & 1) !== 0;
    const at = (index: number) =>
        data.readUInt32BE(16) +
        (long ? data.readUInt32BE(20 + index * 4) : data.readUInt16BE(20 + index * 2) * 2);
    return data.subarray(at(glyph), at(glyph + 1));
}

test('translated diagrams carry only the fonts and outlines their text needs, unchanged', () => {
    const fontsFor = createDiagramFonts(stylesheet, readFont);
    // Every sixteenth diagram is enough to meet each script.
    const files = readdirSync(join(root, 'src/assets/diagrams'))
        .filter((file) => file.endsWith('.svg'))
        .filter((_, index) => index % 16 === 1);
    for (const { code } of SUPPORTED_LANGUAGES) {
        if (code === 'en') continue;
        const catalog = JSON.parse(read(`src/locales/${code}/diagrams.json`).toString());
        for (const file of files) {
            const name = file.slice(0, -4);
            const label: string = `${code}/${name}`;
            const template = read(`src/assets/diagrams/${file}`).toString();
            const svg = localizeDiagramSvg(template, catalog[name], code, '', name);
            const text = diagramText(svg);
            const css = fontsFor(code, svg);
            const faces = selectDiagramFontFaces(stylesheet, code, text);
            const fonts = new Map<string, DiagramFont>();
            for (const [, data] of css.matchAll(/url\(data:font\/woff2;base64,([^)]+)\)/g)) {
                const small = readDiagramFont(Buffer.from(data, 'base64'));
                const face = faces.find(({ url }) =>
                    table(small, 'cmap').data.equals(table(wholeFont(url), 'cmap').data)
                );
                assert.ok(face, `${label}: unknown font`);
                fonts.set(face.url, small);
            }
            // Letters with marks can also be drawn from their parts.
            const used = new Set<string>();
            for (const character of new Set(text + text.normalize('NFD') + text.normalize('NFC'))) {
                // Of several rules for a character, browsers take the last one that can draw it.
                const face = selectDiagramFontFaces(stylesheet, code, character).findLast(
                    ({ url }) => wholeFont(url).has(character)
                );
                if (!face) continue;
                used.add(face.url);
                if (text.includes(character))
                    assert.ok(fonts.get(face.url)?.has(character), `${label}: ${character}`);
            }
            for (const [url, small] of fonts) {
                const font = wholeFont(url);
                assert.ok(
                    [...text].some((character) => small.has(character)),
                    `${label}: ${url} draws none of the text`
                );
                assert.ok(used.has(url), `${label}: ${url} is never used`);
                for (const entry of font.tables) {
                    if (entry.tag === 'glyf' || entry.tag === 'gvar') continue;
                    assert.deepEqual(table(small, entry.tag).data, entry.data, `${label}: ${url}`);
                }
                const kept = font.glyphsFor(text);
                assert.equal(small.outlines.length, font.outlines.length);
                font.outlines.forEach((outline, glyph) => {
                    const { parts } = small.outlines[glyph];
                    if (kept.has(glyph)) {
                        assert.deepEqual(parts, outline.parts, `${label}: ${url} ${glyph}`);
                        assert.deepEqual(variation(small, glyph), variation(font, glyph));
                    } else {
                        assert.equal(Buffer.concat(parts).length, 2, `${label}: ${url} ${glyph}`);
                        assert.equal(variation(small, glyph).length, 0);
                    }
                });
            }
            // The largest diagram of all has 0.2 MB. With whole fonts it had 1.3 MB.
            assert.ok(css.length < 300_000, `${label}: ${css.length} bytes of fonts`);
        }
    }
});

test('a shrunk font keeps the joined letters of Bengali and Hindi', () => {
    for (const [language, letters] of [
        ['bn', 'ক্ষ'],
        ['hi', 'क्ष'],
    ]) {
        const face = selectDiagramFontFaces(stylesheet, language, letters).at(-1)!;
        const font = wholeFont(face.url);
        const always = font.glyphsFor('');
        const joined = [...font.glyphsFor(letters)].filter((glyph) => !always.has(glyph));
        assert.ok(joined.length > letters.length, language);
        const small = readDiagramFont(font.shrinkTo(letters));
        for (const glyph of joined)
            assert.deepEqual(small.outlines[glyph].parts, font.outlines[glyph].parts, language);
    }
});
