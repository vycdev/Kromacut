import { expect, test, type BrowserType, type Page } from '@playwright/test';
import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { requirePlaywrightConfig } from './helpers/playwrightConfig';
import { storedImageSession } from './helpers/appStorage';
import { chooseProjectAction, currentSize, resizeToHalf, undoButton } from './helpers/workspace';

requirePlaywrightConfig('playwright.firefox.config.ts', 'test:e2e:firefox');

// WebKit writes the Blobs in IndexedDB to files, and only a restart shows whether they are right:
// until then it reads them from memory. Safari and the macOS and Linux desktop apps use it.
test.skip(({ browserName }) => browserName !== 'webkit', 'WebKit only');

const WIDTH = 123;
const HEIGHT = 77;

/** Runs `run` in a WebKit that keeps its data in `folder`, then quits it. */
async function inWebKit<T>(
    webkit: BrowserType,
    folder: string,
    baseURL: string | undefined,
    run: (page: Page) => Promise<T>
): Promise<T> {
    const context = await webkit.launchPersistentContext(folder, {
        baseURL,
        viewport: { width: 1440, height: 1000 },
    });
    try {
        const page = context.pages()[0] ?? (await context.newPage());
        await page.goto('/app');
        await expect(page.getByTestId('image-file-input')).toBeAttached();
        return await run(page);
    } finally {
        await context.close();
    }
}

/** A noisy PNG, so it is far larger than anything else stored. */
async function importPicture(page: Page, width = WIDTH, height = HEIGHT) {
    const base64 = await page.evaluate(
        ([width, height]) => {
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const context = canvas.getContext('2d')!;
            const pixels = context.createImageData(width, height);
            for (let i = 0; i < pixels.data.length; i++) {
                pixels.data[i] = i % 4 === 3 ? 255 : (i * 7919) % 251;
            }
            context.putImageData(pixels, 0, 0);
            return canvas.toDataURL('image/png').split(',')[1];
        },
        [width, height]
    );
    const buffer = Buffer.from(base64, 'base64');
    await page
        .getByTestId('image-file-input')
        .setInputFiles({ name: 'picture.png', mimeType: 'image/png', buffer });
    await expect(currentSize(page)).toContainText(`${width} × ${height}`);
    return buffer.length;
}

/** The sizes of the Blob files WebKit keeps. It can delete one while they are read. */
const blobFiles = (folder: string) =>
    readdirSync(folder, { recursive: true, encoding: 'utf8' })
        .filter((name) => name.endsWith('.blob'))
        .flatMap(
            (name) => statSync(path.join(folder, name), { throwIfNoEntry: false })?.size ?? []
        );

test('the first image comes back after a restart, also with files left by earlier versions', async ({
    playwright,
    baseURL,
}, testInfo) => {
    const folder = testInfo.outputPath('data');
    // How versions up to 4.5.0 left a file, here several at once.
    await inWebKit(playwright.webkit, folder, baseURL, (page) =>
        page.evaluate(
            () =>
                new Promise<void>((resolve, reject) => {
                    const request = indexedDB.open('kromacut');
                    request.onerror = () => reject(request.error);
                    request.onsuccess = () => {
                        const transaction = request.result.transaction('imageBlobs', 'readwrite');
                        const store = transaction.objectStore('imageBlobs');
                        store.put(
                            [1, 2, 3].map(() => new Blob([new Uint8Array(1)])),
                            'left'
                        );
                        store.delete('left');
                        transaction.oncomplete = () => resolve();
                        transaction.onabort = () => reject(transaction.error);
                    };
                })
        )
    );
    expect(blobFiles(folder)).toEqual([1, 1, 1]);
    await inWebKit(playwright.webkit, folder, baseURL, async (page) => {
        const bytes = await importPicture(page);
        await expect.poll(() => blobFiles(folder)).toEqual([bytes]);
    });
    await inWebKit(playwright.webkit, folder, baseURL, async (page) => {
        await expect(currentSize(page)).toContainText(`${WIDTH} × ${HEIGHT}`);
    });
});

/** The Undo steps in the stored copy, or null without one. */
const storedSteps = (page: Page) =>
    expect.poll(async () => (await storedImageSession(page))?.record?.past.length ?? null);

/** Halves the image and waits until the copy has that edit too. */
async function halve(page: Page, size: string, steps: number) {
    await resizeToHalf(page);
    await expect(currentSize(page)).toContainText(size);
    await storedSteps(page).toBe(steps);
}

for (const opens of ['nothing', 'another image']) {
    test(`a tab that starts over and opens ${opens} leaves the recovery copy of another whole`, async ({
        playwright,
        baseURL,
    }, testInfo) => {
        const folder = testInfo.outputPath('data');
        await inWebKit(playwright.webkit, folder, baseURL, async (page) => {
            await importPicture(page, 160, 120);
            await halve(page, '80 × 60', 1);
        });
        await inWebKit(playwright.webkit, folder, baseURL, async (page) => {
            await expect(currentSize(page)).toContainText('80 × 60');
            const other = await page.context().newPage();
            await other.goto('/app');
            await expect(currentSize(other)).toContainText('80 × 60');
            await halve(page, '40 × 30', 2);

            // WebKit deletes the files of the pictures both tabs brought back.
            await chooseProjectAction(other, 'New project');
            const unsaved = other.getByTestId('unsaved-project-dialog');
            await unsaved.getByRole('button', { name: "Don't save", exact: true }).click();
            await expect(other.getByTestId('image-start-screen')).toBeVisible();
            // The first tab stores its work again, without the step whose file is gone.
            await storedSteps(page).toBe(1);
            if (opens === 'another image') {
                await importPicture(other);
                await storedSteps(other).toBe(0);
                await halve(page, '20 × 15', 2);
            }
        });
        await inWebKit(playwright.webkit, folder, baseURL, async (page) => {
            if (opens === 'another image') {
                await expect(currentSize(page)).toContainText('20 × 15');
                await undoButton(page).click();
            }
            await expect(currentSize(page)).toContainText('40 × 30');
            await undoButton(page).click();
            await expect(currentSize(page)).toContainText('80 × 60');
            await expect(undoButton(page)).toBeDisabled();
        });
    });
}

const REMOVALS: Record<string, (page: Page) => Promise<void>> = {
    'Remove image': (page) => page.getByRole('button', { name: 'Remove image' }).click(),
    'deleting all data': async (page) => {
        await page.getByRole('button', { name: 'Open settings' }).click();
        await page.getByTestId('delete-stored-data').click();
        await page.getByTestId('confirm-delete-data').click();
    },
};
for (const [name, remove] of Object.entries(REMOVALS)) {
    test(`${name} leaves no copy of the image on the disk`, async ({
        playwright,
        baseURL,
    }, testInfo) => {
        const folder = testInfo.outputPath('data');
        await inWebKit(playwright.webkit, folder, baseURL, async (page) => {
            const bytes = await importPicture(page);
            await expect.poll(() => blobFiles(folder)).toContain(bytes);
            await remove(page);
            await expect(page.getByTestId('image-start-screen')).toBeVisible();
            await expect.poll(() => blobFiles(folder)).not.toContain(bytes);
        });
    });
}
