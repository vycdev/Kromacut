import { expect, test } from '@playwright/test';
import { collectPageErrors } from './helpers/workspace';

// React keeps a Suspense fallback up for 300 ms, however soon the code behind it arrives. With the
// page's clock stopped that wait would never end, so whatever appears here waited only for its code.

test('@smoke the app, the guides and the action search open as soon as their code is there', async ({
    page,
}) => {
    const errors = collectPageErrors(page);
    await page.addInitScript(() => localStorage.clear());
    await page.clock.install({ time: new Date('2026-12-28T12:00:00Z') });
    await page.clock.pauseAt(new Date('2026-12-28T13:00:00Z'));

    await page.goto('/app');
    await expect(page.getByTestId('start-try-sample')).toBeVisible();

    await page.getByTestId('action-search-open').click();
    await expect(page.getByTestId('action-search')).toBeFocused();
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'Guides', exact: true }).click();
    await expect(page.locator('#docs-contents-panel')).toBeVisible();
    expect(errors).toEqual([]);
});

test('@smoke slow guides say they are loading, and can be left before they arrive', async ({
    page,
}) => {
    const errors = collectPageErrors(page);
    await page.addInitScript(() => localStorage.clear());
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(/\/assets\/DocsPage-[^/]+\.js$/, async (route) => {
        await held;
        await route.continue();
    });
    await page.goto('/app');
    const guides = page.getByRole('button', { name: 'Guides', exact: true });
    const loading = page.getByRole('status').filter({ hasText: 'Loading documentation' });
    const contents = page.locator('#docs-contents-panel');

    await guides.click();
    await expect(loading).toBeVisible();
    await page.goBack();
    await expect(loading).toHaveCount(0);
    await expect(page.getByTestId('start-try-sample')).toBeVisible();

    await guides.click();
    await expect(loading).toBeVisible();
    release();
    await expect(contents).toBeVisible();
    await expect(loading).toHaveCount(0);
    expect(errors).toEqual([]);
});
