import { expect, test, type Page } from '@playwright/test';
import { storedImageSession } from './helpers/appStorage';

const startScreen = (page: Page) => page.getByTestId('image-start-screen');
const imageSize = (page: Page) => page.getByText(/^Image: \d+×\d+$/);

async function openFresh(page: Page) {
    await page.addInitScript(() => {
        if (!sessionStorage.getItem('start-screen-test')) {
            localStorage.clear();
            localStorage.setItem('kromacut.language.v1', 'en');
            sessionStorage.setItem('start-screen-test', 'started');
        }
    });
    await page.goto('/app');
}

async function smallPng(page: Page) {
    const base64 = await page.evaluate(() => {
        const canvas = document.createElement('canvas');
        canvas.width = 12;
        canvas.height = 6;
        const context = canvas.getContext('2d')!;
        context.fillStyle = '#d02040';
        context.fillRect(0, 0, 6, 6);
        context.fillStyle = '#2040d0';
        context.fillRect(6, 0, 6, 6);
        return canvas.toDataURL().split(',')[1];
    });
    return Buffer.from(base64, 'base64');
}

test('@smoke a fresh start shows the drop zone, not a preloaded image', async ({ page }) => {
    await openFresh(page);
    await expect(startScreen(page)).toBeVisible();
    await expect(
        page.getByRole('heading', { name: 'Drop an image to start', exact: true })
    ).toBeVisible();
    await expect(imageSize(page)).toHaveCount(0);
    // Image tools wait for an image; the drop zone offers the only way in.
    for (const name of ['Crop', 'Download image', 'Remove image', 'Choose file', 'Undo']) {
        await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0);
    }
    await expect(page.getByTestId('touchup-tool-brush')).toHaveCount(0);
});

test('@smoke Try a sample loads the bundled sample, which is not kept after a reload', async ({
    page,
}) => {
    await openFresh(page);
    await page.getByTestId('start-try-sample').click();
    await expect(startScreen(page)).toHaveCount(0);
    await expect(imageSize(page)).toHaveText('Image: 1024×1024');
    await expect(page.getByTestId('touchup-tool-brush')).toBeEnabled();

    // The unedited sample is bundled, so nothing is stored and a reload starts fresh.
    await expect.poll(async () => (await storedImageSession(page))?.record ?? null).toBeNull();
    await page.reload();
    await expect(startScreen(page)).toBeVisible();
});

test('@smoke Choose image and dropping a file both load the image', async ({ page }) => {
    await openFresh(page);
    const png = await smallPng(page);

    const chooser = page.waitForEvent('filechooser');
    await page.getByTestId('start-choose-image').click();
    await (await chooser).setFiles({ name: 'chosen.png', mimeType: 'image/png', buffer: png });
    await expect(imageSize(page)).toHaveText('Image: 12×6');

    // Remove image returns to the drop zone.
    await page.getByRole('button', { name: 'Remove image', exact: true }).click();
    await expect(startScreen(page)).toBeVisible();

    const transfer = await page.evaluateHandle(
        ({ bytes }) => {
            const data = new DataTransfer();
            data.items.add(new File([new Uint8Array(bytes)], 'dropped.png', { type: 'image/png' }));
            return data;
        },
        { bytes: [...png] }
    );
    await page.getByTestId('image-dropzone').dispatchEvent('dragover', { dataTransfer: transfer });
    await page.getByTestId('image-dropzone').dispatchEvent('drop', { dataTransfer: transfer });
    await expect(imageSize(page)).toHaveText('Image: 12×6');
    await expect(startScreen(page)).toHaveCount(0);
});

test('@smoke a stored session reopens its image without flashing the drop zone', async ({
    page,
}) => {
    await openFresh(page);
    await page.getByTestId('image-file-input').setInputFiles({
        name: 'kept.png',
        mimeType: 'image/png',
        buffer: await smallPng(page),
    });
    await expect(imageSize(page)).toHaveText('Image: 12×6');
    await expect.poll(async () => (await storedImageSession(page))?.record ?? null).not.toBeNull();

    // Record whether the drop zone ever appears while the stored image is restored.
    await page.addInitScript(() => {
        const seen = { startScreen: false };
        Object.assign(window, { __startScreenSeen: seen });
        new MutationObserver(() => {
            if (document.querySelector('[data-testid="image-start-screen"]')) {
                seen.startScreen = true;
            }
        }).observe(document, { childList: true, subtree: true });
    });
    await page.reload();
    await expect(imageSize(page)).toHaveText('Image: 12×6');
    expect(
        await page.evaluate(
            () =>
                (window as unknown as { __startScreenSeen: { startScreen: boolean } })
                    .__startScreenSeen.startScreen
        )
    ).toBe(false);
});

test('@smoke a stored session read slower than startup still never shows the drop zone', async ({
    page,
}) => {
    await openFresh(page);
    await page.getByTestId('image-file-input').setInputFiles({
        name: 'slow.png',
        mimeType: 'image/png',
        buffer: await smallPng(page),
    });
    await expect(imageSize(page)).toHaveText('Image: 12×6');
    await expect.poll(async () => (await storedImageSession(page))?.record ?? null).not.toBeNull();

    await page.addInitScript(() => {
        const seen = { startScreen: false };
        Object.assign(window, { __startScreenSeen: seen });
        new MutationObserver(() => {
            if (document.querySelector('[data-testid="image-start-screen"]')) {
                seen.startScreen = true;
            }
        }).observe(document, { childList: true, subtree: true });
        // Hold the stored session's read past startup's 4 s wait: its transaction completes,
        // but the app hears about it only later.
        const transaction = IDBDatabase.prototype.transaction;
        let delayed = false;
        IDBDatabase.prototype.transaction = function (
            this: IDBDatabase,
            ...args: Parameters<typeof transaction>
        ) {
            const tx = transaction.apply(this, args);
            const stores = typeof args[0] === 'string' ? [args[0]] : [...args[0]];
            if (delayed || args[1] === 'readwrite' || !stores.includes('imageSession')) return tx;
            delayed = true;
            let handler: ((event: Event) => void) | null = null;
            tx.addEventListener('complete', (event) => {
                window.setTimeout(() => handler?.call(tx, event), 5500);
            });
            Object.defineProperty(tx, 'oncomplete', {
                configurable: true,
                get: () => handler,
                set: (value) => (handler = value),
            });
            return tx;
        } as typeof transaction;
    });
    await page.reload();
    await expect(imageSize(page)).toHaveText('Image: 12×6', { timeout: 20_000 });
    expect(
        await page.evaluate(
            () =>
                (window as unknown as { __startScreenSeen: { startScreen: boolean } })
                    .__startScreenSeen.startScreen
        )
    ).toBe(false);
});

test('@smoke focus moves on when Remove image or Try a sample disappears', async ({ page }) => {
    await openFresh(page);
    await page.getByTestId('start-try-sample').focus();
    await page.keyboard.press('Enter');
    await expect(imageSize(page)).toHaveText('Image: 1024×1024');
    await expect(page.getByRole('button', { name: 'Choose file', exact: true })).toBeFocused();

    await page.getByRole('button', { name: 'Remove image', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('start-choose-image')).toBeFocused();

    // Switching modes and back does not move focus again.
    await page.getByRole('button', { name: '3D', exact: true }).click();
    const twoD = page.getByRole('button', { name: '2D', exact: true });
    await twoD.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('image-start-screen')).toBeVisible();
    await expect(twoD).toBeFocused();
});

test('@smoke only file drags light up the drop zone, and a drop on the card loads', async ({
    page,
}) => {
    await openFresh(page);
    const card = page.getByTestId('image-start-screen').locator('section');
    const text = await page.evaluateHandle(() => {
        const data = new DataTransfer();
        data.setData('text/plain', 'not a file');
        return data;
    });
    await card.dispatchEvent('dragover', { dataTransfer: text });
    await expect(card).not.toHaveClass(/bg-primary\/10/);

    const png = await smallPng(page);
    const files = await page.evaluateHandle(
        ({ bytes }) => {
            const data = new DataTransfer();
            data.items.add(new File([new Uint8Array(bytes)], 'card.png', { type: 'image/png' }));
            return data;
        },
        { bytes: [...png] }
    );
    await card.dispatchEvent('dragover', { dataTransfer: files });
    await expect(card).toHaveClass(/bg-primary\/10/);
    await card.dispatchEvent('drop', { dataTransfer: files });
    await expect(imageSize(page)).toHaveText('Image: 12×6');
});

test('@smoke Try a sample works right after Remove image cancels a slow import', async ({
    page,
}) => {
    // Hold the next picked file's decode until the test releases it.
    await page.addInitScript(() => {
        const decode = window.createImageBitmap.bind(window);
        const state = { hold: false, release: () => {} };
        Object.assign(window, { __decodeHold: state });
        window.createImageBitmap = (async (...args: Parameters<typeof createImageBitmap>) => {
            if (state.hold) {
                state.hold = false;
                await new Promise<void>((resolve) => (state.release = resolve));
            }
            return decode(...args);
        }) as typeof createImageBitmap;
    });
    await openFresh(page);
    await page.getByTestId('start-try-sample').click();
    await expect(imageSize(page)).toHaveText('Image: 1024×1024');

    await page.evaluate(() => {
        (window as unknown as { __decodeHold: { hold: boolean } }).__decodeHold.hold = true;
    });
    await page.getByTestId('image-file-input').setInputFiles({
        name: 'slow.png',
        mimeType: 'image/png',
        buffer: await smallPng(page),
    });
    await page.getByRole('button', { name: 'Remove image', exact: true }).click();
    await expect(startScreen(page)).toBeVisible();

    // The cancelled import is still decoding, but it can no longer commit.
    await page.getByTestId('start-try-sample').click();
    await expect(imageSize(page)).toHaveText('Image: 1024×1024');
    await page.evaluate(() =>
        (window as unknown as { __decodeHold: { release: () => void } }).__decodeHold.release()
    );
    await page.waitForTimeout(300);
    await expect(imageSize(page)).toHaveText('Image: 1024×1024');
});

test('@smoke Remove image during startup recovery still focuses Choose image', async ({ page }) => {
    const png = await smallPng(page);
    await openFresh(page);
    await page.getByTestId('image-file-input').setInputFiles({
        name: 'stored.png',
        mimeType: 'image/png',
        buffer: png,
    });
    await expect(imageSize(page)).toHaveText('Image: 12×6');
    await expect.poll(async () => Boolean((await storedImageSession(page))?.record)).toBe(true);

    // Hold the restored image's decode, so recovery is still running when the user acts.
    await page.addInitScript(() => {
        const decode = window.createImageBitmap.bind(window);
        const state = { started: false, release: () => {} };
        Object.assign(window, { __recoveryHold: state });
        window.createImageBitmap = (async (...args: Parameters<typeof createImageBitmap>) => {
            if (!state.started) {
                state.started = true;
                await new Promise<void>((resolve) => (state.release = resolve));
            }
            return decode(...args);
        }) as typeof createImageBitmap;
    });
    await page.reload();
    await expect(page.getByTestId('image-import-busy')).toContainText('Restoring');

    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Choose file', exact: true }).click();
    await (await chooser).setFiles({ name: 'replacement.png', mimeType: 'image/png', buffer: png });
    await expect(imageSize(page)).toHaveText('Image: 12×6');
    await page.getByRole('button', { name: 'Remove image', exact: true }).focus();
    await page.keyboard.press('Enter');
    // The start screen waits for recovery, then takes the focus Remove image gave up.
    await expect(startScreen(page)).toHaveCount(0);
    await page.evaluate(() =>
        (window as unknown as { __recoveryHold: { release: () => void } }).__recoveryHold.release()
    );
    await expect(startScreen(page)).toBeVisible();
    await expect(page.getByTestId('start-choose-image')).toBeFocused();
});
