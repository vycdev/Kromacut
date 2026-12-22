import { expect, test, type Page } from '@playwright/test';
import { initAppStorage } from './helpers/workspace';

const rootFontSize = (page: Page) =>
    page.evaluate(() => getComputedStyle(document.documentElement).fontSize);

test('@smoke the text size scales the app and its guides and is remembered', async ({ page }) => {
    await initAppStorage(page, {
        storage: { 'kromacut.language.v1': 'en' },
        onceKey: 'text-size-ready',
    });
    await page.goto('/app');
    expect(await rootFontSize(page)).toBe('16px');
    await page.getByRole('button', { name: 'Open settings' }).click();
    const sizes = page.getByRole('dialog').getByRole('group', { name: 'Text size' });
    await sizes.getByRole('button', { name: 'Larger' }).click();
    expect(await rootFontSize(page)).toBe('20px');

    // Applied before the first render, and nothing runs off a phone's width.
    await page.setViewportSize({ width: 390, height: 844 });
    for (const path of ['/app', '/docs/overview']) {
        await page.goto(path);
        await expect(page.getByRole('heading').first()).toBeVisible();
        expect(await rootFontSize(page)).toBe('20px');
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    }

    // The home page keeps its own size.
    await page.goto('/de');
    await expect(page.getByRole('heading').first()).toBeVisible();
    expect(await rootFontSize(page)).toBe('16px');
});
