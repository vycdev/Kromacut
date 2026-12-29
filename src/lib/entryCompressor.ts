/**
 * Compresses the bytes and mesh rows of one ZIP entry, or of a part of one, with the WebAssembly
 * kernel when there is one and fflate otherwise.
 */
import { Deflate } from 'fflate';
import { crc32, crc32Combine } from './crc32.ts';
import { meshRowsXml, type MeshRows } from './meshRows.ts';
import { WasmZipDeflater, ZIP_INPUT_BYTES, type ZipEntryWasm } from './zipEntryWasm.ts';

export interface EntryCompressorOptions {
    /** Deflate level, or `store` to keep the bytes as they are. */
    level: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 'store';
    wasm?: ZipEntryWasm | null;
    /** Called with the reason when the kernel fails; fflate compresses what is left. */
    onWasmFailure?: (reason: string) => void;
}

export class EntryCompressor {
    /** Bytes so far, before compression. */
    size = 0;
    /** The CRC-32 of those bytes. */
    crc = 0;
    private readonly emit: (bytes: Uint8Array<ArrayBuffer>) => void;
    private readonly options: EntryCompressorOptions;
    private wasm: ZipEntryWasm | null;
    private kernel: WasmZipDeflater | null = null;
    /** What came before the kernel's own bytes, and how many those are. */
    private kernelStart = { crc: 0, size: 0 };
    private deflate: Deflate | null = null;

    constructor(emit: (bytes: Uint8Array<ArrayBuffer>) => void, options: EntryCompressorOptions) {
        this.emit = emit;
        this.options = options;
        this.wasm = options.level === 'store' ? null : (options.wasm ?? null);
        this.activeKernel();
    }

    /** The kernel, unless there is none, it failed, or fflate is in the middle of a block. */
    private activeKernel(): WasmZipDeflater | null {
        if (!this.kernel && this.wasm && !this.deflate) {
            const { wasm } = this;
            this.kernel = this.tryKernel(() => new WasmZipDeflater(wasm));
            this.kernelStart = { crc: this.crc, size: this.size };
        }
        return this.kernel;
    }

    /**
     * The kernel's output always ends on a byte boundary between deflate blocks, so after a failure
     * fflate can add the rest of the file as further blocks.
     */
    private tryKernel<T>(work: () => T): T | null {
        try {
            return work();
        } catch (error) {
            this.free();
            this.wasm = null;
            this.options.onWasmFailure?.(error instanceof Error ? error.message : String(error));
            return null;
        }
    }

    private add(piece: ReturnType<WasmZipDeflater['write']>) {
        this.emit(piece.bytes);
        this.size += piece.written;
        const { crc, size } = this.kernelStart;
        this.crc = size === 0 ? piece.crc : crc32Combine(crc, piece.crc, this.size - size);
    }

    private activeDeflate(): Deflate {
        const { level } = this.options;
        return (this.deflate ??= new Deflate({ level: level === 'store' ? 0 : level }, (chunk) =>
            this.emit(chunk as Uint8Array<ArrayBuffer>)
        ));
    }

    write(bytes: Uint8Array) {
        let start = 0;
        for (let kernel; start < bytes.length && (kernel = this.activeKernel()); ) {
            const active = kernel;
            const part = bytes.subarray(start, start + ZIP_INPUT_BYTES);
            const piece = this.tryKernel(() => active.write(part));
            if (!piece) break;
            this.add(piece);
            start += part.length;
        }
        const rest = bytes.subarray(start);
        if (rest.length === 0) return;
        this.crc = crc32(rest, this.crc);
        this.size += rest.length;
        // Stored bytes are kept, so copy them: the caller may reuse its buffer.
        if (this.options.level === 'store') this.emit(rest.slice() as Uint8Array<ArrayBuffer>);
        else this.activeDeflate().push(rest);
    }

    writeRows({ kind, values }: MeshRows) {
        const step = 3 * Math.floor(ZIP_INPUT_BYTES / values.BYTES_PER_ELEMENT / 3);
        for (let at = 0; at < values.length; at += step) {
            const part = { kind, values: values.subarray(at, at + step) } as MeshRows;
            const kernel = this.activeKernel();
            const piece = kernel && this.tryKernel(() => kernel.writeRows(part));
            if (piece) this.add(piece);
            else this.write(new TextEncoder().encode(meshRowsXml(part)));
        }
    }

    /**
     * Counts bytes compressed elsewhere, which the caller puts after the output so far. What is
     * written next starts afresh, since the bytes before it are not the ones this compressor saw.
     */
    skip(piece: { size: number; crc: number }) {
        if (this.deflate) throw new Error('A compressed piece cannot follow an open deflate block');
        this.free();
        this.crc = crc32Combine(this.crc, piece.crc, piece.size);
        this.size += piece.size;
    }

    /** Ends the entry. */
    finish() {
        const kernel = this.activeKernel();
        if (kernel) {
            const piece = this.tryKernel(() => kernel.finish());
            if (piece) {
                // The piece is a copy, so nothing after this can leave the kernel's memory.
                this.free();
                this.add(piece);
                return;
            }
        }
        if (this.options.level !== 'store') this.activeDeflate().push(new Uint8Array(0), true);
    }

    /** Frees the kernel's memory; the output so far stays whole deflate blocks. */
    free() {
        this.kernel?.free();
        this.kernel = null;
    }
}
