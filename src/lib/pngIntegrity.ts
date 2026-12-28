import { crc32 } from './crc32.ts';

/**
 * Finds damage inside a PNG's image data that some engines decode silently.
 *
 * Chromium refuses a PNG whose header, palette, or image data chunk fails its
 * checksum, whose compressed image data ends early or cannot be inflated, or
 * whose rows use an unknown filter. Current Firefox and WebKit, which the macOS
 * and Linux desktop apps use, decode many of these files to a blank or partial
 * image instead. This check repeats Chromium's rules so every engine refuses the
 * same files (#289).
 *
 * Damage Chromium accepts is accepted here too: a bad checksum on an ancillary
 * chunk (text, gamma, transparency, later APNG frames) or on IEND, extra image
 * data after the last row, trailing bytes after the compressed stream, and a bad
 * Adler-32 at its end. Only the default image is checked, which is the frame
 * Kromacut imports from an animated PNG.
 *
 * Files that are not PNGs, or whose header is not one this check understands,
 * return null so the browser's decoder still decides. Without
 * DecompressionStream only the checksums are checked.
 */
export type PngDamage = 'checksum' | 'incompleteImageData' | 'invalidRowFilter';

export async function findPngDamage(bytes: Uint8Array): Promise<PngDamage | null> {
    if (!hasPngSignature(bytes)) return null;

    let header: PngHeader | null = null;
    const imageData: Uint8Array[] = [];
    let offset = PNG_SIGNATURE.length;
    while (offset + 12 <= bytes.length) {
        const length = readUint32(bytes, offset);
        const end = offset + 12 + length;
        // A chunk running past the end is truncation, which isTruncatedImageData reports.
        if (end > bytes.length) return null;
        const type = chunkType(bytes, offset + 4);
        if (type === 'IEND') break;
        const data = bytes.subarray(offset + 8, offset + 8 + length);
        if (offset === PNG_SIGNATURE.length) {
            header = type === 'IHDR' ? readHeader(data) : null;
            if (!header) return null;
        }
        if (type === 'IHDR' || type === 'PLTE' || type === 'IDAT') {
            const stored = readUint32(bytes, end - 4);
            if ((await checksum(bytes.subarray(offset + 4, end - 4))) !== stored) return 'checksum';
        }
        if (type === 'IDAT') imageData.push(data);
        offset = end;
    }
    if (!header || imageData.length === 0) return null;
    if (typeof DecompressionStream !== 'function') return null;
    return inflateImageData(imageData, header);
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export function hasPngSignature(bytes: Uint8Array): boolean {
    return bytes.length >= 8 && PNG_SIGNATURE.every((value, i) => bytes[i] === value);
}

function readUint32(bytes: Uint8Array, offset: number): number {
    return (
        ((bytes[offset] << 24) |
            (bytes[offset + 1] << 16) |
            (bytes[offset + 2] << 8) |
            bytes[offset + 3]) >>>
        0
    );
}

function chunkType(bytes: Uint8Array, offset: number): string {
    return String.fromCharCode(
        bytes[offset],
        bytes[offset + 1],
        bytes[offset + 2],
        bytes[offset + 3]
    );
}

/** Chunks a browser's canvas writes before the image data; none of them changes a color. */
const CANVAS_PNG_CHUNKS = new Set(['IHDR', 'sRGB', 'eXIf']);

/**
 * Whether these first bytes of a file are those of a PNG as a browser's canvas encodes it: 8-bit
 * RGB or RGBA in sRGB, without a color profile or gamma that decoders could round differently.
 */
export function isCanvasPng(start: Uint8Array): boolean {
    if (!hasPngSignature(start) || start.length < 26) return false;
    const [bitDepth, colorType] = [start[24], start[25]];
    if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6)) return false;
    let offset = PNG_SIGNATURE.length;
    while (offset + 8 <= start.length) {
        const type = chunkType(start, offset + 4);
        if (type === 'IDAT') return true;
        if (!CANVAS_PNG_CHUNKS.has(type)) return false;
        offset += 12 + readUint32(start, offset);
    }
    return false;
}

type PngHeader = { width: number; height: number; bitsPerPixel: number; interlaced: boolean };

/** Channels for each color type, and the bit depths the PNG spec allows with it. */
const COLOR_TYPES: Record<number, { channels: number; depths: number[] }> = {
    0: { channels: 1, depths: [1, 2, 4, 8, 16] },
    2: { channels: 3, depths: [8, 16] },
    3: { channels: 1, depths: [1, 2, 4, 8] },
    4: { channels: 2, depths: [8, 16] },
    6: { channels: 4, depths: [8, 16] },
};

function readHeader(data: Uint8Array): PngHeader | null {
    if (data.length !== 13) return null;
    const width = readUint32(data, 0);
    const height = readUint32(data, 4);
    const [depth, colorType, compression, filter, interlace] = data.subarray(8);
    const color = COLOR_TYPES[colorType];
    if (!width || !height || !color?.depths.includes(depth)) return null;
    if (compression !== 0 || filter !== 0 || interlace > 1) return null;
    return { width, height, bitsPerPixel: color.channels * depth, interlaced: interlace === 1 };
}

/** Each Adam7 pass starts at (x, y) and takes every dx-th column of every dy-th row. */
const ADAM7 = [
    [0, 0, 8, 8],
    [4, 0, 8, 8],
    [0, 4, 4, 8],
    [2, 0, 4, 4],
    [0, 2, 2, 4],
    [1, 0, 2, 2],
    [0, 1, 1, 2],
] as const;

/** The size of each row group in the inflated data: one group, or one per Adam7 pass. */
function rowGroups({ width, height, bitsPerPixel, interlaced }: PngHeader) {
    const passes = interlaced ? ADAM7 : ([[0, 0, 1, 1]] as const);
    return passes
        .map(([x, y, dx, dy]) => ({
            rows: Math.max(0, Math.ceil((height - y) / dy)),
            columns: Math.max(0, Math.ceil((width - x) / dx)),
        }))
        .filter(({ rows, columns }) => rows > 0 && columns > 0)
        .map(({ rows, columns }) => ({
            rows,
            // A filter-type byte, then the packed pixels.
            rowBytes: 1 + Math.ceil((columns * bitsPerPixel) / 8),
        }));
}

/**
 * Inflates the image data and checks that it covers every row, and that each row
 * starts with a known filter type. It stops reading once every row has arrived.
 */
async function inflateImageData(parts: Uint8Array[], header: PngHeader): Promise<PngDamage | null> {
    const groups = rowGroups(header);
    let group = 0;
    let rowsLeft = groups[0].rows;
    let nextRow = 0;
    let received = 0;
    const expected = groups.reduce((sum, { rows, rowBytes }) => sum + rows * rowBytes, 0);

    const stream = new DecompressionStream('deflate');
    const writer = stream.writable.getWriter();
    const reader = stream.readable.getReader();
    // A damaged stream rejects both sides; the reader below reports it. A write that
    // fails discards the rows it inflated, so the last bytes, which hold the Adler-32
    // and any trailing padding, go one at a time: every row arrives before they fail.
    const total = parts.reduce((sum, part) => sum + part.length, 0);
    const tailStart = total - TAIL_BYTES;
    void (async () => {
        let written = 0;
        for (const part of parts) {
            for (let start = 0; start < part.length; ) {
                const position = written + start;
                const size =
                    position >= tailStart
                        ? 1
                        : Math.min(SLICE_SIZE, tailStart - position, part.length - start);
                await writer.write(part.subarray(start, start + size));
                start += size;
            }
            written += part.length;
        }
        await writer.close();
    })().catch(() => {});

    try {
        while (received < expected) {
            const { done, value } = await reader.read();
            if (done) break;
            while (group < groups.length && nextRow < received + value.length) {
                if (value[nextRow - received] > 4) {
                    void reader.cancel().catch(() => {});
                    return 'invalidRowFilter';
                }
                nextRow += groups[group].rowBytes;
                if (--rowsLeft === 0 && ++group < groups.length) rowsLeft = groups[group].rows;
            }
            received += value.length;
            await yieldAfter(value.length);
        }
    } catch {
        // Corrupt deflate data, or a bad Adler-32 after the last row, which Chromium ignores.
    }
    void reader.cancel().catch(() => {});
    return received >= expected ? null : 'incompleteImageData';
}

/** Checksums a chunk in slices, giving other tasks a turn between them. */
async function checksum(bytes: Uint8Array): Promise<number> {
    let crc = 0;
    for (let start = 0; start < bytes.length; start += SLICE_SIZE) {
        const slice = bytes.subarray(start, start + SLICE_SIZE);
        crc = crc32(slice, crc);
        await yieldAfter(slice.length);
    }
    return crc;
}

/** The Adler-32 and a little trailing padding. */
const TAIL_BYTES = 16;

/**
 * Stream reads and writes settle as microtasks, which never let the page render,
 * so give other tasks a turn after every few megabytes of work.
 */
const SLICE_SIZE = 256 * 1024;
const YIELD_BYTES = 4 * 1024 * 1024;
let sinceYield = 0;

async function yieldAfter(bytes: number): Promise<void> {
    sinceYield += bytes;
    if (sinceYield < YIELD_BYTES) return;
    sinceYield = 0;
    // A message is a new task without setTimeout's 4 ms minimum delay.
    await new Promise((resolve) => {
        const channel = new MessageChannel();
        channel.port1.onmessage = () => {
            channel.port1.close();
            resolve(undefined);
        };
        channel.port2.postMessage(null);
    });
}
