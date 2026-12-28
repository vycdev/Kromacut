import { expect, test, type Page } from '@playwright/test';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { decodeProject } from '../../src/lib/projectFile';
import { STORAGE_KEYS, storedImageSession, storedJson } from './helpers/appStorage';
import { fakeFolderPicker, folderFile, folderFiles } from './helpers/projectFolder';
import { makeRectsPngFile } from './helpers/testImages';
import {
    canvasSize,
    chooseProjectAction,
    initAppStorage,
    nudgeAdjustment,
    openAutoPaintTab,
    openProjectArchive,
    redoButton,
    renameProject,
    resizeToHalf,
    undoButton,
} from './helpers/workspace';

const image = (page: Page, width: number, height: number) =>
    makeRectsPngFile(page, 'fixture.png', width, height, [
        [0, 0, width, height, '#8848B1'],
        [0, 0, 5, 5, '#112233'],
    ]);

async function loadImage(page: Page, width: number, height: number) {
    await page.getByTestId('image-file-input').setInputFiles(await image(page, width, height));
    await expect(canvasSize(page, `${width} × ${height} px`)).toBeVisible();
}

const unsavedDot = (page: Page) => page.getByTestId('project-unsaved');
const unsavedDialog = (page: Page) => page.getByTestId('unsaved-project-dialog');

/** Waits until the recovery copy lists this many undo steps. */
const recoveryCopy = (page: Page, steps: number) =>
    expect.poll(async () => (await storedImageSession(page))?.record?.past.length).toBe(steps);

/** Changes the recovery copy while the app is closed. */
async function changeRecoveryCopy(page: Page, change: 'drop-steps' | 'damage-last-step') {
    await page.goto('/docs');
    await page.evaluate(async (change) => {
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
            const request = indexedDB.open('kromacut');
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
        const transaction = db.transaction(['imageSession', 'imageBlobs'], 'readwrite');
        const sessions = transaction.objectStore('imageSession');
        const request = sessions.get('current');
        request.onsuccess = () => {
            const record = request.result as { past: string[] };
            if (change === 'drop-steps') sessions.put({ ...record, past: [] }, 'current');
            else {
                transaction.objectStore('imageBlobs').put(
                    {
                        kind: 'edit',
                        bytes: new Uint8Array([1, 2, 3]).buffer,
                        type: 'image/png',
                    },
                    record.past.at(-1)
                );
            }
        };
        await new Promise((resolve) => (transaction.oncomplete = resolve));
        db.close();
    }, change);
    await page.goto('/app');
}

test('@smoke an edited image that came back without its undo steps is still unsaved', async ({
    page,
}) => {
    await page.goto('/app');
    await loadImage(page, 24, 16);
    await resizeToHalf(page);
    await recoveryCopy(page, 1);
    await changeRecoveryCopy(page, 'drop-steps');
    await expect(canvasSize(page, '12 × 8 px')).toBeVisible();
    await expect(unsavedDot(page)).toBeVisible();
    await page.getByTestId('image-file-input').setInputFiles(await image(page, 9, 9));
    await expect(unsavedDialog(page)).toBeVisible();
});

test('@smoke an opened project comes back after a reload with its name and settings', async ({
    page,
}) => {
    await page.goto('/app');
    await openProjectArchive(
        page,
        'tuned.kproj',
        {
            name: 'Tuned',
            adjustments: { exposure: 0.5 },
            quantize: { algorithm: 'wu', finalColors: 9 },
            print: { pixelSize: 0.3, layerHeight: 0.16 },
            working3D: {
                paintMode: 'autopaint',
                filaments: [{ id: 'w', color: '#abcdef', td: 0.4, name: 'Mine' }],
            },
        },
        (await image(page, 24, 16)).buffer
    );
    await expect(canvasSize(page, '24 × 16 px')).toBeVisible();
    const title = page.getByTestId('project-menu');
    await expect(title).toContainText('Tuned');
    const storedProject = async () =>
        (await storedImageSession(page))?.record?.project as
            | { unsaved: boolean; state: { print?: { pixelSize: number } } }
            | undefined;
    await expect.poll(async () => (await storedProject())?.state.print?.pixelSize).toBe(0.3);
    await page.reload();

    // Nothing changed since it was opened.
    await expect(canvasSize(page, '24 × 16 px')).toBeVisible();
    await expect(title).toContainText('Tuned');
    await expect(unsavedDot(page)).toHaveCount(0);
    await expect(page.locator('#final-colors')).toHaveValue('9');

    await openAutoPaintTab(page);
    const pixelSize = page.getByTestId('print-pixel-size');
    await expect(pixelSize).toHaveValue('0.3');
    await expect(unsavedDot(page)).toHaveCount(0);
    await pixelSize.fill('0.45');
    await pixelSize.press('Enter');
    await expect(unsavedDot(page)).toBeVisible();
    await expect.poll(async () => (await storedProject())?.state.print?.pixelSize).toBe(0.45);
    await expect.poll(async () => (await storedProject())?.unsaved).toBe(true);
    await page.reload();

    await expect(canvasSize(page, '24 × 16 px')).toBeVisible();
    await expect(title).toContainText('Tuned');
    await expect(unsavedDot(page)).toBeVisible();
    await openAutoPaintTab(page);
    await expect(pixelSize).toHaveValue('0.45');
    await expect(page.getByTestId('autopaint-empty-state')).toHaveCount(0);

    const download = page.waitForEvent('download');
    await chooseProjectAction(page, 'Save project');
    const saved = await decodeProject(new Blob([await readFile((await (await download).path())!)]));
    expect(saved.state).toMatchObject({
        name: 'Tuned',
        adjustments: { exposure: 0.5 },
        quantize: { algorithm: 'wu', finalColors: 9 },
        print: { pixelSize: 0.45, layerHeight: 0.16 },
        working3D: { filaments: [{ color: '#abcdef', td: 0.4, name: 'Mine' }] },
    });

    // The project's settings never became the saved defaults.
    const defaults = await storedJson<{ pixelSize: number }>(page, STORAGE_KEYS.printSettings);
    expect(defaults?.pixelSize ?? 0.1).toBe(0.1);
});

test('@smoke an edit survives a reload right after it', async ({ page }) => {
    await page.goto('/app');
    await loadImage(page, 24, 16);
    await recoveryCopy(page, 0);
    await resizeToHalf(page);
    await expect(canvasSize(page, '12 × 8 px')).toBeVisible();
    await page.reload();
    await expect(canvasSize(page, '12 × 8 px')).toBeVisible();
    await expect(unsavedDot(page)).toBeVisible();
    await undoButton(page).click();
    await expect(canvasSize(page, '24 × 16 px')).toBeVisible();
});

test('@smoke an edit survives a reload while a slow disk is storing it', async ({ page }) => {
    await page.addInitScript(() => {
        const put = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = function (...args) {
            const request = put.apply(this, args);
            // Requests one after another keep the transaction open, as a slow disk does.
            const until = performance.now() + 20_000;
            const wait = () => {
                if (performance.now() < until) this.get('none').onsuccess = wait;
            };
            if (this.name === 'imageBlobs' && document.title.includes('Slow')) wait();
            return request;
        };
    });
    await page.goto('/app');
    await loadImage(page, 24, 16);
    await recoveryCopy(page, 0);
    await renameProject(page, 'Slow');
    await expect(page).toHaveTitle(/Slow/);
    await resizeToHalf(page);
    await expect(canvasSize(page, '12 × 8 px')).toBeVisible();
    // Storing it has started by now.
    await page.waitForTimeout(500);
    await page.reload();
    await expect(canvasSize(page, '12 × 8 px')).toBeVisible();
    await undoButton(page).click();
    await expect(canvasSize(page, '24 × 16 px')).toBeVisible();
});

test('@smoke edits survive closing and reloading a browser that stores on the disk', async ({
    playwright,
    baseURL,
}, testInfo) => {
    // The other specs store in memory, where a closing page can still write Blobs.
    const context = await playwright.chromium.launchPersistentContext(
        testInfo.outputPath('profile'),
        { baseURL }
    );
    try {
        let page = await context.newPage();
        await page.goto('/app');
        await loadImage(page, 256, 128);
        await recoveryCopy(page, 0);
        for (const [width, height, close] of [
            [128, 64, false],
            [64, 32, true],
            [32, 16, false],
            [16, 8, true],
        ] as const) {
            await resizeToHalf(page);
            await expect(canvasSize(page, `${width} × ${height} px`)).toBeVisible();
            // Reading the image for the last write takes a moment, longer on a busy machine: a read
            // that starts after the app's own one ends after it too.
            await page.waitForTimeout(50);
            await page.evaluate(() => new Blob([new Uint8Array(65536)]).arrayBuffer().then(() => {}));
            if (close) {
                await page.close({ runBeforeUnload: true });
                page = await context.newPage();
                await page.goto('/app');
            } else await page.reload();
            await expect(canvasSize(page, `${width} × ${height} px`)).toBeVisible();
        }
        for (const size of ['32 × 16', '64 × 32', '128 × 64', '256 × 128']) {
            await undoButton(page).click();
            await expect(canvasSize(page, `${size} px`)).toBeVisible();
        }
    } finally {
        await context.close();
    }
});

test('@smoke undo and redo steps of an opened project survive a reload', async ({ page }) => {
    await page.goto('/app');
    await loadImage(page, 64, 32);
    for (const size of ['32 × 16', '16 × 8', '8 × 4', '4 × 2']) {
        await resizeToHalf(page);
        await expect(canvasSize(page, `${size} px`)).toBeVisible();
    }
    await undoButton(page).click();
    await undoButton(page).click();
    await expect(canvasSize(page, '16 × 8 px')).toBeVisible();
    const download = page.waitForEvent('download');
    await chooseProjectAction(page, 'Save project');
    const file = (await (await download).path())!;

    await chooseProjectAction(page, 'New project');
    await expect(page.getByTestId('image-start-screen')).toBeVisible();
    await page.getByTestId('project-file-input').setInputFiles({
        name: 'steps.kproj',
        mimeType: 'application/zip',
        buffer: await readFile(file),
    });
    await page
        .getByRole('dialog', { name: 'Open project' })
        .getByRole('button', { name: 'Open project', exact: true })
        .click();
    await expect(canvasSize(page, '16 × 8 px')).toBeVisible();
    await recoveryCopy(page, 2);
    await page.reload();
    await expect(canvasSize(page, '16 × 8 px')).toBeVisible();
    for (const [button, size] of [
        [redoButton, '8 × 4'],
        [redoButton, '4 × 2'],
        [undoButton, '8 × 4'],
        [undoButton, '16 × 8'],
        [undoButton, '32 × 16'],
        [undoButton, '64 × 32'],
    ] as const) {
        await button(page).click();
        await expect(canvasSize(page, `${size} px`)).toBeVisible();
    }
    await expect(undoButton(page)).toBeDisabled();
    await expect(page.getByTestId('history-notice')).toHaveCount(0);
});

test('@smoke an image survives a reload over plain http', async ({ page }) => {
    // Browsers leave randomUUID out on a page opened from another device's plain http address.
    await page.addInitScript(() => {
        delete (Crypto.prototype as unknown as { randomUUID?: unknown }).randomUUID;
    });
    await page.goto('/app');
    await loadImage(page, 24, 16);
    await resizeToHalf(page);
    await recoveryCopy(page, 1);
    await page.reload();
    await expect(canvasSize(page, '12 × 8 px')).toBeVisible();
});

for (const steps of [1, 2]) {
    test(`@smoke a damaged undo step does not stop a project from being saved (${steps} saved)`, async ({
        page,
    }) => {
        await page.goto('/app');
        await loadImage(page, 24, 16);
        await resizeToHalf(page);
        await expect(canvasSize(page, '12 × 8 px')).toBeVisible();
        if (steps === 2) await resizeToHalf(page);
        const size = steps === 2 ? [6, 4] : [12, 8];
        await expect(canvasSize(page, `${size[0]} × ${size[1]} px`)).toBeVisible();
        await recoveryCopy(page, steps);
        await changeRecoveryCopy(page, 'damage-last-step');
        await expect(canvasSize(page, `${size[0]} × ${size[1]} px`)).toBeVisible();
        const download = page.waitForEvent('download');
        await chooseProjectAction(page, 'Save project');
        const file = await readFile((await (await download).path())!);
        const saved = await decodeProject(new Blob([file]));
        expect(saved.history?.past ?? []).toEqual([]);
        await expect(page.getByTestId('history-notice')).toContainText('left out of the project');
        const header = new DataView(await saved.image.arrayBuffer());
        expect([header.getUint32(16), header.getUint32(20)]).toEqual(size);
    });
}

test('@smoke moved adjustments are unsaved until they are saved', async ({ page }) => {
    await page.goto('/app');
    await loadImage(page, 24, 16);
    await expect(unsavedDot(page)).toHaveCount(0);
    await nudgeAdjustment(page);
    await expect(unsavedDot(page)).toBeVisible();
    await chooseProjectAction(page, 'New project');
    await unsavedDialog(page).getByRole('button', { name: 'Cancel', exact: true }).click();

    const download = page.waitForEvent('download');
    await chooseProjectAction(page, 'Save project');
    await download;
    await expect(unsavedDot(page)).toHaveCount(0);

    // A new project starts with the sliders at their defaults, which is nothing to save.
    await chooseProjectAction(page, 'New project');
    await expect(page.getByTestId('image-start-screen')).toBeVisible();
    await loadImage(page, 9, 9);
    await expect(unsavedDot(page)).toHaveCount(0);
});

/** Opens the app and chooses a projects folder. */
async function openWithFolder(page: Page) {
    await fakeFolderPicker(page);
    await initAppStorage(page, {
        onceKey: 'project-lost-work-test',
        storage: { 'kromacut.language.v1': 'en' },
    });
    await page.goto('/app');
    await page.getByRole('button', { name: 'Open settings' }).click();
    await page.getByTestId('settings-project-folder-choose').click();
    await expect(page.getByTestId('settings-project-folder-current')).toHaveText('My projects');
    await page.getByRole('button', { name: 'Close settings' }).click();
}

test('@smoke a passing decode failure never replaces a project with one that has fewer steps', async ({
    page,
}) => {
    await openWithFolder(page);
    await loadImage(page, 24, 16);
    await resizeToHalf(page);
    await expect(canvasSize(page, '12 × 8 px')).toBeVisible();
    await chooseProjectAction(page, 'Save project');
    const status = page.getByRole('region', { name: 'Project' }).getByRole('status');
    await expect(status).toHaveText('Saved to My projects.');
    const before = await folderFile(page, 'Untitled.kproj');
    await resizeToHalf(page);
    await expect(canvasSize(page, '6 × 4 px')).toBeVisible();

    // The imported image, the first undo step, cannot be decoded for now, as when memory is low.
    await page.evaluate(() => {
        const decode = window.createImageBitmap;
        Object.assign(window, {
            decodeAgain: () => Object.assign(window, { createImageBitmap: decode }),
            createImageBitmap: () => Promise.reject(new DOMException('', 'InvalidStateError')),
        });
    });
    await chooseProjectAction(page, 'Save project');
    await expect(page.getByRole('region', { name: 'Project' }).getByRole('alert')).toBeVisible();
    expect(await folderFile(page, 'Untitled.kproj')).toEqual(before);
    await expect(unsavedDot(page)).toBeVisible();

    await page.evaluate(() => (window as unknown as { decodeAgain(): void }).decodeAgain());
    await chooseProjectAction(page, 'Save project');
    await expect(unsavedDot(page)).toHaveCount(0);
    const saved = await decodeProject(new Blob([await folderFile(page, 'Untitled.kproj')]));
    expect(saved.history?.past).toHaveLength(2);
});

test('@smoke a project still saves after the imported file is moved', async ({
    page,
}, testInfo) => {
    await page.goto('/app');
    const picked = testInfo.outputPath('picked.png');
    await writeFile(picked, (await image(page, 24, 16)).buffer);
    await page.getByTestId('image-file-input').setInputFiles(picked);
    await expect(canvasSize(page, '24 × 16 px')).toBeVisible();
    await rm(picked);
    await resizeToHalf(page);
    await expect(canvasSize(page, '12 × 8 px')).toBeVisible();
    const download = page.waitForEvent('download');
    await chooseProjectAction(page, 'Save project');
    const saved = await decodeProject(new Blob([await readFile((await (await download).path())!)]));
    expect(saved.history?.past).toHaveLength(1);
    await undoButton(page).click();
    await expect(canvasSize(page, '24 × 16 px')).toBeVisible();
});

test('@smoke an edit made while a save waits for folder access is saved whole', async ({
    page,
}) => {
    // The browser asks for access again, and the answer waits for `allowFolder`.
    await page.addInitScript(() => {
        const state = window as unknown as {
            gate?: Promise<void>;
            asked?: boolean;
            FileSystemHandle: { prototype: Record<string, unknown> };
        };
        Object.assign(state.FileSystemHandle.prototype, {
            queryPermission: async () => (state.gate ? 'prompt' : 'granted'),
            requestPermission: async () => {
                state.asked = true;
                await state.gate;
                return 'granted';
            },
        });
    });
    await openWithFolder(page);
    await loadImage(page, 24, 16);
    await page.evaluate(() => {
        Object.assign(window, {
            gate: new Promise((resolve) => Object.assign(window, { allowFolder: resolve })),
        });
    });
    await chooseProjectAction(page, 'Save project');
    await page.waitForFunction(() => (window as unknown as { asked?: boolean }).asked);
    await resizeToHalf(page);
    await expect(canvasSize(page, '12 × 8 px')).toBeVisible();
    await page.evaluate(() => (window as unknown as { allowFolder(): void }).allowFolder());
    await expect(page.getByRole('region', { name: 'Project' }).getByRole('status')).toHaveText(
        'Saved to My projects.'
    );
    expect(await folderFiles(page)).toEqual(['Untitled.kproj']);
    const saved = await decodeProject(new Blob([await folderFile(page, 'Untitled.kproj')]));
    const header = new DataView(await saved.image.arrayBuffer());
    expect([header.getUint32(16), header.getUint32(20)]).toEqual([12, 8]);
    expect(saved.history?.current).toMatchObject({
        kind: 'op',
        op: { type: 'resize', width: 12, height: 8 },
    });
    await expect(unsavedDot(page)).toHaveCount(0);
});

test('@smoke an image too large for a project fails before a file is picked', async ({ page }) => {
    // Picking an existing file empties it, so the dialog must not open for a save that will fail.
    await page.addInitScript(() => {
        Object.assign(window, {
            picked: 0,
            showSaveFilePicker: async () => {
                (window as unknown as { picked: number }).picked++;
                throw new DOMException('closed', 'AbortError');
            },
        });
    });
    await openWithFolder(page);
    await loadImage(page, 5000, 3500);
    await page.getByTestId('project-menu').click();
    await page.getByTestId('project-save-as').click();
    await expect(page.getByRole('region', { name: 'Project' })).toContainText(
        'Projects hold images up to 16.7 megapixels'
    );
    expect(await page.evaluate(() => (window as unknown as { picked: number }).picked)).toBe(0);
});

test('@smoke clearing the workspace in one tab keeps the recovery copy of another', async ({
    page,
    context,
}) => {
    await page.goto('/app');
    await loadImage(page, 24, 16);
    await resizeToHalf(page);
    await recoveryCopy(page, 1);
    const other = await context.newPage();
    await other.goto('/app');
    await expect(canvasSize(other, '12 × 8 px')).toBeVisible();
    const cleared = async () => {
        await chooseProjectAction(other, 'New project');
        await unsavedDialog(other).getByRole('button', { name: "Don't save", exact: true }).click();
        await expect(other.getByTestId('image-start-screen')).toBeVisible();
    };
    const before = (await storedImageSession(page))!.record!.current;
    await cleared();
    // The first tab stores its work again, under new ids.
    await expect
        .poll(async () => (await storedImageSession(page))?.record?.current ?? before)
        .not.toBe(before);
    await recoveryCopy(page, 1);
    await page.reload();
    await expect(canvasSize(page, '12 × 8 px')).toBeVisible();

    // A tab that only brought the image back does not undo clearing it in another.
    await other.reload();
    await expect(canvasSize(other, '12 × 8 px')).toBeVisible();
    await cleared();
    await page.waitForTimeout(1000);
    expect((await storedImageSession(page))?.record).toBeNull();
});

test('@smoke changed settings in one tab leave the newer work of another alone', async ({
    page,
    context,
}) => {
    await page.goto('/app');
    await loadImage(page, 24, 16);
    await recoveryCopy(page, 0);
    const other = await context.newPage();
    await other.goto('/app');
    await expect(canvasSize(other, '24 × 16 px')).toBeVisible();
    await resizeToHalf(page);
    await recoveryCopy(page, 1);
    const newer = (await storedImageSession(page))!.record!.current;
    await nudgeAdjustment(other);
    await expect(unsavedDot(other)).toBeVisible();
    await other.waitForTimeout(1000);
    expect((await storedImageSession(page))?.record?.current).toBe(newer);

    // Also with the image both tabs share as the current one again, and the edit in Redo.
    await undoButton(page).click();
    await expect.poll(async () => (await storedImageSession(page))?.record?.future.length).toBe(1);
    await renameProject(other, 'Other');
    await other.waitForTimeout(500);
    await page.reload();
    await expect(redoButton(page)).toBeEnabled();
    await expect(page.getByTestId('project-menu')).toContainText('Untitled');
    await expect(unsavedDot(page)).toBeVisible();
});

test('@smoke Undo after Remove image keeps its recovery copy with another tab open', async ({
    page,
    context,
}) => {
    await page.goto('/app');
    await loadImage(page, 24, 16);
    await recoveryCopy(page, 0);
    // Browsers slow the timers of a tab in the background.
    await page.evaluate(() => {
        const start = window.setTimeout.bind(window) as (run: () => void, ms: number) => number;
        Object.assign(window, {
            setTimeout: (run: () => void, ms = 0) => start(run, Math.max(ms, 1500)),
        });
    });
    const other = await context.newPage();
    await other.goto('/app');
    await loadImage(other, 12, 10);
    await resizeToHalf(other);
    await recoveryCopy(other, 1);
    await other.getByRole('button', { name: 'Remove image', exact: true }).click();
    await other
        .getByTestId('removed-image-note')
        .getByRole('button', { name: 'Undo Remove image', exact: true })
        .click();
    // Both tabs have stored what they will by then.
    await other.waitForTimeout(2500);
    await other.reload();
    await expect(canvasSize(other, '6 × 5 px')).toBeVisible();
});

test('@smoke a save still finishing in one tab does not replace what another stored since', async ({
    page,
    context,
}) => {
    // Lets the test hold back the news that a save has finished.
    await page.addInitScript(() => {
        const state = window as unknown as { held?: Promise<void> };
        const complete = Object.getOwnPropertyDescriptor(IDBTransaction.prototype, 'oncomplete')!;
        Object.defineProperty(IDBTransaction.prototype, 'oncomplete', {
            ...complete,
            set(this: IDBTransaction, handler: (event: Event) => void) {
                const save =
                    this.mode === 'readwrite' && this.objectStoreNames.contains('imageSession');
                complete.set!.call(this, (event: Event) => {
                    if (save && state.held) void state.held.then(() => handler(event));
                    else handler(event);
                });
            },
        });
    });
    await page.goto('/app');
    await loadImage(page, 24, 16);
    await recoveryCopy(page, 0);
    const other = await context.newPage();
    await other.goto('/app');
    await loadImage(other, 12, 10);
    await resizeToHalf(other);
    await recoveryCopy(other, 1);

    const stored = async () => (await storedImageSession(other))?.record?.current;
    const before = await stored();
    await page.evaluate(() => {
        Object.assign(window, {
            held: new Promise((resolve) => Object.assign(window, { release: resolve })),
        });
    });
    await resizeToHalf(page);
    await expect.poll(stored).not.toBe(before);
    const first = await stored();
    await other.getByRole('button', { name: 'Remove image', exact: true }).click();
    await other
        .getByTestId('removed-image-note')
        .getByRole('button', { name: 'Undo Remove image', exact: true })
        .click();
    await expect.poll(async () => (await stored()) ?? first).not.toBe(first);
    const newest = await stored();
    // The other tab's repeated save, if any, is waiting for this one.
    await page.waitForTimeout(500);
    await page.evaluate(() => (window as unknown as { release(): void }).release());
    await page.waitForTimeout(1000);
    expect(await stored()).toBe(newest);
    await other.reload();
    await expect(canvasSize(other, '6 × 5 px')).toBeVisible();
});
