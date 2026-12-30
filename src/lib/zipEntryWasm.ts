/**
 * Compresses a ZIP entry with the Rust kernel compiled to WebAssembly
 * (wasm/kromacut-wasm/src/zip_entry.rs), which compresses 3MF mesh rows straight from their numbers.
 * The archive's contents are the same as with fflate; only their compressed form differs.
 */

import type { MeshRows } from './meshRows.ts';

/** The parts of the wasm-bindgen `ZipEntry` class this module uses. */
export interface WasmZipEntry {
    readonly crc: number;
    readonly written: number;
    inputPtr(): number;
    outputPtr(): number;
    write(length: number): number;
    /** -1, with nothing written, when JavaScript must write these rows. */
    vertices(count: number): number;
    triangles(count: number): number;
    finish(): number;
    free(): void;
}

/** An initialized kernel module: its memory and the `ZipEntry` class. */
export interface ZipEntryWasm {
    memory: WebAssembly.Memory;
    /** Absent from a package built before this kernel. */
    ZipEntry?: new (maxBytes: number) => WasmZipEntry;
}

/** Input bytes per kernel call; the caller splits its input into pieces no larger than this. */
export const ZIP_INPUT_BYTES = 1 << 19;

/** What one call added to the entry. */
interface Piece {
    /** Compressed bytes, ending on a byte boundary. */
    bytes: Uint8Array<ArrayBuffer>;
    /** Bytes before compression. */
    written: number;
    /** The CRC-32 of the entry so far. */
    crc: number;
}

export class WasmZipDeflater {
    readonly #memory: WebAssembly.Memory;
    readonly #entry: WasmZipEntry;

    constructor(wasm: ZipEntryWasm) {
        if (!wasm.ZipEntry) throw new Error('this build has no export kernel');
        this.#memory = wasm.memory;
        this.#entry = new wasm.ZipEntry(ZIP_INPUT_BYTES);
    }

    #piece(length: number): Piece {
        const { crc, written } = this.#entry;
        return {
            bytes: new Uint8Array(this.#memory.buffer, this.#entry.outputPtr(), length).slice(),
            written,
            crc,
        };
    }

    /** At most `ZIP_INPUT_BYTES` bytes. */
    write(bytes: Uint8Array): Piece {
        new Uint8Array(this.#memory.buffer, this.#entry.inputPtr(), bytes.length).set(bytes);
        return this.#piece(this.#entry.write(bytes.length));
    }

    /** At most `ZIP_INPUT_BYTES` of values; null when JavaScript must write these rows. */
    writeRows({ kind, values }: MeshRows): Piece | null {
        const Values = kind === 'vertices' ? Float64Array : Uint32Array;
        new Values(this.#memory.buffer, this.#entry.inputPtr(), values.length).set(values);
        const length = this.#entry[kind](values.length / 3);
        return length < 0 ? null : this.#piece(length);
    }

    finish(): Piece {
        return this.#piece(this.#entry.finish());
    }

    free() {
        try {
            this.#entry.free();
        } catch {
            // The instance is unusable either way.
        }
    }
}
