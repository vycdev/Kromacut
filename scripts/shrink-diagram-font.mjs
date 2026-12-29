// The translated diagrams carry their fonts inside them, because a browser loads nothing else for a
// picture. Each font file holds the outlines of hundreds of characters, and a diagram uses a few.
// This leaves out the files it never draws with, and empties the outlines it does not use in the
// others. Glyph numbers, widths, kerning and shaping rules stay as they are, so the text that is
// there is laid out and drawn as with the whole files.
import { brotliCompressSync, brotliDecompressSync, constants } from 'node:zlib';
import { selectDiagramFontFaces } from '../src/lib/docs/diagramFonts.ts';

// WOFF2 (https://www.w3.org/TR/WOFF2/) stores the usual table names as their position in this list.
const TABLE_TAGS = (
    'cmap head hhea hmtx maxp name OS/2 post cvt  fpgm glyf loca prep CFF  VORG EBDT EBLC gasp ' +
    'hdmx kern LTSH PCLT VDMX vhea vmtx BASE GDEF GPOS GSUB EBSC JSTF MATH CBDT CBLC COLR CPAL ' +
    'SVG  sbix acnt avar bdat bloc bsln cvar fdsc feat fmtx fvar gvar hsty just lcar mort morx ' +
    'opbd prop trak Zapf Silf Glat Gloc Feat Sill'
).match(/.{4}(?= |$)/g);

/** Reads a buffer from front to back. */
class Reader {
    constructor(bytes, position = 0) {
        this.bytes = bytes;
        this.position = position;
    }
    skip(length) {
        this.position += length;
        if (this.position > this.bytes.length) throw new Error('Unexpected end of font data');
    }
    u8() {
        this.skip(1);
        return this.bytes[this.position - 1];
    }
    u16() {
        this.skip(2);
        return this.bytes.readUInt16BE(this.position - 2);
    }
    u32() {
        this.skip(4);
        return this.bytes.readUInt32BE(this.position - 4);
    }
    base128() {
        let value = 0;
        for (let index = 0; index < 5; index++) {
            const byte = this.u8();
            value = value * 128 + (byte & 127);
            if (byte < 128) return value;
        }
        throw new Error('Invalid length in font data');
    }
    /** WOFF2's 255UInt16. */
    short() {
        const code = this.u8();
        if (code === 253) return this.u16();
        if (code === 254) return this.u8() + 506;
        if (code === 255) return this.u8() + 253;
        return code;
    }
}

function base128(value) {
    const bytes = [value % 128];
    for (let rest = Math.floor(value / 128); rest > 0; rest = Math.floor(rest / 128))
        bytes.unshift((rest % 128) + 128);
    return Buffer.from(bytes);
}

function readTables(woff2) {
    const header = new Reader(woff2);
    if (header.u32() !== 0x774f4632) throw new Error('Not a WOFF2 font');
    if (woff2.toString('latin1', 4, 8) === 'ttcf') throw new Error('Font collections do not work');
    const count = woff2.readUInt16BE(12);
    const compressedSize = woff2.readUInt32BE(20);
    header.position = 48;
    const tables = [];
    for (let index = 0; index < count; index++) {
        const flags = header.u8();
        let tag = TABLE_TAGS[flags & 63];
        if ((flags & 63) === 63) {
            tag = woff2.toString('latin1', header.position, header.position + 4);
            header.skip(4);
        }
        const originalLength = header.base128();
        const version = flags >> 6;
        // Only glyf and loca are transformed when the version is 0.
        const transformed = tag === 'glyf' || tag === 'loca' ? version === 0 : version !== 0;
        const length = transformed ? header.base128() : originalLength;
        tables.push({ tag, flags, originalLength, transformed, length });
    }
    const data = brotliDecompressSync(
        woff2.subarray(header.position, header.position + compressedSize)
    );
    let offset = 0;
    for (const table of tables) table.data = data.subarray(offset, (offset += table.length));
    if (offset !== data.length) throw new Error('Font tables do not fill the font data');
    return tables;
}

function writeTables(woff2, tables) {
    const directory = [];
    for (const { tag, flags, originalLength, transformed, data } of tables) {
        directory.push(Buffer.from([flags]));
        if ((flags & 63) === 63) directory.push(Buffer.from(tag, 'latin1'));
        // Of a transformed table this is the size before the transform, a hint for the reader.
        directory.push(base128(transformed ? originalLength : data.length));
        if (transformed) directory.push(base128(data.length));
    }
    const plain = Buffer.concat(tables.map((table) => table.data));
    const compressed = brotliCompressSync(plain, {
        params: {
            // The slowest setting saves a tenth more and takes most of a minute for all diagrams.
            [constants.BROTLI_PARAM_QUALITY]: 9,
            [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_FONT,
            [constants.BROTLI_PARAM_SIZE_HINT]: plain.length,
        },
    });
    const file = Buffer.concat([woff2.subarray(0, 48), ...directory, compressed]);
    // The length of the file is a multiple of four.
    const padded = Buffer.concat([file, Buffer.alloc(-file.length & 3)]);
    padded.writeUInt32BE(padded.length, 8);
    padded.writeUInt32BE(compressed.length, 20);
    padded.fill(0, 28, 48); // No metadata or private block.
    return padded;
}

/** Character code to glyph number. */
function readCharacterMap(cmap) {
    const map = new Map();
    for (let index = 0; index < cmap.readUInt16BE(2); index++) {
        const at = cmap.readUInt32BE(8 + index * 8);
        const format = cmap.readUInt16BE(at);
        if (format === 4) {
            const segments = cmap.readUInt16BE(at + 6) / 2;
            const column = (number, segment) => at + 14 + (number * segments + segment) * 2;
            for (let segment = 0; segment < segments; segment++) {
                const end = cmap.readUInt16BE(column(0, segment));
                const start = cmap.readUInt16BE(column(1, segment) + 2);
                const delta = cmap.readUInt16BE(column(2, segment) + 2);
                const rangeAt = column(3, segment) + 2;
                const range = cmap.readUInt16BE(rangeAt);
                for (let code = start; code <= end && code < 0xffff; code++) {
                    let glyph = code;
                    if (range) glyph = cmap.readUInt16BE(rangeAt + range + (code - start) * 2);
                    if (range && !glyph) continue;
                    map.set(code, (glyph + delta) & 0xffff);
                }
            }
        } else if (format === 12) {
            for (let group = 0; group < cmap.readUInt32BE(at + 12); group++) {
                const [start, end, glyph] = [0, 4, 8].map((field) =>
                    cmap.readUInt32BE(at + 16 + group * 12 + field)
                );
                for (let code = start; code <= end; code++) map.set(code, glyph + code - start);
            }
        } else if (format !== 14) throw new Error(`Unknown character map format ${format}`);
    }
    return map;
}

/** Every substitution as [glyphs it needs, glyphs it can put there]. */
function readSubstitutions(gsub) {
    const rules = [];
    if (!gsub) return rules;
    const u16 = (at) => gsub.readUInt16BE(at);
    const list = (at) => Array.from({ length: u16(at) }, (_, index) => u16(at + 2 + index * 2));
    const coverage = (at) => {
        if (u16(at) === 1) return list(at + 2);
        const glyphs = [];
        for (let range = 0; range < u16(at + 2); range++) {
            const from = at + 4 + range * 6;
            for (let glyph = u16(from); glyph <= u16(from + 2); glyph++) glyphs.push(glyph);
        }
        return glyphs;
    };
    const lookups = u16(8);
    for (const lookup of list(lookups)) {
        const lookupType = u16(lookups + lookup);
        for (const offset of list(lookups + lookup + 4)) {
            let at = lookups + lookup + offset;
            let type = lookupType;
            if (type === 7) {
                type = u16(at + 2);
                at += gsub.readUInt32BE(at + 4);
            }
            // Rules that depend on the context only point at other lookups, which are read here too.
            if (type === 5 || type === 6) continue;
            const covered = coverage(at + u16(at + 2));
            if (type === 1 && u16(at) === 1) {
                const delta = u16(at + 4);
                for (const glyph of covered) rules.push([[glyph], [(glyph + delta) & 0xffff]]);
            } else if (type === 1) {
                const results = list(at + 4);
                covered.forEach((glyph, index) => rules.push([[glyph], [results[index]]]));
            } else if (type === 2 || type === 3) {
                const results = list(at + 4);
                covered.forEach((glyph, index) => rules.push([[glyph], list(at + results[index])]));
            } else if (type === 4) {
                const sets = list(at + 4);
                covered.forEach((glyph, index) => {
                    const set = at + sets[index];
                    for (const ligature of list(set)) {
                        const parts = u16(set + ligature + 2) - 1;
                        const rest = Array.from({ length: parts }, (_, part) =>
                            u16(set + ligature + 4 + part * 2)
                        );
                        rules.push([[glyph, ...rest], [u16(set + ligature)]]);
                    }
                });
            } else if (type === 8) {
                const after = at + 6 + u16(at + 4) * 2;
                const results = list(after + u16(after) * 2 + 2);
                covered.forEach((glyph, index) => rules.push([[glyph], [results[index]]]));
            } else throw new Error(`Unknown substitution type ${type}`);
        }
    }
    return rules;
}

/** Splits WOFF2's transformed glyf table into the pieces of each glyph. */
function readOutlines(glyf) {
    const header = new Reader(glyf, 2);
    const hasOverlaps = header.u16() & 1;
    const count = header.u16();
    header.u16();
    const sizes = Array.from({ length: 7 }, () => header.u32());
    let start = header.position;
    const streams = sizes.map((size) => new Reader(glyf.subarray(start, (start += size))));
    const [contours, points, flags, glyphs, composites, boxes, instructions] = streams;
    const overlaps = hasOverlaps ? glyf.subarray(start) : undefined;
    const boxBits = boxes.bytes;
    boxes.position = ((count + 31) >> 5) * 4;
    const take = (stream, read) => {
        const from = stream.position;
        read(stream);
        return stream.bytes.subarray(from, stream.position);
    };
    const outlines = [];
    for (let glyph = 0; glyph < count; glyph++) {
        const bit = 128 >> (glyph & 7);
        const parts = Array(7).fill(Buffer.alloc(0));
        const components = [];
        let contourCount = 0;
        parts[0] = take(contours, () => (contourCount = contours.u16()));
        const readInstructions = () => {
            const length = glyphs.short();
            parts[6] = take(instructions, () => instructions.skip(length));
        };
        if (contourCount === 0xffff) {
            let hasInstructions = false;
            parts[4] = take(composites, () => {
                let more = true;
                while (more) {
                    const flag = composites.u16();
                    components.push(composites.u16());
                    const scale = flag & 8 ? 2 : flag & 64 ? 4 : flag & 128 ? 8 : 0;
                    composites.skip((flag & 1 ? 4 : 2) + scale);
                    hasInstructions ||= (flag & 256) !== 0;
                    more = (flag & 32) !== 0;
                }
            });
            if (hasInstructions) parts[3] = take(glyphs, readInstructions);
        } else if (contourCount > 0) {
            let pointCount = 0;
            parts[1] = take(points, () => {
                for (let index = 0; index < contourCount; index++) pointCount += points.short();
            });
            parts[2] = take(flags, () => flags.skip(pointCount));
            parts[3] = take(glyphs, () => {
                for (const flag of parts[2]) {
                    const kind = flag & 127;
                    glyphs.skip(kind < 84 ? 1 : kind < 120 ? 2 : kind < 124 ? 3 : 4);
                }
                readInstructions();
            });
        }
        const boxed = (boxBits[glyph >> 3] & bit) !== 0;
        if (boxed) parts[5] = take(boxes, () => boxes.skip(8));
        outlines.push({
            parts,
            components,
            boxed,
            overlaps: overlaps ? (overlaps[glyph >> 3] & bit) !== 0 : false,
        });
    }
    for (const stream of streams)
        if (stream.position !== stream.bytes.length) throw new Error('Unread glyph data');
    return outlines;
}

function writeOutlines(glyf, outlines, kept) {
    const header = Buffer.from(glyf.subarray(0, 36));
    const boxBits = Buffer.alloc(((outlines.length + 31) >> 5) * 4);
    const overlapBits = Buffer.alloc(header.readUInt16BE(2) & 1 ? (outlines.length + 7) >> 3 : 0);
    const streams = Array.from({ length: 7 }, () => []);
    streams[5].push(boxBits);
    outlines.forEach(({ parts, boxed, overlaps }, glyph) => {
        if (!kept.has(glyph)) {
            streams[0].push(Buffer.alloc(2)); // No contours: nothing is drawn, like a space.
            return;
        }
        parts.forEach((part, index) => streams[index].push(part));
        const bit = 128 >> (glyph & 7);
        if (boxed) boxBits[glyph >> 3] |= bit;
        if (overlaps) overlapBits[glyph >> 3] |= bit;
    });
    const data = streams.map((stream) => Buffer.concat(stream));
    data.forEach((stream, index) => header.writeUInt32BE(stream.length, 8 + index * 4));
    return Buffer.concat([header, ...data, overlapBits]);
}

/** Drops how the outlines that are gone change with the weight. */
function shrinkVariations(gvar, kept) {
    const count = gvar.readUInt16BE(12);
    const long = (gvar.readUInt16BE(14) & 1) !== 0;
    const dataAt = gvar.readUInt32BE(16);
    const width = long ? 4 : 2;
    const offset = (glyph) =>
        long ? gvar.readUInt32BE(20 + glyph * 4) : gvar.readUInt16BE(20 + glyph * 2) * 2;
    // Everything before the glyph data stays, so the shared tuples keep their place.
    const start = Buffer.from(gvar.subarray(0, dataAt));
    if (gvar.readUInt32BE(8) >= dataAt) throw new Error('Shared tuples follow the glyph data');
    const data = [];
    let length = 0;
    for (let glyph = 0; glyph <= count; glyph++) {
        const at = 20 + glyph * width;
        if (long) start.writeUInt32BE(length, at);
        else start.writeUInt16BE(length / 2, at);
        if (glyph === count || !kept.has(glyph)) continue;
        const part = gvar.subarray(dataAt + offset(glyph), dataAt + offset(glyph + 1));
        data.push(part);
        length += part.length;
    }
    return Buffer.concat([start, ...data]);
}

/** Text shaping can split a letter into its parts, or join them. */
const shapedCharacters = (text) => new Set(text + text.normalize('NFD') + text.normalize('NFC'));
/** The space, joiners, hyphen and circle (under a lone vowel sign) that it can ask for by itself. */
const SHAPING_CHARACTERS = ' \u200c\u200d\u2010\u25cc';
/**
 * Letters that the software drawing the text measures in a font, to shift or thicken all others by
 * a fraction of a pixel. Without them the text would look slightly different. FreeType measures the
 * ones in src/autofit/afblue.dat and afscript.h, here for the scripts of the translations; macOS
 * measures the X.
 */
const MEASURED_CHARACTERS =
    'THEZOCQSLUXfijkdbhuvxzoescnrpqgy0' +
    'БВЕПЗОСЭШхпншезосруф' +
    'ΓΒΕΖΘΟΩΔΞβθδζλξαειοπστωγημρφχψ' +
    'अआईउऐओऔकछटठडथधनभमवशिीुृोौ' +
    'অইওএটঠডতনবভলকিীৈৗ০৪' +
    '他们你來們到和地对對就席我时時會来為能舰說说这這齊军同已愿既星是景民照现現理用置要軍那配里開雷露面顾' +
    '个为人以個大有主些因它想意生當看着者自著裡过还进進過道還田囗';

/** macOS measures other outlines when a font has no X. With this many bytes of them it was enough. */
const MINIMUM_OUTLINES = 512;

/** Reads a font once; the result makes a smaller copy of it for each text. */
export function readDiagramFont(woff2) {
    const tables = readTables(woff2);
    const table = (tag) => tables.find((entry) => entry.tag === tag);
    const glyf = table('glyf');
    if (!glyf?.transformed) throw new Error('The font has no compressed outlines');
    const characters = readCharacterMap(table('cmap').data);
    const substitutions = readSubstitutions(table('GSUB')?.data);
    const outlines = readOutlines(glyf.data);
    const copies = new Map();

    /** The glyphs a text can need, whatever the shaping rules make of it. */
    function glyphsFor(text) {
        const kept = new Set([0]);
        for (const character of shapedCharacters(text + SHAPING_CHARACTERS + MEASURED_CHARACTERS))
            kept.add(characters.get(character.codePointAt(0)) ?? 0);
        for (let before = -1; before !== kept.size; ) {
            before = kept.size;
            for (const [needed, results] of substitutions)
                if (needed.every((glyph) => kept.has(glyph)))
                    for (const result of results) kept.add(result);
        }
        const size = (glyph) => outlines[glyph].parts.reduce((sum, part) => sum + part.length, 0);
        let bytes = [...kept].reduce((sum, glyph) => sum + size(glyph), 0);
        for (let glyph = 0; glyph < outlines.length && bytes < MINIMUM_OUTLINES; glyph++) {
            if (!kept.has(glyph)) bytes += size(glyph);
            kept.add(glyph);
        }
        for (const glyph of kept)
            for (const component of outlines[glyph].components) kept.add(component);
        return kept;
    }

    return {
        tables,
        outlines,
        glyphsFor,
        has: (character) => (characters.get(character.codePointAt(0)) ?? 0) !== 0,
        shrinkTo(text) {
            const kept = glyphsFor(text);
            const key = [...kept].sort((a, b) => a - b).join();
            if (!copies.has(key)) {
                const shrunk = tables.map((entry) => {
                    if (entry.tag === 'glyf')
                        return { ...entry, data: writeOutlines(entry.data, outlines, kept) };
                    if (entry.tag === 'gvar')
                        return { ...entry, data: shrinkVariations(entry.data, kept) };
                    return entry;
                });
                copies.set(key, writeTables(woff2, shrunk));
            }
            return copies.get(key);
        },
    };
}

/** The text a diagram draws. Its title and description are only read aloud. */
export function diagramText(svg) {
    const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
    return svg
        .replace(/<(style|title|desc)\b[\s\S]*?<\/\1>/g, '')
        .replace(/<[^>]*>|[\t\n\r]+/g, ' ')
        .replace(/&(#?\w+);/g, (entity, name) => {
            if (!entities[name]) throw new Error(`Unknown character in a diagram: ${entity}`);
            return entities[name];
        });
}

/** The first and last character codes of each part of a rule's `unicode-range`. */
function characterRanges(css) {
    const [, ranges] = css.match(/unicode-range:\s*([^;]+)/);
    return ranges.split(',').map((range) => {
        const [start, end = start] = range.trim().slice(2).split('-');
        return [start.replaceAll('?', '0'), end.replaceAll('?', 'F')].map((code) =>
            Number.parseInt(code, 16)
        );
    });
}

/**
 * Makes the `@font-face` rules of a diagram, with the fonts inside. `readFile` returns the bytes of
 * a font by the address the stylesheet has for it.
 */
export function createDiagramFonts(stylesheet, readFile) {
    const fonts = new Map();
    const open = ({ url, css }) => {
        if (!fonts.has(url))
            fonts.set(url, { ...readDiagramFont(readFile(url)), ranges: characterRanges(css) });
        return fonts.get(url);
    };
    return (language, svg) => {
        const text = diagramText(svg);
        const faces = selectDiagramFontFaces(stylesheet, language, text);
        const drawn = new Set();
        for (const character of shapedCharacters(text)) {
            const code = character.codePointAt(0);
            const parts = [...character.normalize('NFD')];
            // Of the rules for a character the last one counts, and the others only when it lacks a
            // glyph. A font without the character can still draw it from its parts.
            for (const face of faces.toReversed()) {
                const font = open(face);
                if (!font.ranges.some(([first, last]) => code >= first && code <= last)) continue;
                if (font.has(character) || parts.every(font.has)) drawn.add(face);
                if (font.has(character)) break;
            }
        }
        return faces
            .filter((face) => drawn.has(face))
            .map((face) => {
                const data = open(face).shrinkTo(text).toString('base64');
                return face.css.replace(face.url, `data:font/woff2;base64,${data}`);
            })
            .join('\n');
    };
}
