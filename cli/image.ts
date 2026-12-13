/**
 * Image files for the command-line tool, decoded without a browser or native addons: PNG with
 * node:zlib, baseline and progressive JPEG with the pure-JavaScript jpeg-js decoder (EXIF
 * orientation applied, as browsers do). Pixels are read as stored: embedded ICC profiles and
 * gamma chunks are not converted, so give sRGB images for the same colors as the app.
 */
import { crc32 as zlibCrc32, deflateSync, inflateSync } from 'node:zlib';
import jpeg from 'jpeg-js';
import { CliError } from './errors.ts';

export interface RgbaImage {
    width: number;
    height: number;
    data: Uint8ClampedArray;
}

export type ImageFormat = 'png' | 'jpeg' | 'webp' | 'gif' | 'bmp' | 'unknown';

/** Same bounds as the app's canvas import. */
const MAX_IMAGE_SIDE = 65535;
const MAX_IMAGE_PIXELS = 16384 * 16384;

const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

export function sniffImageFormat(bytes: Uint8Array): ImageFormat {
    if (PNG_SIGNATURE.every((byte, index) => bytes[index] === byte)) return 'png';
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
    const ascii = (start: number, end: number) =>
        String.fromCharCode(...bytes.subarray(start, end));
    if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'webp';
    if (ascii(0, 4) === 'GIF8') return 'gif';
    if (ascii(0, 2) === 'BM') return 'bmp';
    return 'unknown';
}

export function decodeImageBytes(bytes: Uint8Array, label = 'image'): RgbaImage {
    const format = sniffImageFormat(bytes);
    let image: RgbaImage;
    if (format === 'png') image = decodePng(bytes, label);
    else if (format === 'jpeg') image = decodeJpeg(bytes, label);
    else {
        throw new CliError(
            'UNSUPPORTED_FORMAT',
            `${label}: ${format === 'unknown' ? 'unrecognized' : format.toUpperCase()} images are not supported by the command line; convert it to PNG or JPEG first`
        );
    }
    checkImageSize(image.width, image.height, label);
    return image;
}

function checkImageSize(width: number, height: number, label: string) {
    if (
        width <= 0 ||
        height <= 0 ||
        width > MAX_IMAGE_SIDE ||
        height > MAX_IMAGE_SIDE ||
        width * height > MAX_IMAGE_PIXELS
    ) {
        throw new CliError(
            'INVALID_INPUT',
            `${label}: ${width}×${height} is outside the supported image size (at most ${MAX_IMAGE_SIDE} px a side and ${MAX_IMAGE_PIXELS} pixels)`
        );
    }
}

// ---------------------------------------------------------------- PNG decode

function paeth(left: number, up: number, upLeft: number) {
    const estimate = left + up - upLeft;
    const leftDistance = Math.abs(estimate - left);
    const upDistance = Math.abs(estimate - up);
    const upLeftDistance = Math.abs(estimate - upLeft);
    if (leftDistance <= upDistance && leftDistance <= upLeftDistance) return left;
    if (upDistance <= upLeftDistance) return up;
    return upLeft;
}

const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
const ADAM7 = [
    [0, 0, 8, 8],
    [4, 0, 8, 8],
    [0, 4, 4, 8],
    [2, 0, 4, 4],
    [0, 2, 2, 4],
    [1, 0, 2, 2],
    [0, 1, 1, 2],
];

/** Bit depths the PNG specification allows for each color type. */
const LEGAL_BIT_DEPTHS: Record<number, readonly number[]> = {
    0: [1, 2, 4, 8, 16],
    2: [8, 16],
    3: [1, 2, 4, 8],
    4: [8, 16],
    6: [8, 16],
};

/**
 * Exact length of the decompressed image data an IHDR describes: one filter byte plus the
 * packed samples for every row, of every Adam7 pass when interlaced.
 */
export function pngScanlineBytes(
    width: number,
    height: number,
    bitDepth: number,
    colorType: number,
    interlace: number
): number {
    const bitsPerPixel = CHANNELS[colorType] * bitDepth;
    let total = 0;
    for (const [x0, y0, dx, dy] of interlace === 1 ? ADAM7 : [[0, 0, 1, 1]]) {
        const passWidth = Math.ceil((width - x0) / dx);
        const passHeight = Math.ceil((height - y0) / dy);
        if (passWidth <= 0 || passHeight <= 0) continue;
        total += passHeight * (1 + Math.ceil((passWidth * bitsPerPixel) / 8));
    }
    return total;
}

function decodePng(bytes: Uint8Array, label: string): RgbaImage {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const invalid = (reason: string) =>
        new CliError('INVALID_INPUT', `${label}: not a readable PNG (${reason})`);
    let offset = 8;
    let width = 0;
    let height = 0;
    let bitDepth = 0;
    let colorType = -1;
    let interlace = 0;
    let palette: Uint8Array | undefined;
    let transparency: Uint8Array | undefined;
    const idat: Uint8Array[] = [];
    let ended = false;
    let first = true;
    while (offset + 8 <= bytes.length) {
        const length = view.getUint32(offset);
        const typeBytes = bytes.subarray(offset + 4, offset + 8);
        const type = String.fromCharCode(...typeBytes);
        const start = offset + 8;
        if (start + length + 4 > bytes.length) throw invalid(`truncated ${type} chunk`);
        const chunk = bytes.subarray(start, start + length);
        const storedCrc = view.getUint32(start + length);
        if (crc32(bytes.subarray(offset + 4, start + length)) !== storedCrc) {
            throw invalid(`${type} chunk checksum mismatch`);
        }
        offset = start + length + 4;
        if (first && type !== 'IHDR') throw invalid('IHDR is not the first chunk');
        first = false;
        if (type === 'IHDR') {
            if (length !== 13) throw invalid('IHDR chunk length');
            width = view.getUint32(start);
            height = view.getUint32(start + 4);
            bitDepth = chunk[8];
            colorType = chunk[9];
            if (chunk[10] !== 0) throw invalid(`compression method ${chunk[10]}`);
            if (chunk[11] !== 0) throw invalid(`filter method ${chunk[11]}`);
            interlace = chunk[12];
            if (interlace !== 0 && interlace !== 1) throw invalid(`interlace method ${interlace}`);
        } else if (type === 'PLTE') {
            if (length === 0 || length % 3 !== 0 || length > 256 * 3) {
                throw invalid('palette length');
            }
            palette = chunk;
        } else if (type === 'tRNS') transparency = chunk;
        else if (type === 'IDAT') idat.push(chunk);
        else if (type === 'IEND') {
            ended = true;
            break;
        }
    }
    if (!ended) throw invalid('missing end marker');
    if (!(colorType in CHANNELS)) throw invalid(`color type ${colorType}`);
    if (!LEGAL_BIT_DEPTHS[colorType].includes(bitDepth)) {
        throw invalid(`bit depth ${bitDepth} with color type ${colorType}`);
    }
    if (colorType === 3 && !palette) throw invalid('missing palette');
    checkImageSize(width, height, label);

    // A few kilobytes of slack for encoders that pad the stream; anything more is not image data.
    const expected = pngScanlineBytes(width, height, bitDepth, colorType, interlace);
    let inflated: Uint8Array;
    try {
        inflated = inflateSync(Buffer.concat(idat), { maxOutputLength: expected + 4096 });
    } catch (error) {
        const code = (error as NodeJS.ErrnoException | undefined)?.code;
        if (code === 'ERR_BUFFER_TOO_LARGE') {
            throw invalid(
                `image data inflates past the ${expected} bytes a ${width}×${height} image needs`
            );
        }
        throw invalid('damaged image data');
    }
    if (inflated.length < expected) throw invalid('truncated image data');
    const channels = CHANNELS[colorType];
    const bitsPerPixel = channels * bitDepth;
    const bytesPerPixel = Math.max(1, bitsPerPixel >> 3);
    const out = new Uint8ClampedArray(width * height * 4);
    const maxSample = (1 << bitDepth) - 1;
    const sample = (row: Uint8Array, index: number): number => {
        if (bitDepth === 8) return row[index];
        if (bitDepth === 16) return (row[index * 2] << 8) | row[index * 2 + 1];
        const bit = index * bitDepth;
        return (row[bit >> 3] >> (8 - bitDepth - (bit & 7))) & maxSample;
    };
    const to8 = (value: number) =>
        bitDepth === 16 ? value >> 8 : Math.round((value * 255) / maxSample);
    const transparentGray =
        transparency && colorType === 0 ? (transparency[0] << 8) | transparency[1] : undefined;
    const transparentRgb =
        transparency && colorType === 2
            ? [0, 2, 4].map((at) => (transparency[at] << 8) | transparency[at + 1])
            : undefined;

    let source = 0;
    const passes = interlace === 1 ? ADAM7 : [[0, 0, 1, 1]];
    for (const [x0, y0, dx, dy] of passes) {
        const passWidth = Math.ceil((width - x0) / dx);
        const passHeight = Math.ceil((height - y0) / dy);
        if (passWidth <= 0 || passHeight <= 0) continue;
        const stride = Math.ceil((passWidth * bitsPerPixel) / 8);
        let previous = new Uint8Array(stride);
        for (let py = 0; py < passHeight; py++) {
            if (source + 1 + stride > inflated.length) throw invalid('truncated image data');
            const filter = inflated[source++];
            const row = new Uint8Array(inflated.subarray(source, source + stride));
            source += stride;
            for (let i = 0; i < stride; i++) {
                const left = i >= bytesPerPixel ? row[i - bytesPerPixel] : 0;
                const up = previous[i];
                const upLeft = i >= bytesPerPixel ? previous[i - bytesPerPixel] : 0;
                if (filter === 1) row[i] = (row[i] + left) & 0xff;
                else if (filter === 2) row[i] = (row[i] + up) & 0xff;
                else if (filter === 3) row[i] = (row[i] + ((left + up) >> 1)) & 0xff;
                else if (filter === 4) row[i] = (row[i] + paeth(left, up, upLeft)) & 0xff;
                else if (filter !== 0) throw invalid(`row filter ${filter}`);
            }
            previous = row;
            const y = y0 + py * dy;
            for (let px = 0; px < passWidth; px++) {
                const x = x0 + px * dx;
                const target = (y * width + x) * 4;
                const base = px * channels;
                let r: number;
                let g: number;
                let b: number;
                let a = 255;
                if (colorType === 3) {
                    const index = sample(row, base);
                    r = palette![index * 3] ?? 0;
                    g = palette![index * 3 + 1] ?? 0;
                    b = palette![index * 3 + 2] ?? 0;
                    a = transparency?.[index] ?? 255;
                } else if (colorType === 0 || colorType === 4) {
                    const gray = sample(row, base);
                    r = g = b = to8(gray);
                    if (colorType === 4) a = to8(sample(row, base + 1));
                    else if (gray === transparentGray) a = 0;
                } else {
                    const raw = [sample(row, base), sample(row, base + 1), sample(row, base + 2)];
                    [r, g, b] = raw.map(to8);
                    if (colorType === 6) a = to8(sample(row, base + 3));
                    else if (transparentRgb && raw.every((v, i) => v === transparentRgb[i])) a = 0;
                }
                out[target] = r;
                out[target + 1] = g;
                out[target + 2] = b;
                out[target + 3] = a;
            }
        }
    }
    return { width, height, data: out };
}

// ---------------------------------------------------------------- PNG encode

function crc32(data: Uint8Array): number {
    return zlibCrc32(data) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
    const head = new Uint8Array(8);
    const view = new DataView(head.buffer);
    view.setUint32(0, data.length);
    const typeBytes = new TextEncoder().encode(type);
    head.set(typeBytes, 4);
    const tail = new Uint8Array(4);
    new DataView(tail.buffer).setUint32(0, zlibCrc32(data, zlibCrc32(typeBytes)) >>> 0);
    return Buffer.concat([head, data, tail]);
}

/** An 8-bit RGBA PNG; deterministic for the same pixels. */
export function encodePng(image: RgbaImage): Uint8Array {
    const { width, height, data } = image;
    const header = new Uint8Array(13);
    const view = new DataView(header.buffer);
    view.setUint32(0, width);
    view.setUint32(4, height);
    header.set([8, 6, 0, 0, 0], 8);
    const stride = width * 4;
    const raw = new Uint8Array((stride + 1) * height);
    for (let y = 0; y < height; y++) {
        const row = y * (stride + 1);
        raw[row] = 1; // Sub filter: cheap and compresses flat quantized art well.
        for (let i = 0; i < stride; i++) {
            const value = data[y * stride + i];
            raw[row + 1 + i] = (value - (i >= 4 ? data[y * stride + i - 4] : 0)) & 0xff;
        }
    }
    return Buffer.concat([
        new Uint8Array(PNG_SIGNATURE),
        pngChunk('IHDR', header),
        pngChunk('IDAT', deflateSync(raw, { level: 9 })),
        pngChunk('IEND', new Uint8Array(0)),
    ]);
}

// ---------------------------------------------------------------- JPEG decode

/** EXIF orientation (1–8), or 1 when the file has none. */
export function jpegOrientation(bytes: Uint8Array): number {
    let offset = 2;
    while (offset + 4 < bytes.length && bytes[offset] === 0xff) {
        const marker = bytes[offset + 1];
        const length = (bytes[offset + 2] << 8) | bytes[offset + 3];
        if (marker === 0xda) break;
        const start = offset + 4;
        if (
            marker === 0xe1 &&
            String.fromCharCode(...bytes.subarray(start, start + 4)) === 'Exif'
        ) {
            const tiff = start + 6;
            const little = bytes[tiff] === 0x49;
            const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
            const u16 = (at: number) => view.getUint16(at, little);
            const u32 = (at: number) => view.getUint32(at, little);
            if (tiff + 8 > bytes.length) return 1;
            const ifd = tiff + u32(tiff + 4);
            if (ifd + 2 > bytes.length) return 1;
            const count = u16(ifd);
            for (let i = 0; i < count; i++) {
                const entry = ifd + 2 + i * 12;
                if (entry + 12 > bytes.length) return 1;
                if (u16(entry) === 0x0112) {
                    const value = u16(entry + 8);
                    return value >= 1 && value <= 8 ? value : 1;
                }
            }
            return 1;
        }
        offset = start + length - 2;
    }
    return 1;
}

function orient(image: RgbaImage, orientation: number): RgbaImage {
    if (orientation === 1) return image;
    const { width: w, height: h, data } = image;
    const swap = orientation >= 5;
    const outW = swap ? h : w;
    const outH = swap ? w : h;
    const out = new Uint8ClampedArray(outW * outH * 4);
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            let tx: number;
            let ty: number;
            switch (orientation) {
                case 2:
                    [tx, ty] = [w - 1 - x, y];
                    break;
                case 3:
                    [tx, ty] = [w - 1 - x, h - 1 - y];
                    break;
                case 4:
                    [tx, ty] = [x, h - 1 - y];
                    break;
                case 5:
                    [tx, ty] = [y, x];
                    break;
                case 6:
                    [tx, ty] = [h - 1 - y, x];
                    break;
                case 7:
                    [tx, ty] = [h - 1 - y, w - 1 - x];
                    break;
                default:
                    [tx, ty] = [y, w - 1 - x];
                    break;
            }
            out.set(data.subarray((y * w + x) * 4, (y * w + x) * 4 + 4), (ty * outW + tx) * 4);
        }
    }
    return { width: outW, height: outH, data: out };
}

function decodeJpeg(bytes: Uint8Array, label: string): RgbaImage {
    let decoded: { width: number; height: number; data: Uint8Array };
    try {
        decoded = jpeg.decode(bytes, {
            useTArray: true,
            formatAsRGBA: true,
            maxResolutionInMP: MAX_IMAGE_PIXELS / 1e6,
            maxMemoryUsageInMB: 4096,
        });
    } catch (error) {
        throw new CliError(
            'INVALID_INPUT',
            `${label}: not a readable JPEG (${error instanceof Error ? error.message : String(error)})`
        );
    }
    const image = {
        width: decoded.width,
        height: decoded.height,
        data: new Uint8ClampedArray(
            decoded.data.buffer,
            decoded.data.byteOffset,
            decoded.data.length
        ),
    };
    return orient(image, jpegOrientation(bytes));
}
