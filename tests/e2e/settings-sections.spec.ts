import { expect, test } from '@playwright/test';
import { initAppStorage } from './helpers/workspace';

test('@smoke Settings shows one section at a time on desktop and all of them on phones', async ({
    page,
}) => {
    await initAppStorage(page, { storage: { 'kromacut.language.v1': 'en' } });
    await page.goto('/app');
    await page.getByRole('button', { name: 'Open settings' }).click();
    const dialog = page.getByRole('dialog');
    const theme = dialog.getByRole('group', { name: 'Theme' });
    const wasm = dialog.getByTestId('settings-wasm-switch');
    const awards = dialog.getByRole('link', { name: 'Awards' });
    await expect(theme).toBeVisible();
    await expect(wasm).toBeHidden();

    // Only the desktop app updates itself.
    const sections = dialog.getByRole('navigation').getByRole('button');
    await expect(sections).toHaveText(['General', 'Advanced', 'About']);
    await sections.nth(1).click();
    await expect(sections.nth(1)).toHaveAttribute('aria-current', 'true');
    await expect(wasm).toBeVisible();
    await expect(theme).toBeHidden();

    // Tab stays among the settings on show.
    await sections.nth(1).focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect(wasm).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(dialog.getByRole('button', { name: 'Close settings' })).toBeFocused();

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(sections).toHaveCount(0);
    for (const setting of [theme, wasm, awards]) await expect(setting).toBeVisible();
});
