import type { DocRecord, MarkdownBlock, MarkdownInlineNode } from '../../types/docs.ts';

/** One part of a guide: a heading with the text under it, up to the next heading. */
export interface DocSection {
    docSlug: string;
    docTitle: string;
    /** Missing for the text before a guide's first heading. */
    headingSlug?: string;
    title: string;
    text: string;
}

export interface DocSearchResult {
    section: DocSection;
    /** Text around the first match, or the start of the section. */
    excerpt: string;
}

const EXCERPT_BEFORE = 32;
const EXCERPT_LENGTH = 110;

function inlineText(nodes: MarkdownInlineNode[]): string {
    return nodes
        .map((node) => {
            if ('children' in node) return inlineText(node.children);
            return node.type === 'image' ? '' : node.value;
        })
        .join('');
}

function blockText(block: MarkdownBlock): string {
    switch (block.type) {
        case 'heading':
        case 'paragraph':
            return inlineText(block.children);
        case 'blockquote':
            return block.blocks.map(blockText).join(' ');
        case 'list':
            return block.items
                .map((item) => [inlineText(item.children), ...item.nested.map(blockText)].join(' '))
                .join(' ');
        case 'table':
            return [block.headers, ...block.rows]
                .map((row) => row.map(inlineText).join(' · '))
                .join(' ');
        case 'code':
            return block.value;
        case 'hr':
            return '';
    }
}

/** Splits a guide into its searchable sections, in reading order. */
export function docSections(doc: DocRecord): DocSection[] {
    const sections: DocSection[] = [];
    const base = { docSlug: doc.meta.slug, docTitle: doc.meta.title };
    let current: DocSection = { ...base, title: doc.meta.title, text: '' };
    for (const block of doc.blocks) {
        if (block.type === 'heading') {
            if (current.headingSlug || current.text) sections.push(current);
            current = { ...base, headingSlug: block.id, title: block.text, text: '' };
            continue;
        }
        const text = blockText(block).replace(/\s+/g, ' ').trim();
        if (text) current.text += (current.text ? ' ' : '') + text;
    }
    if (current.headingSlug || current.text) sections.push(current);
    return sections;
}

/**
 * Lowercase without accents, so "farbe" finds "Färben" and "couleur" finds any case. `offsets`
 * maps each character back to the source, as folding can change the length.
 */
export function fold(source: string): { text: string; offsets: number[] } {
    let text = '';
    const offsets: number[] = [];
    let index = 0;
    for (const character of source) {
        // Only Latin, Greek and Cyrillic accents: other scripts' marks change the word.
        const folded = character
            .normalize('NFKD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase();
        for (let i = 0; i < folded.length; i++) offsets.push(index);
        text += folded;
        index += character.length;
    }
    offsets.push(source.length);
    return { text, offsets };
}

export function searchTerms(query: string): string[] {
    return [...new Set(fold(query).text.split(/\s+/).filter(Boolean))];
}

/** Splits `text` into pieces that do and do not match a term, for highlighting. */
export function highlightTerms(
    text: string,
    terms: readonly string[]
): { text: string; match: boolean }[] {
    const folded = fold(text);
    const marked = new Uint8Array(text.length);
    for (const term of terms) {
        for (let at = folded.text.indexOf(term); at >= 0; ) {
            marked.fill(1, folded.offsets[at], folded.offsets[at + term.length]);
            at = folded.text.indexOf(term, at + term.length);
        }
    }
    const pieces: { text: string; match: boolean }[] = [];
    for (let i = 0; i < text.length; i++) {
        const match = marked[i] === 1;
        const last = pieces.at(-1);
        if (last && last.match === match) last.text += text[i];
        else pieces.push({ text: text[i], match });
    }
    return pieces;
}

function excerptOf(text: string, terms: readonly string[]): string {
    const folded = fold(text);
    const found = terms.map((term) => folded.text.indexOf(term)).filter((at) => at >= 0);
    const first = found.length ? folded.offsets[Math.min(...found)] : 0;
    let start = Math.max(0, first - EXCERPT_BEFORE);
    // Start on a word, when there is one before the match.
    if (start > 0) {
        const space = text.indexOf(' ', start);
        if (space >= 0 && space < first) start = space + 1;
    }
    const end = Math.min(text.length, start + EXCERPT_LENGTH);
    return `${start > 0 ? '…' : ''}${text.slice(start, end).trim()}${end < text.length ? '…' : ''}`;
}

export interface DocSearchIndex {
    sections: { section: DocSection; title: string; doc: string; text: string }[];
}

export function createDocSearchIndex(docs: readonly DocRecord[]): DocSearchIndex {
    return {
        sections: docs.flatMap(docSections).map((section) => ({
            section,
            title: fold(section.title).text,
            doc: fold(section.docTitle).text,
            text: fold(section.text).text,
        })),
    };
}

/**
 * Sections that contain every term, best first: terms in the section's heading count most, then
 * in the guide's title, then in the text. Equal matches keep reading order.
 */
export function searchDocs(index: DocSearchIndex, query: string, limit = 12): DocSearchResult[] {
    const terms = searchTerms(query);
    if (terms.length === 0) return [];
    const matches: { section: DocSection; score: number }[] = [];
    for (const { section, title, doc, text } of index.sections) {
        let score = 0;
        const all = terms.every((term) => {
            const inTitle = title.includes(term);
            const inDoc = doc.includes(term);
            const inText = text.includes(term);
            if (inTitle) score += title.startsWith(term) ? 12 : 10;
            if (inDoc) score += 3;
            if (inText) score += 1;
            // A guide's title alone would list all of its sections.
            return inTitle || inText;
        });
        if (all) matches.push({ section, score });
    }
    return matches
        .sort((a, b) => b.score - a.score)
        .slice(0, limit)
        .map(({ section }) => ({ section, excerpt: excerptOf(section.text, terms) }));
}
