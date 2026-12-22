import { expect, test, type Page } from '@playwright/test';
import { storedImageSession } from './helpers/appStorage';
import { dropFile, renderRectsPng } from './helpers/testImages';
import { canvasSize, initAppStorage } from './helpers/workspace';

const startScreen = (page: Page) => page.getByTestId('image-start-screen');

async function openFresh(page: Page) {
    await initAppStorage(page, {
        onceKey: 'start-screen-test',
        storage: { 'kromacut.language.v1': 'en' },
    });
    await page.goto('/app');
}

const smallPng = (page: Page) =>
    renderRectsPng(page, 12, 6, [
        [0, 0, 6, 6, '#d02040'],
        [6, 0, 6, 6, '#2040d0'],
    ]);

async function watchStartScreen(page: Page) {
    await page.addInitScript(() => {
        const seen = { startScreen: false };
        Object.assign(window, { __startScreenSeen: seen });
        new MutationObserver(() => {
            if (document.querySelector('[data-testid="image-start-screen"]')) {
                seen.startScreen = true;
            }
        }).observe(document, { childList: true, subtree: true });
    });
}

const wasStartScreenSeen = (page: Page) =>
    page.evaluate(
        () =>
            (window as unknown as { __startScreenSeen: { startScreen: boolean } }).__startScreenSeen
                .startScreen
    );

test('@smoke a fresh start shows the drop zone, not a preloaded image', async ({ page }) => {
    await openFresh(page);
    await expect(startScreen(page)).toBeVisible();
    await expect(
        page.getByRole('heading', { name: 'Drop an image to start', exact: true })
    ).toBeVisible();
    await expect(canvasSize(page)).toHaveCount(0);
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
    await expect(canvasSize(page)).toHaveText('1024 × 1024 px');
    await expect(page.getByTestId('touchup-tool-brush')).toBeEnabled();

    // The unedited sample is bundled, so nothing is stored and a reload starts fresh.
    await expect.poll(async () => (await storedImageSession(page))?.record ?? null).toBeNull();
    await page.reload();
    await expect(startScreen(page)).toBeVisible();
});

test('@smoke every sample loads, and an edited one comes back after a reload', async ({ page }) => {
    await openFresh(page);
    await page.getByTestId('start-sample-illustration').click();
    await expect(canvasSize(page)).toHaveText('1024 × 1024 px');
    await page.reload();
    await page.getByTestId('start-sample-photo').click();
    await expect(canvasSize(page)).toHaveText('1012 × 558 px');

    await page.getByTestId('quantize-apply').click();
    const undo = page.getByRole('button', { name: /^Undo/ });
    await expect(undo).toBeEnabled();
    await expect
        .poll(async () => (await storedImageSession(page))?.record?.past?.length ?? 0)
        .toBe(1);
    await page.reload();
    await expect(canvasSize(page)).toHaveText('1012 × 558 px');
    await undo.click();
    await expect(undo).toBeDisabled();
    await expect(canvasSize(page)).toHaveText('1012 × 558 px');
});

test('@smoke canvas arrows reveal hidden tools and disappear when they fit', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openFresh(page);
    await page.getByTestId('start-try-sample').click();
    const left = page.getByRole('button', { name: 'Scroll tools left' });
    const right = page.getByRole('button', { name: 'Scroll tools right' });
    const remove = page.getByRole('button', { name: 'Remove image', exact: true });
    await expect(left).toBeHidden();
    await right.press('Enter');
    await expect(left).toBeVisible();
    await expect(right).toBeHidden();
    await expect(remove).toBeFocused();
    await expect(remove).toBeInViewport({ ratio: 1 });
    await left.press('Enter');
    await expect(left).toBeHidden();
    await expect(page.getByTestId('touchup-tool-brush')).toBeFocused();
    await expect(right).toBeVisible();
    await page.setViewportSize({ width: 1280, height: 900 });
    await expect(right).toBeHidden();
    await expect(remove).toBeInViewport({ ratio: 1 });

    // At 320 px Crop is partly clipped at the left edge when scrolled to the end.
    await page.setViewportSize({ width: 320, height: 768 });
    await page.getByTestId('preview-toolbar').evaluate((bar) => {
        bar.scrollTo({ left: bar.scrollWidth, behavior: 'instant' });
    });
    await page.getByRole('button', { name: 'Border', exact: true }).focus();
    await page.keyboard.press('Shift+Tab');
    const crop = page.getByRole('button', { name: 'Crop', exact: true });
    await expect(crop).toBeFocused();
    await expect(crop).toBeInViewport({ ratio: 1 });
});

test('@smoke the Text color picker and hint stay reachable on narrow canvases', async ({
    page,
}) => {
    await page.setViewportSize({ width: 320, height: 768 });
    await openFresh(page);
    await page.getByTestId('start-try-sample').click();
    await page.getByTestId('touchup-tool-text').click();
    const options = page.getByTestId('touchup-options');
    const hint = 'Click the image and start typing';
    await expect(options.getByTestId('touchup-color-chip')).toBeInViewport({ ratio: 1 });
    const info = options.getByRole('button', { name: hint });
    await info.press('Enter');
    const tip = page.getByRole('dialog', { name: hint });
    await expect(tip).toBeVisible();
    await expect(tip).toHaveText(hint);
    // Rotating the phone hides the trigger while its help is still pinned.
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(info).toBeHidden();
    await expect(tip).toBeHidden();
    await expect(options.getByText(hint)).toBeVisible();
});

test('@smoke Choose image and dropping a file both load the image', async ({ page }) => {
    await openFresh(page);
    const png = await smallPng(page);

    const chooser = page.waitForEvent('filechooser');
    await page.getByTestId('start-choose-image').click();
    await (await chooser).setFiles({ name: 'chosen.png', mimeType: 'image/png', buffer: png });
    await expect(canvasSize(page)).toHaveText('12 × 6 px');

    // Remove image returns to the drop zone.
    await page.getByRole('button', { name: 'Remove image', exact: true }).click();
    await expect(startScreen(page)).toBeVisible();

    await dropFile(
        page,
        page.getByTestId('image-dropzone'),
        { name: 'dropped.png', mimeType: 'image/png', buffer: png },
        { dragover: true }
    );
    await expect(canvasSize(page)).toHaveText('12 × 6 px');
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
    await expect(canvasSize(page)).toHaveText('12 × 6 px');
    await expect.poll(async () => (await storedImageSession(page))?.record ?? null).not.toBeNull();

    // Record whether the drop zone ever appears while the stored image is restored.
    await watchStartScreen(page);
    await page.reload();
    await expect(canvasSize(page)).toHaveText('12 × 6 px');
    expect(await wasStartScreenSeen(page)).toBe(false);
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
    await expect(canvasSize(page)).toHaveText('12 × 6 px');
    await expect.poll(async () => (await storedImageSession(page))?.record ?? null).not.toBeNull();

    await watchStartScreen(page);
    await page.addInitScript(() => {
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
    await expect(canvasSize(page)).toHaveText('12 × 6 px', { timeout: 20_000 });
    expect(await wasStartScreenSeen(page)).toBe(false);
});

test('@smoke focus moves on when Remove image or Try a sample disappears', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openFresh(page);
    await page.getByTestId('start-try-sample').focus();
    await page.keyboard.press('Enter');
    await expect(canvasSize(page)).toHaveText('1024 × 1024 px');
    await expect(page.getByRole('button', { name: 'Choose file', exact: true })).toBeFocused();

    const remove = page.getByRole('button', { name: 'Remove image', exact: true });
    await expect(remove).toBeInViewport({ ratio: 1 });
    await remove.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('start-choose-image')).toBeFocused();

    // Switching modes and back does not move focus again.
    await page.getByRole('button', { name: '3D model', exact: true }).click();
    const twoD = page.getByRole('button', { name: '2D image', exact: true });
    await twoD.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('image-start-screen')).toBeVisible();
    await expect(twoD).toBeFocused();
});

test('@smoke only file drags show the drop message, and a drop on the card loads', async ({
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
    await expect(page.getByTestId('drop-overlay')).toHaveCount(0);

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
    await expect(page.getByTestId('drop-overlay')).toBeVisible();
    await card.dispatchEvent('drop', { dataTransfer: files });
    await expect(canvasSize(page)).toHaveText('12 × 6 px');
    await expect(page.getByTestId('drop-overlay')).toHaveCount(0);
});

/** Pastes an image file with nothing else focused, or into the focused element. */
async function pasteImage(page: Page, png: Buffer) {
    await page.evaluate(
        (bytes) => {
            const data = new DataTransfer();
            data.items.add(new File([new Uint8Array(bytes)], 'image.png', { type: 'image/png' }));
            (document.activeElement ?? document.body).dispatchEvent(
                new ClipboardEvent('paste', {
                    clipboardData: data,
                    bubbles: true,
                    cancelable: true,
                })
            );
        },
        [...png]
    );
}

test('@smoke a pasted image starts a project from 2D and 3D, but not from text fields or dialogs', async ({
    page,
}) => {
    await openFresh(page);
    const png = await smallPng(page);
    await expect(startScreen(page).getByText(/or paste one with/)).toBeVisible();
    await pasteImage(page, png);
    await expect(canvasSize(page)).toHaveText('12 × 6 px');

    const other = await renderRectsPng(page, 9, 5, [[0, 0, 9, 5, '#20a040']]);
    await page.locator('#final-colors').focus();
    await pasteImage(page, other);
    await page.getByRole('button', { name: 'Open settings' }).click();
    await pasteImage(page, other);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    await expect(canvasSize(page)).toHaveText('12 × 6 px');

    const mode3d = page.getByRole('button', { name: '3D model', exact: true });
    await mode3d.click();
    await pasteImage(page, other);
    await expect(canvasSize(page)).toHaveText('9 × 5 px');
    await expect(mode3d).toHaveAttribute('aria-pressed', 'false');

    // A paste ends crop, as other dropped files do.
    await page.getByRole('button', { name: 'Crop', exact: true }).click();
    await expect(page.getByTestId('crop-options')).toBeVisible();
    await pasteImage(page, png);
    await expect(canvasSize(page)).toHaveText('12 × 6 px');
    await expect(page.getByTestId('crop-options')).toHaveCount(0);
});

test('@smoke phones show only the start card until an image is loaded', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openFresh(page);
    await expect(page.getByTestId('start-open-project')).toBeInViewport({ ratio: 1 });
    await expect(page.locator('#final-colors')).toBeHidden();
    await expect(page.getByTestId('project-menu')).toBeVisible();
    await page.getByTestId('start-try-sample').click();
    await expect(page.locator('#final-colors')).toBeVisible();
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
    await expect(canvasSize(page)).toHaveText('1024 × 1024 px');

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
    await expect(canvasSize(page)).toHaveText('1024 × 1024 px');
    await page.evaluate(() =>
        (window as unknown as { __decodeHold: { release: () => void } }).__decodeHold.release()
    );
    await page.waitForTimeout(300);
    await expect(canvasSize(page)).toHaveText('1024 × 1024 px');
});

test('@smoke Remove image during startup recovery still focuses Choose image', async ({ page }) => {
    const png = await smallPng(page);
    await openFresh(page);
    await page.getByTestId('image-file-input').setInputFiles({
        name: 'stored.png',
        mimeType: 'image/png',
        buffer: png,
    });
    await expect(canvasSize(page)).toHaveText('12 × 6 px');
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
    await expect(canvasSize(page)).toHaveText('12 × 6 px');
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
