/** Pictures of projects for the Projects page (#329). */
import { browserProjects } from './browserShelf.ts';
import {
    decodeProject,
    projectThumbnail,
    PROJECT_MAX_BYTES,
    THUMBNAIL_HEAD_BYTES,
} from './projectFile.ts';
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
 * Thumbnails that took loading a whole project: made ones, and those of browser copies, which the
 * browser cannot read in part. Held in memory, so the page shows them at once when opened again.
 */
const held = new Map<string, Blob>();
/** As many as there can be browser copies. */
const MAX_HELD = 50;

/**
 * The project's thumbnail, read from the start of its file. A project saved before thumbnails is
 * read whole and its image made smaller; null when neither works.
 */
export async function loadThumbnail(
    shelf: ProjectShelf,
    { name, modified, size }: ShelfEntry
): Promise<Blob | null> {
    // A changed project has another time or size.
    const key = JSON.stringify([name, modified, size]);
    const known = held.get(key);
    if (known) return known;
    const hold = (thumbnail: Blob | null) => {
        if (thumbnail) held.set(key, thumbnail);
        for (const oldest of held.keys()) {
            if (held.size <= MAX_HELD) break;
            held.delete(oldest);
        }
        return thumbnail;
    };
    const head = (await shelf.read(name, THUMBNAIL_HEAD_BYTES)).slice(0, THUMBNAIL_HEAD_BYTES);
    const saved = projectThumbnail(new Uint8Array(await head.arrayBuffer()));
    if (saved) return shelf === browserProjects.shelf ? hold(saved) : saved;
    if (size > PROJECT_MAX_BYTES) return null;
    const { image } = await decodeProject(await shelf.read(name), { history: false });
    const bitmap = await createImageBitmap(image);
    try {
        return hold(await renderThumbnail(bitmap));
    } finally {
        bitmap.close();
    }
}
