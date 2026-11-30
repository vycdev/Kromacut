import { expect, test, type Page } from '@playwright/test';
import { openWithSample } from './helpers/sampleImage';

const currentSize = (page: Page) => page.getByText('Current', { exact: true }).locator('..');
const swatchCount = (page: Page) =>
    page.getByTitle('Number of opaque color swatches (transparent excluded)');
/** Every swatch's color and pixel count, which pins the image's color histogram. */
const swatchTitles = (page: Page) =>
    page
        .locator('button[title*="alpha:"][title*="count:"]')
        .evaluateAll((buttons) => buttons.map((b) => b.getAttribute('title')).sort());
const undo = (page: Page) => page.getByRole('button', { name: 'Undo', exact: true });

test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => localStorage.clear());
    await openWithSample(page);
    await expect(currentSize(page)).toContainText('1024x1024');
    await page.getByTestId('image-file-input').setInputFiles('tests/assets/rocco__source.png');
    await expect(currentSize(page)).toContainText('1000x835');
    // A reduced image to clean up: K-means, 64 colors.
    await page.locator('#final-colors').fill('64');
    await page.locator('#final-colors').press('Tab');
    await page.getByTestId('quantize-apply').click();
    await expect(swatchCount(page)).toHaveText('64');
    await expect(page.getByTestId('color-cleanup-clean-edges')).toBeEnabled();
});

test('@smoke Clean edges reduces the colors in one Undo step', async ({ page }) => {
    const before = await swatchTitles(page);
    expect(before).toHaveLength(64);
    await page.getByTestId('color-cleanup-clean-edges').click();
    const note = page.getByTestId('color-cleanup').getByText(/^Clean edges: 64 → \d+ colors/);
    await expect(note).toBeVisible();
    const after = Number((await note.textContent())!.match(/→ (\d+)/)![1]);
    expect(after).toBeLessThan(64);
    await expect(swatchCount(page)).toHaveText(String(after));
    await expect(page.getByTestId('color-cleanup-clean-edges')).toBeEnabled();

    await undo(page).click();
    await expect(swatchCount(page)).toHaveText('64');
    expect(await swatchTitles(page)).toEqual(before);
    await expect(note).toHaveCount(0);
});

test('@smoke Merge small colors previews its count and merges in one Undo step', async ({
    page,
}) => {
    const before = await swatchTitles(page);
    expect(before).toHaveLength(64);
    await page.getByTestId('color-cleanup-merge-toggle').click();
    const helper = page.getByTestId('color-cleanup-merge');
    await expect(helper.getByTestId('merge-keep-thin-lines')).toHaveAttribute(
        'aria-checked',
        'true'
    );
    await expect(helper.getByTestId('merge-threshold')).toHaveValue('0.5');
    await expect(helper.getByTestId('merge-under-count')).toHaveText(
        /^\d+ colors? under the threshold$/
    );
    const result = helper.getByTestId('merge-result-count');
    const withLines = Number((await result.textContent())!.match(/(\d+)/)![1]);
    expect(withLines).toBeLessThan(64);

    // Turning Keep thin lines off can only merge more.
    await helper.getByTestId('merge-keep-thin-lines').click();
    await expect(helper.getByTestId('merge-keep-thin-lines')).toHaveAttribute(
        'aria-checked',
        'false'
    );
    await expect
        .poll(async () => Number((await result.textContent())!.match(/(\d+)/)![1]))
        .toBeLessThanOrEqual(withLines);
    await helper.getByTestId('merge-keep-thin-lines').click();
    await expect(result).toHaveText(`→ ${withLines} colors`);

    // Typing a value that starts with 0 keeps the draft as typed.
    const threshold = helper.getByTestId('merge-threshold');
    await threshold.fill('');
    await threshold.pressSequentially('0.05');
    await expect(threshold).toHaveValue('0.05');
    await threshold.fill('');
    await threshold.pressSequentially('0.5');
    await threshold.press('Tab');
    await expect(threshold).toHaveValue('0.5');
    await expect(result).toHaveText(`→ ${withLines} colors`);

    const apply = helper.getByTestId('merge-apply');
    await expect(apply).toHaveText(`Merge ${64 - withLines} colors`);
    await apply.click();
    await expect(swatchCount(page)).toHaveText(String(withLines));
    // The helper stays open and counts again on the merged image.
    await expect(helper.getByTestId('merge-result-count')).toHaveText(/→ \d+ colors?/);

    await undo(page).click();
    await expect(swatchCount(page)).toHaveText('64');
    expect(await swatchTitles(page)).toEqual(before);
});
