/** Pictures of projects for the Projects page (#329). */
import { decodeProject, PROJECT_MAX_BYTES } from './projectFile.ts';
import { projectThumbnail, THUMBNAIL_HEAD_BYTES } from './projectHead.ts';
import type { ProjectShelf, ShelfEntry } from './projectShelf.ts';

/** Sharp on a card up to 260 px wide on a high-density screen. */
const MAX_SIDE = 480;

/** A small PNG of the image; null when the browser cannot make one. */
export async function renderThumbnail(
    image: CanvasImageSource & { width: number; height: number }
): Promise<Blob | null> {
    const scale = Math.min(1, MAX_SIDE / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    try {
        const context = canvas.getContext('2d');
        if (!context) return null;
        context.imageSmoothingQuality = 'high';
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        return await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    } catch {
        return null;
    } finally {
        // Safari keeps canvas memory until the element is collected.
        canvas.width = canvas.height = 1;
    }
}

/**
 * The project's thumbnail: the one listed with it, or read from the start of its file. A project
 * saved before thumbnails is read whole and its image made smaller; null when neither works.
 */
export async function loadThumbnail(
    shelf: ProjectShelf,
    { name, size, picture }: ShelfEntry
): Promise<Blob | null> {
    if (picture) return new Blob([picture], { type: 'image/png' });
    const head = (await shelf.read(name, THUMBNAIL_HEAD_BYTES)).slice(0, THUMBNAIL_HEAD_BYTES);
    const saved = projectThumbnail(new Uint8Array(await head.arrayBuffer()));
    if (saved) return saved;
    if (size > PROJECT_MAX_BYTES) return null;
    const { image } = await decodeProject(await shelf.read(name), { history: false });
    const bitmap = await createImageBitmap(image);
    try {
        return await renderThumbnail(bitmap);
    } finally {
        bitmap.close();
    }
}
