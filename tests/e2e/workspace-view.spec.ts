import { expect, test, type Page } from '@playwright/test';
import { build3DModel } from './helpers/model3d';
import { uploadRectsPng } from './helpers/testImages';
import {
    chooseProjectAction,
    initAppStorage,
    nudgeAdjustment,
    renameProject,
    TWO_COLOR_PROFILE_PATH,
} from './helpers/workspace';

async function openWithImage(page: Page) {
    await initAppStorage(page, {
        onceKey: 'workspace-view-test',
        storage: { 'kromacut.language.v1': 'en' },
        e2eHook: true,
    });
    await page.goto('/app');
    await uploadRectsPng(page, 'view.png', 60, 40, [
        [0, 0, 36, 40, '#202020'],
        [36, 0, 24, 40, '#d8d8d8'],
    ]);
    await expect(page.getByTestId('canvas-zoom')).toBeVisible();
}

async function openWithModel(page: Page) {
    await openWithImage(page);
    await page.getByRole('button', { name: '3D model', exact: true }).click();
    await page.getByTestId('autopaint-profile-import-input').setInputFiles(TWO_COLOR_PROFILE_PATH);
    await expect(page.getByTestId('autopaint-results')).toBeVisible({ timeout: 90_000 });
    await build3DModel(page, { timeout: 60_000 });
}

test('@smoke the project title renames, marks unsaved edits and saves from the keyboard', async ({
    page,
}) => {
    await openWithImage(page);
    const title = page.getByTestId('project-menu');
    await expect(title).toHaveText('Untitled');
    await expect(page.getByTestId('project-unsaved')).toHaveCount(0);

    // Escape keeps the name, and leaving the field keeps what was typed.
    await chooseProjectAction(page, 'Rename');
    const field = page.getByRole('textbox', { name: 'Project name' });
    await field.fill('Dropped');
    await field.press('Escape');
    await expect(title).toHaveText('Untitled');
    await expect(title).toBeFocused();
    await renameProject(page, 'Bird');
    await expect(title).toBeFocused();

    await nudgeAdjustment(page);
    await page.getByRole('button', { name: 'Apply adjustments', exact: true }).click();
    await expect(page.getByTestId('project-unsaved')).toBeVisible();

    const download = page.waitForEvent('download');
    await page.keyboard.press('ControlOrMeta+s');
    expect((await download).suggestedFilename()).toBe('Bird.kproj');
    await expect(page.getByText('Project saved.')).toBeVisible();
    await expect(page.getByTestId('project-unsaved')).toHaveCount(0);

    // Saving while renaming keeps the name just typed, and works with the menu open.
    await chooseProjectAction(page, 'Rename');
    await field.fill('Kakapo');
    const renamed = page.waitForEvent('download');
    await page.keyboard.press('ControlOrMeta+s');
    expect((await renamed).suggestedFilename()).toBe('Kakapo.kproj');
    await title.click();
    const fromMenu = page.waitForEvent('download');
    await page.keyboard.press('ControlOrMeta+s');
    expect((await fromMenu).suggestedFilename()).toBe('Kakapo.kproj');

    // Phones keep the title above the controls, as their header is full.
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('aside').getByTestId('project-menu')).toContainText('Kakapo');
    await expect(page.locator('header').getByTestId('project-menu')).toHaveCount(0);
});

test('@smoke zoom buttons and pinching zoom the 2D image and Fit brings it back', async ({
    page,
}) => {
    await openWithImage(page);
    const value = page.getByTestId('canvas-zoom-value');
    const fit = page.getByTestId('canvas-zoom-fit');
    const percent = async () => Number.parseFloat(await value.innerText());
    await expect(fit).toBeDisabled();
    const fitted = await percent();

    await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
    await expect.poll(percent).toBeCloseTo(fitted * 1.25, -1);
    await page.getByRole('button', { name: 'Zoom out', exact: true }).click();
    await page.getByRole('button', { name: 'Zoom out', exact: true }).click();
    await expect.poll(percent).toBeCloseTo(fitted / 1.25, -1);
    await fit.click();
    await expect.poll(percent).toBe(fitted);
    await expect(fit).toBeDisabled();

    // Two fingers moving apart to twice the distance double the zoom.
    const box = (await page.getByTestId('canvas-preview').boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    const session = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', half?: number) =>
        session.send('Input.dispatchTouchEvent', {
            type,
            touchPoints: half
                ? [
                      { x: x - half, y, id: 1 },
                      { x: x + half, y, id: 2 },
                  ]
                : [],
        });
    await touch('touchStart', 50);
    for (const half of [60, 80, 100]) await touch('touchMove', half);
    await touch('touchEnd');
    await expect.poll(percent).toBeCloseTo(fitted * 2, -1);
    await fit.click();
    await expect.poll(percent).toBe(fitted);
});

test('@smoke a finished build offers its download until a setting changes', async ({ page }) => {
    await openWithModel(page);
    const build = page.getByTestId('build-3d-model');
    const downloadButton = page.getByTestId('download-built-model');
    await expect(build).toHaveText('Rebuild');
    const download = page.waitForEvent('download');
    await downloadButton.click();
    expect((await download).suggestedFilename()).toMatch(/\.3mf$/);

    const pixelSize = page.getByTestId('print-pixel-size');
    const before = await pixelSize.inputValue();
    await pixelSize.fill('0.2');
    await pixelSize.blur();
    await expect(build).toHaveText('Build 3D model');
    await expect(downloadButton).toHaveCount(0);
    await pixelSize.fill(before);
    await pixelSize.blur();
    await expect(downloadButton).toBeVisible();
    await pixelSize.fill('0.2');
    await pixelSize.blur();
    await build3DModel(page, { timeout: 60_000 });
    await expect(downloadButton).toBeVisible();
});

test('@smoke Layer preview plays the print, and the 2D image can be hidden', async ({ page }) => {
    await openWithModel(page);
    const play = page.getByTestId('layer-preview-play');
    const layer = page.getByTestId('layer-preview-layer');
    const label = /Layer (\d+) of (\d+)/;
    const total = Number((await layer.innerText()).match(label)![2]);
    const shown = async () => Number((await layer.innerText()).match(label)![1]);
    expect(total).toBeGreaterThan(2);
    expect(await shown()).toBe(total);

    await play.click();
    await expect(play).toHaveAccessibleName('Pause');
    await expect.poll(shown, { intervals: [20] }).toBeLessThan(total);
    await expect(play).toHaveAccessibleName('Play layers', { timeout: 15_000 });
    expect(await shown()).toBe(total);

    // Moving a handle stops playback where it is put.
    await play.click();
    const top = page.getByRole('slider', { name: 'Preview top layer cutoff', exact: true });
    await top.press('Home');
    await top.press('ArrowRight');
    await expect(play).toHaveAccessibleName('Play layers');
    expect(await shown()).toBe(1);

    const image = page.getByTestId('model-image');
    await expect(image).toBeVisible();
    await page.getByRole('button', { name: 'Hide 2D image' }).click();
    await expect(image).toHaveCount(0);
    await page.reload();
    await page.getByRole('button', { name: '3D model', exact: true }).click();
    await build3DModel(page, { timeout: 60_000 });
    await expect(page.getByRole('button', { name: 'Show 2D image' })).toBeVisible();
    await expect(image).toHaveCount(0);
});

test('@smoke Results turn on Enhanced color matching and name a shared source once', async ({
    page,
}) => {
    await openWithModel(page);
    await page.getByTestId('preview-view-results').click();
    const results = page.getByTestId('autopaint-results');
    await expect(results.getByTestId('autopaint-results-shared-method')).toHaveText(
        'Source Simulated'
    );
    await expect(
        results.getByTestId('autopaint-results-color').first().getByText('Simulated')
    ).toHaveCount(0);

    await results.getByRole('button', { name: 'Turn on Enhanced color matching' }).click();
    await expect(
        page.getByRole('switch', { name: 'Enhanced color matching', exact: true })
    ).toBeChecked();
    await expect(results.getByTestId('autopaint-results-basis-note')).toHaveCount(0, {
        timeout: 60_000,
    });
});
