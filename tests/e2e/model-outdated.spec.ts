import { expect, test, type Page } from '@playwright/test';
import { build3DModel, setSwitchState } from './helpers/model3d';
import { chooseManualPaint } from './helpers/paintMode';
import { uploadRectsPng } from './helpers/testImages';
import { FOUR_COLOR_PROFILE_PATH, initAppStorage } from './helpers/workspace';

const TIMEOUT = { timeout: 90_000 };
const chip = (page: Page) => page.getByTestId('model-outdated-chip');
const changes = (page: Page) => page.getByTestId('model-outdated-changes');

/** Opens a four-color image with its first Auto-paint build on screen. */
async function openWithBuild(page: Page) {
    await initAppStorage(page, {
        onceKey: 'model-outdated-test',
        storage: { 'kromacut.language.v1': 'en' },
        e2eHook: true,
    });
    await page.goto('/app');
    await uploadRectsPng(page, 'outdated.png', 24, 16, [
        [0, 0, 12, 8, '#202020'],
        [12, 0, 12, 8, '#d8d8d8'],
        [0, 8, 12, 8, '#b04030'],
        [12, 8, 12, 8, '#3050b0'],
    ]);
    await page.getByRole('button', { name: '3D model', exact: true }).click();
    await page.getByTestId('autopaint-profile-import-input').setInputFiles(FOUR_COLOR_PROFILE_PATH);
    await expect(page.getByTestId('autopaint-results')).toBeVisible(TIMEOUT);
    await build3DModel(page, TIMEOUT);
    await expect(chip(page)).toHaveCount(0);
}

async function setPixelSize(page: Page, value: string) {
    await page.getByTestId('print-pixel-size').fill(value);
    await page.getByTestId('print-pixel-size').press('Enter');
}

test('@smoke a setting the plan does not depend on marks the model until it is put back', async ({
    page,
}) => {
    await openWithBuild(page);
    const button = page.getByTestId('build-3d-model');
    const upToDate = async () => {
        await expect(button).toHaveText('Rebuild', TIMEOUT);
        await expect(chip(page)).toHaveCount(0);
    };

    const pixelSize = await page.getByTestId('print-pixel-size').inputValue();
    await setPixelSize(page, '0.3');
    await expect(changes(page)).toHaveText('Pixel size', TIMEOUT);
    await expect(page.getByTestId('model-outdated-dot')).toBeVisible();
    await setPixelSize(page, pixelSize);
    await upToDate();

    // The line width sizes dither dots and specks to omit, and this print has neither.
    const lineWidth = page.getByTestId('print-effective-line-width');
    await lineWidth.fill('0.6');
    await lineWidth.press('Enter');
    await expect(page.getByTestId('model-outdated-dot')).toHaveCount(0);
    await upToDate();
    await setSwitchState(page, 'autopaint-omit-at-risk-pixels', true);
    await expect(changes(page)).toHaveText('Line width, Omit isolated color specks', TIMEOUT);
    await setSwitchState(page, 'autopaint-omit-at-risk-pixels', false);
    await upToDate();

    await setSwitchState(page, 'autopaint-region-stacks', true);
    await expect(changes(page)).toHaveText('Per-region stacks', TIMEOUT);
    await setSwitchState(page, 'autopaint-region-stacks', false);
    await upToDate();

    // Face-up stays on after Flat Paint is off again, where it changes nothing.
    await setSwitchState(page, 'autopaint-flat-paint', true);
    await expect(changes(page)).toHaveText('Flat Paint', TIMEOUT);
    await page.getByRole('switch', { name: /^Face-up/ }).click();
    await setSwitchState(page, 'autopaint-flat-paint', false);
    await upToDate();
});

test('@smoke a model stays marked while there is no plan for the settings', async ({ page }) => {
    await openWithBuild(page);
    const maxHeight = page.getByTestId('autopaint-max-height');
    // The last two plans come back without a search, so two others take the built one's place.
    for (const height of ['0.8', '1']) {
        await maxHeight.fill(height);
        await maxHeight.press('Tab');
        await expect(page.getByTestId('build-3d-model')).toHaveText('Build 3D model', TIMEOUT);
    }
    // From here on Auto-paint never answers, so its search can be canceled at leisure.
    await page.evaluate(() => {
        const send = Worker.prototype.postMessage;
        Worker.prototype.postMessage = function (this: Worker, ...args: unknown[]) {
            if ((args[0] as { optimizerOptions?: unknown } | null)?.optimizerOptions) return;
            (send as (...args: unknown[]) => void).apply(this, args);
        } as typeof send;
    });

    await maxHeight.fill('0.6');
    await maxHeight.press('Tab');
    const cancel = page.getByTestId('cancel-auto-paint');
    await expect(cancel).toBeVisible(TIMEOUT);
    await expect(changes(page)).toHaveText('Max height');
    await cancel.click();
    await expect(page.getByTestId('build-3d-model')).toHaveText('Run Auto-paint');
    await expect(changes(page)).toHaveText('Max height');
    await expect(page.getByTestId('model-outdated-rebuild')).toBeDisabled();

    // The settings it was built with are not outdated, with a plan or without one.
    await page.getByRole('button', { name: 'Auto', exact: true }).click();
    await expect(cancel).toBeVisible(TIMEOUT);
    await expect(chip(page)).toHaveCount(0);
    await cancel.click();
    await expect(page.getByTestId('build-3d-model')).toHaveText('Run Auto-paint');
    await expect(chip(page)).toHaveCount(0);

    // A Manual model never matches Auto-paint settings.
    await chooseManualPaint(page);
    await build3DModel(page, TIMEOUT);
    await expect(chip(page)).toHaveCount(0);
    await page.getByRole('tab', { name: 'Auto-paint' }).click();
    // There is no Auto-paint result it could be older than, during the search or after it.
    await expect(cancel).toBeVisible(TIMEOUT);
    await expect(chip(page)).toBeVisible();
    await expect(chip(page)).not.toContainText('latest Auto-paint');
    await cancel.click();
    await expect(page.getByTestId('build-3d-model')).toHaveText('Run Auto-paint');
    await expect(chip(page)).toBeVisible();
    await expect(chip(page)).not.toContainText('latest Auto-paint');
});
