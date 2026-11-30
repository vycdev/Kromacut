import { expect, test, type Page } from '@playwright/test';
import { chooseManualPaint } from './helpers/paintMode';
import { trySample } from './helpers/sampleImage';

async function openPrintSettings(page: Page) {
    await page.addInitScript(() => {
        if (sessionStorage.getItem('print-settings-layout-test')) return;
        localStorage.clear();
        localStorage.setItem('kromacut.language.v1', 'en');
        sessionStorage.setItem('print-settings-layout-test', 'started');
    });
    await page.goto('/app');
    await trySample(page);
    await page.getByRole('button', { name: '3D', exact: true }).click();
    return page.getByTestId('print-settings-grid');
}

const columnCount = (page: Page) =>
    page
        .getByTestId('print-settings-grid')
        .evaluate((grid) => getComputedStyle(grid).gridTemplateColumns.split(' ').length);

test('@smoke print settings sit in a 2×2 grid with units inside the fields', async ({ page }) => {
    const grid = await openPrintSettings(page);
    await expect(grid.locator('label')).toHaveText([
        'Pixel size (mm/px)',
        'Line width (mm)',
        'Layer height (mm)',
        'First layer (mm)',
    ]);
    await expect(page.getByRole('textbox', { name: 'Pixel size (mm/px)' })).toHaveValue('0.1');
    await expect(page.getByRole('spinbutton', { name: 'Line width (mm)' })).toHaveValue('0.42');
    await expect(page.getByRole('textbox', { name: 'Layer height (mm)' })).toHaveValue('0.12');
    await expect(page.getByRole('textbox', { name: 'First layer (mm)' })).toHaveValue('0.2');
    expect(await columnCount(page)).toBe(2);

    // The model size is one plain line; Manual paint has heights without filaments.
    await chooseManualPaint(page);
    await expect(page.getByTestId('print-model-size')).toHaveText(
        /^Model \d+\.\d × \d+\.\d × \d+\.\d mm$/
    );

    // The first-layer note stays visible because it asks for a slicer change.
    await page.getByTestId('print-first-layer-height').fill('0.1');
    await page.getByTestId('print-first-layer-height').press('Tab');
    await expect(page.getByTestId('print-first-layer-raised')).toBeVisible();

    // Smoothing help moved behind an ⓘ: hover shows it, a click pins it.
    const help = page.getByText(/^Softens model outlines/);
    await expect(help).toHaveCount(0);
    const tip = page.getByRole('button', { name: 'About smooth meshing', exact: true });
    await tip.hover();
    await expect(help).toBeVisible();
    await page.mouse.move(0, 0);
    await expect(help).toHaveCount(0);
    await tip.click();
    await expect(help).toBeVisible();
    await page.mouse.move(0, 0);
    await page.waitForTimeout(300);
    await expect(help).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(help).toHaveCount(0);
    await tip.focus();
    await page.keyboard.press('Enter');
    await expect(help).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(help).toHaveCount(0);
});

test('@smoke print settings fall back to one column in a narrow sidebar', async ({ page }) => {
    // The sidebar takes 30% of the window: about 345px here, just under the breakpoint.
    await page.setViewportSize({ width: 1150, height: 900 });
    await openPrintSettings(page);
    expect(await columnCount(page)).toBe(1);
    await page.setViewportSize({ width: 1240, height: 900 });
    await expect.poll(() => columnCount(page)).toBe(2);
});
