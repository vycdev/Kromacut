import { expect, test } from '@playwright/test';
import { openWithSample } from './helpers/sampleImage';

test('@smoke a help tip links to its guide section, by mouse and by keyboard', async ({ page }) => {
    await openWithSample(page);
    const tip = page.getByRole('button', { name: 'About Clean up colors', exact: true });
    const link = page.getByRole('link', { name: 'Learn more', exact: true });

    await tip.click();
    const [guide] = await Promise.all([page.waitForEvent('popup'), link.click()]);
    await expect(guide).toHaveURL(/\/docs\/dedithering-cleanup#clean-up-colors$/);
    await expect(guide.getByRole('heading', { name: 'Clean up colors' })).toBeInViewport();
    await guide.close();
    await expect(link).toHaveCount(0);

    // The tip sits at the end of the page, so the keyboard needs the focus moved into it.
    await tip.focus();
    await page.keyboard.press('Enter');
    await expect(link).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(link).toHaveCount(0);
    await expect(tip).toBeFocused();
});
