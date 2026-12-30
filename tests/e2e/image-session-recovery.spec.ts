import { expect, test, type Page } from '@playwright/test';
import { PROFILES_KEY, storedImageSession, storedLibrary } from './helpers/appStorage';
import { trySample } from './helpers/sampleImage';
import {
    collectPageErrors,
    currentSize,
    initAppStorage,
    openAutoPaintTab,
    redoButton,
    undoButton,
    resizeToHalf,
} from './helpers/workspace';

// The size from the crash report in issue #228. Noise keeps the PNG large (several MB).
const WIDTH = 736;
const HEIGHT = 1313;

async function noisePng(page: Page, width: number, height: number, seed: number) {
    const base64 = await page.evaluate(
        async ({ width, height, seed }) => {
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const context = canvas.getContext('2d')!;
            const pixels = context.createImageData(width, height);
            let state = seed;
            for (let i = 0; i < pixels.data.length; i += 4) {
                state = (state * 1664525 + 1013904223) >>> 0;
                pixels.data[i] = state & 255;
                pixels.data[i + 1] = (state >>> 8) & 255;
                pixels.data[i + 2] = (state >>> 16) & 255;
                pixels.data[i + 3] = 255;
            }
            context.putImageData(pixels, 0, 0);
            const blob = await new Promise<Blob>((resolve) =>
                canvas.toBlob((value) => resolve(value!), 'image/png')
            );
            const bytes = new Uint8Array(await blob.arrayBuffer());
            let binary = '';
            for (let i = 0; i < bytes.length; i += 0x8000) {
                binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
            }
            return btoa(binary);
        },
        { width, height, seed }
    );
    return Buffer.from(base64, 'base64');
}

const undo = undoButton;
const redo = redoButton;

const startScreen = (page: Page) => page.getByTestId('image-start-screen');

/** Opens the app; a fresh start loads the sample first, which a later image replaces. */
async function openApp(page: Page, { sample = true } = {}) {
    await page.goto('/app');
    await expect(page.getByTestId('image-file-input')).toBeAttached();
    if (sample) await trySample(page);
}

async function upload(page: Page, name: string, width: number, height: number, seed: number) {
    await page.getByTestId('image-file-input').setInputFiles({
        name,
        mimeType: 'image/png',
        buffer: await noisePng(page, width, height, seed),
    });
    await expect(currentSize(page)).toContainText(`${width} × ${height}`);
}

async function resizeByHalf(page: Page, expected: string) {
    await resizeToHalf(page);
    await expect(currentSize(page)).toContainText(expected);
}

/** Answers the unsaved-changes prompt that a new image opens after an edit. */
async function discardUnsavedChanges(page: Page) {
    await page
        .getByTestId('unsaved-project-dialog')
        .getByRole('button', { name: "Don't save", exact: true })
        .click();
}

async function expectStoredSessionCleared(page: Page) {
    await expect
        .poll(async () => {
            const session = await storedImageSession(page);
            return session && { record: session.record, blobs: session.blobs.length };
        })
        .toEqual({ record: null, blobs: 0 });
}

async function mutateSessionDb(
    page: Page,
    mutation: 'delete-second-past' | 'corrupt-current' | 'orphan-blob'
) {
    await page.evaluate(async (kind) => {
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
            const request = indexedDB.open('kromacut');
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
        const transaction = db.transaction(['imageSession', 'imageBlobs'], 'readwrite');
        const sessions = transaction.objectStore('imageSession');
        const blobs = transaction.objectStore('imageBlobs');
        if (kind === 'orphan-blob') {
            sessions.delete('current');
            blobs.put(
                { kind: 'edit', bytes: new Uint8Array([1]).buffer, type: 'image/png' },
                'orphan'
            );
        } else {
            const request = sessions.get('current');
            request.onsuccess = () => {
                const record = request.result;
                if (kind === 'delete-second-past') {
                    blobs.delete(record.past[1]);
                } else {
                    // Bytes, not a Blob: WebKit test sessions refuse Blobs in IndexedDB.
                    blobs.put(
                        {
                            kind: 'edit',
                            bytes: new Uint8Array([1, 2, 3, 4]).buffer,
                            type: 'image/png',
                        },
                        record.current
                    );
                }
            };
        }
        await new Promise((resolve) => (transaction.oncomplete = resolve));
        db.close();
    }, mutation);
}

/** Waits until the stored session lists exactly this many undo and redo steps. */
async function waitForStoredHistory(page: Page, past: number, future: number) {
    await expect
        .poll(async () => {
            const session = await storedImageSession(page);
            if (!session?.record) return null;
            return [session.record.past.length, session.record.future.length];
        })
        .toEqual([past, future]);
}

test('@smoke a large edited image and its undo history survive a crash', async ({
    page,
    context,
}) => {
    // A crash runs no shutdown code, so recovery must not depend on any. (CDP Page.crash
    // hangs headless Chromium, so the tab is closed with every such handler disabled.)
    await page.addInitScript(() => {
        // The desktop app's content security policy refuses fetch() of blob: URLs,
        // so recovery must store edits from the Blob it already has.
        const fetchUrl = window.fetch;
        window.fetch = (input, init) => {
            const url =
                typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
            if (url.startsWith('blob:')) return Promise.reject(new TypeError('Refused by CSP'));
            return fetchUrl(input, init);
        };
        const add = EventTarget.prototype.addEventListener;
        EventTarget.prototype.addEventListener = function (type, ...rest) {
            if (['pagehide', 'beforeunload', 'unload', 'visibilitychange'].includes(type)) return;
            return add.call(this, type, ...rest);
        };
    });
    await openApp(page);
    await upload(page, 'crash-case.png', WIDTH, HEIGHT, 7);
    await resizeByHalf(page, '368 × 657');
    // History: the import, then the resize. A new image starts a fresh history.
    await waitForStoredHistory(page, 1, 0);
    const stored = (await storedImageSession(page))!;
    expect(stored.blobs.map((blob) => blob.kind).sort()).toEqual(['edit', 'import']);
    expect(stored.blobs.find((blob) => blob.kind === 'import')!.size).toBeGreaterThan(1_000_000);

    await page.close({ runBeforeUnload: false });
    const recovered = await context.newPage();
    await openApp(recovered, { sample: false });

    await expect(currentSize(recovered)).toContainText('368 × 657');
    await expect(undo(recovered)).toBeEnabled();
    await undo(recovered).click();
    await expect(currentSize(recovered)).toContainText(`${WIDTH} × ${HEIGHT}`);
    await expect(undo(recovered)).toBeDisabled();
    await redo(recovered).click();
    await expect(currentSize(recovered)).toContainText('368 × 657');
    await expect(redo(recovered)).toBeDisabled();
});

test('@smoke a reload restores the newest image and releases history that left the undo stack', async ({
    page,
}) => {
    await openApp(page);
    await upload(page, 'first.png', 64, 48, 1);
    await resizeByHalf(page, '32 × 24');
    await resizeByHalf(page, '16 × 12');
    await waitForStoredHistory(page, 2, 0);

    // Undo, then a new image: it starts a fresh history, so the undo and redo steps
    // both leave and their snapshots are deleted.
    await undo(page).click();
    await expect(currentSize(page)).toContainText('32 × 24');
    await waitForStoredHistory(page, 1, 1);
    await page.getByTestId('image-file-input').setInputFiles({
        name: 'second.png',
        mimeType: 'image/png',
        buffer: await noisePng(page, 40, 30, 2),
    });
    await discardUnsavedChanges(page);
    await expect(currentSize(page)).toContainText('40 × 30');
    await waitForStoredHistory(page, 0, 0);
    await expect
        .poll(async () => (await storedImageSession(page))!.blobs.map((blob) => blob.kind))
        .toEqual(['import']);

    await page.reload();
    await expect(currentSize(page)).toContainText('40 × 30');
    await expect(undo(page)).toBeDisabled();
    // Edits after recovery keep saving.
    await resizeByHalf(page, '20 × 15');
    await waitForStoredHistory(page, 1, 0);
    await page.reload();
    await expect(currentSize(page)).toContainText('20 × 15');
    await undo(page).click();
    await expect(currentSize(page)).toContainText('40 × 30');
});

test('@smoke a removed image is not restored after a reload', async ({ page }) => {
    await openApp(page);
    await upload(page, 'removed.png', 50, 50, 3);
    await waitForStoredHistory(page, 0, 0);
    await page.getByRole('button', { name: 'Remove image', exact: true }).click();
    await expectStoredSessionCleared(page);

    await page.reload();
    await expect(startScreen(page)).toBeVisible();
    await expect(undo(page)).toHaveCount(0);
});

test('@smoke Undo in the note after Remove image brings back the image, its steps and its recovery copy', async ({
    page,
}) => {
    await openApp(page);
    await upload(page, 'back.png', 40, 20, 5);
    await resizeByHalf(page, '20 × 10');
    await waitForStoredHistory(page, 1, 0);
    // From here on the history is a recovered one, which is not saved again until it changes.
    await page.reload();
    await expect(currentSize(page)).toContainText('20 × 10');
    await page.getByRole('button', { name: 'Remove image', exact: true }).click();
    await expect.poll(async () => (await storedImageSession(page))?.record).toBeNull();

    const note = page.getByTestId('removed-image-note');
    await note.getByRole('button', { name: 'Undo Remove image', exact: true }).click();
    await expect(note).toHaveCount(0);
    await expect(currentSize(page)).toContainText('20 × 10');
    await waitForStoredHistory(page, 1, 0);
    await page.reload();
    await expect(currentSize(page)).toContainText('20 × 10');
    await undo(page).click();
    await expect(currentSize(page)).toContainText('40 × 20');
    await expect(undo(page)).toBeDisabled();
});

test('@smoke closing the note after Remove image deletes a recovered image from storage', async ({
    page,
}) => {
    await openApp(page);
    await upload(page, 'gone.png', 40, 20, 6);
    await waitForStoredHistory(page, 0, 0);
    await page.reload();
    await expect(currentSize(page)).toContainText('40 × 20');
    await page.getByRole('button', { name: 'Remove image', exact: true }).click();
    await page
        .getByTestId('removed-image-note')
        .getByRole('button', { name: 'Close', exact: true })
        .click();
    await expectStoredSessionCleared(page);
});

test('@smoke a corrupt or partial stored session falls back to the start screen', async ({
    page,
}) => {
    await openApp(page);
    await upload(page, 'corrupt.png', 30, 20, 4);
    await resizeByHalf(page, '15 × 10');
    await resizeByHalf(page, '8 × 5');
    await waitForStoredHistory(page, 2, 0);

    // A missing undo step (the first resize) is dropped; the rest of the history still works.
    await mutateSessionDb(page, 'delete-second-past');
    await page.reload();
    await expect(currentSize(page)).toContainText('8 × 5');
    await undo(page).click();
    await expect(currentSize(page)).toContainText('30 × 20');
    await expect(undo(page)).toBeDisabled();
    await redo(page).click();
    await expect(currentSize(page)).toContainText('8 × 5');
    await waitForStoredHistory(page, 1, 0);

    // A current image that no longer decodes discards the whole record.
    await mutateSessionDb(page, 'corrupt-current');
    await page.reload();
    await expect(startScreen(page)).toBeVisible();
    await expectStoredSessionCleared(page);
});

test('@smoke without IndexedDB the app still edits images and starts fresh', async ({ page }) => {
    const errors = collectPageErrors(page);
    await page.addInitScript(() => {
        Object.defineProperty(window, 'indexedDB', { configurable: true, value: undefined });
    });
    await openApp(page);
    await upload(page, 'no-idb.png', 30, 30, 8);
    await resizeByHalf(page, '15 × 15');
    await undo(page).click();
    await expect(currentSize(page)).toContainText('30 × 30');
    await page.reload();
    await expect(startScreen(page)).toBeVisible();
    expect(errors).toEqual([]);
});

test('@smoke a restored session is not saved again until it changes', async ({ page }) => {
    await openApp(page);
    await upload(page, 'kept.png', 40, 20, 9);
    await resizeByHalf(page, '20 × 10');
    await waitForStoredHistory(page, 1, 0);
    const before = (await storedImageSession(page))!;

    await page.reload();
    await expect(currentSize(page)).toContainText('20 × 10');
    // Recovery is done once the undo step is back.
    await expect(undo(page)).toBeEnabled();
    // Past the save delay: recovery alone must not rewrite the record, or a
    // restore in one tab could undo a Remove image made in another.
    await page.waitForTimeout(1200);
    const after = (await storedImageSession(page))!;
    expect(after.record).toEqual(before.record);
    expect(after.blobs.map((blob) => blob.id).sort()).toEqual(
        before.blobs.map((blob) => blob.id).sort()
    );
});

test('@smoke a file refused during recovery leaves the recovered image and its copy', async ({
    page,
}) => {
    await openApp(page);
    await upload(page, 'survivor.png', 36, 18, 10);
    await waitForStoredHistory(page, 0, 0);
    const before = (await storedImageSession(page))!;

    // Hold the recovered image's decode until the refused file has been picked.
    await page.addInitScript(() => {
        if (sessionStorage.getItem('decode-held')) return;
        sessionStorage.setItem('decode-held', '1');
        const decode = window.createImageBitmap.bind(window);
        let release!: () => void;
        const held = new Promise<void>((resolve) => (release = resolve));
        (window as unknown as { releaseDecode: () => void }).releaseDecode = release;
        window.createImageBitmap = (async (...args: Parameters<typeof createImageBitmap>) => {
            await held;
            return decode(...args);
        }) as typeof createImageBitmap;
    });
    await page.reload();
    await expect(page.getByTestId('image-import-busy')).toContainText('Restoring');
    await page.getByTestId('image-file-input').setInputFiles({
        name: 'notes.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('not an image'),
    });
    await expect(page.getByTestId('image-import-error')).toContainText('upload an image');
    await page.evaluate(() => (window as unknown as { releaseDecode: () => void }).releaseDecode());
    await expect(currentSize(page)).toContainText('36 × 18');
    await page.waitForTimeout(800);
    expect((await storedImageSession(page))!.record).toEqual(before.record);
});

test('@smoke snapshots left without a record are deleted at startup', async ({ page }) => {
    await openApp(page);
    await upload(page, 'orphan.png', 12, 12, 11);
    await waitForStoredHistory(page, 0, 0);
    // A crash between storing a snapshot and writing its record leaves it orphaned.
    await mutateSessionDb(page, 'orphan-blob');
    await page.reload();
    await expect(startScreen(page)).toBeVisible();
    await expect.poll(async () => (await storedImageSession(page))?.blobs.length).toBe(0);
});

test('@smoke opening 3D with storage full keeps the unsaved image', async ({ page }) => {
    // Profiles from before the filament library, which the 3D controls fill from them.
    await initAppStorage(page, {
        clearStorage: false,
        onceKey: 'seeded',
        storage: {
            [PROFILES_KEY]: [
                {
                    id: 'mine',
                    name: 'Mine',
                    version: 3,
                    filaments: [{ id: 'red', color: '#cc2222', td: 0.5 }],
                    createdAt: 1,
                    updatedAt: 1,
                },
            ],
        },
    });
    await page.addInitScript((key) => {
        const put = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = function (value, id) {
            const { dataset } = document.documentElement;
            if (id === key && dataset.storageFull) {
                dataset.refusedWrites = 'yes';
                throw new DOMException('full', 'QuotaExceededError');
            }
            return put.call(this, value, id);
        };
    }, PROFILES_KEY);
    await openApp(page);
    await resizeToHalf(page);
    await expect(undo(page)).toBeEnabled();
    // The size can update just after Undo does.
    const size = '512 × 512 px';
    await expect(currentSize(page)).toHaveText(size);
    await expect.poll(async () => (await storedImageSession(page))?.record?.past.length).toBe(1);
    const before = await storedImageSession(page);

    await page.evaluate(() => (document.documentElement.dataset.storageFull = 'yes'));
    await openAutoPaintTab(page);
    await expect(page.locator('html')).toHaveAttribute('data-refused-writes', 'yes');
    // Long enough for the app to free space for the refused write, which it must not do.
    await page.waitForTimeout(1000);
    expect(await storedImageSession(page)).toEqual(before);
    expect(await storedLibrary(page)).toEqual([]);

    await page.reload();
    await expect(currentSize(page)).toHaveText(size);
    await expect(undo(page)).toBeEnabled();
});
