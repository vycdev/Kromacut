import { expect, test, type Locator } from '@playwright/test';
import { openWithSample } from './helpers/sampleImage';
import {
    importFilamentProfile,
    openAutoPaintTab,
    TWO_COLOR_PROFILE_PATH,
} from './helpers/workspace';

async function expectPaintedCanvas(canvas: Locator) {
    await expect(canvas).toBeVisible();
    await expect
        .poll(
            () =>
                canvas.evaluate((element) => {
                    const preview = element as HTMLCanvasElement;
                    const context = preview.getContext('2d');
                    if (!context || preview.width <= 0 || preview.height <= 0) return false;
                    const pixels = context.getImageData(0, 0, preview.width, preview.height).data;
                    for (let alpha = 3; alpha < pixels.length; alpha += 4) {
                        if (pixels[alpha] > 0) return true;
                    }
                    return false;
                }),
            { timeout: 10_000 }
        )
        .toBe(true);
}

test('@smoke Printable detail paints the At-risk canvas on first open and reopen', async ({
    page,
}) => {
    await page.addInitScript(() => localStorage.clear());
    await openWithSample(page);

    await openAutoPaintTab(page);
    await importFilamentProfile(page, TWO_COLOR_PROFILE_PATH, { timeout: 30_000 });
    const openPreview = page.getByRole('button', { name: 'Preview', exact: true });
    await expect(openPreview).toBeVisible({ timeout: 60_000 });

    for (let attempt = 0; attempt < 2; attempt++) {
        await openPreview.click();
        const dialog = page.getByRole('alertdialog');
        await expect(dialog).toBeVisible();
        await expectPaintedCanvas(dialog.getByTestId('printable-detail-canvas'));
        await dialog.getByRole('button', { name: 'Close', exact: true }).first().click();
        await expect(dialog).toBeHidden();
    }
});
