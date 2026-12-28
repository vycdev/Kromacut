/** The start of a project file, which holds its thumbnail. Apart, so reading it loads little code. */

/**
 * A small picture of the project for the Projects page (#329). It is the archive's first entry,
 * so a page of projects reads only the start of each file; older builds ignore it.
 */
export const THUMBNAIL = 'thumbnail.png';
/** Bytes from the start of a project that hold its whole thumbnail. */
export const THUMBNAIL_HEAD_BYTES = 1024 * 1024;

/** The thumbnail at the start of a project file, or null when it has none. */
export function projectThumbnail(head: Uint8Array): Blob | null {
    // A ZIP local header: signature, flags, method, sizes, then the name and the stored bytes.
    if (head.length < 30) return null;
    const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
    const [flags, method] = [view.getUint16(6, true), view.getUint16(8, true)];
    const size = view.getUint32(22, true);
    const nameLength = view.getUint16(26, true);
    const start = 30 + nameLength + view.getUint16(28, true);
    if (
        view.getUint32(0, true) !== 0x04034b50 ||
        // Bit 3 puts the sizes after the data.
        (flags & 0x08) !== 0 ||
        method !== 0 ||
        size !== view.getUint32(18, true) ||
        start + size > head.length ||
        new TextDecoder().decode(head.subarray(30, 30 + nameLength)) !== THUMBNAIL
    ) {
        return null;
    }
    return new Blob([head.slice(start, start + size)], { type: 'image/png' });
}
