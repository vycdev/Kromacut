import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { storedImageSession } from './helpers/appStorage';
import {
    build3DModel,
    buildHistoryCount,
    chooseDetail,
    detailPicker,
    setSwitchState,
    waitForBuildAfter,
} from './helpers/model3d';
import { uploadRectsPng } from './helpers/testImages';
import {
    canvasSize,
    chooseProjectAction,
    filamentProfilePath,
    fittedImage,
    FOUR_COLOR_PROFILE_PATH,
    importFilamentProfile,
    initAppStorage,
    openAutoPaintTab,
    redoButton,
    resizeToHalf,
    swatchTitles,
    undoButton,
} from './helpers/workspace';

const DARK = '#202020';
const LIGHT = '#d8d8d8';
const mark = (page: Page) => page.getByTestId('touchup-tool-mark');

/** Whether image pixel (x, y) of a fitted image shows the blue of a mark over its gray. */
async function isMarked(page: Page, size: [number, number], x: number, y: number) {
    const { scale, left, top } = await fittedImage(page, ...size);
    const [r, , b] = await page.getByTestId('canvas-preview').evaluate(
        (el, { px, py }) => {
            const canvas = el.querySelector('canvas')!;
            const dpr = canvas.width / canvas.clientWidth;
            return [...canvas.getContext('2d')!.getImageData(px * dpr, py * dpr, 1, 1).data];
        },
        { px: left + (x + 0.5) * scale, py: top + (y + 0.5) * scale }
    );
    return b - r > 20;
}
const marks = (page: Page, size: [number, number], points: Array<[number, number]>) =>
    Promise.all(points.map(([x, y]) => isMarked(page, size, x, y)));

/** Drags over image pixels of a fitted image. */
async function drag(page: Page, size: [number, number], ...points: Array<[number, number]>) {
    const { box, scale, left, top } = await fittedImage(page, ...size);
    const at = ([x, y]: [number, number]) =>
        [box.x + left + (x + 0.5) * scale, box.y + top + (y + 0.5) * scale] as const;
    await page.mouse.move(...at(points[0]));
    await page.mouse.down();
    for (const point of points.slice(1)) await page.mouse.move(...at(point), { steps: 4 });
    await page.mouse.up();
}

const SIZE: [number, number] = [60, 40];

async function openImage(page: Page) {
    await initAppStorage(page, {
        onceKey: 'important-area-test',
        storage: { 'kromacut.language.v1': 'en' },
        e2eHook: true,
    });
    await page.goto('/app');
    await uploadRectsPng(page, 'marks.png', 60, 40, [
        [0, 0, 36, 40, DARK],
        [36, 0, 24, 40, LIGHT],
        [26, 4, 8, 10, '#808080'],
    ]);
    await expect(canvasSize(page)).toHaveText('60 × 40 px');
}

test('@smoke marks lie over the image, undo like edits and follow crop, resize and projects', async ({
    page,
}) => {
    await openImage(page);
    const colors = await swatchTitles(page);
    await page.keyboard.press('m');
    await expect(mark(page)).toHaveAttribute('aria-pressed', 'true');
    // The bracket keys change the size, as they do for the other tools.
    await page.getByTestId('touchup-size').fill('9');
    await page.getByTestId('touchup-size').blur();
    await page.keyboard.press('[');
    await expect(page.getByTestId('touchup-size')).toHaveValue('8');
    await expect(page.getByTestId('mark-clear')).toBeDisabled();

    await drag(page, SIZE, [30, 10], [50, 10]);
    await expect(undoButton(page)).toHaveAttribute('title', 'Undo Important area');
    const probes: Array<[number, number]> = [
        [30, 10],
        [50, 10],
        [40, 20],
        [10, 10],
    ];
    await expect.poll(() => marks(page, SIZE, probes)).toEqual([true, true, false, false]);
    // The picture keeps its pixels.
    expect(await swatchTitles(page)).toEqual(colors);

    await page.getByTestId('mark-erase').click();
    await drag(page, SIZE, [50, 10], [48, 10]);
    await expect.poll(() => marks(page, SIZE, probes)).toEqual([true, false, false, false]);
    await undoButton(page).click();
    await expect.poll(() => marks(page, SIZE, probes)).toEqual([true, true, false, false]);
    await redoButton(page).click();
    await expect.poll(() => marks(page, SIZE, probes)).toEqual([true, false, false, false]);

    // Erasing where nothing is marked is no step.
    await drag(page, SIZE, [10, 30], [14, 30]);
    await page.getByTestId('history-menu').click();
    const steps = page.getByRole('dialog', { name: 'History' }).getByRole('button');
    await expect(steps).toHaveText(['Opened marks.png', 'Changed the important areanow']);
    await page.keyboard.press('Escape');

    await page.getByTestId('mark-clear').click();
    await expect.poll(() => marks(page, SIZE, probes)).toEqual([false, false, false, false]);
    await expect(page.getByTestId('mark-clear')).toBeDisabled();
    await undoButton(page).click();
    await expect.poll(() => marks(page, SIZE, probes)).toEqual([true, false, false, false]);

    // A stroke of another tool right before a mark: both land, in order.
    await page.keyboard.press('Escape');
    await expect.poll(() => marks(page, SIZE, probes)).toEqual([false, false, false, false]);
    await page.keyboard.press('b');
    await drag(page, SIZE, [10, 35], [12, 35]);
    await page.keyboard.press('m');
    await drag(page, SIZE, [40, 20], [41, 20]);
    await expect(undoButton(page)).toHaveAttribute('title', 'Undo Important area');
    await expect.poll(() => marks(page, SIZE, probes)).toEqual([true, false, true, false]);
    await expect.poll(async () => (await swatchTitles(page)).length).toBe(colors.length + 1);

    // Crop to the middle 40 × 40, then halve: the marks move with the picture.
    await page.getByRole('button', { name: 'Crop', exact: true }).click();
    await page.getByTestId('crop-shape-1:1').click();
    await expect(page.getByTestId('crop-size')).toHaveText('40 × 40 px');
    await page.getByRole('button', { name: 'Apply crop', exact: true }).click();
    await expect(canvasSize(page)).toHaveText('40 × 40 px');
    await page.keyboard.press('m');
    const cropped: Array<[number, number]> = [
        [20, 10],
        [30, 20],
        [30, 30],
        [5, 5],
    ];
    await expect.poll(() => marks(page, [40, 40], cropped)).toEqual([true, true, false, false]);
    await resizeToHalf(page);
    await expect(canvasSize(page)).toHaveText('20 × 20 px');
    if ((await mark(page).getAttribute('aria-pressed')) !== 'true') await mark(page).click();
    const halved = cropped.map(([x, y]) => [x / 2, y / 2]) as Array<[number, number]>;
    await expect.poll(() => marks(page, [20, 20], halved)).toEqual([true, true, false, false]);

    // Saved and opened again, with the marks of the steps before it.
    const saved = page.waitForEvent('download');
    await chooseProjectAction(page, 'Save project');
    const file = await (await saved).path();
    // The session comes back with its marks too, once it is stored.
    await expect.poll(async () => (await storedImageSession(page))?.record?.past.length).toBe(6);
    await page.reload();
    await expect(canvasSize(page)).toHaveText('20 × 20 px');
    await mark(page).click();
    await expect.poll(() => marks(page, [20, 20], halved)).toEqual([true, true, false, false]);
    await page.getByTestId('project-file-input').setInputFiles({
        name: 'marks.kproj',
        mimeType: 'application/octet-stream',
        buffer: readFileSync(file),
    });
    const confirm = page.getByRole('dialog').getByRole('button', { name: 'Open project' });
    await confirm.click({ timeout: 5_000 }).catch(() => undefined);
    await expect(page.getByText('Project opened.')).toBeVisible();
    await mark(page).click();
    await expect.poll(() => marks(page, [20, 20], halved)).toEqual([true, true, false, false]);
    await undoButton(page).click();
    await expect(canvasSize(page)).toHaveText('40 × 40 px');
    await expect.poll(() => marks(page, [40, 40], cropped)).toEqual([true, true, false, false]);
    await undoButton(page).click();
    await expect(canvasSize(page)).toHaveText('60 × 40 px');
    await expect.poll(() => marks(page, SIZE, probes)).toEqual([true, false, true, false]);
    await undoButton(page).click();
    await expect.poll(() => marks(page, SIZE, probes)).toEqual([true, false, false, false]);
});

test('@smoke Auto-paint plans for the marked area and reports it beside the rest', async ({
    page,
}) => {
    await openImage(page);
    await openAutoPaintTab(page);
    await importFilamentProfile(page, FOUR_COLOR_PROFILE_PATH);
    const results = page.getByTestId('autopaint-results');
    const report = results.getByTestId('autopaint-results-important-area');
    await expect(results).toBeVisible({ timeout: 90_000 });
    await expect(report).toHaveCount(0);
    await page.getByTestId('autopaint-enhanced-color-match').click();

    // The panel leads to the 2D tool.
    const row = page.getByTestId('autopaint-important-area');
    await expect(row.getByRole('slider')).toHaveCount(0);
    await row.getByRole('button', { name: 'Mark in 2D' }).click();
    await expect(mark(page)).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('touchup-size').fill('8');
    await drag(page, SIZE, [30, 8], [30, 10]);
    await expect(undoButton(page)).toHaveAttribute('title', 'Undo Important area');

    // Without Enhanced color matching the marks change nothing, and the panel says so.
    await openAutoPaintTab(page);
    const ignored = page.getByTestId('autopaint-important-area-ignored');
    await expect(ignored).toBeVisible({ timeout: 90_000 });
    await expect(report).toHaveCount(0);
    await expect(row.getByRole('slider')).toHaveAttribute('data-disabled', '');
    await ignored.getByRole('button').click();
    await expect(page.getByTestId('autopaint-enhanced-color-match')).toBeChecked();
    await expect(detailPicker(page)).toHaveText('Keep shading');
    await expect(ignored).toHaveCount(0);
    await expect(report).toContainText('Rest of the picture', { timeout: 90_000 });

    const slider = row.getByRole('slider');
    await slider.focus();
    await page.keyboard.press('End');
    await expect(row).toContainText('90%');
    // The match of a Multi-head build is known once it is built, against the build without marks.
    const multiHead = page.getByRole('switch', { name: 'Multi-head mode' });
    await multiHead.click();
    await expect(report).toContainText('Build the model to compare.', { timeout: 90_000 });
    expect(await build3DModel(page)).toBeTruthy();
    await expect(report).toContainText('ΔE without → with marks');
    await slider.focus();
    await page.keyboard.press('Home');
    await expect(report).toContainText('Build the model to compare.', { timeout: 90_000 });

    // Per-region stacks and Multi-head use the marks without Enhanced color matching.
    await page.getByTestId('autopaint-enhanced-color-match').click();
    await expect(ignored).toHaveCount(0);
    await multiHead.click();
    await expect(ignored).toBeVisible();
    await page.getByRole('switch', { name: 'Per-region stacks' }).click();
    await expect(ignored).toHaveCount(0);
});

test('@smoke Compare lists the marks, and a kept result leaves them on the image', async ({
    page,
}) => {
    const timeout = 90_000;
    await openImage(page);
    await openAutoPaintTab(page);
    await importFilamentProfile(page, FOUR_COLOR_PROFILE_PATH);
    await expect(page.getByTestId('autopaint-results')).toBeVisible({ timeout });
    expect(await build3DModel(page, { timeout })).toBeTruthy();
    await page.getByTestId('keep-result').click();
    await expect(page.getByTestId('keep-result')).toHaveText('Kept', { timeout });

    await page.getByTestId('autopaint-important-area').getByRole('button').click();
    await page.getByTestId('touchup-size').fill('8');
    await drag(page, SIZE, [30, 8], [30, 10]);
    await expect(undoButton(page)).toHaveAttribute('title', 'Undo Important area');
    await openAutoPaintTab(page);
    const report = page.getByTestId('autopaint-results-important-area');
    await expect(report).toContainText('Rest of the picture', { timeout });
    await page.getByTestId('autopaint-important-area').getByRole('slider').focus();
    await page.keyboard.press('End');
    await expect(report).toContainText('Rest of the picture', { timeout });
    expect(await build3DModel(page, { timeout })).toBeTruthy();
    await page.getByTestId('preview-view-compare').click();
    // Marks change no pixels, so both results are of the same image.
    await expect(page.getByTestId('compare-other-image')).toHaveCount(0);
    const rows = page.getByTestId('compare-settings').locator('tbody tr');
    await expect(rows).toHaveText([/Important area\s*Off\s*90%/], { timeout });

    // Using the kept one puts its strength back, but the marks stay with the image.
    const builds = await buildHistoryCount(page);
    await page.getByTestId('compare-use').click();
    await waitForBuildAfter(page, builds, { timeout });
    await expect(page.getByTestId('restored-result')).toBeVisible();
    await expect(page.getByTestId('autopaint-important-area')).toContainText('50%');
    await page.getByTestId('preview-view-compare').click();
    await expect(rows).toHaveText([/Important area\s*Off\s*50%/], { timeout });
});

test('@smoke a build is outdated when only its plan without the marks changes', async ({
    page,
}) => {
    const timeout = 90_000;
    await openImage(page);
    // Fast and Balanced find the same plan with the marks here, and another one without them,
    // which Per-region stacks print.
    await uploadRectsPng(page, 'plain.png', 60, 40, [
        [0, 0, 20, 20, '#99cc88'],
        [20, 0, 20, 20, '#668833'],
        [40, 0, 20, 20, '#443322'],
        [0, 20, 20, 20, '#557733'],
        [20, 20, 20, 20, '#22ee66'],
        [40, 20, 20, 20, '#333311'],
    ]);
    await expect.poll(async () => (await swatchTitles(page)).length).toBe(6);
    await page.keyboard.press('m');
    await page.getByTestId('touchup-size').fill('8');
    await drag(page, SIZE, [9, 8], [9, 10]);
    await expect(undoButton(page)).toHaveAttribute('title', 'Undo Important area');

    await openAutoPaintTab(page);
    await importFilamentProfile(page, filamentProfilePath('8_Colors.kapp'));
    await chooseDetail(page, 'Closest colors');
    await setSwitchState(page, 'autopaint-region-stacks', true);
    await expect(page.locator('#optimizer-algorithm')).toHaveText('Balanced');
    const chooseAlgorithm = async (name: string) => {
        await page.locator('#optimizer-algorithm').click();
        await page.getByRole('option', { name }).click();
    };
    const button = page.getByTestId('build-3d-model');
    const changes = page.getByTestId('model-outdated-changes');
    expect(await build3DModel(page, { timeout })).toBeTruthy();
    await expect(button).toHaveText('Rebuild', { timeout });
    await expect(changes).toHaveCount(0);

    await chooseAlgorithm('Fast');
    // Rebuild is only offered once the new plan is there.
    await expect(page.getByTestId('model-outdated-rebuild')).toBeEnabled({ timeout });
    await expect(changes).toHaveText('Algorithm');
    await chooseAlgorithm('Balanced');
    await expect(changes).toHaveCount(0, { timeout });
});

test.describe('on a phone', () => {
    test.use({ viewport: { width: 375, height: 800 }, hasTouch: true, isMobile: true });

    test('@smoke a finger marks the image, and every option fits the row', async ({ page }) => {
        await openImage(page);
        // Narrow toolbars keep it in the More tools menu.
        await page.getByRole('button', { name: 'More tools', exact: true }).tap();
        await mark(page).tap();
        const options = page.getByTestId('touchup-options');
        const box = (await options.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(375);
        const heights = await options.evaluate((row) =>
            ['[role="group"]', 'input', '[data-testid="mark-clear"]'].map(
                (selector) => row.querySelector(selector)!.getBoundingClientRect().height
            )
        );
        expect(new Set(heights)).toEqual(new Set([32]));

        const preview = (await page.getByTestId('canvas-preview').boundingBox())!;
        await page.touchscreen.tap(preview.x + preview.width / 2, preview.y + preview.height / 2);
        await expect(page.getByTestId('mark-clear')).toBeEnabled();
        await undoButton(page).tap();
        await expect(page.getByTestId('mark-clear')).toBeDisabled();
    });
});
