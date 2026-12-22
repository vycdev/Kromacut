import { expect, test } from '@playwright/test';
import { uploadRectsPng } from './helpers/testImages';

test('@smoke a closed card says what it is set to', async ({ page }) => {
    await page.goto('/app');
    await uploadRectsPng(page, 'two.png', 100, 60, [
        [0, 0, 100, 60, '#2040C0'],
        [0, 0, 10, 10, '#E01010'],
    ]);
    const card = (title: string) => page.locator('h3').filter({ hasText: title }).locator('..');
    const summary = (title: string) => card(title).getByTestId('card-summary');
    const toggle = (title: string) => card(title).locator('h3 button').click();

    await expect(summary('Reduce colors')).toHaveCount(0);
    await toggle('Reduce colors');
    await expect(summary('Reduce colors')).toHaveText('16 colors · K-means');
    await toggle('Reduce colors');
    await page.locator('#final-colors').fill('8');
    await toggle('Reduce colors');
    await expect(summary('Reduce colors')).toHaveText(
        '8 colors · K-means Color reduction settings modified'
    );

    await toggle('Dedither');
    await expect(summary('Dedither')).toHaveText('Strength 4 · Passes 1');

    await page.getByTestId('image-resize-width').fill('50');
    await toggle('Resize image');
    await expect(summary('Resize image')).toContainText('50 × 30 px');

    await page.getByRole('spinbutton', { name: 'Contrast value', exact: true }).fill('25');
    await toggle('Adjustments');
    await expect(summary('Adjustments')).toContainText('1 changed');
    // It stays closed, with its summary, after a reload.
    await page.reload();
    await expect(summary('Dedither')).toBeVisible();
});
