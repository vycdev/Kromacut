import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { decodeImageBytes } from '../../cli/image';
import { decodeProject } from '../../src/lib/projectFile';
import { uploadRectsPng } from './helpers/testImages';
import {
    canvasSize,
    chooseProjectAction,
    collectPageErrors,
    fittedImage,
    redoButton,
    swatchTitles,
    undoButton,
} from './helpers/workspace';

const preset = (page: Page, id: string) => page.getByTestId(`style-preset-${id}`);
const apply = (page: Page) => page.getByRole('button', { name: 'Apply adjustments', exact: true });
// Dedither has a Strength too, in another card.
const strength = (page: Page) =>
    page
        .getByRole('group', { name: 'Style', exact: true })
        .locator('..')
        .getByRole('spinbutton', { name: 'Strength value', exact: true });

/** The RGBA shown in the middle of each 10px column of the fitted 40×40 image. */
async function columns(page: Page) {
    const { scale, left, top } = await fittedImage(page, 40, 40);
    return page.getByTestId('canvas-preview').evaluate(
        (el, { scale, left, top }) => {
            const canvas = el.querySelector('canvas')!;
            const ctx = canvas.getContext('2d')!;
            const dpr = canvas.width / canvas.clientWidth;
            return [5, 15, 25, 35].map((x) =>
                [
                    ...ctx.getImageData((left + x * scale) * dpr, (top + 20 * scale) * dpr, 1, 1)
                        .data,
                ].join()
            );
        },
        { scale, left, top }
    );
}

/** Red, a mid blue, near white, and a transparent column. */
const uploadColumns = async (page: Page) => {
    await uploadRectsPng(page, 'columns.png', 40, 40, [
        [0, 0, 10, 40, '#C02020'],
        [10, 0, 10, 40, '#3060A0'],
        [20, 0, 10, 40, '#F0F0F0'],
    ]);
    await expect(canvasSize(page, '40 × 40 px')).toBeVisible();
    await expect(preset(page, 'sepia')).toBeEnabled();
};
const PLAIN = ['192,32,32,255', '48,96,160,255', '240,240,240,255', '0,0,0,0'];

const isGray = (pixel: string) => {
    const [r, g, b] = pixel.split(',');
    return r === g && g === b;
};

test('@smoke a style previews live, applies as one undo step and clicks off again', async ({
    page,
}) => {
    const errors = collectPageErrors(page);
    await page.goto('/app');
    await uploadColumns(page);
    expect(await columns(page)).toEqual(PLAIN);
    await expect(strength(page)).toHaveCount(0);

    await preset(page, 'blackAndWhite').click();
    await expect(preset(page, 'blackAndWhite')).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(async () => (await columns(page)).every(isGray)).toBe(true);
    // The transparent column stays transparent.
    expect((await columns(page))[3]).toBe('0,0,0,0');

    // The same style again turns it off.
    await preset(page, 'blackAndWhite').click();
    await expect.poll(() => columns(page)).toEqual(PLAIN);
    await expect(apply(page)).toBeDisabled();

    await preset(page, 'sepia').click();
    await expect.poll(() => columns(page)).not.toEqual(PLAIN);
    const full = await columns(page);
    await strength(page).fill('40');
    await strength(page).press('Enter');
    await expect.poll(() => columns(page)).not.toEqual(full);
    const preview = await columns(page);

    // Apply keeps the previewed pixels and turns the style off, as one step.
    await apply(page).click();
    await expect(apply(page)).toBeDisabled();
    await expect(preset(page, 'sepia')).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(() => columns(page)).toEqual(preview);
    const pending = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download image', exact: true }).click();
    await page.getByRole('button', { name: 'Download PNG', exact: true }).click();
    const png = decodeImageBytes(await readFile((await (await pending).path())!));
    const downloaded = [5, 15, 25, 35].map((x) => {
        const at = (20 * png.width + x) * 4;
        return png.data.slice(at, at + 4).join();
    });
    expect(downloaded).toEqual(preview);
    await undoButton(page).click();
    await expect.poll(() => columns(page)).toEqual(PLAIN);
    await expect(undoButton(page)).toBeDisabled();
    await redoButton(page).click();
    await expect.poll(() => columns(page)).toEqual(preview);
    expect(errors).toEqual([]);
});

test('@smoke the two colors are picked, swapped and remembered', async ({ page }) => {
    await page.goto('/app');
    await uploadRectsPng(page, 'ends.png', 40, 40, [
        [0, 0, 20, 40, '#000000'],
        [20, 0, 20, 40, '#FFFFFF'],
    ]);
    await expect(preset(page, 'twoColors')).toBeEnabled();
    await preset(page, 'twoColors').click();
    for (const [id, hex] of [
        ['style-dark', '#123'], // shorthand counts once the picker closes
        ['style-light', '#F0E0D0'],
    ]) {
        await page.getByTestId(id).click();
        await page.getByTestId(`${id}-hex`).fill(hex);
        await page.keyboard.press('Escape');
    }
    const dark = '17,34,51,255';
    const light = '240,224,208,255';
    await expect.poll(() => columns(page)).toEqual([dark, dark, light, light]);
    await page.getByTestId('style-swap').click();
    await expect.poll(() => columns(page)).toEqual([light, light, dark, dark]);

    await apply(page).click();
    await expect(page.getByTestId('style-swap')).toHaveCount(0);
    await preset(page, 'twoColors').click();
    await expect(page.getByTestId('style-dark')).toHaveAccessibleName(/#f0e0d0/i);
    await expect(page.getByTestId('style-light')).toHaveAccessibleName(/#112233/i);
});

test('@smoke a saved project replays applied styles and keeps the one being previewed', async ({
    page,
}) => {
    await page.goto('/app');
    await uploadColumns(page);
    await preset(page, 'warm').click();
    await strength(page).fill('70');
    await strength(page).press('Enter');
    await apply(page).click();
    await expect(apply(page)).toBeDisabled();
    const warm = await columns(page);
    const warmSwatches = await swatchTitles(page);
    expect(warm).not.toEqual(PLAIN);
    await preset(page, 'cool').click();
    await expect.poll(() => columns(page)).not.toEqual(warm);
    const cool = await columns(page);

    const pending = page.waitForEvent('download');
    await chooseProjectAction(page, 'Save project');
    const bytes = await readFile((await (await pending).path())!);
    const stored = await decodeProject(new Blob([new Uint8Array(bytes)]));
    expect(stored.state.adjustments['style.cool']).toBe(100);
    expect(stored.history?.current).toMatchObject({
        op: { type: 'adjust', adjustments: { 'style.warm': 70 } },
    });

    await page.reload();
    await page
        .getByTestId('project-file-input')
        .setInputFiles({ name: 'styles.kproj', mimeType: 'application/zip', buffer: bytes });
    const dialog = page.getByRole('dialog', { name: 'Open project' });
    await expect
        .poll(async () => (await dialog.isVisible()) || (await preset(page, 'cool').isEnabled()))
        .toBe(true);
    if (await dialog.isVisible())
        await dialog.getByRole('button', { name: 'Open project', exact: true }).click();
    await expect(preset(page, 'cool')).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => columns(page)).toEqual(cool);
    await preset(page, 'cool').click();
    await expect.poll(() => columns(page)).toEqual(warm);

    // Undo and redo run the saved step again.
    await undoButton(page).click();
    await expect.poll(() => columns(page)).toEqual(PLAIN);
    await redoButton(page).click();
    await expect.poll(() => columns(page)).toEqual(warm);
    expect(await swatchTitles(page)).toEqual(warmSwatches);
    await expect(page.getByTestId('history-notice')).toHaveCount(0);
});
