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
