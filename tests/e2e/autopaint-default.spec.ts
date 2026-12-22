import { expect, test, type Page } from '@playwright/test';
import { trySample } from './helpers/sampleImage';
import { initAppStorage } from './helpers/workspace';
import { routeCommunityCatalog } from './helpers/community';
import { STORAGE_KEYS } from '../../src/lib/storageKeys';

const AUTOPAINT_KEY = STORAGE_KEYS.autoPaint;

const autoPaintTab = (page: Page) => page.getByRole('tab', { name: 'Auto-paint', exact: true });
const manualTab = (page: Page) => page.getByRole('tab', { name: 'Manual', exact: true });

/** Opens the app once with empty storage; later reloads keep what the app saved. */
async function openFresh(page: Page, saved?: Record<string, unknown>) {
    await initAppStorage(page, {
        onceKey: 'autopaint-default-test',
        storage: {
            'kromacut.language.v1': 'en',
            ...(saved ? { [AUTOPAINT_KEY]: saved } : {}),
        },
    });
    await page.goto('/app');
}

async function open3D(page: Page) {
    await page.getByRole('button', { name: '3D model', exact: true }).click();
    await expect(autoPaintTab(page)).toBeVisible();
}

const savedPaintMode = (page: Page) =>
    page.evaluate((key) => {
        const raw = localStorage.getItem(key);
        return raw ? (JSON.parse(raw) as { paintMode?: string }).paintMode : undefined;
    }, AUTOPAINT_KEY);

test('@smoke a fresh start opens 3D on Auto-paint, listed before Manual', async ({ page }) => {
    await openFresh(page);
    await open3D(page);
    await expect(autoPaintTab(page)).toHaveAttribute('aria-selected', 'true');
    await expect(manualTab(page)).toHaveAttribute('aria-selected', 'false');
    const paintTabs = page.getByRole('tablist').filter({ has: autoPaintTab(page) });
    await expect(paintTabs.getByRole('tab')).toHaveText(['Auto-paint', 'Manual']);
});

test('@smoke without an image, 3D offers to choose one', async ({ page }) => {
    await openFresh(page);
    await open3D(page);
    const build = page.getByTestId('build-3d-model');
    await expect(build).toHaveText('Choose image');
    await expect(build).toBeEnabled();
    await expect(page.getByTestId('empty-3d-hint')).toBeVisible();
    // A chosen file opens in 2D, so an unreadable one still reports its error.
    const chooser = page.waitForEvent('filechooser');
    await build.click();
    await (
        await chooser
    ).setFiles({ name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('not an image') });
    await expect(page.getByRole('button', { name: '2D image', exact: true })).toHaveAttribute(
        'aria-pressed',
        'true'
    );
    await expect(page.getByTestId('image-import-error')).toBeVisible();
    await trySample(page);
    await open3D(page);
    await expect(build).toHaveText('Add filaments to build');
});

test('@smoke the empty Auto-paint list downloads a community profile', async ({ page }) => {
    await routeCommunityCatalog(page);
    await openFresh(page);
    // With an image loaded, only the missing filaments keep Build disabled.
    await trySample(page);
    await open3D(page);
    const empty = page.getByTestId('autopaint-empty-state');
    await expect(empty).toContainText('No filaments added');
    // The empty list already says what to do, so no second warning repeats it.
    await expect(page.getByText(/Add at least one filament/)).toHaveCount(0);
    await expect(page.getByTestId('empty-3d-hint')).toHaveText('Build 3D model to see it here');
    // Without filaments nothing has failed yet: the build button offers to add them instead.
    await expect(page.getByTestId('build-3d-model')).toHaveText('Add filaments to build');
    await page.getByTestId('build-3d-model').click();
    await expect(page.getByTestId('community-profiles-dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('community-profiles-dialog')).toHaveCount(0);
    // It works with the Auto-paint card collapsed too.
    const cardToggle = page
        .getByRole('heading', { name: 'Auto-paint', exact: true })
        .getByRole('button');
    await cardToggle.click();
    await expect(empty).toHaveCount(0);
    await page.getByTestId('build-3d-model').click();
    await expect(page.getByTestId('community-profiles-dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await cardToggle.click();
    await expect(page.getByTestId('print-instructions-pending')).toBeVisible();
    await expect(page.getByText(/did not produce a valid stack/)).toHaveCount(0);
    // Nothing is built, so there is no model to recolor.
    await expect(page.getByTestId('preview-color-mode-trigger')).toHaveCount(0);

    await empty.getByRole('button', { name: 'Browse community profiles' }).click();
    const dialog = page.getByTestId('community-profiles-dialog');
    const bambu = dialog
        .getByTestId('community-entry')
        .filter({ hasText: 'Bambu Lab PLA Basic (estimated)' });
    await expect(bambu).toContainText('Estimated');
    await bambu.getByText('Details', { exact: true }).click();
    await expect(bambu).toContainText('Hiding distances are estimated from color');
    await bambu.getByRole('button', { name: 'Download Bambu Lab PLA Basic (estimated)' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(empty).toHaveCount(0);
    await expect(
        page.getByRole('combobox').filter({ hasText: 'Bambu Lab PLA Basic (estimated)' })
    ).toBeVisible();
    await expect(
        page.getByText('Loaded Bambu Lab PLA Basic (estimated). Calibrate before printing.')
    ).toBeVisible();
    await expect(page.getByPlaceholder('Name', { exact: true }).first()).toHaveValue('Jade White');
    await expect(page.getByTestId('build-3d-model')).not.toHaveText('Add filaments to build');
});

test('@smoke a downloaded Snapmaker U1 profile uses its measured stacks and keeps scrolling inside each pane', async ({
    page,
}) => {
    await page.setViewportSize({ width: 1440, height: 780 });
    await routeCommunityCatalog(page);
    await openFresh(page);
    await trySample(page);
    await open3D(page);
    await page.getByTestId('autopaint-profile-import').click();
    await page.getByRole('button', { name: 'Community profiles…' }).click();
    const dialog = page.getByTestId('community-profiles-dialog');
    const u1 = dialog.getByTestId('community-entry').filter({ hasText: 'Snapmaker U1' });
    await expect(u1).toContainText('Measured');
    await expect(u1).toContainText('Snapmaker U1 · 0.4 mm nozzle · 0.08 mm layers');
    await expect(u1.getByText('Measured with:')).toBeHidden();
    await u1.getByText('Details', { exact: true }).click();
    await expect(u1).toContainText('First layer 0.2 mm');
    await expect(u1).toContainText('Measured with: hiding-distance wedges, Stack Matrix');
    await u1.getByRole('button', { name: /^Download Snapmaker U1/ }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText('Downloaded Snapmaker U1 · SnapSpeed PLA.')).toBeVisible();
    await expect(page.getByPlaceholder('Name', { exact: true })).toHaveCount(4);

    // Measured HDs show at the field's 0.01 step. Tabbing through one keeps the exact value
    // and its calibration.
    const whiteHd = page.getByTestId('filament-hd-input').first();
    await expect(whiteHd).toHaveValue('0.75');
    await expect(page.getByTestId('filament-status-chip').first()).toHaveText('Fair');
    await whiteHd.focus();
    await whiteHd.press('Tab');
    await expect(whiteHd).toHaveValue('0.75');
    await expect(page.getByTestId('filament-status-chip').first()).toHaveText('Fair');
    await expect
        .poll(() =>
            page.evaluate(
                (key) => JSON.parse(localStorage.getItem(key) ?? '{}').filaments?.[0]?.td,
                AUTOPAINT_KEY
            )
        )
        .toBe(0.7522667613405599);

    // The matrices were measured at 0.08 mm layers.
    const height = page.getByRole('textbox', { name: 'Layer height (mm)', exact: true });
    await height.fill('0.08');
    await height.press('Enter');
    await expect(height).toHaveValue('0.08');
    const results = page.getByTestId('autopaint-results-pane');
    await page.getByTestId('preview-view-results').click();
    await results.getByRole('button', { name: 'Details', exact: true }).click();
    await expect(page.getByTestId('autopaint-results-appearance-model')).toContainText(
        '4,096 matrix LUT recipes'
    );

    // At the top of the sidebar its absolute, screen-reader-only labels are far
    // below the viewport. They must not extend the document's scroll range.
    const sidebar = page.getByTestId('workspace-sidebar');
    await sidebar.evaluate((el) => el.scrollTo(0, 0));
    await results.evaluate((el) => el.scrollTo(0, 0));
    const checkViewport = async () => {
        expect(
            await page.evaluate(() => {
                window.scrollTo(0, document.documentElement.scrollHeight);
                return [window.scrollY, document.documentElement.scrollHeight - window.innerHeight];
            })
        ).toEqual([0, 0]);
    };
    await checkViewport();
    for (const pane of [results, sidebar]) {
        await pane.evaluate((el) => el.scrollTo(0, el.scrollHeight));
        expect(await pane.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
        await checkViewport();
    }

    // The download is an ordinary saved profile: it is still there offline after a reload.
    await page.unrouteAll();
    await page.reload();
    await open3D(page);
    await expect(page.getByRole('combobox').filter({ hasText: 'Snapmaker U1' })).toBeVisible();
    await expect(page.getByPlaceholder('Name', { exact: true })).toHaveCount(4);
});

test('@smoke the community list can be retried after a failed download', async ({ page }) => {
    await routeCommunityCatalog(page, { failIndex: 1 });
    await openFresh(page);
    await open3D(page);
    await page.getByTestId('autopaint-profile-import').click();
    await page.getByRole('button', { name: 'Community profiles…' }).click();
    const dialog = page.getByTestId('community-profiles-dialog');
    await expect(dialog.getByRole('alert')).toContainText("Couldn't load the list");
    await dialog.getByRole('button', { name: 'Try again' }).click();
    const entries = dialog.getByTestId('community-entry');
    await expect(
        entries.filter({ hasText: 'Bambu Lab PLA Basic (estimated)' }).first()
    ).toBeVisible();
    await dialog.getByRole('searchbox').fill('snapmaker');
    await expect(entries.filter({ hasText: 'Snapmaker U1' }).first()).toBeVisible();
    await expect(entries.getByText('Bambu Lab PLA Basic (estimated)', { exact: true })).toHaveCount(
        0
    );
    await dialog.getByRole('searchbox').fill('nothing like this');
    await expect(dialog).toContainText('No matches.');
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(dialog).toHaveCount(0);
});

test('@smoke a saved Manual choice survives a reload', async ({ page }) => {
    await openFresh(page);
    await open3D(page);
    await manualTab(page).click();
    await expect(manualTab(page)).toHaveAttribute('aria-selected', 'true');
    await expect.poll(() => savedPaintMode(page)).toBe('manual');

    await page.reload();
    await open3D(page);
    await expect(manualTab(page)).toHaveAttribute('aria-selected', 'true');
    await expect(autoPaintTab(page)).toHaveAttribute('aria-selected', 'false');
});

test('@smoke Manual saved before Auto-paint became the default is kept', async ({ page }) => {
    // Earlier versions saved the paint mode as soon as the app opened, Manual by default.
    await openFresh(page, { filaments: [], paintMode: 'manual' });
    await open3D(page);
    await expect(manualTab(page)).toHaveAttribute('aria-selected', 'true');
    expect(await savedPaintMode(page)).toBe('manual');
});

test('@smoke the legacy Auto-paint switch keeps an explicit off', async ({ page }) => {
    await openFresh(page, { filaments: [], autoPaintEnabled: false });
    await open3D(page);
    await expect(manualTab(page)).toHaveAttribute('aria-selected', 'true');
});
