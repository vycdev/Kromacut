import { expect, test, type Page } from '@playwright/test';
import { openWithSample } from './helpers/sampleImage';
import { uploadRectsPng } from './helpers/testImages';
import { currentSize, fittedImage } from './helpers/workspace';

const colorCount = (page: Page) =>
    page.getByTitle('Number of opaque color swatches (transparent excluded)', { exact: true });

/** Each swatch's tooltip: hex, alpha, and pixel count, in display order. */
const swatchTitles = (page: Page, testId: 'swatch-grid' | 'swatch-list' = 'swatch-grid') =>
    page
        .getByTestId(testId)
        .locator('button')
        .evaluateAll((buttons) => buttons.map((b) => b.getAttribute('title') ?? ''));

/** Client point at the center of image pixel (x, y) on the fitted, unzoomed 2D canvas. */
async function imagePoint(page: Page, x: number, y: number) {
    const { box, scale, left, top } = await fittedImage(page, 40, 10);
    return { x: box.x + left + (x + 0.5) * scale, y: box.y + top + (y + 0.5) * scale };
}

/** RGBA shown on the 2D canvas at image pixel (x, y). */
async function shownPixel(page: Page, x: number, y: number) {
    const point = await imagePoint(page, x, y);
    return page.getByTestId('canvas-preview').evaluate(
        (el, { px, py }) => {
            const canvas = el.querySelector('canvas')!;
            const rect = canvas.getBoundingClientRect();
            const dpr = canvas.width / rect.width;
            const data = canvas
                .getContext('2d')!
                .getImageData(
                    Math.floor((px - rect.left) * dpr),
                    Math.floor((py - rect.top) * dpr),
                    1,
                    1
                ).data;
            return [...data];
        },
        { px: point.x, py: point.y }
    );
}

/** Every pixel of the 40×10 image as shown on the 2D canvas, row by row. */
async function shownImage(page: Page) {
    const { scale, left, top } = await fittedImage(page, 40, 10);
    return page.getByTestId('canvas-preview').evaluate(
        (el, { left, top, scale }) => {
            const canvas = el.querySelector('canvas')!;
            const dpr = canvas.width / canvas.getBoundingClientRect().width;
            const ctx = canvas.getContext('2d')!;
            const rows: string[] = [];
            for (let y = 0; y < 10; y++) {
                const row: string[] = [];
                for (let x = 0; x < 40; x++) {
                    const px = Math.floor((left + (x + 0.5) * scale) * dpr);
                    const py = Math.floor((top + (y + 0.5) * scale) * dpr);
                    row.push([...ctx.getImageData(px, py, 1, 1).data].join(','));
                }
                rows.push(row.join(' '));
            }
            return rows;
        },
        { left, top, scale }
    );
}

/** The red region at (5, 5) is shown darkened to about a third of its brightness. */
async function isDimRed(page: Page) {
    const [r, g, b, a] = await shownPixel(page, 5, 5);
    return r > 60 && r < 95 && g === 0 && b === 0 && a === 255;
}

test('@smoke Pick a color from the image, see where it is, and merge it into a touching color', async ({
    page,
}) => {
    await openWithSample(page);
    await uploadMergeFixture(page);
    await expect(currentSize(page)).toContainText('40 × 10');
    await expect(colorCount(page)).toHaveText('6');
    const before = await swatchTitles(page);
    const pixelsBefore = await shownImage(page);
    expect(before).toEqual([
        '#ff0000  alpha:255  count:200',
        '#0000ff  alpha:255  count:120',
        '#00ff00  alpha:255  count:20',
        '#800000  alpha:255  count:20',
        '#ffff00  alpha:128  count:20',
        '#ffffff  alpha:255  count:20',
    ]);
    const grid = page.getByTestId('swatch-grid');

    // Hovering a swatch dims every other color on the canvas; the hovered color stays exact.
    await expect.poll(() => shownPixel(page, 5, 5)).toEqual([255, 0, 0, 255]);
    await grid.getByTitle(/^#0000ff /).hover();
    await expect.poll(() => isDimRed(page)).toBe(true);
    expect(await shownPixel(page, 25, 5)).toEqual([0, 0, 255, 255]);
    await page.mouse.move(0, 0);
    await expect.poll(() => shownPixel(page, 5, 5)).toEqual([255, 0, 0, 255]);

    // Pick from image selects the clicked pixel's swatch and opens its popover; Escape leaves it.
    const pick = page.getByTestId('swatch-pick-from-image');
    await pick.click();
    await expect(page.getByTestId('swatch-canvas-caption')).toHaveText(
        'Click the image to select its color · Esc to exit'
    );
    await page.keyboard.press('Escape');
    await expect(pick).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId('swatch-canvas-caption')).toHaveCount(0);
    await pick.click();
    const blur = await imagePoint(page, 20, 5);
    await page.mouse.click(blur.x, blur.y);
    await expect(grid.getByTitle(/^#800000 /)).toHaveAttribute('aria-expanded', 'true');
    const popover = page.getByTestId('swatch-merge-popover');
    await expect(popover).toContainText('#800000');
    await expect(popover.getByText('5.0% of the image')).toHaveAttribute('title', '20 px');
    // While selected, the rest of the image is dimmed.
    await expect.poll(() => isDimRed(page)).toBe(true);

    // One list, no color twice; both regions the blur tone sits between are marked.
    const targets = popover.getByTestId('merge-suggestions').getByTestId('merge-target');
    const colors = await targets.evaluateAll((b) => b.map((x) => x.getAttribute('data-color')));
    expect(new Set(colors).size).toBe(colors.length);
    const touching = targets.filter({ hasText: 'Touching it in the image' });
    await expect(touching).toHaveCount(2);
    expect(await touching.evaluateAll((b) => b.map((x) => x.getAttribute('data-color')))).toEqual(
        expect.arrayContaining(['#ff0000', '#0000ff'])
    );
    await expect(page.getByTestId('merge-apply')).toBeDisabled();

    // Choosing a target previews the merge live, with a before/after inset, without applying it.
    await targets.and(popover.locator('[data-color="#0000ff"]')).click();
    await expect(page.getByTestId('swatch-canvas-caption')).toHaveText(
        'Live preview: #800000 → #0000ff · not applied yet'
    );
    await expect(page.getByTestId('swatch-merge-inset')).toBeVisible();
    await expect.poll(() => shownPixel(page, 20, 5)).toEqual([0, 0, 255, 255]);
    expect(await shownPixel(page, 5, 5)).toEqual([255, 0, 0, 255]);
    expect(await swatchTitles(page)).toEqual(before);

    // Merge: only the blur tone's pixels move, the count drops by one, and nothing else changes,
    // including the semi-transparent yellow's alpha.
    await page.getByTestId('merge-apply').click();
    await expect(colorCount(page)).toHaveText('5');
    await expect(popover).toHaveCount(0);
    // Focus stays in the card while the colors are recounted.
    await expect(page.getByTestId('swatch-panel')).toBeFocused();
    await expect
        .poll(() => swatchTitles(page))
        .toEqual([
            '#ff0000  alpha:255  count:200',
            '#0000ff  alpha:255  count:140',
            '#00ff00  alpha:255  count:20',
            '#ffff00  alpha:128  count:20',
            '#ffffff  alpha:255  count:20',
        ]);

    // Exactly the blur column turned blue; every other pixel is where and what it was.
    const blue = '0,0,255,255';
    const expected = pixelsBefore.map((row) =>
        row
            .split(' ')
            .map((px, x) => (x === 20 || x === 21 ? blue : px))
            .join(' ')
    );
    await page.mouse.move(0, 0);
    await expect.poll(() => shownImage(page)).toEqual(expected);

    // One Undo step restores the image exactly, pixel for pixel; Redo merges again.
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(colorCount(page)).toHaveText('6');
    await expect.poll(() => swatchTitles(page)).toEqual(before);
    await expect.poll(() => shownImage(page)).toEqual(pixelsBefore);
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(colorCount(page)).toHaveText('5');
});

test('@smoke The merge popover works in the list view and keeps Recolor', async ({ page }) => {
    await openWithSample(page);
    await uploadMergeFixture(page);
    await expect(currentSize(page)).toContainText('40 × 10');
    await page.getByRole('button', { name: 'List view', exact: true }).click();
    const row = page.getByTestId('swatch-list').getByTitle(/^#ffffff /);
    await row.click();
    const popover = page.getByTestId('swatch-merge-popover');
    await expect(popover).toContainText('#ffffff');
    // The four closest colors are listed; the one touching white is among them.
    await expect(popover.getByTestId('merge-suggestions').getByTestId('merge-target')).toHaveCount(
        4
    );
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await popover.getByRole('button', { name: 'Copy #ffffff', exact: true }).click();
    await expect(popover.getByRole('status')).toHaveText('Copied');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('#ffffff');

    // Escape closes the popover and returns focus to the color it opened from.
    await page.keyboard.press('Escape');
    await expect(popover).toHaveCount(0);
    await expect(row).toBeFocused();
    await row.click();
    await expect(popover).toBeVisible();

    // A canvas click picks any target, even one neither row suggests: here the
    // semi-transparent yellow, which the alpha difference keeps out of the closest four.
    const suggested = await popover
        .getByTestId('merge-target')
        .evaluateAll((b) => b.map((x) => x.getAttribute('data-color')));
    expect(suggested).not.toContain('#ffff0080');
    const yellow = await imagePoint(page, 34, 2);
    await page.mouse.click(yellow.x, yellow.y);
    await expect(popover.getByRole('region', { name: 'Picked from the image' })).toContainText(
        '#ffff0080'
    );
    await expect(page.getByTestId('merge-apply')).toHaveText('Merge into #ffff0080');

    // The merged pixels take the target's alpha, and one Undo brings white back.
    const titles = await swatchTitles(page, 'swatch-list');
    await page.getByTestId('merge-apply').click();
    await expect
        .poll(() => swatchTitles(page, 'swatch-list'))
        .toEqual([
            '#ff0000  alpha:255  count:200',
            '#0000ff  alpha:255  count:120',
            '#ffff00  alpha:128  count:40',
            '#00ff00  alpha:255  count:20',
            '#800000  alpha:255  count:20',
        ]);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect.poll(() => swatchTitles(page, 'swatch-list')).toEqual(titles);
    await row.click();
    await expect(popover).toBeVisible();

    // Recolor… opens today's color picker.
    await popover.getByRole('button', { name: 'Recolor…', exact: true }).click();
    const picker = page.getByRole('dialog', { name: 'Edit swatch color' });
    await expect(picker).toBeVisible();
    // Focus moves into the picker, so Escape closes it, and comes back to the swatch.
    await expect(picker).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(picker).toHaveCount(0);
    await expect(row).toBeFocused();
    await expect(popover).toHaveCount(0);

    // Recolor → Apply with alpha 0 cuts white out: one fewer opaque color, 20 transparent
    // pixels, and one Undo step back.
    const titles2 = await swatchTitles(page, 'swatch-list');
    await row.click();
    await popover.getByRole('button', { name: 'Recolor…', exact: true }).click();
    await picker.getByPlaceholder('#RRGGBBAA').fill('#00000000');
    await picker.getByRole('button', { name: 'Apply', exact: true }).click();
    await expect(colorCount(page)).toHaveText('5');
    await expect(page.getByTestId('swatch-panel')).toBeFocused();
    await expect
        .poll(() => swatchTitles(page, 'swatch-list'))
        .toEqual([
            '#ff0000  alpha:255  count:200',
            '#0000ff  alpha:255  count:120',
            '#00ff00  alpha:255  count:20',
            '#800000  alpha:255  count:20',
            '#ffff00  alpha:128  count:20',
            '#000000 (transparent)  alpha:0  count:20',
        ]);

    // A color typed without alpha fills the transparent pixels.
    await page
        .getByTestId('swatch-list')
        .getByTitle(/transparent/)
        .click();
    await popover.getByRole('button', { name: 'Recolor…', exact: true }).click();
    await picker.getByPlaceholder('#RRGGBBAA').fill('#123456');
    await picker.getByRole('button', { name: 'Apply', exact: true }).click();
    await expect
        .poll(() => swatchTitles(page, 'swatch-list'))
        .toContain('#123456  alpha:255  count:20');
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(colorCount(page)).toHaveText('5');
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(colorCount(page)).toHaveText('6');
    await expect.poll(() => swatchTitles(page, 'swatch-list')).toEqual(titles2);
});

test('@smoke Several colors merge into the one that is kept, as one Undo step', async ({
    page,
}) => {
    await openWithSample(page);
    await uploadMergeFixture(page);
    await expect(colorCount(page)).toHaveText('6');
    const before = await swatchTitles(page);
    const grid = page.getByTestId('swatch-grid');
    const several = page.getByTestId('swatch-merge-several');
    const group = page.getByTestId('swatch-merge-group');
    const apply = page.getByTestId('merge-several-apply');

    // The button starts it for touch: plain clicks add and remove colors.
    await several.click();
    await expect(apply).toBeDisabled();
    await grid.getByTitle(/^#0000ff /).click();
    await grid.getByTitle(/^#ffffff /).click();
    await expect(apply).toHaveText('Merge into #0000ff');
    await grid.getByTitle(/^#ffffff /).click();
    await grid.getByTitle(/^#ff0000 /).click();
    await expect(grid.getByTitle(/^#ff0000 /)).toHaveAttribute('aria-pressed', 'true');
    // The most used color is kept unless another is chosen, and the image previews it.
    await expect(apply).toHaveText('Merge into #ff0000');
    await expect.poll(() => shownPixel(page, 25, 5)).toEqual([255, 0, 0, 255]);
    await page.keyboard.press('Escape');
    await expect(group).toHaveCount(0);
    // A tooltip takes the title of its swatch while it shows.
    await expect.poll(() => swatchTitles(page)).toEqual(before);

    // From a color's open popover, Ctrl-click adds to it; Shift-click takes the range.
    await grid.getByTitle(/^#0000ff /).click();
    await expect(page.getByTestId('swatch-merge-popover')).toBeVisible();
    await grid.getByTitle(/^#00ff00 /).click({ modifiers: ['ControlOrMeta'] });
    await expect(page.getByTestId('swatch-merge-popover')).toHaveCount(0);
    await grid.getByTitle(/^#ffff00 /).click({ modifiers: ['Shift'] });
    await expect(group.getByTestId('merge-keep')).toHaveCount(4);
    await group.getByRole('button', { name: '#00ff00', exact: true }).click();
    await expect(apply).toHaveText('Merge into #00ff00');
    await apply.click();
    await expect(colorCount(page)).toHaveText('3');
    await expect
        .poll(() => swatchTitles(page))
        .toEqual([
            '#ff0000  alpha:255  count:200',
            '#00ff00  alpha:255  count:180',
            '#ffffff  alpha:255  count:20',
        ]);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect.poll(() => swatchTitles(page)).toEqual(before);
});

test('@smoke the colors to keep stay under the pointer at the end of the sidebar', async ({
    page,
}) => {
    await openWithSample(page);
    await uploadMergeFixture(page);
    await expect(colorCount(page)).toHaveText('6');
    const grid = page.getByTestId('swatch-grid');
    await page.getByTestId('swatch-merge-several').click();
    await grid.getByTitle(/^#0000ff /).click();
    await grid.getByTitle(/^#00ff00 /).click();
    // Scrolled to the end with the readout open, so closing it moves everything above it. Not with
    // hover(), which scrolls the sidebar itself when it has to try again.
    const sidebar = page.getByTestId('workspace-sidebar');
    const toEnd = () => sidebar.evaluate((el) => (el.scrollTop = el.scrollHeight));
    const readout = page.getByTestId('swatch-readout');
    await toEnd();
    await page.mouse.move(700, 20);
    await expect(readout).toHaveCount(0);
    const swatch = (await grid.getByTitle(/^#00ff00 /).boundingBox())!;
    // Near its top: the swatch moves up under the pointer as the sidebar scrolls on.
    await page.mouse.move(swatch.x + swatch.width / 2, swatch.y + 3);
    await expect(readout).toBeVisible();
    await toEnd();
    await expect(readout).toBeVisible();
    const keep = page.getByTestId('merge-keep').last();
    const box = (await keep.boundingBox())!;
    await page.mouse.move(box.x + 14, box.y + 14, { steps: 4 });
    await expect(grid.locator(':hover')).toHaveCount(0);
    expect((await keep.boundingBox())!.y).toBe(box.y);
    await page.mouse.down();
    await page.mouse.up();
    await expect(page.getByTestId('merge-several-apply')).toHaveText('Merge into #00ff00');
});

/**
 * 40×10: red 200 px, a dark red "blur" column of 20 px between red and blue, blue 120,
 * semi-transparent yellow 20 (alpha 128; 0/255 channels survive premultiplication), green 20,
 * white 20.
 */
async function uploadMergeFixture(page: Page) {
    await uploadRectsPng(page, 'merge.png', 40, 10, [
        [0, 0, 20, 10, 'rgb(255, 0, 0)'],
        [20, 0, 2, 10, 'rgb(128, 0, 0)'],
        [22, 0, 12, 10, 'rgb(0, 0, 255)'],
        [34, 0, 2, 10, 'rgba(255, 255, 0, 0.5)'],
        [36, 0, 2, 10, 'rgb(0, 255, 0)'],
        [38, 0, 2, 10, 'rgb(255, 255, 255)'],
    ]);
}
