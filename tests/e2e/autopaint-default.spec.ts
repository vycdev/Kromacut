import { expect, test, type Page } from '@playwright/test';
import { trySample } from './helpers/sampleImage';

const AUTOPAINT_KEY = 'kromacut.autopaint.v1';

const autoPaintTab = (page: Page) => page.getByRole('tab', { name: 'Auto-paint', exact: true });
const manualTab = (page: Page) => page.getByRole('tab', { name: 'Manual', exact: true });

/** Opens the app once with empty storage; later reloads keep what the app saved. */
async function openFresh(page: Page, saved?: Record<string, unknown>) {
    await page.addInitScript(
        ({ key, saved }) => {
            if (!sessionStorage.getItem('autopaint-default-test')) {
                localStorage.clear();
                localStorage.setItem('kromacut.language.v1', 'en');
                if (saved) localStorage.setItem(key, JSON.stringify(saved));
                sessionStorage.setItem('autopaint-default-test', 'started');
            }
        },
        { key: AUTOPAINT_KEY, saved }
    );
    await page.goto('/app');
}

async function open3D(page: Page) {
    await page.getByRole('button', { name: '3D', exact: true }).click();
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

test('@smoke the empty Auto-paint list loads a supplier template', async ({ page }) => {
    await openFresh(page);
    // With an image loaded, only the missing filaments keep Build disabled.
    await trySample(page);
    await open3D(page);
    const empty = page.getByTestId('autopaint-empty-state');
    await expect(empty).toContainText('No filaments added');
    // Without filaments nothing has failed yet: the build waits for filaments, quietly.
    await expect(page.getByTestId('build-3d-model')).toHaveText('Add filaments to build');
    await expect(page.getByTestId('build-3d-model')).toBeDisabled();
    await expect(page.getByTestId('print-instructions-pending')).toBeVisible();
    await expect(page.getByText(/did not produce a valid stack/)).toHaveCount(0);
    // Nothing is built, so there is no model to recolor.
    await expect(page.getByTestId('preview-color-mode-toggle')).toHaveCount(0);

    // Keyboard activation: the button disappears and focus lands on the profile selector.
    const template = empty.getByRole('button', { name: 'Load template Bambu Lab PLA Basic' });
    await template.focus();
    await page.keyboard.press('Enter');
    await expect(empty).toHaveCount(0);
    const profileSelect = page.getByRole('combobox').filter({ hasText: 'Bambu Lab PLA Basic' });
    await expect(profileSelect).toBeFocused();
    await expect(page.getByText(/^Loaded Bambu Lab PLA Basic/)).toBeVisible();
    await expect(page.getByPlaceholder('Name', { exact: true }).first()).toHaveValue('Jade White');
    await expect(page.getByTestId('build-3d-model')).not.toHaveText('Add filaments to build');
});

test('@smoke Snapmaker U1 uses its measured stacks and keeps scrolling inside each pane', async ({
    page,
}) => {
    await page.setViewportSize({ width: 1440, height: 780 });
    await openFresh(page);
    await trySample(page);
    await open3D(page);
    await page.getByRole('button', { name: /Load template Snapmaker U1/ }).click();
    const height = page.getByRole('textbox', { name: 'Layer height (mm)', exact: true });
    await expect(height).toHaveValue('0.12');
    await page.getByRole('button', { name: 'Use 0.08 mm' }).click();
    await expect(height).toHaveValue('0.08');
    const calibration = page.getByTestId('snapmaker-calibration');
    await expect(calibration).toContainText('4,096 measured stacks');
    await expect(page.getByPlaceholder('Name', { exact: true })).toHaveCount(4);
    await expect(page.getByText(/hiding distances are estimated from color/i)).toHaveCount(0);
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

    await page.reload();
    await open3D(page);
    await expect(calibration).toContainText('4,096 measured stacks');
    const selector = page.getByRole('combobox').filter({ hasText: /Snapmaker U1|Bambu Lab/ });
    await selector.click();
    await page.getByRole('option', { name: /Bambu Lab PLA Basic/ }).click();
    await expect(calibration).toHaveCount(0);
    await selector.click();
    await page.getByRole('option', { name: /Snapmaker U1/ }).click();
    await expect(calibration).toContainText('4,096 measured stacks');
    await expect(page.getByText(/hiding distances are estimated from color/i)).toHaveCount(0);
    await page.getByPlaceholder('Name', { exact: true }).first().fill('Edited');
    await height.focus();
    await expect(calibration).toContainText('paused');
});

test('@smoke a failed Snapmaker calibration download can be retried in place', async ({ page }) => {
    await page.route('**/assets/snapmakerU1*', (route) => route.abort(), { times: 1 });
    await openFresh(page);
    await open3D(page);
    await page.getByRole('button', { name: /Load template Snapmaker U1/ }).click();
    const calibration = page.getByTestId('snapmaker-calibration');
    await calibration.getByRole('button', { name: /Retry/ }).click();
    await calibration.getByRole('button', { name: 'Use 0.08 mm' }).click();
    await expect(calibration).toContainText('4,096 measured stacks');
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
