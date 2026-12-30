/**
 * A blob like the Mac app's webview makes: too large to read whole, readable in slices. `badSlice`
 * makes the slice at that index fail, or come back short.
 */
export class WebviewBlob extends Blob {
    readonly reads: number[] = [];
    readonly limit: number;
    readonly badSlice?: { index: number; short: boolean };

    constructor(parts: BlobPart[], limit: number, badSlice?: { index: number; short: boolean }) {
        super(parts);
        this.limit = limit;
        this.badSlice = badSlice;
    }

    #refuse(): never {
        throw new DOMException('The I/O read operation failed.', 'NotReadableError');
    }

    override async arrayBuffer() {
        if (this.size > this.limit) this.#refuse();
        return super.arrayBuffer();
    }

    override stream() {
        if (this.size > this.limit) this.#refuse();
        return super.stream();
    }

    override slice(start = 0, end = this.size, type?: string): Blob {
        const index = this.reads.push(end - start) - 1;
        const bad = this.badSlice?.index === index ? this.badSlice : undefined;
        if (bad?.short) return super.slice(start, end - 1, type);
        return new WebviewBlob([super.slice(start, end, type)], bad ? 0 : this.limit);
    }
}

/** Bytes that repeat at no slice boundary, so a swapped or repeated slice is noticed. */
export function patternBytes(size: number): Uint8Array<ArrayBuffer> {
    const bytes = new Uint8Array(size);
    let value = 1;
    for (let i = 0; i < size; i++) {
        value = (Math.imul(value, 1103515245) + 12345) >>> 0;
        bytes[i] = value >>> 16;
    }
    return bytes;
}
