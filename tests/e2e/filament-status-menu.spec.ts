import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { estimateHidingDistanceFromColor } from '../../src/lib/colorUtils';
import { initAppStorage } from './helpers/workspace';
import { STORAGE_KEYS } from '../../src/lib/storageKeys';

const AUTOPAINT_KEY = STORAGE_KEYS.autoPaint;

/** Opens 3D Auto-paint once with two seeded filaments; reloads keep what the app saved. */
async function openWithFilaments(page: Page) {
    await initAppStorage(page, {
        onceKey: 'filament-status-menu-test',
        storage: {
            'kromacut.language.v1': 'en',
            [AUTOPAINT_KEY]: {
                schemaVersion: 2,
                paintMode: 'autopaint',
                filaments: [
                    { id: 'red', color: '#e02020', td: 1.5 },
                    { id: 'white', color: '#ffffff', td: 0.6 },
                ],
            },
        },
    });
    await page.goto('/app');
    await page.getByRole('button', { name: '3D model', exact: true }).click();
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

test('@smoke a narrow tablet sidebar uses the wand so names fit', async ({ page }) => {
    await page.setViewportSize({ width: 820, height: 1180 });
    await openWithFilaments(page);
    const name = page.getByTestId('filament-name').first();
    await expect(name).toHaveText('Red');
    await expect(chip(page).getByText('Estimate')).toBeHidden();
    const text = name.getByText('Red');
    expect(await text.evaluate((label) => label.scrollWidth <= label.clientWidth)).toBe(true);
    // A wide desktop sidebar keeps the label.
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(chip(page).getByText('Estimate')).toBeVisible();
});

test('@smoke the profile menu fits a phone turned sideways', async ({ page }) => {
    await page.setViewportSize({ width: 740, height: 340 });
    await openWithFilaments(page);
    // From the middle of the screen, neither side has room for the whole menu.
    const trigger = page.getByTestId('autopaint-profile-menu');
    await trigger.evaluate((button) => button.scrollIntoView({ block: 'center' }));
    await trigger.click();
    const items = page.locator('[data-radix-popper-content-wrapper] button');
    await expect(items.first()).toBeVisible();
    for (const item of [items.first(), items.last()]) {
        await item.scrollIntoViewIfNeeded();
        await expect(item).toBeInViewport({ ratio: 1 });
    }
});

test('@smoke estimated and calibrated filaments stay on one row at 320px', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 844 });
    // Keep the fixture's longest confidence label as the calibration ages.
    await page.clock.setFixedTime(new Date('2026-11-15T12:00:00Z'));
    await openWithFilaments(page);
    const name = page.getByTestId('filament-name').first();
    const checkRow = async () => {
        const top = (await name.boundingBox())!.y;
        expect((await hdInput(page).boundingBox())!.y).toBeCloseTo(top, 0);
        expect((await chip(page).boundingBox())!.y).toBeCloseTo(top, 0);
    };
    await expect(chip(page)).toHaveAccessibleName('HD status: Estimate');
    await expect(chip(page).getByText('Estimate')).toBeHidden();
    // Unnamed filaments show a color name, and keep the hex code in a tooltip.
    await expect(name).toHaveText('Red');
    await expect(name).toHaveAttribute('title', '#e02020');
    await checkRow();

    await page
        .getByTestId('autopaint-profile-import-input')
        .setInputFiles('tests/assets/filament-profiles/8_Colors_Calibrated_Frontlit.kfil');
    const confidence = chip(page).getByText('Excellent');
    await expect(confidence).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    expect(await confidence.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await checkRow();
});

test('@smoke an HD above the limit keeps a calibration measured at the limit', async ({ page }) => {
    // Confidence falls as the calibration ages.
    await page.clock.setFixedTime(new Date('2026-11-15T12:00:00Z'));
    await openWithFilaments(page);
    const profile = JSON.parse(
        await readFile('tests/assets/filament-profiles/8_Colors_Calibrated_Frontlit.kfil', 'utf8')
    );
    profile.filaments[0].td = 2;
    await page.getByTestId('autopaint-profile-import-input').setInputFiles({
        name: 'limit.kfil',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(profile)),
    });
    await expect(hdInput(page)).toHaveValue('2');
    await expect(chip(page)).toHaveText('Excellent');

    // 5 becomes 2, the highest HD, which is the measured one.
    await hdInput(page).fill('5');
    await hdInput(page).press('Enter');
    await expect(hdInput(page)).toHaveValue('2');
    await expect(chip(page)).toHaveText('Excellent');

    // Another number is a new estimate.
    await hdInput(page).fill('1.5');
    await hdInput(page).press('Enter');
    await expect(chip(page)).toHaveText('Estimate');
});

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
        'Use one of mine…',
        'Calibrate this filament…',
        'Estimate HD from color',
        'Convert from TD…',
        'Remove filament',
    ]);
    await expect(menu.getByRole('menuitem').first()).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(menu.getByRole('menuitem').nth(1)).toBeFocused();
    await page.keyboard.press('End');
    await expect(menu.getByRole('menuitem').nth(4)).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(menu.getByRole('menuitem').first()).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(menu.getByRole('menuitem').nth(4)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(chip(page)).toBeFocused();

    // Arrow keys open it from the chip as well: down on the first item, up on the last.
    await page.keyboard.press('ArrowDown');
    await expect(menu.getByRole('menuitem').first()).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(chip(page)).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(menu.getByRole('menuitem').nth(4)).toBeFocused();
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
