import { Deflate } from 'fflate';
import { crc32 } from './crc32.ts';
import { meshRowsXml, type MeshRows } from './meshRows.ts';
import { WasmZipDeflater, ZIP_INPUT_BYTES, type ZipEntryWasm } from './zipEntryWasm.ts';

export { crc32 };

/** One file being written into a {@link StreamingZipWriter}. */
export interface ZipEntryWriter {
    /** Compresses (or stores) and appends the next bytes of the file. */
    write(bytes: Uint8Array): void;
    /** Appends mesh rows as text. */
    writeRows(rows: MeshRows): void;
    /** Finishes the file. */
    close(): void;
    /**
     * Drops the file: nothing of it reaches the archive, its name is free
     * again and the next entry can begin. Does nothing once closed.
     */
    abort(): void;
}

export interface ZipEntryOptions {
    /**
     * Store the bytes uncompressed (method 0). For data that is already
     * compressed, such as PNG, where deflating again only costs time.
     */
    store?: boolean;
    /** A large file, worth the archive's WebAssembly kernel if it has one. */
    large?: boolean;
}

export interface StreamingZipWriterOptions {
    /** Deflate level, 0-9. */
    level?: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
    /** Modification time stored for every entry. */
    date?: Date;
    /** Write Zip64 records even when every size fits in 32 bits. */
    forceZip64?: boolean;
    /** Compresses `large` files; when it fails, fflate compresses the rest of the file. */
    wasm?: ZipEntryWasm | null;
    /** Called with the reason when the kernel fails; it is not used again. */
    onWasmFailure?: (reason: string) => void;
}

const UINT32_MAX = 0xffffffff;
const UINT16_MAX = 0xffff;
// Compressed bytes move into a Blob this often, so a large file does not stay
// in the page's memory as typed arrays until the package is done.
const BLOB_ROLL_BYTES = 32 * 1024 * 1024;

/**
 * Which Zip64 fields an entry needs. A 32-bit field holding 0xFFFFFFFF means
 * "see the Zip64 extra field", so that value itself already needs Zip64.
 */
export function entryZip64(size: number, compressedSize: number, offset: number) {
    return {
        sizes: size >= UINT32_MAX || compressedSize >= UINT32_MAX,
        offset: offset >= UINT32_MAX,
    };
}

/**
 * Whether the end of the archive needs Zip64 records: 0xFFFF entries already
 * does, and so does any entry with a Zip64 field, since some readers only
 * look for Zip64 extra fields once they have found the Zip64 end records.
 */
export function endZip64(
    count: number,
    centralSize: number,
    centralOffset: number,
    entryUsesZip64: boolean
) {
    return (
        entryUsesZip64 ||
        count >= UINT16_MAX ||
        centralSize >= UINT32_MAX ||
        centralOffset >= UINT32_MAX
    );
}

function setUint64(view: DataView, offset: number, value: number) {
    view.setUint32(offset, value >>> 0, true);
    view.setUint32(offset + 4, Math.floor(value / 0x100000000), true);
}

function dosDateTime(date: Date): { time: number; date: number } {
    return {
        time:
            (date.getUTCHours() << 11) |
            (date.getUTCMinutes() << 5) |
            Math.floor(date.getUTCSeconds() / 2),
        date:
            ((Math.max(1980, date.getUTCFullYear()) - 1980) << 9) |
            ((date.getUTCMonth() + 1) << 5) |
            date.getUTCDate(),
    };
}

/** Collects output bytes, moving them into Blobs as they pile up. */
class BlobChunks {
    private blobs: Blob[] = [];
    private pending: Uint8Array<ArrayBuffer>[] = [];
    private pendingBytes = 0;
    size = 0;

    push(bytes: Uint8Array<ArrayBuffer>) {
        if (bytes.length === 0) return;
        this.pending.push(bytes);
        this.pendingBytes += bytes.length;
        this.size += bytes.length;
        if (this.pendingBytes >= BLOB_ROLL_BYTES) this.roll();
    }

    private roll() {
        if (this.pending.length === 0) return;
        this.blobs.push(new Blob(this.pending));
        this.pending = [];
        this.pendingBytes = 0;
    }

    take(): Blob[] {
        this.roll();
        const blobs = this.blobs;
        this.blobs = [];
        this.size = 0;
        return blobs;
    }
}

interface CentralRecord {
    name: Uint8Array;
    utf8: boolean;
    method: number;
    crc: number;
    compressedSize: number;
    size: number;
    offset: number;
    directory: boolean;
}

/**
 * Writes a ZIP archive one file at a time, compressing each file as its bytes
 * arrive, so a file never has to exist whole in memory. Uses Zip64 records
 * only where a size or offset needs them, so ordinary packages stay plain ZIPs.
 */
export class StreamingZipWriter {
    private readonly output = new BlobChunks();
    private readonly parts: Blob[] = [];
    private offset = 0;
    private readonly records: CentralRecord[] = [];
    private readonly names = new Set<string>();
    private readonly level: NonNullable<StreamingZipWriterOptions['level']>;
    private readonly stamp: { time: number; date: number };
    private readonly forceZip64: boolean;
    private wasm: ZipEntryWasm | null;
    private readonly onWasmFailure?: (reason: string) => void;
    private writing = false;
    private finished = false;

    constructor(options: StreamingZipWriterOptions = {}) {
        this.level = options.level ?? 1;
        this.stamp = dosDateTime(options.date ?? new Date());
        this.forceZip64 = options.forceZip64 ?? false;
        this.wasm = options.wasm ?? null;
        this.onWasmFailure = options.onWasmFailure;
    }

    /** Adds an empty folder entry. `name` ends with "/". */
    addDirectory(name: string) {
        if (!name.endsWith('/')) throw new Error(`ZIP folder name must end with "/": ${name}`);
        this.beginEntry(name);
        this.appendEntry(name, 0, 0, 0, 0, [], true);
        this.writing = false;
    }

    addFile(name: string, data: string | Uint8Array, options: ZipEntryOptions = {}) {
        const entry = this.beginFile(name, options);
        entry.write(typeof data === 'string' ? new TextEncoder().encode(data) : data);
        entry.close();
    }

    beginFile(name: string, options: ZipEntryOptions = {}): ZipEntryWriter {
        this.beginEntry(name);
        const data = new BlobChunks();
        let crc = 0;
        let size = 0;
        let closed = false;
        const createDeflate = () =>
            new Deflate({ level: this.level }, (chunk) => {
                data.push(chunk as Uint8Array<ArrayBuffer>);
            });
        let kernel: WasmZipDeflater | null = null;
        // The kernel's output always ends on a byte boundary between deflate blocks, so after a
        // failure fflate can add the rest of the file as further blocks.
        const tryKernel = <T>(work: () => T): T | null => {
            try {
                return work();
            } catch (error) {
                kernel?.free();
                kernel = null;
                this.wasm = null;
                this.onWasmFailure?.(error instanceof Error ? error.message : String(error));
                return null;
            }
        };
        if (this.wasm && options.large && !options.store) {
            const wasm = this.wasm;
            kernel = tryKernel(() => new WasmZipDeflater(wasm));
        }
        let deflate = options.store || kernel ? null : createDeflate();
        const add = (piece: ReturnType<WasmZipDeflater['write']>) => {
            data.push(piece.bytes);
            size += piece.written;
            crc = piece.crc;
        };
        const write = (bytes: Uint8Array) => {
            if (closed) throw new Error(`ZIP entry already closed: ${name}`);
            let start = 0;
            while (kernel && start < bytes.length) {
                const active: WasmZipDeflater = kernel;
                const part = bytes.subarray(start, start + ZIP_INPUT_BYTES);
                const piece = tryKernel(() => active.write(part));
                if (!piece) break;
                add(piece);
                start += part.length;
            }
            const rest = bytes.subarray(start);
            if (rest.length === 0) return;
            crc = crc32(rest, crc);
            size += rest.length;
            // Stored bytes are kept, so copy them: the caller may reuse its buffer.
            if (options.store) data.push(rest.slice() as Uint8Array<ArrayBuffer>);
            else (deflate ??= createDeflate()).push(rest);
        };
        return {
            write,
            writeRows: (rows) => {
                if (closed) throw new Error(`ZIP entry already closed: ${name}`);
                const { kind, values } = rows;
                const step = 3 * Math.floor(ZIP_INPUT_BYTES / values.BYTES_PER_ELEMENT / 3);
                for (let at = 0; at < values.length; at += step) {
                    const part = { kind, values: values.subarray(at, at + step) } as MeshRows;
                    const active: WasmZipDeflater | null = kernel;
                    const piece = active && tryKernel(() => active.writeRows(part));
                    if (piece) add(piece);
                    else write(new TextEncoder().encode(meshRowsXml(part)));
                }
            },
            close: () => {
                if (closed) return;
                closed = true;
                if (kernel) {
                    const active: WasmZipDeflater = kernel;
                    const piece = tryKernel(() => active.finish());
                    if (piece) {
                        // The piece is a copy, so nothing after this can leave the kernel's memory.
                        active.free();
                        kernel = null;
                        add(piece);
                    } else {
                        deflate = createDeflate();
                    }
                }
                deflate?.push(new Uint8Array(0), true);
                const compressedSize = data.size;
                const method = options.store ? 0 : 8;
                this.appendEntry(name, method, crc, compressedSize, size, data.take(), false);
                this.writing = false;
            },
            abort: () => {
                if (closed) return;
                closed = true;
                kernel?.free();
                kernel = null;
                data.take();
                this.names.delete(name);
                this.writing = false;
            },
        };
    }

    /** Ends the archive. The writer can't be used afterwards. */
    finish(type = 'application/zip'): Blob {
        if (this.writing) throw new Error('ZIP entry still open');
        if (this.finished) throw new Error('ZIP archive already finished');
        this.finished = true;
        const centralOffset = this.offset;
        for (const record of this.records) this.push(this.centralHeader(record));
        const centralSize = this.offset - centralOffset;
        const count = this.records.length;
        const entryUsesZip64 = this.records.some((record) => {
            const needs = this.zip64(record);
            return needs.sizes || needs.offset;
        });
        const zip64 =
            this.forceZip64 || endZip64(count, centralSize, centralOffset, entryUsesZip64);
        if (zip64) {
            const zip64EndOffset = this.offset;
            const end = new DataView(new ArrayBuffer(56));
            end.setUint32(0, 0x06064b50, true);
            setUint64(end, 4, 44);
            end.setUint16(12, 45, true);
            end.setUint16(14, 45, true);
            setUint64(end, 24, count);
            setUint64(end, 32, count);
            setUint64(end, 40, centralSize);
            setUint64(end, 48, centralOffset);
            this.push(new Uint8Array(end.buffer));
            const locator = new DataView(new ArrayBuffer(20));
            locator.setUint32(0, 0x07064b50, true);
            setUint64(locator, 8, zip64EndOffset);
            locator.setUint32(16, 1, true);
            this.push(new Uint8Array(locator.buffer));
        }
        const end = new DataView(new ArrayBuffer(22));
        end.setUint32(0, 0x06054b50, true);
        end.setUint16(8, zip64 ? UINT16_MAX : count, true);
        end.setUint16(10, zip64 ? UINT16_MAX : count, true);
        end.setUint32(12, zip64 ? UINT32_MAX : centralSize, true);
        end.setUint32(16, zip64 ? UINT32_MAX : centralOffset, true);
        this.push(new Uint8Array(end.buffer));
        this.parts.push(...this.output.take());
        return new Blob(this.parts, { type });
    }

    private beginEntry(name: string) {
        if (this.finished) throw new Error('ZIP archive already finished');
        if (this.writing) throw new Error('Another ZIP entry is still open');
        if (this.names.has(name)) throw new Error(`Duplicate ZIP entry: ${name}`);
        this.names.add(name);
        this.writing = true;
    }

    private push(bytes: Uint8Array<ArrayBuffer>) {
        this.output.push(bytes);
        this.offset += bytes.length;
    }

    private appendEntry(
        name: string,
        method: number,
        crc: number,
        compressedSize: number,
        size: number,
        data: Blob[],
        directory: boolean
    ) {
        const encodedName = new TextEncoder().encode(name);
        const record: CentralRecord = {
            name: encodedName,
            // Bit 11 marks UTF-8 names; plain ASCII names don't need it.
            utf8: encodedName.length !== name.length,
            method,
            crc,
            compressedSize,
            size,
            offset: this.offset,
            directory,
        };
        this.records.push(record);
        this.push(this.localHeader(record));
        // Header bytes must come before the entry's Blobs in the archive.
        this.parts.push(...this.output.take());
        this.parts.push(...data);
        this.offset += compressedSize;
    }

    private zip64(record: CentralRecord) {
        if (this.forceZip64) return { sizes: true, offset: true };
        return entryZip64(record.size, record.compressedSize, record.offset);
    }

    private localHeader(record: CentralRecord): Uint8Array<ArrayBuffer> {
        const needs = this.zip64(record);
        const zip64 = needs.sizes;
        const extraLength = zip64 ? 20 : 0;
        const view = new DataView(new ArrayBuffer(30 + record.name.length + extraLength));
        view.setUint32(0, 0x04034b50, true);
        // Matches the central header's version needed.
        view.setUint16(4, needs.sizes || needs.offset ? 45 : 20, true);
        view.setUint16(6, record.utf8 ? 0x0800 : 0, true);
        view.setUint16(8, record.method, true);
        view.setUint16(10, this.stamp.time, true);
        view.setUint16(12, this.stamp.date, true);
        view.setUint32(14, record.crc, true);
        view.setUint32(18, zip64 ? UINT32_MAX : record.compressedSize, true);
        view.setUint32(22, zip64 ? UINT32_MAX : record.size, true);
        view.setUint16(26, record.name.length, true);
        view.setUint16(28, extraLength, true);
        const bytes = new Uint8Array(view.buffer);
        bytes.set(record.name, 30);
        if (zip64) {
            const extra = 30 + record.name.length;
            view.setUint16(extra, 0x0001, true);
            view.setUint16(extra + 2, 16, true);
            setUint64(view, extra + 4, record.size);
            setUint64(view, extra + 12, record.compressedSize);
        }
        return bytes;
    }

    private centralHeader(record: CentralRecord): Uint8Array<ArrayBuffer> {
        const { sizes: zip64Size, offset: zip64Offset } = this.zip64(record);
        const extraFields = (zip64Size ? 2 : 0) + (zip64Offset ? 1 : 0);
        const extraLength = extraFields > 0 ? 4 + extraFields * 8 : 0;
        const zip64 = extraFields > 0;
        const view = new DataView(new ArrayBuffer(46 + record.name.length + extraLength));
        view.setUint32(0, 0x02014b50, true);
        view.setUint16(4, zip64 ? 45 : 20, true);
        view.setUint16(6, zip64 ? 45 : 20, true);
        view.setUint16(8, record.utf8 ? 0x0800 : 0, true);
        view.setUint16(10, record.method, true);
        view.setUint16(12, this.stamp.time, true);
        view.setUint16(14, this.stamp.date, true);
        view.setUint32(16, record.crc, true);
        view.setUint32(20, zip64Size ? UINT32_MAX : record.compressedSize, true);
        view.setUint32(24, zip64Size ? UINT32_MAX : record.size, true);
        view.setUint16(28, record.name.length, true);
        view.setUint16(30, extraLength, true);
        // MS-DOS directory attribute.
        view.setUint32(38, record.directory ? 0x10 : 0, true);
        view.setUint32(42, zip64Offset ? UINT32_MAX : record.offset, true);
        const bytes = new Uint8Array(view.buffer);
        bytes.set(record.name, 46);
        if (zip64) {
            let field = 46 + record.name.length;
            view.setUint16(field, 0x0001, true);
            view.setUint16(field + 2, extraFields * 8, true);
            field += 4;
            if (zip64Size) {
                setUint64(view, field, record.size);
                setUint64(view, field + 8, record.compressedSize);
                field += 16;
            }
            if (zip64Offset) setUint64(view, field, record.offset);
        }
        return bytes;
    }
}
