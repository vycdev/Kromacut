import { expect, test, type Page } from '@playwright/test';
import { openWithSample } from './helpers/sampleImage';
import { makeRectsPngFile } from './helpers/testImages';
import {
    currentSize,
    redoButton,
    undoButton,
    resizeToHalf,
    imageToolsApply,
} from './helpers/workspace';

interface ObjectUrls {
    imports: string[];
    edits: string[];
    revoked: string[];
}

const objectUrls = (page: Page) =>
    page.evaluate(() => (window as unknown as { objectUrls: ObjectUrls }).objectUrls);
/** Whether the URL still resolves to its blob, i.e. the browser still holds the image. */
const readable = (page: Page, url: string) =>
    page.evaluate(
        (url) =>
            fetch(url).then(
                () => true,
                () => false
            ),
        url
    );

const image = (page: Page, size: number) =>
    makeRectsPngFile(page, `${size}.png`, size, size, [
        [0, 0, size, size, '#000000'],
        [size / 2, 0, size / 2, size, '#ffffff'],
    ]);

/** Applies the resize and returns the URL it committed to history. */
async function resize(page: Page, size: number) {
    const before = (await objectUrls(page)).edits.length;
    await resizeToHalf(page);
    await expect(currentSize(page)).toContainText(`${size} × ${size}`);
    // Only URLs created by this click count: resizing also decodes from a temporary
    // URL that it revokes itself, and other edits may keep URLs of their own.
    const log = await objectUrls(page);
    const created = log.edits.slice(before).filter((url) => !log.revoked.includes(url));
    expect(created).toHaveLength(1);
    return created[0];
}

test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
        localStorage.clear();
        const log: ObjectUrls = { imports: [], edits: [], revoked: [] };
        (window as unknown as { objectUrls: ObjectUrls }).objectUrls = log;
        const create = URL.createObjectURL.bind(URL);
        URL.createObjectURL = (blob) => {
            const url = create(blob);
            // Imported files get their own URL; edits create theirs from encoded blobs.
            (blob instanceof File ? log.imports : log.edits).push(url);
            return url;
        };
        const revoke = URL.revokeObjectURL.bind(URL);
        URL.revokeObjectURL = (url) => {
            log.revoked.push(url);
            revoke(url);
        };
    });
    await openWithSample(page);
    await expect(currentSize(page)).toContainText('1024 × 1024');
});

test('@smoke a discarded redo image is released and kept images stay readable', async ({
    page,
}) => {
    const undo = undoButton(page);
    const redo = redoButton(page);
    await page.getByTestId('image-file-input').setInputFiles(await image(page, 64));
    await expect(currentSize(page)).toContainText('64 × 64');
    await expect(imageToolsApply(page)).toBeEnabled();
    const [imported] = (await objectUrls(page)).imports;
    expect(imported).toMatch(/^blob:/);

    // Undo a resize and resize again: only the undone resize leaves history, while
    // the import below it stays undoable.
    const discarded = await resize(page, 32);
    await undo.click();
    await expect(currentSize(page)).toContainText('64 × 64');
    expect(await readable(page, discarded)).toBe(true);
    const resized = await resize(page, 32);
    await expect(redo).toBeDisabled();
    await expect.poll(async () => (await objectUrls(page)).revoked).toContain(discarded);
    expect(await readable(page, discarded)).toBe(false);
    expect((await objectUrls(page)).revoked).not.toContain(imported);
    expect(await readable(page, imported)).toBe(true);

    // Resize once more, then undo both resizes, so two edited images are in redo. The
    // import started a fresh history, so it stays the oldest image.
    const further = await resize(page, 16);
    await undo.click();
    await expect(currentSize(page)).toContainText('32 × 32');
    await undo.click();
    await expect(currentSize(page)).toContainText('64 × 64');
    await expect(undo).toBeDisabled();
    await expect(redo).toBeEnabled();
    expect((await objectUrls(page)).revoked).not.toContain(resized);
    expect((await objectUrls(page)).revoked).not.toContain(further);
    expect(await readable(page, resized)).toBe(true);
    expect(await readable(page, further)).toBe(true);

    // A new edit discards both redo images.
    await resize(page, 32);
    await expect(redo).toBeDisabled();
    await expect
        .poll(async () => (await objectUrls(page)).revoked)
        .toEqual(expect.arrayContaining([resized, further]));
    expect(await readable(page, resized)).toBe(false);
    expect(await readable(page, further)).toBe(false);

    // The current edit and the import below it are still in history and still load.
    expect((await objectUrls(page)).revoked).not.toContain(imported);
    expect(await readable(page, imported)).toBe(true);
    await undo.click();
    await expect(currentSize(page)).toContainText('64 × 64');
    await redo.click();
    await expect(currentSize(page)).toContainText('32 × 32');
});

test('@smoke removing an image releases it but keeps the images below it', async ({ page }) => {
    const undo = undoButton(page);
    await page.getByTestId('image-file-input').setInputFiles(await image(page, 64));
    await expect(currentSize(page)).toContainText('64 × 64');
    await expect(imageToolsApply(page)).toBeEnabled();
    const [imported] = (await objectUrls(page)).imports;
    const resized = await resize(page, 32);

    // The note can still bring the resized image back. Closing the note drops it from history;
    // the import stays undoable.
    await page.getByRole('button', { name: 'Remove image', exact: true }).click();
    const note = page.getByTestId('removed-image-note');
    await expect(note).toBeVisible();
    expect(await readable(page, resized)).toBe(true);
    await note.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(note).toHaveCount(0);
    await expect.poll(async () => (await objectUrls(page)).revoked).toContain(resized);
    expect((await objectUrls(page)).revoked).not.toContain(imported);
    await undo.click();
    await expect(currentSize(page)).toContainText('64 × 64');
    expect(await readable(page, imported)).toBe(true);
});
