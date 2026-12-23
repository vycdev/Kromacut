import { expect, test, type Page } from '@playwright/test';
import {
    fakeDesktopBeforeLoad,
    fakeDesktopCalls,
    installDesktopSaveMock,
} from './helpers/fakeDesktop';
import { build3DModel } from './helpers/model3d';
import { chooseManualPaint } from './helpers/paintMode';
import { uploadStripesPng } from './helpers/testImages';
import { initAppStorage } from './helpers/workspace';

const PROMPT_KEY = 'kromacut:github-star-prompt-shown';

async function openApp(page: Page) {
    await initAppStorage(page, {
        onceKey: 'star-prompt-test',
        storage: { 'kromacut.language.v1': 'en' },
        e2eHook: true,
    });
    await page.goto('/app');
}

/** Imports a small image into the open app and builds its 3D model. */
async function buildModel(page: Page) {
    await uploadStripesPng(page, 'star-prompt.png', 16, 8, ['#000000', '#ffffff']);
    await page.getByRole('button', { name: '3D model', exact: true }).click();
    await chooseManualPaint(page);
    await build3DModel(page);
    await expect(page.getByTestId('download-3d-model')).toBeEnabled();
}

async function exportModel(page: Page, format: 'stl' | '3mf', download = true) {
    const item = page.getByTestId(`download-${format}`);
    if (!(await item.isVisible())) await page.getByTestId('download-3d-model').click();
    if (!download) return item.click();
    const pending = page.waitForEvent('download');
    await item.click();
    await pending;
}

const prompt = (page: Page) => page.getByTestId('star-prompt');

test('@smoke the GitHub star prompt appears once after the first export', async ({ page }) => {
    await openApp(page);
    await buildModel(page);
    await expect(prompt(page)).toHaveCount(0);

    await exportModel(page, 'stl');
    await expect(prompt(page)).toBeVisible();
    await expect(prompt(page).getByRole('heading', { name: 'Enjoying Kromacut?' })).toBeVisible();
    await expect(prompt(page).getByRole('link', { name: 'Star on GitHub' })).toHaveAttribute(
        'href',
        'https://github.com/vycdev/Kromacut'
    );
    await prompt(page).getByRole('button', { name: 'Not now' }).click();
    await expect(prompt(page)).toHaveCount(0);

    // Neither another export nor a new session asks again.
    await exportModel(page, '3mf');
    await page.reload();
    await buildModel(page);
    await exportModel(page, 'stl');
    await page.waitForTimeout(300);
    await expect(prompt(page)).toHaveCount(0);
    expect(await page.evaluate((key) => localStorage.getItem(key), PROMPT_KEY)).toBe('true');
});

test('@smoke Star on GitHub opens the repository in a new tab and closes the prompt', async ({
    page,
    context,
}) => {
    await context.route('https://github.com/**', (route) =>
        route.fulfill({ contentType: 'text/html', body: '<title>Kromacut on GitHub</title>' })
    );
    await openApp(page);
    await buildModel(page);
    await exportModel(page, '3mf');
    // The question waits until the download note is closed.
    const note = page.getByTestId('download-note');
    await expect(note).toBeVisible();
    await expect(prompt(page)).toHaveCount(0);
    await note.getByRole('button', { name: 'Close' }).last().click();
    const popupEvent = page.waitForEvent('popup');
    await prompt(page).getByRole('link', { name: 'Star on GitHub' }).click();
    const popup = await popupEvent;
    await expect(popup).toHaveURL('https://github.com/vycdev/Kromacut');
    await popup.close();
    await expect(prompt(page)).toHaveCount(0);
    await expect(page).toHaveURL(/\/app$/);
});

test('@smoke a cancelled desktop save does not use up the star prompt', async ({ page }) => {
    const desktopSave = await installDesktopSaveMock(page, {
        selectedPath: '/mock/model.stl',
        rid: 7,
        beforeLoad: true,
    });
    await fakeDesktopBeforeLoad(page, (desktop) => {
        desktop.handle('open_repository_page', () => undefined);
    });
    await openApp(page);
    await buildModel(page);

    await exportModel(page, 'stl', false);
    await expect
        .poll(async () => (await fakeDesktopCalls(page)).includes('plugin:dialog|save'))
        .toBe(true);
    await page.waitForTimeout(500);
    await expect(prompt(page)).toHaveCount(0);
    expect(await page.evaluate((key) => localStorage.getItem(key), PROMPT_KEY)).toBeNull();

    await desktopSave.reset('success');
    await exportModel(page, 'stl', false);
    await expect(prompt(page)).toBeVisible();

    const popups: string[] = [];
    page.on('popup', (popup) => popups.push(popup.url()));
    await prompt(page).getByRole('link', { name: 'Star on GitHub' }).click();
    await expect(prompt(page)).toHaveCount(0);
    await expect
        .poll(async () => (await fakeDesktopCalls(page)).includes('open_repository_page'))
        .toBe(true);
    expect(popups).toEqual([]);
});
