import { expect, test, type Page } from '@playwright/test';
import { STORAGE_KEYS } from './helpers/appStorage';
import { installDesktopSaveMock } from './helpers/fakeDesktop';
import {
    build3DModel,
    chooseDetail,
    detailPicker,
    downloadModelFile,
    read3mfModelXml,
} from './helpers/model3d';
import { uploadStripesPng } from './helpers/testImages';
import { fingers } from './helpers/touch';
import {
    chooseProfileAction,
    importFilamentProfile,
    initAppStorage,
    openAutoPaintTab,
    TWO_COLOR_PROFILE_PATH,
} from './helpers/workspace';

const note = (page: Page) => page.getByTestId('download-note');
const instructions = (page: Page) => page.getByRole('button', { name: /^Print instructions/ });

async function buildStripes(page: Page) {
    await initAppStorage(page, {
        onceKey: 'follow-along-test',
        storage: {
            'kromacut.language.v1': 'en',
            'kromacut:github-star-prompt-shown': 'true',
        },
        e2eHook: true,
    });
    await page.goto('/app');
    await uploadStripesPng(page, 'follow-along.png', 32, 16, ['#000000', '#888888', '#ffffff']);
    await openAutoPaintTab(page);
    await importFilamentProfile(page, TWO_COLOR_PROFILE_PATH);
    await build3DModel(page);
}

test('@smoke a 3MF download says what to do next, and swaps can be ticked off', async ({
    page,
}) => {
    await buildStripes(page);
    // Collapsed instructions must open again from the note.
    await instructions(page).click();
    await expect(page.getByRole('checkbox')).toHaveCount(0);

    await downloadModelFile(page, 'stl');
    await expect(note(page)).toHaveCount(0);
    const { download, bytes } = await downloadModelFile(page, '3mf');
    await expect(note(page)).toContainText(`${download.suggestedFilename()} saved`);
    await expect(note(page).getByRole('listitem')).toHaveText([
        'Open it in your slicer',
        /^Start with [A-Z][a-z ]+ #[0-9a-f]{6}$/,
        /^Swap filament at layer \d+$/,
    ]);
    // Suggested names are only shown: the unnamed filaments export as before.
    const names = page.getByTestId('filament-name');
    await expect(names.first()).toHaveText(/^[A-Z][a-z ]+$/);
    expect(await read3mfModelXml(bytes)).not.toContain(`"${await names.first().innerText()}"`);

    await note(page).getByRole('button', { name: 'See instructions' }).click();
    await expect(note(page)).toHaveCount(0);
    const swap = page.getByRole('checkbox', {
        name: /^Swap to [A-Z][a-z ]+ #[0-9a-f]{6} at layer \d+/,
    });
    await expect(swap).toBeInViewport();
    await swap.focus();
    await page.keyboard.press('Space');
    await expect(swap).toBeChecked();

    // The rest of the row shows the print up to that swap, and leaves the tick alone.
    const showSwap = page.getByRole('button', { name: /^Swap to .+ at layer \d+/ });
    const layer = (await showSwap.locator('xpath=..').innerText()).match(/at layer (\d+)/)![1];
    await showSwap.click();
    await expect(page.getByTestId('layer-preview-layer')).toContainText(`Layer ${layer} of `);
    await expect(swap).toBeChecked();
    // Showing one layer at a time ends there, since the print is more than one layer.
    const single = page.getByTestId('layer-preview-single');
    await single.click();
    await expect(single).toHaveAttribute('aria-pressed', 'true');
    await showSwap.click();
    await expect(single).toHaveAttribute('aria-pressed', 'false');
    const bottom = page.getByTestId('layer-preview-range').getByRole('slider').first();
    await expect(bottom).toHaveAttribute('aria-valuenow', '0');
    await expect(page.getByTestId('layer-preview-layer')).toContainText(`Layer ${layer} of `);

    // Ticks belong to the built plan: a rebuild of the same model keeps them, another clears them.
    await page.getByRole('button', { name: 'Rebuild', exact: true }).click();
    await expect(page.getByTestId('download-built-model')).toBeEnabled();
    await expect(swap).toBeChecked();
    const layerHeight = page.getByTestId('print-layer-height');
    const firstHeight = await layerHeight.inputValue();
    await layerHeight.fill('0.1');
    await layerHeight.blur();
    await expect(swap).toBeChecked();
    await build3DModel(page);
    await expect(page.getByRole('checkbox').first()).not.toBeChecked();
    // Going back to the first model starts over too.
    await layerHeight.fill(firstHeight);
    await layerHeight.blur();
    await build3DModel(page);
    await expect(swap).not.toBeChecked();
});

test('@smoke See instructions leaves full screen, and Results on phones', async ({ page }) => {
    await buildStripes(page);
    const seeInstructions = async () => {
        await downloadModelFile(page, '3mf');
        await note(page).getByRole('button', { name: 'See instructions' }).click();
        await expect(instructions(page)).toBeInViewport();
    };
    await page.getByRole('button', { name: 'Full screen', exact: true }).click();
    await expect(instructions(page)).toBeHidden();
    await seeInstructions();

    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('tab', { name: 'Results', exact: true }).click();
    await expect(instructions(page)).toBeHidden();
    await seeInstructions();
});

test('@smoke swaps of a Manual model are unticked when a rebuild changes only a color height', async ({
    page,
}) => {
    await buildStripes(page);
    await page.getByRole('tab', { name: 'Manual', exact: true }).click();
    await build3DModel(page);
    const swaps = page.getByRole('checkbox', { name: /^Swap to / });
    await swaps.first().click();
    await expect(swaps.first()).toBeChecked();
    await expect(page.getByText(`1 of ${await swaps.count()} done`)).toBeVisible();
    await expect(swaps.nth(1)).toHaveAttribute('aria-current', 'step');
    // The last color ends the print, so its height changes no swap.
    const plan = page.getByText(/^at layer \d+/);
    const before = await plan.allTextContents();
    expect(before.length).toBeGreaterThan(0);
    const slider = page.getByRole('slider', { name: /^Height of #/ }).last();
    await slider.focus();
    await slider.press('ArrowRight');
    await build3DModel(page);
    expect(await plan.allTextContents()).toEqual(before);
    await expect(swaps.first()).not.toBeChecked();
});

for (const end of ['lift', 'cancel'] as const)
    test(`@smoke a quick slide on a color height counts when it ends with a ${end}`, async ({
        page,
    }) => {
        await buildStripes(page);
        await page.getByRole('tab', { name: 'Manual', exact: true }).click();
        await build3DModel(page);
        const plan = page.getByText(/^at layer \d+/);
        const before = await plan.allTextContents();
        expect(before.length).toBeGreaterThan(0);
        const slider = page.getByRole('slider', { name: /^Height of #/ }).first();
        await slider.evaluate((thumb) => thumb.scrollIntoView({ block: 'center' }));
        const thumb = (await slider.boundingBox())!;
        const [x, y] = [thumb.x + thumb.width / 2, thumb.y + thumb.height / 2];
        const touch = await fingers(page);
        // Sent together, the page has no time to draw between them.
        await Promise.all([
            touch.down([x, y]),
            ...[15, 30, 45].map((by) => touch.move([x + by, y])),
            touch[end](),
        ]);
        await build3DModel(page);
        await expect.poll(() => plan.allTextContents()).not.toEqual(before);
    });

/** Opens saved settings that dither without Enhanced color matching. */
async function openDitheringAlone(page: Page) {
    await initAppStorage(page, {
        onceKey: 'hidden-options-test',
        storage: {
            'kromacut.language.v1': 'en',
            [STORAGE_KEYS.autoPaint]: JSON.stringify({
                schemaVersion: 2,
                filaments: [{ id: 'a', color: '#000000', td: 0.2 }],
                enhancedColorMatch: false,
                heightDithering: true,
            }),
        },
    });
    await page.goto('/app');
    await uploadStripesPng(page, 'dithered.png', 32, 16, ['#000000', '#ffffff']);
    await openAutoPaintTab(page);
    await expect(page.getByTestId('autopaint-enhanced-color-match')).not.toBeChecked();
    await expect(detailPicker(page)).toHaveText('Dithering');
}

test('@smoke options that apply while Enhanced color matching is off stay visible', async ({
    page,
}) => {
    await openDitheringAlone(page);
    await chooseDetail(page, 'Closest colors');
    await expect(detailPicker(page)).toHaveCount(0);
});

test('@smoke turning Enhanced color matching on keeps the Detail choice a project has', async ({
    page,
}) => {
    await openDitheringAlone(page);
    await page.getByTestId('autopaint-enhanced-color-match').click();
    await expect(page.getByTestId('autopaint-enhanced-color-match')).toBeChecked();
    await expect(detailPicker(page)).toHaveText('Dithering');
});

test('@smoke a cancelled desktop save shows no next steps', async ({ page }) => {
    const desktopSave = await installDesktopSaveMock(page, {
        selectedPath: 'C:\\prints\\parrot.3mf',
        beforeLoad: true,
    });
    await buildStripes(page);
    const save = page.getByTestId('download-built-model');
    await desktopSave.reset('cancel');
    await save.click();
    await expect.poll(async () => (await desktopSave.state()).calls.length).toBeGreaterThan(0);
    await expect(save).toBeEnabled();
    await expect(note(page)).toHaveCount(0);

    await desktopSave.reset('success');
    await save.click();
    await expect(note(page)).toContainText('parrot.3mf saved');
    await expect(note(page)).not.toContainText('prints');
    await expect(note(page)).toContainText('Open in slicer');
    await note(page).getByRole('button', { name: 'Close' }).first().click();
    await expect(note(page)).toHaveCount(0);
});

test('@smoke the profile menu works by keyboard and switched-off options keep their values', async ({
    page,
}) => {
    await initAppStorage(page, { onceKey: 'profile-menu-test' });
    await page.goto('/app');
    await uploadStripesPng(page, 'menu.png', 32, 16, ['#000000', '#ffffff']);
    await openAutoPaintTab(page);
    await importFilamentProfile(page, TWO_COLOR_PROFILE_PATH);

    const trigger = page.getByTestId('autopaint-profile-menu');
    const save = page.getByTestId('autopaint-profile-save');
    await expect(save).toBeDisabled();
    const heights = await Promise.all(
        [trigger, save, page.getByRole('combobox', { name: /^Profiles/ })].map(
            async (control) => (await control.boundingBox())!.height
        )
    );
    expect(new Set(heights).size).toBe(1);

    await trigger.focus();
    await page.keyboard.press('ArrowUp');
    const remove = page.getByRole('menuitem', { name: 'Delete profile' });
    await expect(remove).toBeFocused();
    await expect(page.getByRole('menuitem').last()).toHaveText('Delete profile');
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
    await chooseProfileAction(page, 'Rename profile');
    const name = page.getByPlaceholder('Profile name...');
    await expect(name).toBeFocused();
    await name.fill('My spools');
    await name.press('Enter');
    await expect(page.getByRole('combobox', { name: /^Profiles/ })).toContainText('My spools');
    await expect(trigger).toBeFocused();

    // Filaments of no profile are saved under a new name.
    await chooseProfileAction(page, 'Delete profile');
    await save.click();
    await expect(page.getByRole('heading', { name: 'Save new profile' })).toBeVisible();
    await page.keyboard.press('Escape');

    const enhanced = page.getByTestId('autopaint-enhanced-color-match');
    const detail = detailPicker(page);
    if (await enhanced.isChecked()) await enhanced.click();
    await expect(detail).toHaveCount(0);
    await enhanced.click();
    await expect(detail).toHaveText('Keep shading');
    await chooseDetail(page, 'Dithering');
    await enhanced.click();
    await expect(detail).toHaveCount(0);
    await enhanced.click();
    await expect(detail).toHaveText('Dithering');
});
