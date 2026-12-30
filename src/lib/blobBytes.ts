/**
 * How much of a blob is read at once. The Mac app's webview cannot read more than about 100 MB of
 * a blob in one go, and Chromium's own `blob.stream()` hands out about 110 KB at a time, which
 * makes thousands of trips to the native side for a large file.
 */
export const BLOB_SLICE_BYTES = 4 * 1024 * 1024;

/** The blob's bytes in order, in slices of at most `BLOB_SLICE_BYTES`; none for an empty blob. */
export async function* blobSlices(blob: Blob): AsyncGenerator<Uint8Array<ArrayBuffer>, void> {
    for (let start = 0; start < blob.size; start += BLOB_SLICE_BYTES) {
        const end = Math.min(start + BLOB_SLICE_BYTES, blob.size);
        const bytes = new Uint8Array(await blob.slice(start, end).arrayBuffer());
        // Never pass on a file with a hole in it.
        if (bytes.length !== end - start) throw new Error('The file could not be read completely');
        yield bytes;
    }
}

/** All bytes of a blob: in one go, which is fastest, or in slices where the webview cannot. */
export async function readBlobBytes(blob: Blob): Promise<Uint8Array<ArrayBuffer>> {
    try {
        return new Uint8Array(await blob.arrayBuffer());
    } catch (error) {
        if (blob.size <= BLOB_SLICE_BYTES) throw error;
    }
    const bytes = new Uint8Array(blob.size);
    let offset = 0;
    for await (const slice of blobSlices(blob)) {
        bytes.set(slice, offset);
        offset += slice.length;
    }
    return bytes;
}
