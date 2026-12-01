import { expect, test, type Page } from '@playwright/test';
import { openWithSample } from './helpers/sampleImage';

/** Every swatch's color and pixel count, which pins the image's color histogram. */
const swatchTitles = (page: Page) =>
    page
        .locator('button[title*="alpha:"][title*="count:"]')
        .evaluateAll((buttons) => buttons.map((b) => b.getAttribute('title')).sort());
/** The swatch colors alone, without their counts. */
const swatchColors = async (page: Page) =>
    new Set((await swatchTitles(page)).map((title) => title?.replace(/count:.*$/s, '')));
const undo = (page: Page) => page.getByRole('button', { name: 'Undo', exact: true });
const roundButton = (page: Page) => page.getByTestId('shape-edge-tool-round-edges');
const options = (page: Page) => page.getByTestId('round-edges-options');
const status = (page: Page) => options(page).getByTestId('round-edges-status');

test.beforeEach(async ({ page }) => {
    // Clear storage once per test, so a reload keeps the saved settings.
    await page.addInitScript(() => {
        if (sessionStorage.getItem('round-edges-test')) return;
        localStorage.clear();
        sessionStorage.setItem('round-edges-test', '1');
    });
    await openWithSample(page);
    await expect(page.locator('button[title*="count:"]').first()).toBeVisible();
});

test('@smoke Round edges previews on the canvas and applies in one Undo step', async ({ page }) => {
    const before = await swatchTitles(page);
    const beforeColors = await swatchColors(page);
    await roundButton(page).click();
    await expect(roundButton(page)).toHaveAttribute('aria-pressed', 'true');
    await expect(options(page)).toBeVisible();
    for (const id of ['round-edges-inner', 'round-edges-holes', 'round-edges-thin']) {
        await expect(options(page).getByTestId(id)).toHaveAttribute('aria-checked', 'true');
    }
    await expect(status(page)).toHaveText(/^Removes [\d,]+ px, fills [\d,]+ px\.$/);
    await expect(page.getByTestId('swatch-canvas-caption')).toHaveText(
        'Round edges preview — Apply to keep'
    );
    // The preview leaves the image itself alone.
    expect(await swatchTitles(page)).toEqual(before);

    await options(page).getByTestId('round-edges-apply').click();
    await expect(options(page)).toHaveCount(0);
    await expect(page.getByTestId('swatch-canvas-caption')).toHaveCount(0);
    await expect.poll(() => swatchTitles(page)).not.toEqual(before);
    // Pixels are removed or copied, never blended: every color was already in the image.
    for (const color of await swatchColors(page)) expect(beforeColors.has(color)).toBe(true);
    await expect(page.getByText('Image: 1024×1024', { exact: true })).toBeVisible();

    await undo(page).click();
    await expect.poll(() => swatchTitles(page)).toEqual(before);
});

test('@smoke Round edges settings persist and Escape cancels', async ({ page }) => {
    await roundButton(page).click();
    await expect(status(page)).toHaveText(/^Removes /);
    const removedCount = async () =>
        Number(
            (await status(page).textContent())?.match(/^Removes ([\d,]+)/)?.[1].replace(/,/g, '')
        );
    const first = await removedCount();
    // A bigger radius removes more pixels.
    const slider = options(page).getByRole('slider');
    await slider.focus();
    for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowRight');
    await expect(options(page).getByText('10 px', { exact: true })).toBeVisible();
    await expect.poll(removedCount).toBeGreaterThan(first);
    await options(page).getByTestId('round-edges-holes').click();
    await options(page).getByTestId('round-edges-thin').click();

    // Escape closes the tool without changing the image.
    const before = await swatchTitles(page);
    await page.keyboard.press('Escape');
    await expect(options(page)).toHaveCount(0);
    expect(await swatchTitles(page)).toEqual(before);

    await page.reload();
    // The recovered session or, without one, the sample.
    const trySample = page.getByTestId('start-try-sample');
    await expect(roundButton(page).or(trySample)).toBeVisible();
    if (await trySample.isVisible()) await trySample.click();
    await roundButton(page).click();
    await expect(options(page).getByText('10 px', { exact: true })).toBeVisible();
    await expect(options(page).getByTestId('round-edges-inner')).toHaveAttribute(
        'aria-checked',
        'true'
    );
    await expect(options(page).getByTestId('round-edges-holes')).toHaveAttribute(
        'aria-checked',
        'false'
    );
    await expect(options(page).getByTestId('round-edges-thin')).toHaveAttribute(
        'aria-checked',
        'false'
    );
    await options(page).getByTestId('round-edges-cancel').click();
    await expect(options(page)).toHaveCount(0);
});

test('@smoke Round edges, Border, crop and touch-up tools never run together', async ({ page }) => {
    await roundButton(page).click();
    await expect(options(page)).toBeVisible();
    await page.getByRole('button', { name: 'Crop', exact: true }).click();
    await expect(options(page)).toHaveCount(0);
    await expect(roundButton(page)).toHaveCount(0);
    await page.getByRole('button', { name: 'Cancel crop', exact: true }).click();
    await roundButton(page).click();
    await expect(options(page)).toBeVisible();
    await page.getByTestId('touchup-tool-brush').click();
    await expect(options(page)).toHaveCount(0);
    await expect(page.getByTestId('touchup-options')).toBeVisible();
    // And the other way round: opening Round edges closes the brush.
    await roundButton(page).click();
    await expect(options(page)).toBeVisible();
    await expect(page.getByTestId('touchup-options')).toHaveCount(0);
    // Border and Round edges, the two shape-edge tools, close each other too.
    // Each shows its own preview caption, never the other tool's.
    const caption = page.getByTestId('swatch-canvas-caption');
    await expect(caption).toHaveText('Round edges preview — Apply to keep');
    await page.getByTestId('shape-edge-tool-border').click();
    await expect(page.getByTestId('border-tool-options')).toBeVisible();
    await expect(options(page)).toHaveCount(0);
    await expect(caption).toHaveText('Border preview — Apply to keep');
    await roundButton(page).click();
    await expect(options(page)).toBeVisible();
    await expect(page.getByTestId('border-tool-options')).toHaveCount(0);
    await expect(caption).toHaveText('Round edges preview — Apply to keep');
});

test('@smoke Round edges rounds the corners of an image without transparency', async ({ page }) => {
    // A fully opaque 128×128 square: beyond the image counts as transparent, so its corners round.
    const png = await page.evaluate(() => {
        const canvas = document.createElement('canvas');
        canvas.width = 128;
        canvas.height = 128;
        const ctx = canvas.getContext('2d')!;
        ctx.fillStyle = '#d64541';
        ctx.fillRect(0, 0, 128, 128);
        return canvas.toDataURL('image/png').split(',')[1];
    });
    await page.getByTestId('image-file-input').setInputFiles({
        name: 'opaque-square.png',
        mimeType: 'image/png',
        buffer: Buffer.from(png, 'base64'),
    });
    await expect(page.getByText('Image: 128×128', { exact: true })).toBeVisible();
    await expect.poll(() => swatchTitles(page)).toEqual(['#d64541  alpha:255  count:16384']);

    await roundButton(page).click();
    // Radius 4 takes 8 pixels from each corner.
    await expect(status(page)).toHaveText('Removes 32 px, fills 0 px.');
    await expect(status(page)).not.toHaveText('Nothing to change.');
    // At radius 42, as the maintainer tried: 425 pixels per corner.
    const slider = options(page).getByRole('slider');
    await slider.focus();
    for (let i = 0; i < 38; i++) await page.keyboard.press('ArrowRight');
    await expect(options(page).getByText('42 px', { exact: true })).toBeVisible();
    await expect(status(page)).toHaveText('Removes 1,700 px, fills 0 px.');

    await options(page).getByTestId('round-edges-apply').click();
    await expect(options(page)).toHaveCount(0);
    // The removed pixels are fully transparent, and the canvas keeps its size.
    await expect
        .poll(() => swatchTitles(page))
        .toEqual(['#000000 (transparent)  alpha:0  count:1700', '#d64541  alpha:255  count:14684']);
    await expect(page.getByText('Image: 128×128', { exact: true })).toBeVisible();
    await undo(page).click();
    await expect.poll(() => swatchTitles(page)).toEqual(['#d64541  alpha:255  count:16384']);
});
