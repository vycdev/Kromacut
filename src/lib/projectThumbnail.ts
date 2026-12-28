/** Pictures of projects for the Projects page (#329). */
import {
    browserProjects,
    keepPictures,
    keptPicture,
    readCopy,
    type ProjectPicture,
} from './browserShelf.ts';
import { isTruncatedImageData } from './imageTruncation.ts';
import { findPngDamage, hasPngSignature } from './pngIntegrity.ts';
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

/** The kept picture, or null when there is none or it is damaged. */
async function readKept(entry: ShelfEntry): Promise<Blob | null> {
    const kept = await keptPicture(entry);
    if (!kept) return null;
    const bytes = new Uint8Array(kept);
    if (!hasPngSignature(bytes) || isTruncatedImageData(bytes)) return null;
    if (await findPngDamage(bytes, { checksumsOnly: true })) return null;
    return new Blob([bytes], { type: 'image/png' });
}

/** Set once kept pictures cannot be read, which can take seconds to find out. */
let unreadable = false;
let loading = 0;
let unkept: ProjectPicture[] = [];

/**
 * The project's thumbnail, read from the start of its file. A project saved before thumbnails is
 * read whole and its image made smaller; null when neither works. The browser can only read its
 * copies whole, so their pictures are kept, as made ones are. `listed` gives the projects there
 * are now; pictures of others need not stay.
 */
export async function loadThumbnail(
    shelf: ProjectShelf,
    entry: ShelfEntry,
    listed?: () => readonly ShelfEntry[]
): Promise<Blob | null> {
    loading++;
    try {
        return await findThumbnail(shelf, entry);
    } finally {
        // Storing one between two reads would hold up the next, so all are stored at the end.
        if (--loading === 0 && unkept.length) {
            const pictures = unkept;
            unkept = [];
            const current = listed?.();
            // A list without one of them is from another moment or folder.
            const isCurrent = pictures.every((made) => current?.includes(made.entry));
            void keepPictures(pictures, isCurrent ? current : undefined).catch(() => undefined);
        }
    }
}

async function findThumbnail(shelf: ProjectShelf, entry: ShelfEntry): Promise<Blob | null> {
    const { name, size } = entry;
    const isCopy = shelf === browserProjects.shelf;
    if (!isCopy) {
        const start = (await shelf.read(name, THUMBNAIL_HEAD_BYTES)).slice(0, THUMBNAIL_HEAD_BYTES);
        const saved = projectThumbnail(new Uint8Array(await start.arrayBuffer()));
        if (saved) return saved;
        if (size > PROJECT_MAX_BYTES) return null;
    }
    if (!unreadable) {
        const kept = await readKept(entry).catch(() => {
            unreadable = true;
            return null;
        });
        if (kept) return kept;
    }
    const project = isCopy ? await readCopy(name) : await shelf.read(name);
    const saved = project instanceof Blob ? null : projectThumbnail(new Uint8Array(project));
    const picture = saved ?? (await makeThumbnail(new Blob([project])));
    // Something else may have changed the file since it was listed.
    const isListed =
        (project instanceof Blob ? project.size : project.byteLength) === size &&
        !(project instanceof File && project.lastModified !== entry.modified);
    if (picture && isListed && !unreadable) unkept.push({ entry, picture, isCopy });
    return picture;
}

async function makeThumbnail(file: Blob): Promise<Blob | null> {
    const { image } = await decodeProject(file, { history: false });
    const bitmap = await createImageBitmap(image);
    try {
        return await renderThumbnail(bitmap);
    } finally {
        bitmap.close();
    }
}
