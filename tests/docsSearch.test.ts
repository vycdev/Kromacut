import assert from 'node:assert/strict';
import test from 'node:test';
import {
    createDocSearchIndex,
    docSections,
    highlightTerms,
    searchDocs,
    searchTerms,
} from '../src/lib/docs/search.ts';
import { SUPPORTED_LANGUAGES, type AppLanguage } from '../src/lib/languagePreferences.ts';
import type { DocRecord, MarkdownBlock } from '../src/types/docs.ts';
import { withViteTestServer } from './helpers/viteModule.ts';

const heading = (depth: number, id: string, text: string): MarkdownBlock => ({
    type: 'heading',
    depth,
    id,
    text,
    children: [{ type: 'text', value: text }],
});
const paragraph = (value: string): MarkdownBlock => ({
    type: 'paragraph',
    children: [{ type: 'text', value }],
});
const doc = (slug: string, title: string, blocks: MarkdownBlock[]): DocRecord => ({
    meta: { slug, title, order: 1, sourcePath: `./${slug}.md` },
    content: '',
    blocks,
    toc: [],
});

const guides = [
    doc('printing', 'Printing', [
        heading(1, 'printing', 'Printing'),
        paragraph('Match the nozzle in your slicer.'),
        heading(2, 'line-width', 'Line width'),
        {
            type: 'table',
            headers: [[{ type: 'text', value: 'Setting' }]],
            rows: [[[{ type: 'strong', children: [{ type: 'text', value: 'Wall loops' }] }]]],
        },
    ]),
    doc('nozzles', 'Nozzles', [
        heading(1, 'nozzles', 'Nozzle sizes'),
        paragraph('A smaller one prints finer lines.'),
        heading(2, 'faerben', 'Flächen färben'),
        paragraph(`${'Text '.repeat(40)}bis zur Düse am Ende.`),
    ]),
];
const index = createDocSearchIndex(guides);
const found = (query: string) =>
    searchDocs(index, query).map(({ section }) => `${section.docSlug}#${section.headingSlug}`);

test('guides split into sections at their headings, with table text', () => {
    assert.deepEqual(
        docSections(guides[0]).map(({ title, text }) => [title, text]),
        [
            ['Printing', 'Match the nozzle in your slicer.'],
            ['Line width', 'Setting Wall loops'],
        ]
    );
});

test('a match in a heading comes before one in the text, and every word must match', () => {
    assert.deepEqual(found('nozzle'), ['nozzles#nozzles', 'printing#printing']);
    assert.deepEqual(found('NOZZLE slicer'), ['printing#printing']);
    assert.deepEqual(found('wall loops'), ['printing#line-width']);
    assert.deepEqual(found('missing'), []);
    assert.deepEqual(found('   '), []);
});

test('search ignores case and accents, and quotes the text around a match', () => {
    assert.deepEqual(found('farben'), ['nozzles#faerben']);
    const [result] = searchDocs(index, 'duse');
    assert.match(result.excerpt, /^…Text .*bis zur Düse am Ende\.$/);
    assert.ok(result.excerpt.length < 120);
});

test('highlighting marks the original text of accented and composed characters', () => {
    const pieces = (text: string, query: string) =>
        highlightTerms(text, searchTerms(query))
            .filter(({ match }) => match)
            .map((piece) => piece.text);
    assert.deepEqual(pieces('Die Düse, eine DÜSE', 'duse'), ['Düse', 'DÜSE']);
    assert.deepEqual(pieces('über', 'uber'), ['über']);
    assert.deepEqual(pieces('印刷のレイヤー高さ', 'レイヤー'), ['レイヤー']);
    assert.deepEqual(pieces('परत की ऊँचाई', 'परत'), ['परत']);
    assert.equal(
        highlightTerms('Any text', ['x', 't'])
            .map((piece) => piece.text)
            .join(''),
        'Any text'
    );
});

test('searching translated guides loads their text and no diagram', async (context) => {
    const network = context.mock.method(globalThis, 'fetch', () => assert.fail('fetched a file'));
    const blobs = context.mock.method(URL, 'createObjectURL', () => assert.fail('built a diagram'));
    await withViteTestServer(async (server) => {
        const { docs, loadTranslatedDoc } = (await server.ssrLoadModule('/src/docs/index.ts')) as {
            docs: DocRecord[];
            loadTranslatedDoc: (language: AppLanguage, slug: string) => Promise<DocRecord>;
        };
        for (const { code } of SUPPORTED_LANGUAGES) {
            const guides = await Promise.all(
                docs.map((guide) => loadTranslatedDoc(code, guide.meta.slug))
            );
            const { sections } = createDocSearchIndex(guides);
            assert.deepEqual(
                sections.map(({ section }) => [section.docSlug, section.headingSlug]),
                docs.flatMap(docSections).map((section) => [section.docSlug, section.headingSlug]),
                code
            );
        }
        const loaded = [...server.moduleGraph.idToModuleMap.keys()];
        assert.deepEqual(
            loaded.filter((id) => /diagrams\/.*\.svg|language-fonts/.test(id)),
            []
        );
    });
    assert.equal(network.mock.callCount() + blobs.mock.callCount(), 0);
});
