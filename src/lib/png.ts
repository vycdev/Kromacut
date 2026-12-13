import { Zlib } from 'fflate';
import { crc32 } from './zipWriter.ts';

/** Straight (not premultiplied) 8-bit RGBA pixels, row by row from the top. */
export interface RgbaImage {
    width: number;
    height: number;
    data: Uint8Array | Uint8ClampedArray;
}

export interface PngWriteOptions {
    /** zlib level, 0-9. */
    level?: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
    /** How far the encode has got, from 0 to 1. */
    onProgress?: (fraction: number) => void;
}

const PNG_SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
// Filtered rows go to zlib in batches this big, and compressed bytes leave in
// IDAT chunks this big, so a large image never has to exist whole as a PNG.
const ROW_BATCH_BYTES = 1024 * 1024;
const IDAT_BYTES = 256 * 1024;
// Async encodes give the page a turn after this much raw image data.
const YIELD_BYTES = 4 * 1024 * 1024;

export function isRgbaImage(image: unknown): image is RgbaImage {
    if (!image || typeof image !== 'object') return false;
    const { width, height, data } = image as Partial<RgbaImage>;
    return (
        Number.isInteger(width) &&
        Number.isInteger(height) &&
        width! > 0 &&
        height! > 0 &&
        (data instanceof Uint8Array || data instanceof Uint8ClampedArray) &&
        data.length === width! * height! * 4
    );
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
    const out = new Uint8Array(12 + data.length);
    const view = new DataView(out.buffer);
    view.setUint32(0, data.length);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
    return out;
}

function paeth(a: number, b: number, c: number) {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    if (pa <= pb && pa <= pc) return a;
    return pb <= pc ? b : c;
}

/**
 * Writes `raw` with each of the five PNG filters and returns the one whose
 * bytes, read as signed, sum smallest (the usual libpng heuristic).
 */
function bestFilteredRow(
    raw: Uint8Array,
    prev: Uint8Array,
    bpp: number,
    candidates: Uint8Array[]
): Uint8Array {
    const length = raw.length;
    let best = candidates[0];
    let bestSum = Infinity;
    for (let filter = 0; filter < 5; filter++) {
        const out = candidates[filter];
        out[0] = filter;
        let sum = 0;
        for (let i = 0; i < length; i++) {
            const left = i >= bpp ? raw[i - bpp] : 0;
            const up = prev[i];
            let value: number;
            switch (filter) {
                case 0:
                    value = raw[i];
                    break;
                case 1:
                    value = raw[i] - left;
                    break;
                case 2:
                    value = raw[i] - up;
                    break;
                case 3:
                    value = raw[i] - ((left + up) >> 1);
                    break;
                default:
                    value = raw[i] - paeth(left, up, i >= bpp ? prev[i - bpp] : 0);
            }
            value &= 0xff;
            out[i + 1] = value;
            sum += value < 128 ? value : 256 - value;
            if (sum >= bestSum) break;
        }
        if (sum < bestSum) {
            bestSum = sum;
            best = out;
        }
    }
    return best;
}

/**
 * Encodes the image as a lossless 8-bit PNG, handing out its bytes in order.
 * Fully opaque images are written as RGB, others as RGBA. Yields after each
 * slice of rows, with how far it has got.
 */
function* pngParts(
    image: RgbaImage,
    emit: (bytes: Uint8Array) => void,
    level: NonNullable<PngWriteOptions['level']>
): Generator<number, void, void> {
    if (!isRgbaImage(image)) throw new Error('PNG image must be RGBA with positive dimensions');
    const { width, height, data } = image;
    let opaque = true;
    for (let i = 3; i < data.length; i += 4) {
        if (data[i] !== 255) {
            opaque = false;
            break;
        }
    }
    const bpp = opaque ? 3 : 4;
    const stride = width * bpp;

    emit(PNG_SIGNATURE.slice());
    const header = new Uint8Array(13);
    const headerView = new DataView(header.buffer);
    headerView.setUint32(0, width);
    headerView.setUint32(4, height);
    header[8] = 8; // bit depth
    header[9] = opaque ? 2 : 6; // truecolor, with alpha when needed
    emit(pngChunk('IHDR', header));

    let pending: Uint8Array[] = [];
    let pendingBytes = 0;
    const flushIdat = () => {
        if (pendingBytes === 0) return;
        const body = new Uint8Array(pendingBytes);
        let offset = 0;
        for (const part of pending) {
            body.set(part, offset);
            offset += part.length;
        }
        pending = [];
        pendingBytes = 0;
        emit(pngChunk('IDAT', body));
    };
    const zlib = new Zlib({ level }, (chunk) => {
        pending.push(chunk);
        pendingBytes += chunk.length;
        if (pendingBytes >= IDAT_BYTES) flushIdat();
    });

    let raw = new Uint8Array(stride);
    let prev = new Uint8Array(stride);
    const candidates = Array.from({ length: 5 }, () => new Uint8Array(stride + 1));
    const rowsPerBatch = Math.max(1, Math.floor(ROW_BATCH_BYTES / (stride + 1)));
    const batch = new Uint8Array(rowsPerBatch * (stride + 1));
    let batchLength = 0;
    let bytesSinceYield = 0;

    for (let y = 0; y < height; y++) {
        const rowStart = y * width * 4;
        if (opaque) {
            for (let x = 0, s = rowStart, d = 0; x < width; x++, s += 4, d += 3) {
                raw[d] = data[s];
                raw[d + 1] = data[s + 1];
                raw[d + 2] = data[s + 2];
            }
        } else {
            raw.set(data.subarray(rowStart, rowStart + stride));
        }
        batch.set(bestFilteredRow(raw, prev, bpp, candidates), batchLength);
        batchLength += stride + 1;
        [raw, prev] = [prev, raw];

        const last = y === height - 1;
        if (batchLength + stride + 1 > batch.length || last) {
            zlib.push(batch.slice(0, batchLength), last);
            batchLength = 0;
        }
        bytesSinceYield += width * 4;
        if (bytesSinceYield >= YIELD_BYTES && !last) {
            bytesSinceYield = 0;
            yield (y + 1) / height;
        }
    }
    flushIdat();
    emit(pngChunk('IEND', new Uint8Array(0)));
}

/** Encodes a whole PNG in memory. Meant for small images such as thumbnails. */
export function encodePng(image: RgbaImage, level: PngWriteOptions['level'] = 6): Uint8Array {
    const parts: Uint8Array[] = [];
    let total = 0;
    const encoder = pngParts(
        image,
        (bytes) => {
            parts.push(bytes);
            total += bytes.length;
        },
        level
    );
    while (!encoder.next().done) {
        /* no page to yield to */
    }
    const out = new Uint8Array(total);
    let offset = 0;
    for (const part of parts) {
        out.set(part, offset);
        offset += part.length;
    }
    return out;
}

/**
 * Streams a PNG to `emit` a slice at a time, giving the page a turn between
 * slices, so a full-size image is never held whole as encoded bytes.
 */
export async function writePng(
    image: RgbaImage,
    emit: (bytes: Uint8Array) => void,
    options: PngWriteOptions = {}
): Promise<void> {
    for (const fraction of pngParts(image, emit, options.level ?? 6)) {
        options.onProgress?.(fraction);
        await new Promise((resolve) => setTimeout(resolve, 0));
    }
    options.onProgress?.(1);
}

/** Source pixels `[start, end)` that a destination pixel covers, with weights. */
function axisSpans(source: number, target: number): { start: number[]; weights: number[][] } {
    const ratio = source / target;
    const start: number[] = [];
    const weights: number[][] = [];
    for (let d = 0; d < target; d++) {
        if (ratio <= 1) {
            // Enlarging: the nearest source pixel, so pixel art stays crisp.
            start.push(Math.min(source - 1, Math.floor((d + 0.5) * ratio)));
            weights.push([1]);
            continue;
        }
        const from = d * ratio;
        const to = (d + 1) * ratio;
        const first = Math.floor(from);
        const last = Math.min(source, Math.ceil(to));
        const row: number[] = [];
        for (let s = first; s < last; s++) {
            row.push(Math.min(s + 1, to) - Math.max(s, from));
        }
        start.push(first);
        weights.push(row);
    }
    return { start, weights };
}

/**
 * Scales the image to fit a `size` x `size` square, centred on a transparent
 * background. Shrinking averages each covered area (weighted by alpha, so
 * transparent pixels don't darken edges); enlarging repeats pixels.
 */
export function fitImageToSquare(image: RgbaImage, size: number): RgbaImage {
    if (!isRgbaImage(image))
        throw new Error('Thumbnail source must be RGBA with positive dimensions');
    if (!Number.isInteger(size) || size < 1) throw new Error(`Invalid thumbnail size: ${size}`);
    const { width, height, data } = image;
    const scale = Math.min(size / width, size / height);
    const fitW = Math.max(1, Math.min(size, Math.round(width * scale)));
    const fitH = Math.max(1, Math.min(size, Math.round(height * scale)));
    const offsetX = Math.floor((size - fitW) / 2);
    const offsetY = Math.floor((size - fitH) / 2);
    const xs = axisSpans(width, fitW);
    const ys = axisSpans(height, fitH);
    const out = new Uint8Array(size * size * 4);

    for (let dy = 0; dy < fitH; dy++) {
        const sy0 = ys.start[dy];
        const wy = ys.weights[dy];
        for (let dx = 0; dx < fitW; dx++) {
            const sx0 = xs.start[dx];
            const wx = xs.weights[dx];
            let r = 0;
            let g = 0;
            let b = 0;
            let a = 0;
            let total = 0;
            for (let j = 0; j < wy.length; j++) {
                const rowOffset = (sy0 + j) * width;
                for (let i = 0; i < wx.length; i++) {
                    const weight = wy[j] * wx[i];
                    const p = (rowOffset + sx0 + i) * 4;
                    const alphaWeight = data[p + 3] * weight;
                    r += data[p] * alphaWeight;
                    g += data[p + 1] * alphaWeight;
                    b += data[p + 2] * alphaWeight;
                    a += alphaWeight;
                    total += weight;
                }
            }
            const o = ((offsetY + dy) * size + offsetX + dx) * 4;
            if (a > 0) {
                out[o] = Math.round(r / a);
                out[o + 1] = Math.round(g / a);
                out[o + 2] = Math.round(b / a);
                out[o + 3] = Math.round(a / total);
            }
        }
    }
    return { width: size, height: size, data: out };
}
