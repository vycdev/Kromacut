import { expect, test } from '@playwright/test';
import { currentSize, resizeApply, testAssetPath } from './helpers/workspace';

test('@smoke the same source file can be reloaded after resizing', async ({ page }) => {
    await page.addInitScript(() => localStorage.clear());
    await page.goto('/app');
    const input = page.getByTestId('image-file-input');
    const source = testAssetPath('1024x1024p.png');
    await input.setInputFiles(source);
    await expect(currentSize(page)).toContainText('1024 × 1024');
    await resizeApply(page).click();
    await expect(currentSize(page)).toContainText('512 × 512');
    // Playwright dispatches change even for repeated setInputFiles calls. Check
    // that the native input is empty too, so selecting the same path in a real
    // file picker will generate the event rather than silently ignoring it.
    await expect(input).toHaveValue('');
    await input.setInputFiles(source);
    // The unsaved resize asks first; reloading the source starts a new project.
    await page
        .getByTestId('unsaved-project-dialog')
        .getByRole('button', { name: "Don't save", exact: true })
        .click();
    await expect(currentSize(page)).toContainText('1024 × 1024');
    await expect(input).toHaveValue('');
});
