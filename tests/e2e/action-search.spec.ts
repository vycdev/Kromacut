import { expect, test, type Locator, type Page } from '@playwright/test';
import { build3DModel } from './helpers/model3d';
import { chooseManualPaint } from './helpers/paintMode';
import { openWithSample } from './helpers/sampleImage';
import { uploadStripesPng } from './helpers/testImages';
import { importFilamentProfile, initAppStorage, TWO_COLOR_PROFILE_PATH } from './helpers/workspace';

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

    // A tool turns on, and choosing it again turns it off, as a click would.
    const brush = page.getByTestId('touchup-tool-brush');
    for (const on of ['true', 'false']) {
        await run(page, 'brush', 'Brush');
        await expect(brush).toHaveAttribute('aria-pressed', on);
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
    // The image fills the screen anytime, a model only once it is built.
    await page.keyboard.press('ControlOrMeta+k');
    await field(page).fill('full screen');
    await expect(page.getByRole('option').first()).toContainText('Needs a 3D model');
    await page.keyboard.press('Escape');
    await importFilamentProfile(page, TWO_COLOR_PROFILE_PATH, { timeout: 30_000 });
    await run(page, '2d', '2D image');
    await expect(page.getByTestId('canvas-preview')).toBeVisible();
    await run(page, 'flat paint', 'Flat Paint');
    await expect(page.getByTestId('autopaint-flat-paint')).toBeFocused();
    await expect(page.getByTestId('autopaint-flat-paint')).toBeInViewport();
    await expect(page.getByTestId('autopaint-flat-paint')).not.toBeChecked();

    // Results cover the model, which a 3D view action brings back.
    await page.getByTestId('build-3d-model').click();
    await expect(page.getByTestId('download-built-model')).toBeEnabled();
    await run(page, 'results', 'Results');
    const results = page.getByTestId('preview-view-results');
    await expect(results).toHaveAttribute('aria-selected', 'true');
    await run(page, 'quick views front', 'Quick views: Front');
    await expect(results).toHaveAttribute('aria-selected', 'false');
    await expect(page.getByTestId('3d-view-front')).toHaveAttribute('aria-pressed', 'true');
    await run(page, 'results', 'Results');
    await run(page, 'full screen', 'Full screen');
    const exit = page.getByRole('button', { name: 'Exit full screen', exact: true });
    await exit.click();
    await expect(exit).toHaveCount(0);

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

// Narrow windows keep some of these in the toolbar's More tools menu.
for (const [width, height] of [
    [1440, 900],
    [1024, 768],
    [390, 844],
]) {
    test(`@smoke the action search reaches the preview tools at ${width} px`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await initAppStorage(page, { onceKey: 'action-search-tools', e2eHook: true });
        await page.goto('/app');
        await uploadStripesPng(page, 'stripes.png', 60, 40, ['#c00', '#0a0', '#00c']);
        const more = page.getByTestId('more-tools');
        /** Runs a tool and waits until it is on or off, wherever its button is. */
        const toggle = async (name: string, on: boolean, query = name) => {
            await run(page, query, name);
            // The focus ends on the tool, or on More tools once that menu closed again.
            await expect(page.locator('[data-testid="preview-toolbar"] :focus')).toHaveCount(1);
            if (await more.count()) await expect(more).toHaveAttribute('aria-expanded', 'false');
            const tool = page.getByRole('button', { name, exact: true });
            const inMore = (await page.locator('[data-tool]').filter({ has: tool }).count()) === 0;
            if (inMore) await more.click();
            await expect(tool).toHaveAttribute('aria-pressed', `${on}`);
            if (inMore) await more.click();
        };

        // Every tool takes the same run and toggle path, so the middle widths try two.
        const everyTool = ['Brush', 'Eraser', 'Fill', 'Text', 'Measure', 'Border', 'Round edges'];
        for (const tool of width === 1024 ? ['Brush', 'Round edges'] : everyTool) {
            await toggle(tool, true);
            await toggle(tool, false);
        }
        await toggle('Pick color from image', true, 'pick color from');
        await run(page, 'crop', 'Crop');
        await expect(page.getByTestId('crop-options')).toBeVisible();
        await run(page, 'crop', 'Crop');
        await expect(page.getByTestId('crop-options')).toHaveCount(0);

        // A view stays on until it is chosen again.
        await run(page, 'histogram', 'Histogram');
        await expect(page.getByTestId('canvas-histogram')).toBeVisible();
        await run(page, 'histogram', 'Histogram');
        await expect(page.getByTestId('canvas-histogram')).toHaveCount(0);

        const exit = page.getByRole('button', { name: 'Exit full screen', exact: true });
        // The widest layout has no More menu: the toggles and full screen are all it adds.
        if (width === 1440) {
            await run(page, 'full screen', 'Full screen');
            await expect(exit).toBeVisible();
            await toggle('Measure', true);
            await expect(exit).toBeVisible();
            await toggle('Measure', false);
            return;
        }

        // Menus open where their button is.
        const opens = async (query: string, name: string, item: Locator) => {
            await run(page, query, name);
            await expect(item).toBeVisible();
            for (let i = 0; i < 2; i++) await page.keyboard.press('Escape');
            await expect(item).toBeHidden();
        };
        await opens(
            'background',
            'Background',
            page.getByTestId('canvas-background-black').locator('..')
        );
        await opens('download image', 'Download image', page.getByTestId('download-png'));
        await run(page, 'rotate', 'Rotate or flip');
        await page.getByTestId('turn-image-rotateLeft').click();
        for (let i = 0; i < 2; i++) await page.keyboard.press('Escape');
        await opens('history', 'History', page.getByText('Rotated left', { exact: true }));

        // The turn is an edit to compare.
        const compare = page.getByTestId('canvas-compare');
        for (const on of ['true', 'false']) {
            await run(page, 'compare with', 'Compare with the original');
            await expect(compare).toHaveAttribute('aria-pressed', on);
        }
        await run(page, 'undo', 'Undo');
        await expect(compare).toHaveCount(0);
        await run(page, 'redo', 'Redo');
        await expect(compare).toBeVisible();

        await run(page, 'zoom to 100', 'Zoom to 100%');
        await expect(page.getByTestId('canvas-zoom-value')).toHaveText('100%');
        await run(page, 'fit image', 'Fit image in view');
        await expect(page.getByTestId('canvas-zoom-value')).not.toHaveText('100%');
        await run(page, 'pixel grid', 'Pixel grid');
        await expect(page.getByTestId('pixel-grid-switch')).toBeFocused();
        await page.keyboard.press('Escape');

        // Tools keep the full screen; a card in the hidden settings leaves it.
        await run(page, 'full screen', 'Full screen');
        await expect(exit).toBeVisible();
        await toggle('Measure', true);
        await expect(exit).toBeVisible();
        await toggle('Measure', false);
        await run(page, 'merge several', 'Merge several colors');
        await expect(exit).toHaveCount(0);
        const merge = page.getByTestId('swatch-merge-several');
        await expect(merge).toHaveAttribute('aria-pressed', 'true');
        await expect(merge).toBeInViewport();
        await run(page, 'merge several', 'Merge several colors');
        await expect(merge).toHaveAttribute('aria-pressed', 'false');
        await run(page, 'compare algorithms', 'Compare algorithms');
        await expect(page.getByTestId('compare-algorithm').first()).toBeVisible();
        await page.keyboard.press('Escape');

        // 3D tools wait for a model.
        await run(page, '3d model', '3D model');
        await page.keyboard.press('ControlOrMeta+k');
        await field(page).fill('quick views');
        const front = page.getByRole('option', { name: 'Quick views: Front' });
        await expect(front).toContainText('Needs a 3D model');
        await expect(front).toHaveAttribute('aria-disabled', 'true');
        await page.keyboard.press('Escape');
        await chooseManualPaint(page);
        await build3DModel(page);
        await expect(page.getByTestId('3d-view-front')).toBeVisible();
        await page.keyboard.press('ControlOrMeta+k');
        await field(page).fill('preview colors');
        await expect(page.getByRole('option').first()).toContainText('Needs Auto-paint');
        await page.keyboard.press('Escape');

        for (const view of ['Top', 'Front', 'Bottom', 'Tilted']) {
            await run(page, `quick views ${view}`, `Quick views: ${view}`);
            await expect(page.getByTestId(`3d-view-${view.toLowerCase()}`)).toHaveAttribute(
                'aria-pressed',
                'true'
            );
        }
        const single = page.getByTestId('layer-preview-single');
        for (const on of ['true', 'false']) {
            await run(page, 'one layer at', 'Show one layer at a time');
            await expect(single).toHaveAttribute('aria-pressed', on);
        }
        await opens('3d preview', '3D preview view', page.getByRole('radiogroup'));
        await run(page, 'preview height', '3D preview view: Height');
        await expect(page.getByTestId('relief-scale-1')).toBeFocused();
        for (let i = 0; i < 2; i++) await page.keyboard.press('Escape');
        await opens('save a picture', 'Save a picture', page.getByTestId('save-picture-file'));
        await opens('download 3d', 'Download 3D model', page.getByTestId('download-3mf'));
        await run(page, 'full screen', 'Full screen');
        await expect(exit).toBeVisible();
        await run(page, 'full screen', 'Full screen');
        await expect(exit).toHaveCount(0);

        // From the other mode, whose toolbar may have a More menu of its own.
        await run(page, 'histogram', 'Histogram');
        await expect(page.getByTestId('canvas-histogram')).toBeVisible();
        await run(page, 'save a picture', 'Save a picture');
        await expect(page.getByTestId('save-picture-file')).toBeVisible();
    });
}
