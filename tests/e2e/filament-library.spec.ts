import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { STORAGE_KEYS } from '../../src/lib/storageKeys';
import { storedAutoPaint, storedLibrary, storedProfiles } from './helpers/appStorage';
import { build3DModel, downloadModelFile, read3mfProjectSettings } from './helpers/model3d';
import { uploadStripesPng } from './helpers/testImages';
import { chooseProfileAction, initAppStorage } from './helpers/workspace';

interface Profile {
    id: string;
    updatedAt: number;
    filaments: {
        id: string;
        name?: string;
        brand?: string;
        color: string;
        td: number;
        slicer?: object;
    }[];
}

const red = { id: 'red-1', name: 'Red', brand: 'Acme', color: '#c12e1f', td: 0.21 };
const white = { id: 'white', name: 'White', brand: 'Acme', color: '#ffffff', td: 0.4 };
const profile = (id: string, name: string, filaments: object[]) => ({
    id,
    name,
    version: 3,
    filaments,
    createdAt: 1,
    updatedAt: 1,
});

const library = (page: Page) => page.getByTestId('filament-library');
const row = (page: Page, name: string) =>
    library(page).getByTestId('library-row').filter({ hasText: name });
const field = (page: Page, label: string) =>
    library(page).getByTestId('library-details').getByLabel(label, { exact: true });
const names = (page: Page) => page.getByTestId('filament-name');

async function open3D(page: Page, storage: Record<string, unknown> = {}) {
    await initAppStorage(page, {
        onceKey: 'filament-library-test',
        storage: { [STORAGE_KEYS.language]: 'en', ...storage },
    });
    await page.goto('/app');
    await page.getByRole('button', { name: '3D model', exact: true }).click();
}

/** Two profiles with the same red, each with its own hiding distance. */
const twoProfiles = {
    [STORAGE_KEYS.autoPaint]: { schemaVersion: 2, filaments: [red, white] },
    [STORAGE_KEYS.autoPaintLastProfileId]: 'first',
    [STORAGE_KEYS.autoPaintProfiles]: [
        profile('first', 'First', [red, white]),
        profile('second', 'Second', [{ ...red, id: 'red-2', td: 0.3 }]),
    ],
};

test('@smoke saved profiles fill the library, and an edit there reaches each of them', async ({
    page,
}) => {
    await open3D(page, twoProfiles);
    // The profile shows the name and color but edits only the hiding distance.
    await expect(names(page)).toHaveText(['Red', 'White']);
    await expect(
        page.getByTestId('filament-row').getByRole('textbox', { name: 'Name' })
    ).toHaveCount(0);
    await names(page).first().click();
    await expect(library(page).getByTestId('library-row')).toHaveCount(2);
    await expect(row(page, 'Red')).toContainText('2 profiles');
    await expect(library(page).getByTestId('library-used-in').getByRole('listitem')).toHaveText([
        'First',
        'Second',
    ]);
    await expect(library(page).getByTestId('library-count')).toHaveText('2 of 2 in First');

    await field(page, 'Name').fill('Ruby');
    await field(page, 'Name').press('Enter');
    await field(page, 'Color').fill('b00020');
    await field(page, 'Color').press('Enter');
    await expect(names(page).first()).toHaveText('Ruby');
    await field(page, 'Starting HD').fill('0.5');
    // Escape closes the library and keeps the text typed last.
    await page.keyboard.press('Escape');
    await expect(library(page)).toHaveCount(0);

    await expect.poll(async () => (await storedLibrary(page))[0].td).toBe(0.5);
    const [first, second] = await storedProfiles<Profile>(page);
    // Every profile gets the name and color, and keeps its own hiding distance and ids.
    expect(first.filaments[0]).toEqual({ ...red, name: 'Ruby', color: '#b00020' });
    expect(second.filaments[0]).toEqual({
        ...red,
        id: 'red-2',
        name: 'Ruby',
        color: '#b00020',
        td: 0.3,
    });
    expect((await storedAutoPaint(page)).filaments[0]).toEqual(first.filaments[0]);
    await expect(page.getByText('Unsaved changes', { exact: true })).toHaveCount(0);

    // A hiding distance edited in the profile is that profile's own.
    await page.getByTestId('filament-hd-input').first().fill('0.77');
    await page.getByTestId('filament-hd-input').first().press('Enter');
    await page.getByTestId('autopaint-profile-save').click();
    await expect
        .poll(async () => (await storedProfiles<Profile>(page))[0].filaments[0].td)
        .toBe(0.77);
    expect((await storedProfiles<Profile>(page))[1].filaments[0].td).toBe(0.3);
    expect((await storedLibrary(page))[0].td).toBe(0.5);

    await page.reload();
    await page.getByRole('button', { name: '3D model', exact: true }).click();
    await names(page).first().click();
    await expect(field(page, 'Name')).toHaveValue('Ruby');
    await expect(field(page, 'Starting HD')).toHaveValue('0.5');
});

test('@smoke ticking library filaments builds a profile, and unticking restores its filament', async ({
    page,
}) => {
    await open3D(page, twoProfiles);
    await page.getByRole('button', { name: 'Add filament', exact: true }).click();
    const useWhite = library(page).getByRole('checkbox', { name: 'Use White in this profile' });
    await expect(useWhite).toBeChecked();
    await useWhite.click();
    await expect(names(page)).toHaveText(['Red']);
    await useWhite.click();
    await expect(names(page)).toHaveText(['Red', 'White']);
    await library(page).getByRole('button', { name: 'Done', exact: true }).click();
    // The same saved filament came back, so the profile is unchanged.
    await expect(page.getByText('Unsaved changes', { exact: true })).toHaveCount(0);

    // Deleting a profile keeps its filaments in the library.
    await chooseProfileAction(page, 'Delete profile');
    await page.getByRole('button', { name: 'Add filament', exact: true }).click();
    await expect(library(page).getByTestId('library-count')).toHaveText('2 of 2 selected');
    await useWhite.click();
    await row(page, 'White').getByRole('button').click();
    await expect(row(page, 'White')).toContainText('Unused');
    await library(page).getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(library(page).getByTestId('library-row')).toHaveCount(1);
    await expect(library(page).getByRole('button', { name: 'Delete', exact: true })).toBeDisabled();
});

test('@smoke an edit that moves a filament in the list keeps its details open', async ({
    page,
}) => {
    await open3D(page, twoProfiles);
    // Nothing is clicked in the list, so the details show its first filament.
    await page.getByRole('button', { name: 'Add filament', exact: true }).click();
    await expect(field(page, 'Name')).toHaveValue('Red');
    await field(page, 'Brand').fill('Zed');
    await field(page, 'Brand').press('Enter');
    await expect(field(page, 'Name')).toHaveValue('Red');
    await field(page, 'Color').fill('00ff00');
    await field(page, 'Color').press('Enter');
    await expect
        .poll(async () => (await storedLibrary(page)).map(({ name, color }) => [name, color]))
        .toEqual([
            ['Red', '#00ff00'],
            ['White', '#ffffff'],
        ]);
});

test('@smoke adding to an empty library starts a new filament', async ({ page }) => {
    await open3D(page);
    await page.getByRole('button', { name: 'Add filament', exact: true }).click();
    await expect(field(page, 'Name')).toBeFocused();
    await field(page, 'Name').fill('Coal');
    await field(page, 'Brand').fill('Acme');
    await field(page, 'Color').fill('#101010');
    await field(page, 'Color').press('Enter');
    // The untouched estimate follows the new color.
    await expect(field(page, 'Starting HD')).toHaveValue('0.1');
    await field(page, 'Starting HD').fill('0.09');
    await field(page, 'Starting HD').press('Enter');
    await expect(row(page, 'Coal')).toBeVisible();
    // Closing returns the keyboard focus, also when the library opened with a new filament.
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Add filament', exact: true })).toBeFocused();
    await names(page).first().click();

    // The same name, brand and color again becomes a numbered name instead of a double.
    await library(page).getByRole('button', { name: 'Duplicate', exact: true }).click();
    await expect(field(page, 'Name')).toHaveValue('Coal (copy)');
    await field(page, 'Name').fill('Coal');
    await field(page, 'Name').press('Enter');
    await expect(field(page, 'Name')).toHaveValue('Coal (2)');
    await library(page).getByRole('button', { name: 'Done', exact: true }).click();

    // A filament just added starts with the library's values; the copy was never ticked.
    await expect(names(page)).toHaveText(['Coal']);
    await expect(page.getByTestId('filament-hd-input')).toHaveValue('0.09');
});

test('@smoke a new filament is never one that another profile uses', async ({ page }) => {
    const gray = { id: 'gray', color: '#808080', td: 0.32 };
    await open3D(page, {
        ...twoProfiles,
        [STORAGE_KEYS.autoPaintProfiles]: [
            profile('first', 'First', [red, white]),
            profile('old', 'Old gray', [gray]),
        ],
    });
    const add = page.getByRole('button', { name: 'Add filament', exact: true });
    await add.click();
    await library(page).getByRole('button', { name: 'New filament', exact: true }).click();
    await expect(field(page, 'Name')).toHaveValue('Gray (2)');
    // The picked color is saved once, when the picker closes.
    await library(page).getByRole('button', { name: 'Change filament color' }).click();
    const picker = page.getByRole('dialog').filter({ hasText: 'Pick color' }).last();
    await picker.getByRole('textbox').fill('ff4400');
    await page.keyboard.press('Escape');
    await expect(field(page, 'Color')).toHaveValue('#FF4400');
    await field(page, 'Name').fill('Lava');
    await page.keyboard.press('Escape');
    await expect(library(page)).toHaveCount(0);
    await expect(add).toBeFocused();
    await expect(names(page)).toHaveText(['Red', 'White', 'Lava']);
    await expect.poll(async () => (await storedLibrary(page)).at(-1)?.color).toBe('#ff4400');
    expect((await storedProfiles<Profile>(page))[1].filaments).toEqual([gray]);

    // The starting HD is copied once: later changes don't reach a filament already added.
    const hd = await page.getByTestId('filament-hd-input').last().inputValue();
    await names(page).last().click();
    await field(page, 'Starting HD').fill('1.5');
    await field(page, 'Starting HD').press('Enter');
    await expect.poll(async () => (await storedLibrary(page)).at(-1)?.td).toBe(1.5);
    await expect(page.getByTestId('filament-hd-input').last()).toHaveValue(hd);
});

test('@smoke the library imports a spool list, searches it and exports it', async ({ page }) => {
    await open3D(page, twoProfiles);
    await chooseProfileAction(page, 'Filament library…');
    await page.getByTestId('library-import-input').setInputFiles({
        name: 'spools.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from(
            'Brand,Name,Color,TD\nAcme,Red,#c12e1f,2.1\nOther,Sky,#3399ff,3\nOther,Moss,#336633,1.8\n'
        ),
    });
    await expect(library(page).getByRole('status')).toHaveText('3 filaments added.');
    // Importing fills the library only, not the profile.
    await expect(library(page).getByTestId('library-count')).toHaveText('2 of 5 in First');
    expect(await storedProfiles(page)).toHaveLength(2);

    await library(page).getByRole('searchbox').fill('other sky');
    await expect(library(page).getByTestId('library-row')).toHaveCount(1);
    await library(page).getByRole('searchbox').fill('nothing like it');
    await expect(library(page).getByRole('status').last()).toHaveText('No matches.');

    const downloading = page.waitForEvent('download');
    await library(page).getByRole('button', { name: 'Export', exact: true }).click();
    const download = await downloading;
    expect(download.suggestedFilename()).toBe('Filament_library.kfil');
    const exported = JSON.parse(readFileSync(await download.path(), 'utf8')) as Profile;
    expect(exported.filaments).toHaveLength(5);
    await page.getByTestId('library-import-input').setInputFiles({
        name: 'broken.kfil',
        mimeType: 'application/json',
        buffer: Buffer.from('{"filaments":"no"}'),
    });
    await expect(library(page).getByRole('status').first()).toHaveText(
        'No filaments found in this file.'
    );
});

test('@smoke slicer settings reach the 3MF without a rebuild, and only the ones that are set', async ({
    page,
}) => {
    await initAppStorage(page, {
        onceKey: 'filament-library-test',
        storage: {
            [STORAGE_KEYS.language]: 'en',
            [STORAGE_KEYS.starPromptShown]: 'true',
            ...twoProfiles,
        },
        e2eHook: true,
    });
    await page.goto('/app');
    await uploadStripesPng(page, 'slicer-settings.png', 32, 16, ['#c12e1f', '#ffffff']);
    await page.getByRole('button', { name: '3D model', exact: true }).click();
    await build3DModel(page);
    const plain = await read3mfProjectSettings((await downloadModelFile(page, '3mf')).bytes);
    expect(plain).not.toHaveProperty('nozzle_temperature');
    const slot = (plain.filament_colour as string[]).indexOf('#C12E1F');
    expect(slot).toBeGreaterThanOrEqual(0);

    await names(page).first().click();
    const mode = (name: string) =>
        library(page).getByTestId('library-slicer').getByRole('button', { name, exact: true });
    await expect(mode('Slicer default')).toHaveAttribute('aria-pressed', 'true');
    await mode('Set here').click();
    await field(page, 'Nozzle').fill('225');
    await field(page, 'Nozzle').press('Enter');
    await expect(field(page, 'Nozzle, first layer')).toHaveAttribute('placeholder', '225');
    // Out of range, so it becomes the closest value a slicer accepts.
    await field(page, 'Flow ratio').fill('9');
    await field(page, 'Flow ratio').press('Enter');
    await expect(field(page, 'Flow ratio')).toHaveValue('1.5');
    await library(page).getByRole('button', { name: 'Done', exact: true }).click();
    // The settings belong to the filament, so no profile has unsaved changes.
    await expect(page.getByText('Unsaved changes', { exact: true })).toHaveCount(0);
    const saved = (await storedProfiles<Profile>(page)).map(({ filaments }) => filaments[0].slicer);
    expect(saved).toEqual(Array(2).fill({ nozzleTemp: 225, flowRatio: 1.5 }));

    const withValues = await read3mfProjectSettings((await downloadModelFile(page, '3mf')).bytes);
    expect((withValues.nozzle_temperature as string[])[slot]).toBe('225');
    expect((withValues.filament_flow_ratio as string[])[slot]).toBe('1.5');
    expect(withValues).not.toHaveProperty('hot_plate_temp');

    // Looking at another option without filling it in keeps the saved settings.
    await names(page).first().click();
    await mode('Slicer profile').click();
    await library(page).getByRole('button', { name: 'Done', exact: true }).click();
    await names(page).first().click();
    await expect(field(page, 'Nozzle')).toHaveValue('225');
    await mode('Slicer profile').click();
    await library(page)
        .getByLabel('Filament profile in your slicer', { exact: true })
        .fill('My PLA');
    await page.keyboard.press('Escape');
    const linked = await read3mfProjectSettings((await downloadModelFile(page, '3mf')).bytes);
    expect((linked.filament_settings_id as string[])[slot]).toBe('My PLA');
    expect((linked.inherits_group as string[])[slot + 1]).toBe('My PLA');
    expect(linked).not.toHaveProperty('nozzle_temperature');

    // The slicer's defaults give the first file's settings again.
    await names(page).first().click();
    await mode('Slicer default').click();
    await library(page).getByRole('button', { name: 'Done', exact: true }).click();
    const reset = await read3mfProjectSettings((await downloadModelFile(page, '3mf')).bytes);
    expect(reset).toEqual(plain);

    const [first] = await storedProfiles<Profile>(page);
    const copy = (id: string, nozzleTemp: number, changes: object = {}) => ({
        ...first,
        id,
        filaments: [{ ...first.filaments[0], slicer: { nozzleTemp } }, first.filaments[1]],
        ...changes,
    });
    const importProfiles = (...profiles: object[]) =>
        page.getByTestId('autopaint-profile-import-input').setInputFiles({
            name: 'copies.kfil',
            mimeType: 'application/json',
            buffer: Buffer.from(JSON.stringify(profiles)),
        });
    const librarySettings = async () => (await storedLibrary(page))[0].slicer;

    // Of a newer Kromacut's profile and a skipped copy of it, the first in the file counts.
    await importProfiles(copy('newer', 230, { version: 99 }), copy('again', 260));
    await expect(page.getByText(/1 skipped/)).toBeVisible();
    await expect.poll(librarySettings).toEqual({ nozzleTemp: 230 });
    // Clearing the settings holds, although that newer profile is kept as it was saved.
    await names(page).first().click();
    await mode('Slicer default').click();
    await library(page).getByRole('button', { name: 'Done', exact: true }).click();
    const cleared = await read3mfProjectSettings((await downloadModelFile(page, '3mf')).bytes);
    expect(cleared).toEqual(plain);
    expect(await librarySettings()).toBeUndefined();
    // A profile that is already saved under another id still brings its slicer settings.
    await importProfiles(copy('same', 215));
    await expect(page.getByText(/1 skipped/)).toBeVisible();
    await expect.poll(librarySettings).toEqual({ nozzleTemp: 215 });
    const imported = await read3mfProjectSettings((await downloadModelFile(page, '3mf')).bytes);
    expect((imported.nozzle_temperature as string[])[slot]).toBe('215');
});

test('@smoke a library edit in another tab reaches this tab’s filaments', async ({
    page,
    context,
}) => {
    // This tab shows only the 2D image until the end, so it never creates the library.
    await initAppStorage(page, {
        onceKey: 'filament-library-test',
        storage: { [STORAGE_KEYS.language]: 'en', ...twoProfiles },
    });
    await page.goto('/app');
    const mode3D = (tab: Page) => tab.getByRole('button', { name: '3D model', exact: true });
    await expect(mode3D(page)).toBeVisible();
    const openTab = async () => {
        const tab = await context.newPage();
        await tab.addInitScript(() => sessionStorage.setItem('filament-library-test', '1'));
        await tab.goto('/app');
        await mode3D(tab).click();
        await expect(names(tab)).toHaveText(['Red', 'White']);
        return tab;
    };
    const first = await openTab();
    await expect.poll(async () => (await storedLibrary(page)).length).toBe(2);
    const other = await openTab();
    const hd = (tab: Page) => tab.getByTestId('filament-hd-input').first();
    await hd(other).fill('0.55');
    await hd(other).press('Enter');
    await names(other).first().click();
    await field(other, 'Name').fill('Ruby');
    await field(other, 'Name').press('Enter');

    await expect(names(first)).toHaveText(['Ruby', 'White']);
    await mode3D(page).click();
    for (const tab of [first, page]) {
        await expect(names(tab)).toHaveText(['Ruby', 'White']);
        await expect(tab.getByText('Unsaved changes', { exact: true })).toHaveCount(0);
        await expect(hd(tab)).toHaveValue('0.21');
    }
    // Following the edit doesn't save these tabs' older settings over that tab's.
    expect((await storedAutoPaint(page)).filaments[0]).toMatchObject({ name: 'Ruby', td: 0.55 });
    expect((await storedLibrary(page)).map(({ name }) => name)).toEqual(['Ruby', 'White']);
});

test('@smoke a profile deleted in another tab leaves its filaments ready to save again', async ({
    context,
    page,
}) => {
    await open3D(page, twoProfiles);
    const menu = page.locator('#autopaint-profile-value');
    await expect(menu).toContainText('First');
    const other = await context.newPage();
    await other.addInitScript(() => sessionStorage.setItem('filament-library-test', '1'));
    await other.goto('/app');
    await other.getByRole('button', { name: '3D model', exact: true }).click();
    await chooseProfileAction(other, 'Delete profile');
    await expect.poll(async () => (await storedProfiles(page)).length).toBe(1);

    // This tab keeps the filaments, as an unsaved list instead of a profile with no name.
    await expect(menu).toHaveText('Unsaved configuration');
    await expect(names(page)).toHaveText(['Red', 'White']);
    await page.getByTestId('autopaint-profile-save').click();
    const name = page.getByPlaceholder('Profile name...');
    await name.fill('Back again');
    await name.press('Enter');
    await expect(menu).toContainText('Back again');
    await expect
        .poll(async () => (await storedProfiles<{ name: string }>(page)).map((saved) => saved.name))
        .toEqual(['Second', 'Back again']);
});

test('@smoke phones show the library list or one filament', async ({ browser }) => {
    const page = await browser.newPage({
        viewport: { width: 390, height: 800 },
        hasTouch: true,
    });
    await open3D(page, twoProfiles);
    await names(page).first().click();
    await expect(field(page, 'Name')).toBeVisible();
    await expect(library(page).getByTestId('library-row').first()).toBeHidden();
    // Touch closes the color picker after the tapped button acts; saving its color keeps the tap.
    await library(page).getByRole('button', { name: 'Change filament color' }).tap();
    const hex = page.getByText('Hex', { exact: true }).locator('..').getByRole('textbox');
    await hex.fill('#00aa00');
    await library(page).getByRole('button', { name: 'All filaments', exact: true }).tap();
    await expect(row(page, 'White')).toBeVisible();
    await expect.poll(async () => (await storedLibrary(page))[0].color).toBe('#00aa00');
    await row(page, 'Red').getByRole('button').tap();
    // The swap between list and details keeps the keyboard focus on what is shown.
    await library(page).getByRole('button', { name: 'All filaments', exact: true }).click();
    await expect(row(page, 'Red').getByRole('button')).toBeFocused();
    await expect(library(page).getByTestId('library-row')).toHaveCount(2);
    await expect(library(page).getByTestId('library-details')).toBeHidden();
    await row(page, 'White').getByRole('button').click();
    await expect(field(page, 'Name')).toHaveValue('White');
    await expect(
        library(page).getByRole('button', { name: 'All filaments', exact: true })
    ).toBeFocused();
    // Going back returns to the filament just viewed, or to the search when that hides it.
    const back = library(page).getByRole('button', { name: 'All filaments', exact: true });
    await back.click();
    await expect(row(page, 'White').getByRole('button')).toBeFocused();
    const search = library(page).getByRole('searchbox');
    await search.fill('white');
    await row(page, 'White').getByRole('button').click();
    await field(page, 'Name').fill('Snow');
    await back.click();
    await expect(search).toBeFocused();
    const header = library(page).locator('header');
    const tops = await header
        .getByRole('button')
        .evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().top));
    expect(new Set(tops).size).toBe(1);
    await page.close();
});
