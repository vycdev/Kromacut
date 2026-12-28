import { decodeImage } from './decodeImage.ts';
import {
    decodeImageBlob,
    isImageFile,
    validateImageFile,
    type DecodedImage,
    type ImageFileValidation,
} from './imageFile.ts';
import { historyImageBlob } from './historyImageBlobs.ts';
import { isCanvasPng } from './pngIntegrity.ts';

const BITMAP_OPTIONS = { premultiplyAlpha: 'none' } as const;

/**
 * Import and restore an encoded file with the same pixel conversion policy. A picked file is read
 * from the disk each time, so the session keeps a copy: Undo and saving a project need it after
 * the user moves or replaces the file.
 */
export async function validateCanvasImageFile(file: File): Promise<ImageFileValidation> {
    if (!isImageFile(file)) return validateImageFile(file);
    const { name, type, lastModified } = file;
    let copy: File;
    try {
        copy = new File([await file.arrayBuffer()], name, { type, lastModified });
    } catch {
        return { ok: false, reason: 'undecodable' };
    }
    return validateImageFile(copy, BITMAP_OPTIONS);
}

/**
 * Takes ownership of a decode and copies its pixels before closing it, even if
 * canvas allocation or drawing fails. The returned canvas is an immutable
 * snapshot for consumers; editors must copy it before changing pixels.
 */
export function createImageCanvas(image: DecodedImage): HTMLCanvasElement {
    try {
        const canvas = document.createElement('canvas');
        canvas.width = image.width;
        canvas.height = image.height;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) throw new Error('Image canvas unavailable');
        context.imageSmoothingEnabled = false;
        context.drawImage(image.source, 0, 0, image.width, image.height);
        return canvas;
    } finally {
        image.close();
    }
}

/** Enough of an edited PNG to reach its image data. */
const PNG_START_BYTES = 4096;

/** The decodes that have to end before the next two may start. */
const editDecodes: Promise<unknown>[] = [Promise.resolve(), Promise.resolve()];

/**
 * Decodes an edited image away from the page's own thread where the browser can (Chromium), and
 * without the copy of its pixels that Chromium keeps for every `<img>`. Only for PNGs a canvas
 * wrote, whose pixels are the same either way. Null when the `<img>` has to decode it instead.
 *
 * Two at a time: an `<img>` decodes only when it is drawn, but this decodes at once, so a run of
 * quick undos would otherwise hold the pixels of every image it passes.
 */
function decodeEditedImage(
    blob: Blob,
    src: string,
    isCurrent: () => boolean
): Promise<DecodedImage | null> {
    const previous = editDecodes.shift();
    const decode = (async () => {
        await previous;
        const start = new Uint8Array(await blob.slice(0, PNG_START_BYTES).arrayBuffer());
        if (!isCurrent() || !isCanvasPng(start)) return null;
        return decodeImageBlob(blob, src);
    })().catch(() => null);
    editDecodes.push(decode);
    return decode;
}

/** One URL decode for edits, history, and the starter image. */
export async function loadImageCanvas(
    src: string,
    isCurrent: () => boolean = () => true,
    sourceFile?: Blob
): Promise<HTMLCanvasElement | null> {
    if (!isCurrent()) return null;
    if (sourceFile) {
        // Restoring an import must repeat its original decoder and settings:
        // <img> can round profiled pixels differently from createImageBitmap.
        const image = await decodeImageBlob(sourceFile, src, BITMAP_OPTIONS);
        if (!image) return null;
        if (!isCurrent()) {
            image.close();
            return null;
        }
        return createImageCanvas(image);
    }
    // Edited PNG snapshots are already in the canvas's sRGB color space.
    const edit = historyImageBlob(src);
    if (edit && typeof createImageBitmap === 'function') {
        const image = await decodeEditedImage(edit, src, isCurrent);
        if (!isCurrent()) {
            image?.close();
            return null;
        }
        if (image) return createImageCanvas(image);
    }
    const image = await decodeImage(src);
    if (!image || !isCurrent()) return null;
    return createImageCanvas({
        source: image,
        width: image.naturalWidth,
        height: image.naturalHeight,
        close: () => {},
    });
}
