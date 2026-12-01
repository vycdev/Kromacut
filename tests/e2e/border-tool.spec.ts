import { expect, test, type Page } from '@playwright/test';
import { openWithSample } from './helpers/sampleImage';

/** Every swatch's color and pixel count, which pins the image's color histogram. */
const swatchTitles = (page: Page) =>
    page
        .locator('button[title*="alpha:"][title*="count:"]')
        .evaluateAll((buttons) => buttons.map((b) => b.getAttribute('title')).sort());
const undo = (page: Page) => page.getByRole('button', { name: 'Undo', exact: true });
const borderButton = (page: Page) => page.getByTestId('shape-edge-tool-border');
const options = (page: Page) => page.getByTestId('border-tool-options');

test.beforeEach(async ({ page }) => {
    // Clear storage once per test, so a reload keeps the saved border settings.
    await page.addInitScript(() => {
        if (sessionStorage.getItem('border-tool-test')) return;
        localStorage.clear();
        sessionStorage.setItem('border-tool-test', '1');
    });
    await openWithSample(page);
    await expect(page.locator('button[title*="count:"]').first()).toBeVisible();
});

test('@smoke Border previews on the canvas and applies in one Undo step', async ({ page }) => {
    const before = await swatchTitles(page);
    await borderButton(page).click();
    await expect(borderButton(page)).toHaveAttribute('aria-pressed', 'true');
    await expect(options(page)).toBeVisible();
    // The darkest image color is chosen, so the border adds no color.
    await expect(options(page).getByTestId('border-tool-color-chip').first()).toBeVisible();
    await expect(
        options(page).locator('[data-testid="border-tool-color-chip"][aria-pressed="true"]')
    ).toHaveCount(1);
    await expect(options(page).getByRole('note')).toHaveCount(0);
    await expect(options(page).getByTestId('border-tool-position-outside')).toHaveAttribute(
        'aria-pressed',
        'true'
    );
    await expect(options(page).getByTestId('border-tool-status')).toHaveText(
        /^Pixels changed: [\d,]+\.$/
    );
    await expect(page.getByTestId('swatch-canvas-caption')).toHaveText(
        'Border preview — Apply to keep'
    );
    // The preview leaves the image itself alone.
    expect(await swatchTitles(page)).toEqual(before);

    await options(page).getByTestId('border-tool-apply').click();
    await expect(options(page)).toHaveCount(0);
    await expect(page.getByTestId('swatch-canvas-caption')).toHaveCount(0);
    await expect.poll(() => swatchTitles(page)).not.toEqual(before);
    const after = await swatchTitles(page);
    // Same colors, different counts: the border used an image color.
    expect(after).toHaveLength(before.length);
    await expect(page.getByText('Image: 1024×1024', { exact: true })).toBeVisible();

    await undo(page).click();
    await expect.poll(() => swatchTitles(page)).toEqual(before);
});

test('@smoke Border settings persist, Escape cancels, and a new color is flagged', async ({
    page,
}) => {
    await borderButton(page).click();
    await options(page).getByTestId('border-tool-position-inside').click();
    await options(page).getByTestId('border-tool-corners-square').click();
    await options(page).getByTestId('border-tool-holes').click();
    await expect(options(page).getByTestId('border-tool-status')).toHaveText(
        /^Pixels changed: [\d,]+\.$/
    );

    // A color that isn't in the image is allowed, with a note.
    await options(page).getByTestId('border-tool-other-color').click();
    await page.getByTestId('border-tool-hex').fill('#12ab34');
    await page.keyboard.press('Escape');
    await expect(options(page).getByRole('note')).toHaveText(
        "This color isn't in the image yet, so the border adds a new color."
    );

    // Escape (outside the popover) closes the tool without changing the image.
    const before = await swatchTitles(page);
    await page.keyboard.press('Escape');
    await expect(options(page)).toHaveCount(0);
    expect(await swatchTitles(page)).toEqual(before);

    await page.reload();
    // The recovered session or, without one, the sample.
    const trySample = page.getByTestId('start-try-sample');
    await expect(borderButton(page).or(trySample)).toBeVisible();
    if (await trySample.isVisible()) await trySample.click();
    await borderButton(page).click();
    await expect(options(page).getByTestId('border-tool-position-inside')).toHaveAttribute(
        'aria-pressed',
        'true'
    );
    await expect(options(page).getByTestId('border-tool-corners-square')).toHaveAttribute(
        'aria-pressed',
        'true'
    );
    await expect(options(page).getByTestId('border-tool-holes')).toHaveAttribute(
        'aria-checked',
        'false'
    );
});

test('@smoke Border and crop never run together', async ({ page }) => {
    await borderButton(page).click();
    await expect(options(page)).toBeVisible();
    await page.getByRole('button', { name: 'Crop', exact: true }).click();
    await expect(options(page)).toHaveCount(0);
    await expect(borderButton(page)).toHaveCount(0);
    await page.getByRole('button', { name: 'Cancel crop', exact: true }).click();
    await borderButton(page).click();
    await page.getByTestId('touchup-tool-brush').click();
    await expect(options(page)).toHaveCount(0);
    await expect(page.getByTestId('touchup-options')).toBeVisible();
});
