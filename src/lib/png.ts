import { Zlib } from 'fflate';
import { yieldToEventLoop } from './yield.ts';
import { crc32 } from './zipWriter.ts';

/** Straight (not premultiplied) 8-bit RGBA pixels, row by row from the top. */
export interface RgbaImage {
    width: number;
    height: number;
    data: Uint8Array | Uint8ClampedArray;
}

type RgbaBand = Uint8Array | Uint8ClampedArray;

/**
 * An image read a band of rows at a time, so a large one never has to exist
 * whole in memory. `readRows(y, rows)` returns rows `[y, y + rows)` as
 * straight 8-bit RGBA, `rows * width * 4` bytes. Callers ask for bands in
 * top-to-bottom order and never hold more than one at a time. Worker exports
 * can fetch each band asynchronously from the page.
 */
export interface RgbaRowSource {
    width: number;
    height: number;
    readRows(y: number, rows: number): RgbaBand | Promise<RgbaBand>;
}

export type RgbaPixels = RgbaImage | RgbaRowSource;

export interface PngWriteOptions {
    /** zlib level, 0-9. Defaults to {@link defaultPngLevel}. */
    level?: ZlibLevel;
    /**
     * Whether every pixel is opaque, when the caller already knows (for
     * example from a thumbnail pass), so the encoder needn't read the image an
     * extra time to find out. An opaque image is written as RGB; meeting a
     * pixel that isn't opaque after all fails the encode.
     */
    opaque?: boolean;
    /** How far the encode has got, from 0 to 1. */
    onProgress?: (fraction: number) => void;
}

type ZlibLevel = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

const PNG_SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
// Filtered rows go to zlib in batches this big, and compressed bytes leave in
// IDAT chunks this big, so a large image never has to exist whole as a PNG.
const ROW_BATCH_BYTES = 1024 * 1024;
const IDAT_BYTES = 256 * 1024;
// Async work gives the page a turn after this much raw image data.
const YIELD_BYTES = 1024 * 1024;
// Pixels are read in bands of about this many bytes: 64 rows of a 16384 px
// wide canvas.
const BAND_BYTES = 4 * 1024 * 1024;
// Above this many pixels the encoder trades a little size for speed.
const LARGE_IMAGE_PIXELS = 4 * 1024 * 1024;

/** zlib level for an image this size: fast for large images, tighter for small. */
export function defaultPngLevel(width: number, height: number): ZlibLevel {
    return width * height > LARGE_IMAGE_PIXELS ? 2 : 6;
}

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

export function isRgbaRowSource(source: unknown): source is RgbaRowSource {
    if (!source || typeof source !== 'object') return false;
    const { width, height, readRows } = source as Partial<RgbaRowSource>;
    return (
        Number.isInteger(width) &&
        Number.isInteger(height) &&
        width! > 0 &&
        height! > 0 &&
        // PNG dimensions are 31-bit.
        width! <= 0x7fffffff &&
        height! <= 0x7fffffff &&
        typeof readRows === 'function'
    );
}

/** Reads an in-memory image through the row interface, without copying. */
export function imageRowSource(image: RgbaImage) {
    const { width, height, data } = image;
    return {
        width,
        height,
        readRows: (y, rows) => data.subarray(y * width * 4, (y + rows) * width * 4),
    } satisfies RgbaRowSource;
}

/** The pixels as a row source, or null if they are neither form. */
export function toRowSource(pixels: unknown): RgbaRowSource | null {
    if (isRgbaImage(pixels)) return imageRowSource(pixels);
    if (isRgbaRowSource(pixels)) return pixels;
    return null;
}

/** Rows per band for an image this wide. */
function bandRows(width: number): number {
    return Math.max(1, Math.floor(BAND_BYTES / (width * 4)));
}

/**
 * Hands out rows of `source` in order through bounded bands. `row(y)` returns
 * the row's bytes; `y` must not go back before the current band.
 */
function bandReader(source: RgbaRowSource) {
    const { width, height } = source;
    const rowBytes = width * 4;
    const rowsPerBand = bandRows(width);
    let bandStart = 0;
    let bandEnd = 0;
    let band: Uint8Array | Uint8ClampedArray = new Uint8Array(0);
    return {
        /** Whether reading row `y` will fetch a new band. */
        needsBand: (y: number) => y >= bandEnd,
        *row(y: number): Generator<Promise<void>, RgbaBand, void> {
            if (y < bandStart) throw new Error('Image rows must be read in order');
            if (y >= bandEnd) {
                const rows = Math.min(rowsPerBand, height - y);
                const next = source.readRows(y, rows);
                if (next instanceof Promise) {
                    yield next.then((pixels) => {
                        band = pixels;
                    });
                } else {
                    band = next;
                }
                if (
                    !(band instanceof Uint8Array || band instanceof Uint8ClampedArray) ||
                    band.length !== rows * rowBytes
                ) {
                    throw new Error(`Image rows ${y}-${y + rows} are not RGBA pixels`);
                }
                bandStart = y;
                bandEnd = y + rows;
            }
            const offset = (y - bandStart) * rowBytes;
            return band.subarray(offset, offset + rowBytes);
        },
    };
}

/** Whether every pixel is opaque, reading the source a band at a time. */
function* scanOpaque(source: RgbaRowSource): Generator<Promise<void> | number, boolean, void> {
    const reader = bandReader(source);
    for (let y = 0; y < source.height; y++) {
        const fresh = y > 0 && reader.needsBand(y);
        const row = yield* reader.row(y);
        for (let i = 3; i < row.length; i += 4) if (row[i] !== 255) return false;
        if (fresh) yield 0;
    }
    return true;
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

/** Runs a generator to the end without giving the page a turn. */
function drain<T>(parts: Generator<unknown, T, void>): T {
    for (;;) {
        const step = parts.next();
        if (step.done) return step.value;
        if (step.value instanceof Promise) {
            // A synchronous caller cannot consume the pending read, including a rejection.
            void step.value.catch(() => {});
            throw new Error('Use an asynchronous PNG encoder or thumbnail for asynchronous rows');
        }
    }
}

/** Runs a generator to the end, giving the page a turn at each yield. */
async function drainAsync<T>(
    parts: Generator<number | void | Promise<void>, T, void>,
    onStep?: (fraction: number) => void
): Promise<T> {
    for (;;) {
        const step = parts.next();
        if (step.done) return step.value;
        if (step.value instanceof Promise) {
            await step.value;
            continue;
        }
        if (typeof step.value === 'number') onStep?.(step.value);
        await yieldToEventLoop();
    }
}

function sourceOrThrow(pixels: RgbaPixels, what: string): RgbaRowSource {
    const source = toRowSource(pixels);
    if (!source) throw new Error(`${what} must be RGBA with positive dimensions`);
    return source;
}

/**
 * Encodes the image as a lossless 8-bit PNG, handing out its bytes in order.
 * Fully opaque images are written as RGB, others as RGBA. Pixels are read a
 * band at a time. Yields after each slice of rows, with how far it has got.
 */
function* pngParts(
    source: RgbaRowSource,
    emit: (bytes: Uint8Array) => void,
    options: PngWriteOptions
): Generator<number | Promise<void>, void, void> {
    const { width, height } = source;
    const level = options.level ?? defaultPngLevel(width, height);
    const opaque = options.opaque ?? (yield* scanOpaque(source));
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

    const reader = bandReader(source);
    let raw = new Uint8Array(stride);
    let prev = new Uint8Array(stride);
    const candidates = Array.from({ length: 5 }, () => new Uint8Array(stride + 1));
    const rowsPerBatch = Math.max(1, Math.floor(ROW_BATCH_BYTES / (stride + 1)));
    const batch = new Uint8Array(rowsPerBatch * (stride + 1));
    let batchLength = 0;
    let bytesSinceYield = 0;

    for (let y = 0; y < height; y++) {
        const row = yield* reader.row(y);
        if (opaque) {
            for (let s = 0, d = 0; s < row.length; s += 4, d += 3) {
                if (row[s + 3] !== 255) {
                    throw new Error(`PNG image said to be opaque has transparency in row ${y}`);
                }
                raw[d] = row[s];
                raw[d + 1] = row[s + 1];
                raw[d + 2] = row[s + 2];
            }
        } else {
            raw.set(row);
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
export function encodePng(pixels: RgbaPixels, options: Omit<PngWriteOptions, 'onProgress'> = {}) {
    const source = sourceOrThrow(pixels, 'PNG image');
    const parts: Uint8Array[] = [];
    let total = 0;
    drain(
        pngParts(
            source,
            (bytes) => {
                parts.push(bytes);
                total += bytes.length;
            },
            options
        )
    );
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
 * slices. Pixels are read a band at a time and the encoded bytes leave as
 * they are made, so a full-size image is never held whole, raw or encoded.
 */
export async function writePng(
    pixels: RgbaPixels,
    emit: (bytes: Uint8Array) => void,
    options: PngWriteOptions = {}
): Promise<void> {
    const source = sourceOrThrow(pixels, 'PNG image');
    await drainAsync(pngParts(source, emit, options), options.onProgress);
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

export interface FittedImage {
    image: RgbaImage;
    /** Whether every source pixel was opaque. */
    opaque: boolean;
}

/**
 * Scales the source into a square, reading it a band at a time from the top,
 * and notes whether it was fully opaque. Yields after each new band.
 */
function* fitParts(
    source: RgbaRowSource,
    size: number
): Generator<void | Promise<void>, FittedImage, void> {
    if (!Number.isInteger(size) || size < 1) throw new Error(`Invalid thumbnail size: ${size}`);
    const { width, height } = source;
    const scale = Math.min(size / width, size / height);
    const fitW = Math.max(1, Math.min(size, Math.round(width * scale)));
    const fitH = Math.max(1, Math.min(size, Math.round(height * scale)));
    const offsetX = Math.floor((size - fitW) / 2);
    const offsetY = Math.floor((size - fitH) / 2);
    const xs = axisSpans(width, fitW);
    const ys = axisSpans(height, fitH);
    const out = new Uint8Array(size * size * 4);
    // Per destination pixel of the current row: r, g, b, alpha weight, weight.
    const sums = new Float64Array(fitW * 5);
    const reader = bandReader(source);
    let opaque = true;
    let scanned = 0;

    for (let dy = 0; dy < fitH; dy++) {
        const sy0 = ys.start[dy];
        const wy = ys.weights[dy];
        sums.fill(0);
        for (let j = 0; j < wy.length; j++) {
            const y = sy0 + j;
            if (y > 0 && reader.needsBand(y)) yield;
            const row = yield* reader.row(y);
            if (opaque && y >= scanned) {
                for (let i = 3; i < row.length; i += 4) {
                    if (row[i] !== 255) {
                        opaque = false;
                        break;
                    }
                }
                scanned = y + 1;
            }
            for (let dx = 0; dx < fitW; dx++) {
                const sx0 = xs.start[dx];
                const wx = xs.weights[dx];
                const s = dx * 5;
                for (let i = 0; i < wx.length; i++) {
                    const weight = wy[j] * wx[i];
                    const p = (sx0 + i) * 4;
                    const alphaWeight = row[p + 3] * weight;
                    sums[s] += row[p] * alphaWeight;
                    sums[s + 1] += row[p + 1] * alphaWeight;
                    sums[s + 2] += row[p + 2] * alphaWeight;
                    sums[s + 3] += alphaWeight;
                    sums[s + 4] += weight;
                }
            }
        }
        for (let dx = 0; dx < fitW; dx++) {
            const s = dx * 5;
            const a = sums[s + 3];
            if (a <= 0) continue;
            const o = ((offsetY + dy) * size + offsetX + dx) * 4;
            out[o] = Math.round(sums[s] / a);
            out[o + 1] = Math.round(sums[s + 1] / a);
            out[o + 2] = Math.round(sums[s + 2] / a);
            out[o + 3] = Math.round(a / sums[s + 4]);
        }
    }
    // Shrinking reads every row; enlarging can skip some, so check the rest.
    if (opaque && scanned < height) {
        for (let y = scanned; y < height && opaque; y++) {
            if (y > 0 && reader.needsBand(y)) yield;
            const row = yield* reader.row(y);
            for (let i = 3; i < row.length; i += 4) {
                if (row[i] !== 255) {
                    opaque = false;
                    break;
                }
            }
        }
    }
    return { image: { width: size, height: size, data: out }, opaque };
}

/**
 * Scales the image to fit a `size` x `size` square, centred on a transparent
 * background. Shrinking averages each covered area (weighted by alpha, so
 * transparent pixels don't darken edges); enlarging repeats pixels.
 */
export function fitImageToSquare(pixels: RgbaPixels, size: number): RgbaImage {
    return drain(fitParts(sourceOrThrow(pixels, 'Thumbnail source'), size)).image;
}

/**
 * {@link fitImageToSquare} that reads the source a band at a time and gives
 * the page a turn between bands, for full-size canvases. Also reports whether
 * the source was fully opaque, so a later PNG encode needn't check again.
 */
export function fitImageToSquareAsync(pixels: RgbaPixels, size: number): Promise<FittedImage> {
    let parts: Generator<void | Promise<void>, FittedImage, void>;
    try {
        parts = fitParts(sourceOrThrow(pixels, 'Thumbnail source'), size);
    } catch (err) {
        return Promise.reject(err);
    }
    return drainAsync(parts);
}
