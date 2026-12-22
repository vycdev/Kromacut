import { expect, test, type Page } from '@playwright/test';
import { openWithSample } from './helpers/sampleImage';
import { importFilamentProfile, TWO_COLOR_PROFILE_PATH } from './helpers/workspace';

const field = (page: Page) => page.getByTestId('action-search');

/** Opens the search from the keyboard, types and runs the first match. */
async function run(page: Page, query: string, first: string) {
    await page.keyboard.press('ControlOrMeta+k');
    await expect(field(page)).toBeFocused();
    await field(page).fill(query);
    const option = page.getByRole('option').first();
    await expect(option).toContainText(first);
    await expect(option).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Enter');
    await expect(field(page)).toHaveCount(0);
}

test('@smoke the action search runs tools and opens views, cards, settings and guides', async ({
    page,
}) => {
    await openWithSample(page);
    const tools = page.locator('[data-card="tools"]');
    await tools.getByRole('button', { name: 'Tools', exact: true }).click();

    // A tool turns on, and choosing it again leaves it on.
    const brush = page.getByTestId('touchup-tool-brush');
    for (let i = 0; i < 2; i++) {
        await run(page, 'brush', 'Brush');
        await expect(brush).toHaveAttribute('aria-pressed', 'true');
        await expect(brush).toBeFocused();
    }

    // One in a closed card opens the card and its window. The search stays shut over a dialog.
    await run(page, 'nozzle', 'Nozzle size preview');
    await expect(page.getByTestId('nozzle-preview-dialog')).toBeVisible();
    await page.keyboard.press('ControlOrMeta+k');
    await expect(field(page)).toHaveCount(0);
    await page.keyboard.press('Escape');

    // A 3D setting without filaments leads to its card, and with them to its switch.
    await run(page, 'flat paint', 'Flat Paint');
    await expect(page.locator('[data-card="autopaint"]')).toBeInViewport();
    await importFilamentProfile(page, TWO_COLOR_PROFILE_PATH, { timeout: 30_000 });
    await run(page, '2d', '2D image');
    await expect(page.getByTestId('canvas-preview')).toBeVisible();
    await run(page, 'flat paint', 'Flat Paint');
    await expect(page.getByTestId('autopaint-flat-paint')).toBeFocused();
    await expect(page.getByTestId('autopaint-flat-paint')).toBeInViewport();
    await expect(page.getByTestId('autopaint-flat-paint')).not.toBeChecked();

    // Clear of the build button, which stays at the top of the sidebar.
    await run(page, 'print profile', 'Print profile');
    const printProfile = page.getByTestId('print-profile-select');
    await expect(printProfile).toBeFocused();
    await expect
        .poll(() =>
            printProfile.evaluate((select) => {
                const { left, top } = select.getBoundingClientRect();
                return select.contains(document.elementFromPoint(left + 20, top + 4));
            })
        )
        .toBe(true);

    await run(page, 'language', 'Language');
    await expect(page.getByTestId('app-language')).toBeFocused();
    await page.keyboard.press('Escape');
    await run(page, 'your data', 'Your data');
    await expect(page.getByTestId('delete-stored-data')).toBeFocused();
    await page.keyboard.press('Escape');

    // A guide opens at the section, and an action from there returns to the workspace.
    await page.keyboard.press('ControlOrMeta+k');
    await field(page).fill('per-region stacks');
    await page
        .getByRole('group', { name: 'Guides' })
        .getByRole('option', { name: /^Per-region stacks/ })
        .click();
    await expect(page).toHaveURL(/\/docs\/auto-paint#per-region-stacks$/);
    await run(page, 'save project', 'Save project');
    await expect(page).toHaveURL(/\/app$/);
});

test('@smoke the action search lists what needs an image, and closes back to where it opened', async ({
    page,
}) => {
    await page.addInitScript(() => localStorage.setItem('kromacut.language.v1', 'en'));
    await page.goto('/app');
    const button = page.getByTestId('action-search-open');
    await button.click();
    await field(page).fill('crop');
    const crop = page.getByRole('option', { name: 'Crop', exact: false }).first();
    await expect(crop).toContainText('Needs an image');
    await expect(crop).toHaveAttribute('aria-disabled', 'true');
    await page.keyboard.press('Enter');
    await expect(field(page)).toBeVisible();

    await field(page).fill('zzzz');
    await expect(page.getByText('No matches')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(field(page)).toHaveCount(0);
    await expect(button).toBeFocused();

    // Choosing an image opens the file picker.
    await button.click();
    await field(page).fill('choose image');
    const [chooser] = await Promise.all([
        page.waitForEvent('filechooser'),
        page.keyboard.press('Enter'),
    ]);
    expect(chooser.isMultiple()).toBe(false);
});
