import { expect, test, type Page } from '@playwright/test';
import { openWithSample } from './helpers/sampleImage';
import { uploadRectsPng } from './helpers/testImages';
import { canvasSize, initAppStorage, swatchTitles, undoButton } from './helpers/workspace';

const borderButton = (page: Page) => page.getByTestId('shape-edge-tool-border');
const options = (page: Page) => page.getByTestId('border-tool-options');

test.beforeEach(async ({ page }) => {
    // Clear storage once per test, so a reload keeps the saved border settings.
    await initAppStorage(page, { onceKey: 'border-tool-test' });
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
        /^Changes [\d,]+ px\.$/
    );
    // The open panel says enough; no caption repeats it on the canvas.
    await expect(page.getByTestId('swatch-canvas-caption')).toHaveCount(0);
    // The preview leaves the image itself alone.
    expect(await swatchTitles(page)).toEqual(before);

    await options(page).getByTestId('border-tool-apply').click();
    await expect(options(page)).toHaveCount(0);
    await expect(page.getByTestId('swatch-canvas-caption')).toHaveCount(0);
    await expect.poll(() => swatchTitles(page)).not.toEqual(before);
    // The list is empty while the new image is counted.
    await expect(page.locator('button[title*="count:"]').first()).toBeVisible();
    const after = await swatchTitles(page);
    // Same colors, different counts: the border used an image color.
    expect(after).toHaveLength(before.length);
    await expect(canvasSize(page, '1024 × 1024 px')).toBeVisible();

    await undoButton(page).click();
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
        /^Changes [\d,]+ px\.$/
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

test('@smoke phone edge controls leave the canvas clear and keep edits across rotation', async ({
    page,
}) => {
    const phone = { width: 375, height: 844 };
    await page.setViewportSize(phone);
    const preview = page.getByTestId('canvas-preview');
    const canvas = (await preview.boundingBox())!;
    const more = page.getByTestId('more-tools');
    await more.click();
    await borderButton(page).click();
    await expect(options(page)).toBeInViewport({ ratio: 1 });
    expect((await options(page).boundingBox())!.y).toBeGreaterThanOrEqual(canvas.y + canvas.height);
    await options(page).getByTestId('border-tool-position-inside').click();
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(options(page).getByTestId('border-tool-position-inside')).toHaveAttribute(
        'aria-pressed',
        'true'
    );
    await page.setViewportSize(phone);
    await expect(options(page)).toBeInViewport({ ratio: 1 });
    await more.click();
    await page.getByTestId('shape-edge-tool-round-edges').click();
    const round = page.getByTestId('round-edges-options');
    await expect(round).toBeInViewport({ ratio: 1 });
    expect((await round.boundingBox())!.y).toBeGreaterThanOrEqual(canvas.y + canvas.height);
    await round.getByTestId('round-edges-cancel').click();
    await expect(round).toHaveCount(0);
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

test('@smoke Round corners round the inner corners of an opaque square frame', async ({ page }) => {
    // A light 64×64 square with a dark 8×8 block, so the dark color is the default border color.
    await uploadRectsPng(page, 'opaque-square.png', 64, 64, [
        [0, 0, 64, 64, '#e0e0e0'],
        [28, 28, 8, 8, '#202020'],
    ]);
    await expect(canvasSize(page, '64 × 64 px')).toBeVisible();
    await borderButton(page).click();
    const status = options(page).getByTestId('border-tool-status');
    // Round, width 4: 12 corner pixels of the image (3 per corner) take the border color in
    // every position; Square would leave them.
    await expect(status).toHaveText('Changes 1,060 px. The canvas grows from 64×64 to 72×72.');
    await options(page).getByTestId('border-tool-position-inside').click();
    await expect(status).toHaveText('Changes 972 px.');
    await options(page).getByTestId('border-tool-position-center').click();
    await expect(status).toHaveText('Changes 1,012 px. The canvas grows from 64×64 to 68×68.');
    await options(page).getByTestId('border-tool-corners-square').click();
    await expect(status).toHaveText('Changes 1,024 px. The canvas grows from 64×64 to 68×68.');
    await options(page).getByTestId('border-tool-corners-round').click();
    await options(page).getByTestId('border-tool-position-outside').click();
    await expect(status).toHaveText('Changes 1,060 px. The canvas grows from 64×64 to 72×72.');

    await options(page).getByTestId('border-tool-apply').click();
    await expect(canvasSize(page, '72 × 72 px')).toBeVisible();
    await expect(page.getByTitle('#e0e0e0  alpha:255  count:4020', { exact: true })).toBeAttached();
    await expect(page.getByTitle('#202020  alpha:255  count:1124', { exact: true })).toBeAttached();
});
