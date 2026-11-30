import { expect, test, type Page } from '@playwright/test';
import { estimateHidingDistanceFromColor } from '../../src/lib/colorUtils';

const AUTOPAINT_KEY = 'kromacut.autopaint.v1';

/** Opens 3D Auto-paint once with two seeded filaments; reloads keep what the app saved. */
async function openWithFilaments(page: Page) {
    await page.addInitScript((key) => {
        if (sessionStorage.getItem('filament-status-menu-test')) return;
        localStorage.clear();
        localStorage.setItem('kromacut.language.v1', 'en');
        localStorage.setItem(
            key,
            JSON.stringify({
                schemaVersion: 2,
                paintMode: 'autopaint',
                filaments: [
                    { id: 'red', color: '#e02020', td: 1.5 },
                    { id: 'white', color: '#ffffff', td: 0.6 },
                ],
            })
        );
        sessionStorage.setItem('filament-status-menu-test', 'started');
    }, AUTOPAINT_KEY);
    await page.goto('/app');
    await page.getByRole('button', { name: '3D', exact: true }).click();
    await expect(page.getByRole('tab', { name: 'Auto-paint', exact: true })).toHaveAttribute(
        'aria-selected',
        'true'
    );
}

const savedTd = (page: Page, id: string) =>
    page.evaluate(
        ({ key, id }) =>
            (
                JSON.parse(localStorage.getItem(key) ?? '{}').filaments as {
                    id: string;
                    td: number;
                }[]
            ).find((filament) => filament.id === id)?.td,
        { key: AUTOPAINT_KEY, id }
    );

const chip = (page: Page, index = 0) => page.getByTestId('filament-status-chip').nth(index);
const hdInput = (page: Page, index = 0) => page.getByTestId('filament-hd-input').nth(index);

test('@smoke the filament status chip replaces the wand and TD buttons with a keyboard menu', async ({
    page,
}) => {
    await openWithFilaments(page);
    await expect(page.getByTitle('Auto-estimate hiding distance from color')).toHaveCount(0);
    await expect(page.getByTitle('Convert from TD (lithophane/backlit value)')).toHaveCount(0);

    // The chip keeps its status label and tooltip, and announces itself as a menu button.
    await expect(chip(page)).toHaveText('Estimate');
    await expect(chip(page)).toHaveAccessibleName('HD status: Estimate');
    await expect(chip(page)).toHaveAttribute('aria-haspopup', 'menu');
    await expect(chip(page)).toHaveAttribute(
        'title',
        /^Not calibrated.*\nEstimated HD per-channel: R /s
    );

    await chip(page).focus();
    await page.keyboard.press('Enter');
    const menu = page.getByRole('menu', { name: 'Hiding distance actions' });
    await expect(menu.getByRole('menuitem')).toHaveText([
        'Calibrate this filament…',
        'Estimate HD from color',
        'Convert from TD…',
    ]);
    await expect(menu.getByRole('menuitem').first()).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(menu.getByRole('menuitem').nth(1)).toBeFocused();
    await page.keyboard.press('End');
    await expect(menu.getByRole('menuitem').nth(2)).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(menu.getByRole('menuitem').first()).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(menu.getByRole('menuitem').nth(2)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(chip(page)).toBeFocused();

    // Arrow keys open it from the chip as well: down on the first item, up on the last.
    await page.keyboard.press('ArrowDown');
    await expect(menu.getByRole('menuitem').first()).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(chip(page)).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(menu.getByRole('menuitem').nth(2)).toBeFocused();
    await page.keyboard.press('Escape');
});

test('@smoke Estimate HD from color sets the color estimate', async ({ page }) => {
    await openWithFilaments(page);
    const expected = estimateHidingDistanceFromColor('#e02020');
    expect(expected).not.toBe(1.5);

    await chip(page).click();
    await page.getByRole('menuitem', { name: 'Estimate HD from color', exact: true }).click();
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(hdInput(page)).toHaveValue(String(expected));
    await expect.poll(() => savedTd(page, 'red')).toBe(expected);
    // The other row is untouched.
    expect(await savedTd(page, 'white')).toBe(0.6);
});

test('@smoke Convert from TD opens the conversion input from the chip', async ({ page }) => {
    await openWithFilaments(page);
    await chip(page, 1).click();
    await page.getByRole('menuitem', { name: 'Convert from TD…', exact: true }).click();

    const draft = page.getByRole('spinbutton', { name: 'Convert from TD', exact: true });
    await expect(draft).toBeFocused();
    await draft.fill('4');
    await draft.press('Enter');
    await expect(draft).toHaveCount(0);
    await expect(hdInput(page, 1)).toHaveValue('0.4');
    await expect.poll(() => savedTd(page, 'white')).toBe(0.4);
    await expect(chip(page, 1)).toBeFocused();
    expect(await savedTd(page, 'red')).toBe(1.5);

    // Clicking another field closes the draft and leaves focus where the user clicked.
    await chip(page, 1).click();
    await page.getByRole('menuitem', { name: 'Convert from TD…', exact: true }).click();
    await expect(draft).toBeFocused();
    await hdInput(page, 0).click();
    await expect(draft).toHaveCount(0);
    await page.waitForTimeout(400);
    await expect(hdInput(page, 0)).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(page.getByRole('menu')).toHaveCount(0);
});

test('@smoke Calibrate this filament opens calibration with only that filament selected', async ({
    page,
}) => {
    await openWithFilaments(page);
    await chip(page, 1).click();
    await page.getByRole('menuitem', { name: 'Calibrate this filament…', exact: true }).click();

    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('1 of 2', { exact: true })).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(dialog).toHaveCount(0);

    // The card's own Calibrate button still starts with nothing selected.
    await page.getByRole('button', { name: 'Calibrate', exact: true }).click();
    await expect(dialog.getByText('0 of 2', { exact: true })).toBeVisible();
});
