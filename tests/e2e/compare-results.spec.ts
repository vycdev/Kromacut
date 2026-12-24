import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { decodeProject } from '../../src/lib/projectFile';
import {
    build3DModel,
    buildHistoryCount,
    detailPicker,
    downloadModelFile,
    read3mfProjectSettings,
    setSwitchState,
    waitForBuildAfter,
} from './helpers/model3d';
import { uploadRectsPng } from './helpers/testImages';
import {
    canvasSize,
    chooseProjectAction,
    collectPageErrors,
    FOUR_COLOR_PROFILE_PATH,
    initAppStorage,
    resizeToHalf,
    undoButton,
} from './helpers/workspace';

const TIMEOUT = { timeout: 90_000 };
const ENHANCED = 'autopaint-enhanced-color-match';

/** Opens a four-color image with its first Auto-paint build on screen. */
async function openWithBuild(page: Page) {
    await initAppStorage(page, {
        onceKey: 'compare-test',
        storage: { 'kromacut.language.v1': 'en' },
        e2eHook: true,
    });
    await page.goto('/app');
    await uploadRectsPng(page, 'compare.png', 24, 16, [
        [0, 0, 12, 8, '#202020'],
        [12, 0, 12, 8, '#d8d8d8'],
        [0, 8, 12, 8, '#b04030'],
        [12, 8, 12, 8, '#3050b0'],
    ]);
    await page.getByRole('button', { name: '3D model', exact: true }).click();
    await page.getByTestId('autopaint-profile-import-input').setInputFiles(FOUR_COLOR_PROFILE_PATH);
    await expect(page.getByTestId('autopaint-results')).toBeVisible(TIMEOUT);
    return build3DModel<{ settings?: Record<string, unknown> }>(page, TIMEOUT);
}

const keepChip = (page: Page) => page.getByTestId('keep-result');
const compareTab = (page: Page) => page.getByTestId('preview-view-compare');

async function keepResult(page: Page) {
    await expect(keepChip(page)).toHaveText('Keep this one', TIMEOUT);
    await keepChip(page).click();
    await expect(keepChip(page)).toHaveText('Kept', TIMEOUT);
    await expect(compareTab(page)).toBeVisible();
}

/** Turns Enhanced color matching on or off, and builds with it. */
async function rebuildEnhanced(page: Page, enabled: boolean) {
    await setSwitchState(page, ENHANCED, enabled);
    await expect(page.getByTestId('build-3d-model')).toHaveText('Build 3D model', TIMEOUT);
    return build3DModel(page, TIMEOUT);
}

/** The next build never answers, so it can be canceled at leisure. */
const holdNextBuild = (page: Page) =>
    page.evaluate(() => {
        const send = Worker.prototype.postMessage;
        Worker.prototype.postMessage = function (this: Worker, ...args: unknown[]) {
            Worker.prototype.postMessage = send;
            const message = args[0] as { type?: string; settings?: unknown } | null;
            if (message?.type === 'build') {
                document.documentElement.dataset.buildHeld = 'true';
                return;
            }
            (send as (...args: unknown[]) => void).apply(this, args);
            Worker.prototype.postMessage = held;
        } as typeof send;
        const held = Worker.prototype.postMessage;
    });

/** Canceling before the build is held would leave the hold for the build after it. */
async function cancelHeldBuild(page: Page) {
    await expect(page.locator('html')).toHaveAttribute('data-build-held', 'true', TIMEOUT);
    await page.getByTestId('progress-cancel').click(TIMEOUT);
}

/** The stored picture's pixels, so two cards can be compared. */
const cardPicture = (page: Page, side: 'kept' | 'now') =>
    page
        .getByTestId(`compare-cards-${side}`)
        .locator('img')
        .evaluate((img: HTMLImageElement) => {
            const canvas = document.createElement('canvas');
            canvas.width = img.naturalWidth;
            canvas.height = img.naturalHeight;
            const context = canvas.getContext('2d')!;
            context.drawImage(img, 0, 0);
            return [...context.getImageData(0, 0, canvas.width, canvas.height).data].join();
        });

test('@smoke a kept result is compared with the next build, put back and undone', async ({
    page,
}) => {
    const errors = collectPageErrors(page);
    await openWithBuild(page);

    // With nothing kept there is no Compare.
    await expect(keepChip(page)).toBeVisible(TIMEOUT);
    await expect(compareTab(page)).toHaveCount(0);
    await keepResult(page);
    await expect(page.getByTestId('preview-view-model')).toHaveAttribute('data-state', 'active');

    await compareTab(page).click();
    const compare = page.getByTestId('compare-results');
    await expect(compare).toContainText('Same settings.', TIMEOUT);
    await expect(page.getByTestId('compare-use')).toHaveText('In use');
    expect(await cardPicture(page, 'now')).toBe(await cardPicture(page, 'kept'));

    // Compare stays open through the next build and shows both.
    await rebuildEnhanced(page, false);
    const rows = page.getByTestId('compare-settings').locator('tbody tr');
    await expect(rows).toHaveText(
        [/Enhanced color matching\s*On\s*Off/, /Detail\s*Keep shading\s*Off/],
        TIMEOUT
    );
    expect(await cardPicture(page, 'now')).not.toBe(await cardPicture(page, 'kept'));
    for (const side of ['kept', 'now']) {
        const card = page.getByTestId(`compare-cards-${side}`);
        for (const label of ['Color match', 'Height', 'Swaps', 'Filaments'])
            await expect(card).toContainText(label);
    }

    // The kept result follows library edits, so a later Use builds and adds no old filament.
    await page.getByRole('button', { name: 'Add filament', exact: true }).click();
    const library = page.getByTestId('filament-library');
    const libraryRows = library.getByTestId('library-row');
    const owned = await libraryRows.count();
    await libraryRows.first().getByRole('button').click();
    const name = library.getByTestId('library-details').getByLabel('Name', { exact: true });
    await name.fill('Renamed');
    await name.press('Enter');
    await library.getByRole('button', { name: 'Slicer profile', exact: true }).click();
    await library.getByLabel('Filament profile in your slicer', { exact: true }).fill('My PLA');
    await library.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(rows).toHaveCount(2);
    for (const side of ['kept', 'now']) {
        await expect(
            page.getByTestId(`compare-cards-${side}`).getByTitle('Renamed', { exact: true })
        ).toBeVisible();
    }
    await expect(page.getByTestId('compare-outdated')).toHaveCount(0);

    // Use puts every setting back and builds.
    const beforeUse = await buildHistoryCount(page);
    await page.getByTestId('compare-use').click();
    await expect(page.getByTestId('preview-view-model')).toHaveAttribute('data-state', 'active');
    await waitForBuildAfter(page, beforeUse, TIMEOUT);
    await expect(page.getByTestId(ENHANCED)).toHaveAttribute('data-state', 'checked');
    await expect(detailPicker(page)).toHaveText('Keep shading');
    const restored = page.getByTestId('restored-result');
    await expect(restored).toContainText('Settings restored');
    await expect(page.getByTestId('model-outdated-chip')).toHaveCount(0);
    await page.getByRole('button', { name: 'Add filament', exact: true }).click();
    await expect(libraryRows).toHaveCount(owned);
    await library.getByRole('button', { name: 'Done', exact: true }).click();
    await compareTab(page).click();
    await expect(page.getByTestId('compare-use')).toHaveText('In use', TIMEOUT);
    expect(await cardPicture(page, 'now')).toBe(await cardPicture(page, 'kept'));

    // Undo brings the replaced settings and their model back.
    await page.getByTestId('preview-view-model').click();
    const beforeUndo = await buildHistoryCount(page);
    await page.getByTestId('undo-restored-result').click();
    await waitForBuildAfter(page, beforeUndo, TIMEOUT);
    await expect(page.getByTestId(ENHANCED)).toHaveAttribute('data-state', 'unchecked');
    await expect(restored).toHaveCount(0);
    await expect(keepChip(page)).toHaveText('Keep this one', TIMEOUT);

    // Without kept results the app is as it was.
    await compareTab(page).click();
    await page.getByTestId('compare-remove').click();
    await expect(compareTab(page)).toHaveCount(0);
    await expect(page.getByTestId('preview-view-model')).toHaveAttribute('data-state', 'active');
    expect(errors).toEqual([]);
});

test('@smoke canceling the build of a kept result still leads back, and so does Undo for Remove image', async ({
    page,
}) => {
    await openWithBuild(page);
    await keepResult(page);
    await rebuildEnhanced(page, false);
    const size = await page.getByTestId('model-size').textContent();

    await holdNextBuild(page);
    await compareTab(page).click();
    await page.getByTestId('compare-use').click();
    await cancelHeldBuild(page);
    await expect(page.getByTestId('model-size')).toHaveText(size!);
    await expect(page.getByTestId(ENHANCED)).toHaveAttribute('data-state', 'checked');
    const builds = await buildHistoryCount(page);
    await page.getByTestId('undo-restored-result').click();
    await waitForBuildAfter(page, builds, TIMEOUT);
    await expect(page.getByTestId(ENHANCED)).toHaveAttribute('data-state', 'unchecked');

    // The kept result goes and comes back with its image.
    await page.getByRole('button', { name: '2D image', exact: true }).click();
    await page.getByRole('button', { name: 'Remove image', exact: true }).click();
    await page.getByRole('button', { name: 'Undo Remove image', exact: true }).click();
    await expect(canvasSize(page)).toBeVisible();
    await page.getByRole('button', { name: '3D model', exact: true }).click();
    await expect(compareTab(page)).toBeVisible(TIMEOUT);
});

test('@smoke library edits outlast a build canceled in Compare and a removed image', async ({
    page,
}) => {
    await openWithBuild(page);
    await keepResult(page);
    const library = page.getByTestId('filament-library');
    const rename = async (name: string) => {
        await library.getByTestId('library-row').first().getByRole('button').click();
        const field = library.getByTestId('library-details').getByLabel('Name', { exact: true });
        await field.fill(name);
        await field.press('Enter');
    };
    const done = library.getByRole('button', { name: 'Done', exact: true });
    await page.getByRole('button', { name: 'Add filament', exact: true }).click();
    await rename('Renamed');
    await library.getByRole('button', { name: 'Slicer profile', exact: true }).click();
    await library.getByLabel('Filament profile in your slicer', { exact: true }).fill('My PLA');
    await done.click();

    // Compare covers the model, but not the progress of the build started from it.
    await setSwitchState(page, ENHANCED, false);
    await compareTab(page).click();
    const rebuild = page.getByTestId('compare-outdated').getByRole('button');
    await expect(rebuild).toBeEnabled(TIMEOUT);
    await holdNextBuild(page);
    await rebuild.click();
    await cancelHeldBuild(page);
    await expect(compareTab(page)).toHaveAttribute('data-state', 'active');
    await expect(compareTab(page)).toBeFocused();
    await expect(rebuild).toBeEnabled(TIMEOUT);

    // The model it left still downloads with the edits made after its own build.
    await setSwitchState(page, ENHANCED, true);
    await expect(page.getByTestId('compare-outdated')).toHaveCount(0, TIMEOUT);
    const settings = await read3mfProjectSettings((await downloadModelFile(page, '3mf')).bytes);
    expect(settings.filament_settings_id).toContain('My PLA');

    // So does a kept result whose image was away during the edit.
    await page.getByRole('button', { name: '2D image', exact: true }).click();
    await page.getByRole('button', { name: 'Remove image', exact: true }).click();
    await page.keyboard.press('ControlOrMeta+k');
    await page.getByTestId('action-search').fill('filament library');
    await page.keyboard.press('Enter');
    await rename('Twice');
    await done.click();
    await page.getByRole('button', { name: 'Undo Remove image', exact: true }).click();
    await page.getByRole('button', { name: '3D model', exact: true }).click();
    await compareTab(page).click(TIMEOUT);
    await expect(
        page.getByTestId('compare-cards-kept').getByTitle('Twice', { exact: true })
    ).toBeVisible();
});

test('@smoke Compare says when the settings changed after the build', async ({ page }) => {
    await openWithBuild(page);
    await keepResult(page);
    await setSwitchState(page, ENHANCED, false);
    await compareTab(page).click();
    const outdated = page.getByTestId('compare-outdated');
    await expect(outdated).toContainText('Outdated', TIMEOUT);

    // The model is the kept one, but the settings are not, so they can be put back.
    await expect(page.getByTestId('compare-use')).toHaveText('Use this one');
    const before = await buildHistoryCount(page);
    await outdated.getByRole('button').click();
    await waitForBuildAfter(page, before, TIMEOUT);
    await expect(page.getByTestId('compare-settings')).toBeVisible(TIMEOUT);
    await expect(outdated).toHaveCount(0);

    // Auto-paint's plan does not depend on the pixel size, but the model does.
    await page.getByTestId('print-pixel-size').fill('0.2');
    await page.getByTestId('print-pixel-size').press('Enter');
    await expect(outdated).toBeVisible(TIMEOUT);

    // Rebuilt from here, the card has the new model's height and not the last one's.
    await page.getByTestId('print-layer-height').fill('0.2');
    await page.getByTestId('print-layer-height').press('Enter');
    await expect(outdated.getByRole('button')).toBeEnabled(TIMEOUT);
    const beforeTaller = await buildHistoryCount(page);
    await outdated.getByRole('button').click();
    await waitForBuildAfter(page, beforeTaller, TIMEOUT);
    await expect(outdated).toHaveCount(0, TIMEOUT);
    const height = (await page.getByTestId('model-size').textContent())!.match(/[\d.]+ mm$/)![0];
    await expect(page.getByTestId('compare-cards-now')).toContainText(height, TIMEOUT);
    await expect(page.getByTestId('compare-cards-kept')).not.toContainText(height);
});

test('@smoke a project saves its kept results, and another image version is marked', async ({
    page,
}) => {
    await openWithBuild(page);
    await keepResult(page);
    await rebuildEnhanced(page, false);
    await keepResult(page);

    const pending = page.waitForEvent('download');
    await chooseProjectAction(page, 'Save project');
    const bytes = await readFile((await (await pending).path())!);
    const stored = await decodeProject(new Blob([new Uint8Array(bytes)]));
    expect(stored.kept?.map((kept) => kept.settings.enhancedColorMatch)).toEqual([true, false]);

    await page.reload();
    await page.getByTestId('project-file-input').setInputFiles({
        name: 'compare.kproj',
        mimeType: 'application/zip',
        buffer: bytes,
    });
    const dialog = page.getByRole('dialog', { name: 'Open project' });
    await dialog.getByRole('button', { name: 'Open project', exact: true }).click();
    await expect(page.getByText('Project opened. Rebuild 3D when needed.')).toBeVisible();
    await page.getByRole('button', { name: '3D model', exact: true }).click();
    await expect(compareTab(page)).toBeVisible(TIMEOUT);
    await compareTab(page).click();
    await expect(page.getByTestId('compare-thumbnail')).toHaveCount(2);
    await expect(page.getByTestId('compare-other-image')).toHaveCount(0);

    // An opened kept result gives the plan it was kept with. Its Keep shading has to measure the
    // image, which the opened settings did not.
    await page.getByTestId('compare-thumbnail').first().click();
    const before = await buildHistoryCount(page);
    await page.getByTestId('compare-use').click();
    await waitForBuildAfter(page, before, TIMEOUT);
    await expect(page.getByTestId('restored-result')).toContainText('Settings restored');

    // Editing the 2D image keeps the results and says they show another version; Undo ends it.
    await page.getByRole('button', { name: '2D image', exact: true }).click();
    await resizeToHalf(page);
    await expect(canvasSize(page, '12 × 8 px')).toBeVisible();
    await page.getByRole('button', { name: '3D model', exact: true }).click();
    await compareTab(page).click();
    await expect(page.getByTestId('compare-other-image')).toBeVisible(TIMEOUT);
    await page.getByRole('button', { name: '2D image', exact: true }).click();
    await undoButton(page).click();
    await expect(canvasSize(page, '24 × 16 px')).toBeVisible();
    await page.getByRole('button', { name: '3D model', exact: true }).click();
    await compareTab(page).click();
    await expect(page.getByTestId('compare-other-image')).toHaveCount(0, TIMEOUT);
});

test('@smoke a phone compares one result at a time', async ({ page }) => {
    await openWithBuild(page);
    await keepResult(page);
    await rebuildEnhanced(page, false);
    await page.setViewportSize({ width: 390, height: 844 });
    await compareTab(page).click();
    const kept = page.getByTestId('compare-cards-kept');
    const now = page.getByTestId('compare-cards-now');
    await expect(now).toBeVisible();
    await expect(kept).toBeHidden();
    await page
        .getByTestId('compare-cards')
        .getByRole('group', { name: 'Compare' })
        .getByRole('button', { name: 'Kept', exact: true })
        .click();
    await expect(kept).toBeVisible();
    await expect(now).toBeHidden();
    expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
    ).toBe(true);
});
