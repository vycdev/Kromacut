import { expect, test, type Page } from '@playwright/test';
import { downloadedPalette, routeCommunityCatalog } from './helpers/community';
import { storedJson, STORAGE_KEYS } from './helpers/appStorage';
import { renderRectsPng } from './helpers/testImages';
import { choosePaletteAction, openProjectArchive } from './helpers/workspace';

/**
 * Focused UI coverage for advanced palette management (issue #26):
 * supplier palette group + disclaimer, clone wiring, per-color
 * enable/disable, and the palette-driven color count.
 */

test('@smoke supplier palettes, clone, and color toggles work end to end', async ({ page }) => {
    await routeCommunityCatalog(page);
    await page.goto('/app');

    const paletteTrigger = page.locator('#palette-select');
    await expect(paletteTrigger).toBeVisible();

    // Supplier palettes are not built in: the list has none until one is downloaded.
    await paletteTrigger.click();
    await expect(page.getByText('Supplier Palettes', { exact: true })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.getByTestId('palette-import').click();
    await page.getByRole('button', { name: 'Community palettes…' }).click();
    const dialog = page.getByTestId('community-palettes-dialog');
    const entry = dialog.getByTestId('community-entry').filter({ hasText: 'Bambu Lab PLA Basic' });
    await expect(entry).toContainText('PLA');
    await entry.getByRole('button', { name: 'Download Bambu Lab PLA Basic', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText('Downloaded Bambu Lab PLA Basic.')).toBeVisible();

    // Supplier group, non-affiliation caption, and the downloaded palette (30 colors), checked
    await paletteTrigger.click();
    await expect(page.getByText('Supplier palettes', { exact: true })).toBeVisible();
    await expect(
        page.getByText(/not affiliated with, endorsed by, or sponsored by/i).first()
    ).toBeVisible();
    const bambuOption = page.getByRole('option', { name: /Bambu Lab PLA Basic \(30\)/ });
    await expect(bambuOption).toHaveAttribute('aria-selected', 'true');
    await expect(bambuOption).toBeInViewport({ ratio: 0.99 });
    await page.keyboard.press('Escape');

    // The dialog marks it as downloaded.
    await page.getByTestId('palette-import').click();
    await page.getByRole('button', { name: 'Community palettes…' }).click();
    await expect(
        entry.getByRole('button', { name: 'Download Bambu Lab PLA Basic', exact: true })
    ).toHaveText('Download again');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);

    // A fixed palette reports the count in the picker instead of a second, disabled field.
    await expect(paletteTrigger).toContainText('Bambu Lab PLA Basic (30)');
    await expect(page.locator('#final-colors')).toBeHidden();

    // Clone into an editable custom palette (auto-selected, feedback shown)
    await page.getByRole('button', { name: /clone selected palette/i }).click();
    await expect(page.getByText(/^Cloned as/)).toBeVisible();
    await expect(paletteTrigger).toContainText('Bambu Lab PLA Basic (copy)');

    // Disable one color in the editor; supplier names came along with the clone
    await choosePaletteAction(page, 'Edit palette');
    await expect(page.getByPlaceholder('Name (optional)').first()).toHaveValue('Jade White');
    await page.getByRole('button', { name: 'Disable color 1', exact: true }).click();
    await page.getByRole('button', { name: 'Save changes' }).click();

    // The selected palette and its dropdown option both report enabled/total.
    await expect(paletteTrigger).toContainText('(29/30)');
    await paletteTrigger.click();
    await expect(
        page.getByRole('option', { name: /Bambu Lab PLA Basic \(copy\) \(29\/30\)/ })
    ).toBeVisible();
    await page.keyboard.press('Escape');

    // Toggle state survives a reload (persisted to localStorage)
    await page.reload();
    await expect(paletteTrigger).toContainText('(29/30)');

    // At 320 px even a full row can be too short for the name and enabled count. Phones show
    // the palette controls once there is an image.
    await page.getByTestId('start-try-sample').click();
    await page.setViewportSize({ width: 320, height: 844 });
    await page.evaluate(() => document.fonts.ready);
    await paletteTrigger.click();
    const checked = page.getByRole('option', { selected: true });
    await expect(checked).toBeInViewport({ ratio: 0.99 });
    for (const row of [paletteTrigger, checked]) {
        const name = row.getByText('Bambu Lab PLA Basic (copy)', { exact: true });
        expect(await name.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    }
});

test('@smoke several palettes can be checked at once and the saved single choice carries over', async ({
    page,
}) => {
    // A choice saved before several palettes could be checked, of a downloaded supplier palette.
    const bambuPalette = downloadedPalette('palettes/bambu-lab/pla-basic');
    await page.addInitScript((palette) => {
        if (localStorage.getItem('kromacut.palettes.selectedIds') === null) {
            localStorage.setItem('kromacut.palettes', JSON.stringify([palette]));
            localStorage.setItem('kromacut.palettes.selected', 'sup_bambu-pla-basic');
        }
    }, bambuPalette);
    await page.goto('/app');

    const trigger = page.locator('#palette-select');
    const finalColors = page.locator('#final-colors');
    const clone = page.getByRole('button', { name: /clone selected palette/i });
    await expect(trigger).toContainText('Bambu Lab PLA Basic (30)');
    await expect(finalColors).toBeHidden();
    await expect(clone).toBeEnabled();

    // Check a second palette: the field sums them up and the count follows the combined colors.
    await trigger.click();
    const bambu = page.getByRole('option', { name: /Bambu Lab PLA Basic \(30\)/ });
    await expect(bambu).toHaveAttribute('aria-selected', 'true');
    const grays = page.getByRole('option', { name: /^Grays \(4\)/ });
    await grays.click();
    await expect(grays).toHaveAttribute('aria-selected', 'true');
    await expect(bambu).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Escape');
    await expect(trigger).toContainText(/2 palettes · \d+ colors/);
    const combined = Number((await trigger.innerText()).match(/(\d+) colors/)?.[1]);
    expect(combined).toBeGreaterThan(30);
    expect(combined).toBeLessThanOrEqual(34);
    await expect(finalColors).toBeHidden();
    await expect(page.getByRole('switch', { name: 'Keep detail' })).toBeVisible();
    // Palette actions need a single palette.
    await expect(clone).toBeDisabled();

    // Both stay checked after a reload; the old key keeps the first one for older versions.
    await page.reload();
    await expect(trigger).toContainText(`2 palettes · ${combined} colors`);
    expect(
        await page.evaluate(() => ({
            ids: JSON.parse(localStorage.getItem('kromacut.palettes.selectedIds') ?? 'null'),
            single: localStorage.getItem('kromacut.palettes.selected'),
        }))
    ).toEqual({ ids: ['sup_bambu-pla-basic', 'g4'], single: 'sup_bambu-pla-basic' });

    // Keyboard: Arrow Down opens the list on the first checked row, and Space unchecks it.
    await trigger.focus();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('listbox', { name: 'Palette' })).toBeVisible();
    await expect(trigger).toHaveAttribute(
        'aria-controls',
        (await page.getByRole('listbox', { name: 'Palette' }).getAttribute('id'))!
    );
    await expect(grays).toBeFocused();
    await page.keyboard.press('Space');
    await expect(grays).toHaveAttribute('aria-selected', 'false');
    await page.keyboard.press('Escape');
    // Let the closing popover restore focus before measuring where Tab moves from the field.
    await expect(trigger).toBeFocused();
    await expect(trigger).toContainText('Bambu Lab PLA Basic (30)');
    await expect(clone).toBeEnabled();
    // Tab closes the list and moves on from Palette, like from a closed field.
    const nextFromTrigger = async (key: string) => {
        await trigger.focus();
        await page.keyboard.press(key);
        return page.evaluate(() => document.activeElement?.outerHTML);
    };
    for (const key of ['Tab', 'Shift+Tab']) {
        const expected = await nextFromTrigger(key);
        await trigger.press('ArrowDown');
        await expect(page.getByRole('listbox', { name: 'Palette' })).toBeVisible();
        await page.keyboard.press(key);
        await expect(page.getByRole('listbox', { name: 'Palette' })).toHaveCount(0);
        expect(await page.evaluate(() => document.activeElement?.outerHTML)).toBe(expected);
        // Also after a click on a group heading, which leaves focus on the popup itself.
        await trigger.press('ArrowDown');
        await page.getByText('Supplier palettes', { exact: true }).click();
        await page.keyboard.press(key);
        await expect(page.getByRole('listbox', { name: 'Palette' })).toHaveCount(0);
        expect(await page.evaluate(() => document.activeElement?.outerHTML)).toBe(expected);
    }
    // Checking Auto unchecks everything.
    await trigger.click();
    await page.getByRole('option', { name: 'Auto', exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(trigger).toContainText('Auto');
    await expect(finalColors).toBeEnabled();
});

test('@smoke palettes saved in two tabs are all kept', async ({ context, page }) => {
    const other = await context.newPage();
    const importPalette = (tab: Page, name: string, colors: string[]) =>
        tab.locator('input[accept=".kpal,.json"]').setInputFiles({
            name: 'palette.kpal',
            mimeType: 'application/json',
            buffer: Buffer.from(JSON.stringify({ name, version: 2, colors })),
        });
    const paletteMenu = (tab: Page) => tab.locator('#palette-select');
    // Both tabs are open before either saves, so neither starts from the other's palette.
    for (const tab of [page, other]) {
        await tab.goto('/app');
        await expect(paletteMenu(tab)).toBeVisible();
    }
    await importPalette(page, 'From one', ['#ff0000', '#00ff00']);
    await expect(paletteMenu(page)).toContainText('From one');
    await importPalette(other, 'From two', ['#0000ff', '#ffff00']);
    await expect(paletteMenu(other)).toContainText('From two');

    const savedNames = async () =>
        (await storedJson<{ name: string }[]>(page, STORAGE_KEYS.palettes))?.map(
            (palette) => palette.name
        );
    expect(await savedNames()).toEqual(['From one', 'From two']);
    // The first tab lists the second one's palette without a reload.
    await paletteMenu(page).click();
    await page.getByRole('option', { name: /From one/ }).click();
    await page.getByRole('option', { name: /From two/ }).click();
    await page.keyboard.press('Escape');
    await expect(paletteMenu(page)).toContainText('From two');

    // Deleting it there leaves it checked here, where the open project uses it.
    await choosePaletteAction(page, 'Edit palette');
    await page.getByLabel('Palette name').fill('Edited two');
    await page.evaluate(() =>
        window.addEventListener('storage', () => (document.body.dataset.heard = 'yes'))
    );
    await choosePaletteAction(other, 'Delete palette');
    await expect(page.locator('body')).toHaveAttribute('data-heard', 'yes');
    expect(await savedNames()).toEqual(['From one']);
    await expect(paletteMenu(page)).toContainText('From two');
    // Save writes it back with the edit.
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(paletteMenu(page)).toContainText('Edited two');
    await expect.poll(savedNames).toEqual(['From one', 'Edited two']);
});

test('@smoke a project keeps its palette when another tab has just saved the same one', async ({
    page,
}) => {
    await page.goto('/app');
    await expect(page.locator('#palette-select')).toBeVisible();
    const palette = { name: 'My spools', version: 2, colors: ['#103050', '#E0C080'] };
    // Stored, but this page has not heard of it: a page gets no event for its own write.
    await page.evaluate(
        ({ key, palette }) =>
            localStorage.setItem(
                key,
                JSON.stringify([{ ...palette, id: 'saved', createdAt: 1, updatedAt: 1 }])
            ),
        { key: STORAGE_KEYS.palettes, palette }
    );
    await openProjectArchive(
        page,
        'Spools.kproj',
        {
            name: 'Spools',
            quantize: { paletteIds: ['mine'], palettes: [{ ...palette, id: 'mine' }] },
        },
        await renderRectsPng(page, 8, 8, [[0, 0, 8, 8, '#103050']])
    );
    await expect(page.locator('#palette-select')).toContainText('My spools');
    expect(await storedJson<{ id: string }[]>(page, STORAGE_KEYS.palettes)).toHaveLength(1);
});
