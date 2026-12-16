import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { crc32, deflateSync } from 'node:zlib';
import { findPngDamage } from '../src/lib/pngIntegrity.ts';

// The expected results follow what Chromium 148's createImageBitmap accepts and refuses for
// the same damage, checked by hand in Chromium, Firefox 162, and WebKit 26.4 (#289).

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function chunk(type: string, data: Uint8Array, { badCrc = false } = {}): Buffer {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE((crc32(body) ^ (badCrc ? 0xdeadbeef : 0)) >>> 0);
    return Buffer.concat([length, body, crc]);
}

type Format = { depth: number; colorType: number; interlaced?: boolean };
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

function header(width: number, height: number, { depth, colorType, interlaced }: Format) {
    const data = Buffer.alloc(13);
    data.writeUInt32BE(width, 0);
    data.writeUInt32BE(height, 4);
    data[8] = depth;
    data[9] = colorType;
    data[12] = interlaced ? 1 : 0;
    return chunk('IHDR', data);
}

const ADAM7 = [
    [0, 0, 8, 8],
    [4, 0, 8, 8],
    [0, 4, 4, 8],
    [2, 0, 4, 4],
    [0, 2, 2, 4],
    [1, 0, 2, 2],
    [0, 1, 1, 2],
];

/**
 * Rows for every pass, as a decoder inflates them. The bytes repeat in short patterns so
 * deflate codes them rather than storing them raw, and flipped bytes break the stream.
 */
function rawRows(width: number, height: number, format: Format): Buffer {
    const bits = CHANNELS[format.colorType] * format.depth;
    const passes = format.interlaced ? ADAM7 : [[0, 0, 1, 1]];
    const rows: Buffer[] = [];
    for (const [x0, y0, dx, dy] of passes) {
        const columns = Math.ceil((width - x0) / dx);
        const count = Math.ceil((height - y0) / dy);
        if (columns <= 0 || count <= 0) continue;
        for (let y = 0; y < count; y++) {
            const row = Buffer.alloc(1 + Math.ceil((columns * bits) / 8));
            // Palette images use index 0 only, so every index stays inside the palette.
            if (format.colorType !== 3) {
                for (let i = 1; i < row.length; i++) row[i] = ((i % 24) * 9 + (y % 8)) & 0xff;
            }
            row[0] = y % 5;
            rows.push(row);
        }
    }
    return Buffer.concat(rows);
}

const IEND = chunk('IEND', new Uint8Array());
const RGB: Format = { depth: 8, colorType: 2 };

function png(
    width: number,
    height: number,
    format: Format,
    imageData = deflateSync(rawRows(width, height, format)),
    { badCrc = false } = {}
): Buffer {
    const palette = format.colorType === 3 ? [chunk('PLTE', Buffer.from([200, 40, 40]))] : [];
    return Buffer.concat([
        SIGNATURE,
        header(width, height, format),
        ...palette,
        chunk('IDAT', imageData, { badCrc }),
        IEND,
    ]);
}

const damage = (bytes: Uint8Array) => findPngDamage(new Uint8Array(bytes));

test('valid PNGs of every color type, bit depth, and odd size pass, interlaced or not', async () => {
    const formats: Format[] = [
        ...[1, 2, 4, 8, 16].map((depth) => ({ depth, colorType: 0 })),
        ...[8, 16].flatMap((depth) => [2, 4, 6].map((colorType) => ({ depth, colorType }))),
        ...[1, 2, 4, 8].map((depth) => ({ depth, colorType: 3 })),
    ];
    for (const format of formats) {
        for (const interlaced of [false, true]) {
            for (const [width, height] of [
                [1, 1],
                [2, 3],
                [13, 7],
                [9, 17],
                [64, 40],
            ]) {
                const bytes = png(width, height, { ...format, interlaced });
                const label = `${width}x${height} ${JSON.stringify(format)} interlaced=${interlaced}`;
                assert.equal(await damage(bytes), null, label);
            }
        }
    }
});

test('a 16-bit RGBA PNG and an interlaced PNG pass', async () => {
    assert.equal(await damage(png(64, 40, { depth: 16, colorType: 6 })), null);
    assert.equal(await damage(png(64, 40, { ...RGB, interlaced: true })), null);
});

test('PNG fixtures from real encoders pass', async () => {
    const assets = new URL('./assets/', import.meta.url);
    const names = [
        ...readdirSync(assets)
            .filter((name) => name.endsWith('.png'))
            .map((name) => new URL(name, assets)),
        new URL('image-formats/quadrants.png', assets),
    ];
    assert.ok(names.length >= 6);
    for (const url of names) assert.equal(await damage(readFileSync(url)), null, url.pathname);
});

test('bytes flipped inside IDAT are refused, with or without a recomputed CRC', async () => {
    const data = deflateSync(rawRows(64, 40, RGB));
    const flipped = Buffer.from(data);
    for (let i = 10; i < 20; i++) flipped[i] ^= 0xff;
    // The file a damaged download or disk leaves: the stored CRC no longer matches.
    const stale = png(64, 40, RGB, flipped);
    const idatCrc = stale.length - 12 - 4;
    stale.writeUInt32BE(crc32(Buffer.concat([Buffer.from('IDAT'), data])), idatCrc);
    assert.equal(await damage(stale), 'checksum');
    // Rewritten by a tool that recomputes CRCs: the deflate stream itself is corrupt.
    assert.equal(await damage(png(64, 40, RGB, flipped)), 'incompleteImageData');
});

test('a bad IDAT CRC is refused even when the image data is intact', async () => {
    assert.equal(await damage(png(64, 40, RGB, undefined, { badCrc: true })), 'checksum');
});

test('a bad CRC in any IDAT chunk of a split stream is refused', async () => {
    const data = deflateSync(rawRows(64, 40, RGB));
    const half = data.length >> 1;
    const split = (badCrc: boolean) =>
        Buffer.concat([
            SIGNATURE,
            header(64, 40, RGB),
            chunk('IDAT', data.subarray(0, half)),
            chunk('IDAT', new Uint8Array()),
            chunk('IDAT', data.subarray(half), { badCrc }),
            IEND,
        ]);
    assert.equal(await damage(split(false)), null);
    assert.equal(await damage(split(true)), 'checksum');
});

test('bad IHDR and PLTE CRCs are refused', async () => {
    const valid = png(8, 8, { depth: 8, colorType: 3 });
    const badHeader = Buffer.from(valid);
    badHeader[29] ^= 1;
    assert.equal(await damage(badHeader), 'checksum');
    const badPalette = Buffer.from(valid);
    // The PLTE chunk follows IHDR: 8 signature + 25 IHDR, then 12 + 3 bytes.
    badPalette[33 + 14] ^= 1;
    assert.equal(await damage(badPalette), 'checksum');
});

test('bad CRCs on ancillary chunks and IEND are accepted, as in Chromium', async () => {
    const data = deflateSync(rawRows(64, 40, RGB));
    const withChunk = (extra: Buffer, end = IEND) =>
        Buffer.concat([SIGNATURE, header(64, 40, RGB), extra, chunk('IDAT', data), end]);
    const bad = { badCrc: true };
    assert.equal(await damage(withChunk(chunk('tEXt', Buffer.from('Comment\0hi'), bad))), null);
    assert.equal(
        await damage(withChunk(chunk('gAMA', Buffer.from([0, 0, 0xb1, 0x8f]), bad))),
        null
    );
    assert.equal(
        await damage(withChunk(Buffer.alloc(0), chunk('IEND', new Uint8Array(), bad))),
        null
    );
});

test('corrupt deflate data is refused', async () => {
    const data = deflateSync(rawRows(64, 40, RGB));
    assert.equal(
        await damage(png(64, 40, RGB, data.subarray(0, data.length - 10))),
        'incompleteImageData'
    );
    const garbage = Buffer.from(data);
    garbage.fill(0xff, 2, 30);
    assert.equal(await damage(png(64, 40, RGB, garbage)), 'incompleteImageData');
});

test('a complete deflate stream with too few rows is refused', async () => {
    const rows = rawRows(64, 40, RGB);
    const short = deflateSync(rows.subarray(0, rows.length - (1 + 64 * 3)));
    assert.equal(await damage(png(64, 40, RGB, short)), 'incompleteImageData');
    const oneByteShort = deflateSync(rows.subarray(0, rows.length - 1));
    assert.equal(await damage(png(64, 40, RGB, oneByteShort)), 'incompleteImageData');

    const interlaced = { ...RGB, interlaced: true };
    const passes = rawRows(64, 40, interlaced);
    const lastPassCut = deflateSync(passes.subarray(0, passes.length - 20));
    assert.equal(await damage(png(64, 40, interlaced, lastPassCut)), 'incompleteImageData');
});

test('an unknown row filter type is refused', async () => {
    for (const interlaced of [false, true]) {
        const format = { ...RGB, interlaced };
        const rows = rawRows(64, 40, format);
        // The filter byte of the last row; in Adam7's last pass it is also 64 pixels wide.
        rows[rows.length - (1 + 64 * 3)] = 5;
        assert.equal(await damage(png(64, 40, format, deflateSync(rows))), 'invalidRowFilter');
    }
});

test('extra rows, trailing bytes, and a bad Adler-32 are accepted, as in Chromium', async () => {
    const rows = rawRows(64, 40, RGB);
    const extra = deflateSync(Buffer.concat([rows, rows.subarray(0, 500)]));
    assert.equal(await damage(png(64, 40, RGB, extra)), null);
    const data = deflateSync(rows);
    const trailing = Buffer.concat([data, Buffer.from([1, 2, 3, 4, 5, 6])]);
    assert.equal(await damage(png(64, 40, RGB, trailing)), null);
    const badAdler = Buffer.from(data);
    badAdler[badAdler.length - 1] ^= 0xff;
    assert.equal(await damage(png(64, 40, RGB, badAdler)), null);
});

test('only the default image of an animated PNG is checked', async () => {
    const data = deflateSync(rawRows(64, 40, RGB));
    const flipped = Buffer.from(data);
    for (let i = 10; i < 20; i++) flipped[i] ^= 0xff;
    const frameControl = (sequence: number) => {
        const control = Buffer.alloc(26);
        control.writeUInt32BE(sequence, 0);
        control.writeUInt32BE(64, 4);
        control.writeUInt32BE(40, 8);
        control.writeUInt16BE(1, 20);
        control.writeUInt16BE(1, 22);
        return chunk('fcTL', control);
    };
    const animation = Buffer.alloc(8);
    animation.writeUInt32BE(2, 0);
    const apng = (first: Buffer, second: Buffer) =>
        Buffer.concat([
            SIGNATURE,
            header(64, 40, RGB),
            chunk('acTL', animation),
            frameControl(0),
            chunk('IDAT', first),
            frameControl(1),
            chunk('fdAT', Buffer.concat([Buffer.from([0, 0, 0, 2]), second]), {
                badCrc: second === flipped,
            }),
            IEND,
        ]);
    assert.equal(await damage(apng(data, data)), null);
    assert.equal(await damage(apng(data, flipped)), null);
    assert.equal(await damage(apng(flipped, data)), 'incompleteImageData');
});

test('other files and headers this check does not understand are left to the decoder', async () => {
    assert.equal(await damage(Buffer.from('not a png at all')), null);
    assert.equal(
        await damage(readFileSync(new URL('./assets/3888x2916p.jpg', import.meta.url))),
        null
    );
    // No IDAT, an unknown color type, and a chunk running past the end of the file.
    assert.equal(await damage(Buffer.concat([SIGNATURE, header(4, 4, RGB), IEND])), null);
    assert.equal(
        await damage(png(4, 4, { depth: 8, colorType: 5 }, deflateSync(Buffer.alloc(20)))),
        null
    );
    const valid = png(64, 40, RGB);
    assert.equal(await damage(valid.subarray(0, valid.length - 30)), null);
});

test('without DecompressionStream only the chunk CRCs are checked', async () => {
    const saved = globalThis.DecompressionStream;
    // @ts-expect-error simulating an engine without Compression Streams
    delete globalThis.DecompressionStream;
    try {
        const rows = rawRows(64, 40, RGB);
        assert.equal(await damage(png(64, 40, RGB, deflateSync(rows.subarray(0, 100)))), null);
        assert.equal(await damage(png(64, 40, RGB, undefined, { badCrc: true })), 'checksum');
    } finally {
        globalThis.DecompressionStream = saved;
    }
});

test('a large PNG split across many chunks is checked in full', async () => {
    const format: Format = { depth: 8, colorType: 6 };
    const data = deflateSync(rawRows(1500, 1000, format), { level: 1 });
    const parts: Buffer[] = [];
    for (let start = 0; start < data.length; start += 8192) {
        parts.push(chunk('IDAT', data.subarray(start, start + 8192)));
    }
    const build = (chunks: Buffer[]) =>
        Buffer.concat([SIGNATURE, header(1500, 1000, format), ...chunks, IEND]);
    assert.equal(await damage(build(parts)), null);
    assert.equal(await damage(build(parts.slice(0, -2))), 'incompleteImageData');
});
