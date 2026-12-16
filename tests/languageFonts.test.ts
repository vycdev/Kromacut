import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
    LANGUAGE_FONT_FAMILIES,
    languageFontStylesheetName,
    selectFontFaceRules,
} from '../src/lib/languageFonts.ts';

const read = (file: string) => readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');
const stylesheet = read('styles/language-fonts.css');
const layout = read('styles/language-layout.css');
const faceCount = (css: string) => css.match(/@font-face/g)?.length ?? 0;
const familiesIn = (css: string) =>
    new Set([...css.matchAll(/font-family:\s*'([^']+)'/g)].map((match) => match[1]));

test('each language loads every vendored family its font stack names', () => {
    for (const rule of layout.matchAll(/:root:lang\(([^)]+)\)\s*\{\s*--font-sans:([^;]+);/g)) {
        const [, language, stack] = rule;
        const named = [...stack.matchAll(/'(Noto[^']+)'/g)].map((match) => match[1]);
        const families = LANGUAGE_FONT_FAMILIES[language as keyof typeof LANGUAGE_FONT_FAMILIES];
        assert.deepEqual([...(families ?? [])].sort(), named.sort(), language);
    }
});

test('language font slices cover the vendored stylesheet without leaking families', () => {
    const covered = new Set<string>();
    for (const [language, families] of Object.entries(LANGUAGE_FONT_FAMILIES)) {
        const slice = selectFontFaceRules(stylesheet, families!);
        assert.ok(faceCount(slice) > 0, language);
        assert.deepEqual([...familiesIn(slice)].sort(), [...families!].sort(), language);
        for (const family of families!) covered.add(family);
    }
    assert.deepEqual([...covered].sort(), [...familiesIn(stylesheet)].sort());
    const all = selectFontFaceRules(stylesheet, [...covered]);
    assert.equal(faceCount(all), faceCount(stylesheet));
    assert.match(all, /^\/\* cyrillic-ext \*\/\n@font-face \{/);
});

test('language font stylesheets are named for the build and the loader', () => {
    const loader = read('i18n.ts');
    for (const language of Object.keys(LANGUAGE_FONT_FAMILIES)) {
        const name = languageFontStylesheetName(language);
        assert.ok(loader.includes(`import('./styles/${name}')`), name);
    }
    assert.equal(selectFontFaceRules(stylesheet, ['Missing']), '');
});
