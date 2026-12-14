/**
 * Reads ZIP archives (3MF packages) that are already in memory, one entry at a time and in
 * bounded chunks, so an entry that inflates to more than Node's longest string (a large
 * 3D/3dmodel.model) can still be scanned. Handles stored and deflated entries and Zip64, which
 * the app's exporter writes for large models.
 */
import { Inflate } from 'fflate';

export interface ZipEntry {
    name: string;
    method: number;
    compressedSize: number;
    size: number;
    /** Offset of the entry's local header. */
    localOffset: number;
    encrypted: boolean;
}

export class ZipFormatError extends Error {}

const EOCD = 0x06054b50;
const ZIP64_LOCATOR = 0x07064b50;
const ZIP64_EOCD = 0x06064b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;

/** Default size of the compressed slices fed to the inflater. */
export const ZIP_READ_CHUNK = 1 << 20;

function u64(view: DataView, at: number): number {
    const value = view.getBigUint64(at, true);
    if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new ZipFormatError('size out of range');
    return Number(value);
}

/** List the archive's entries from its central directory. */
export function readZipDirectory(bytes: Uint8Array): ZipEntry[] {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let eocd = -1;
    for (let at = bytes.length - 22; at >= Math.max(0, bytes.length - 22 - 0xffff); at--) {
        if (view.getUint32(at, true) === EOCD) {
            eocd = at;
            break;
        }
    }
    if (eocd < 0) throw new ZipFormatError('no end of central directory');
    let count = view.getUint16(eocd + 10, true);
    let size = view.getUint32(eocd + 12, true);
    let offset = view.getUint32(eocd + 16, true);
    if (count === 0xffff || size === 0xffffffff || offset === 0xffffffff) {
        const locator = eocd - 20;
        if (locator < 0 || view.getUint32(locator, true) !== ZIP64_LOCATOR) {
            throw new ZipFormatError('missing Zip64 locator');
        }
        const record = u64(view, locator + 8);
        if (record + 56 > bytes.length || view.getUint32(record, true) !== ZIP64_EOCD) {
            throw new ZipFormatError('missing Zip64 end record');
        }
        count = u64(view, record + 32);
        size = u64(view, record + 40);
        offset = u64(view, record + 48);
    }
    if (offset + size > bytes.length) throw new ZipFormatError('central directory out of range');
    const entries: ZipEntry[] = [];
    const decoder = new TextDecoder();
    let at = offset;
    for (let i = 0; i < count; i++) {
        if (at + 46 > offset + size || view.getUint32(at, true) !== CENTRAL) {
            throw new ZipFormatError('damaged central directory');
        }
        const flags = view.getUint16(at + 8, true);
        const method = view.getUint16(at + 10, true);
        let compressedSize = view.getUint32(at + 20, true);
        let uncompressedSize = view.getUint32(at + 24, true);
        const nameLength = view.getUint16(at + 28, true);
        const extraLength = view.getUint16(at + 30, true);
        const commentLength = view.getUint16(at + 32, true);
        let localOffset = view.getUint32(at + 42, true);
        const nameStart = at + 46;
        const extraEnd = nameStart + nameLength + extraLength;
        if (extraEnd > offset + size) throw new ZipFormatError('damaged central directory');
        const name = decoder.decode(bytes.subarray(nameStart, nameStart + nameLength));
        for (let extra = nameStart + nameLength; extra + 4 <= extraEnd; ) {
            const id = view.getUint16(extra, true);
            const length = view.getUint16(extra + 2, true);
            if (id === 0x0001) {
                let field = extra + 4;
                const end = field + length;
                const next = () => {
                    if (field + 8 > end) throw new ZipFormatError('damaged Zip64 field');
                    const value = u64(view, field);
                    field += 8;
                    return value;
                };
                if (uncompressedSize === 0xffffffff) uncompressedSize = next();
                if (compressedSize === 0xffffffff) compressedSize = next();
                if (localOffset === 0xffffffff) localOffset = next();
            }
            extra += 4 + length;
        }
        entries.push({
            name,
            method,
            compressedSize,
            size: uncompressedSize,
            localOffset,
            encrypted: (flags & 1) !== 0,
        });
        at = extraEnd + commentLength;
    }
    return entries;
}

/**
 * Hand an entry's uncompressed bytes to `onData` in chunks of at most about `chunkSize`
 * compressed bytes each, never holding the whole entry at once.
 */
export function readZipEntry(
    bytes: Uint8Array,
    entry: ZipEntry,
    onData: (chunk: Uint8Array) => void,
    chunkSize = ZIP_READ_CHUNK
): void {
    if (entry.encrypted) throw new ZipFormatError(`${entry.name} is encrypted`);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const header = entry.localOffset;
    if (header + 30 > bytes.length || view.getUint32(header, true) !== LOCAL) {
        throw new ZipFormatError(`${entry.name}: damaged local header`);
    }
    const start =
        header + 30 + view.getUint16(header + 26, true) + view.getUint16(header + 28, true);
    const end = start + entry.compressedSize;
    if (end > bytes.length) throw new ZipFormatError(`${entry.name}: truncated entry`);
    const step = Math.max(1, Math.floor(chunkSize));
    let produced = 0;
    const deliver = (chunk: Uint8Array) => {
        if (!chunk.length) return;
        produced += chunk.length;
        if (produced > entry.size) throw new ZipFormatError(`${entry.name}: larger than declared`);
        onData(chunk);
    };
    if (entry.method === 0) {
        for (let at = start; at < end; at += step) {
            deliver(bytes.subarray(at, Math.min(end, at + step)));
        }
    } else if (entry.method === 8) {
        const inflater = new Inflate((chunk) => deliver(chunk));
        if (start === end) inflater.push(new Uint8Array(0), true);
        for (let at = start; at < end; at += step) {
            const next = Math.min(end, at + step);
            inflater.push(bytes.subarray(at, next), next === end);
        }
    } else {
        throw new ZipFormatError(`${entry.name}: compression method ${entry.method}`);
    }
    if (produced !== entry.size) throw new ZipFormatError(`${entry.name}: truncated data`);
}

/** Read a small entry whole; larger than `limit` bytes is an error. */
export function readZipEntryBytes(bytes: Uint8Array, entry: ZipEntry, limit: number): Uint8Array {
    if (entry.size > limit) {
        throw new ZipFormatError(`${entry.name} is larger than ${limit} bytes`);
    }
    const out = new Uint8Array(entry.size);
    let at = 0;
    readZipEntry(bytes, entry, (chunk) => {
        out.set(chunk, at);
        at += chunk.length;
    });
    return out;
}
