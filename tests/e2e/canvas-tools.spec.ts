import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { storedImageSession } from './helpers/appStorage';
import { uploadRectsPng } from './helpers/testImages';
import {
    canvasSize,
    chooseProjectAction,
    fittedImage,
    initAppStorage,
    nudgeAdjustment,
    openAutoPaintTab,
    redoButton,
    resizeToHalf,
    swatchTitles,
    undoButton,
} from './helpers/workspace';

const crop = (page: Page) => page.getByRole('button', { name: 'Crop', exact: true });
const compare = (page: Page) => page.getByTestId('canvas-compare');
const rows = (page: Page) => page.getByRole('dialog', { name: 'History' }).getByRole('button');

/** RGBA shown at image pixel (x, y) of a fitted image. */
async function shownPixel(page: Page, size: [number, number], x: number, y: number) {
    const { scale, left, top } = await fittedImage(page, ...size);
    return page.getByTestId('canvas-preview').evaluate(
        (el, { px, py }) => {
            const canvas = el.querySelector('canvas')!;
            const dpr = canvas.width / canvas.clientWidth;
            return [...canvas.getContext('2d')!.getImageData(px * dpr, py * dpr, 1, 1).data];
        },
        { px: left + (x + 0.5) * scale, py: top + (y + 0.5) * scale }
    );
}

test.beforeEach(async ({ page }) => {
    await initAppStorage(page, {
        onceKey: 'canvas-tools-test',
        storage: { 'kromacut.language.v1': 'en' },
    });
    // Counts decodes, which holding the compare button must not repeat.
    await page.addInitScript(() => {
        const counts = Object.assign(window, { decodes: 0 });
        const bitmap = window.createImageBitmap.bind(window);
        window.createImageBitmap = ((...args: Parameters<typeof createImageBitmap>) => {
            counts.decodes++;
            return bitmap(...args);
        }) as typeof createImageBitmap;
    });
    await page.goto('/app');
    await uploadRectsPng(page, 'view.png', 60, 40, [
        [0, 0, 36, 40, '#202020'],
        [36, 0, 24, 40, '#d8d8d8'],
    ]);
    await expect(canvasSize(page)).toHaveText('60 × 40 px');
});

test('@smoke the history list names every step and jumps back and forward', async ({ page }) => {
    await page.keyboard.press('b');
    const canvas = (await page.getByTestId('canvas-preview').boundingBox())!;
    let painted = await swatchTitles(page);
    for (const offset of [-60, 0, 60]) {
        await page.mouse.click(
            canvas.x + canvas.width / 2 + offset,
            canvas.y + canvas.height / 2 + offset
        );
        // Saved as a step, and its colors counted.
        await expect.poll(() => swatchTitles(page)).not.toEqual(painted);
        await expect.poll(async () => (await swatchTitles(page)).length).toBe(3);
        painted = await swatchTitles(page);
        await expect(undoButton(page)).toHaveAttribute('title', 'Undo Brush stroke');
    }
    await page.keyboard.press('Escape');
    await resizeToHalf(page);
    await expect(canvasSize(page)).toHaveText('30 × 20 px');
    await expect(undoButton(page)).toHaveAttribute('title', 'Undo Resize');

    await page.getByTestId('history-menu').click();
    await expect(rows(page)).toHaveText([
        'Opened view.png',
        '3 brush strokes',
        'Resized to 30 × 20now',
    ]);
    // Four steps back in one go: the strokes and the resize become redo steps.
    await rows(page).first().click();
    await expect(canvasSize(page)).toHaveText('60 × 40 px');
    await expect(rows(page)).toHaveText([
        'Opened view.pngnow',
        '3 brush strokes',
        'Resized to 30 × 20',
    ]);
    await expect(undoButton(page)).toBeDisabled();
    await expect(redoButton(page)).toHaveAttribute('title', 'Redo Brush stroke');
    await rows(page).nth(1).click();
    await expect.poll(() => swatchTitles(page)).toEqual(painted);
    await rows(page).nth(2).click();
    await expect(canvasSize(page)).toHaveText('30 × 20 px');
    await expect(redoButton(page)).toBeDisabled();
    // Undo still goes one stroke at a time from there.
    await page.keyboard.press('Escape');
    await undoButton(page).click();
    await undoButton(page).click();
    await page.getByTestId('history-menu').click();
    await expect(rows(page)).toHaveText([
        'Opened view.png',
        '2 brush strokesnow',
        '1 brush stroke',
        'Resized to 30 × 20',
    ]);
});

test('@smoke Fill takes similar colors only when asked to', async ({ page }) => {
    await uploadRectsPng(page, 'shades.png', 30, 10, [
        [0, 0, 10, 10, '#3060a0'],
        [10, 0, 10, 10, '#3868a8'],
        [20, 0, 10, 10, '#e0c040'],
    ]);
    await expect(canvasSize(page)).toHaveText('30 × 10 px');
    await page.keyboard.press('g');
    const { scale, left, top } = await fittedImage(page, 30, 10);
    const box = (await page.getByTestId('canvas-preview').boundingBox())!;
    const fill = async () => {
        await page.mouse.click(box.x + left + 5 * scale, box.y + top + 5 * scale);
        await expect(undoButton(page)).toHaveAttribute('title', 'Undo Fill');
    };
    await fill();
    expect(await shownPixel(page, [30, 10], 5, 5)).toEqual([0, 0, 0, 255]);
    expect(await shownPixel(page, [30, 10], 15, 5)).toEqual([0x38, 0x68, 0xa8, 255]);
    await undoButton(page).click();
    await page.getByTestId('touchup-size').fill('10');
    await expect.poll(() => shownPixel(page, [30, 10], 5, 5)).toEqual([0x30, 0x60, 0xa0, 255]);
    await fill();
    expect(await shownPixel(page, [30, 10], 15, 5)).toEqual([0, 0, 0, 255]);
    expect(await shownPixel(page, [30, 10], 25, 5)).toEqual([0xe0, 0xc0, 0x40, 255]);
});

test('@smoke the history list jumps over steps an opened project has not rebuilt', async ({
    page,
}) => {
    await crop(page).click();
    await page.getByTestId('crop-shape-1:1').click();
    await expect(page.getByTestId('crop-size')).toHaveText('40 × 40 px');
    await page.getByRole('button', { name: 'Apply crop', exact: true }).click();
    await expect(canvasSize(page)).toHaveText('40 × 40 px');
    await resizeToHalf(page);
    await expect(canvasSize(page)).toHaveText('20 × 20 px');
    await page.getByTestId('turn-image-menu').click();
    await page.getByTestId('turn-image-rotateRight').click();
    await expect(undoButton(page)).toHaveAttribute('title', 'Undo Rotate right');
    await page.keyboard.press('Escape');
    await resizeToHalf(page);
    await expect(canvasSize(page)).toHaveText('10 × 10 px');
    const saved = page.waitForEvent('download');
    await chooseProjectAction(page, 'Save project');
    const file = await (await saved).path();
    await page.reload();
    await page.getByTestId('project-file-input').setInputFiles({
        name: 'steps.kproj',
        mimeType: 'application/octet-stream',
        buffer: readFileSync(file),
    });
    await page.getByRole('dialog').getByRole('button', { name: 'Open project' }).click();
    await expect(page.getByText('Project opened.')).toBeVisible();

    await page.getByTestId('history-menu').click();
    await expect(rows(page)).toHaveText([
        'Starting image',
        'Cropped to 40 × 40',
        'Resized to 20 × 20',
        'Rotated right',
        'Resized to 10 × 10now',
    ]);
    await rows(page).nth(0).click();
    await expect(canvasSize(page)).toHaveText('60 × 40 px');
    await rows(page).nth(2).click();
    await expect(canvasSize(page)).toHaveText('20 × 20 px');
    await rows(page).nth(1).click();
    await expect(canvasSize(page)).toHaveText('40 × 40 px');
    await expect(page.getByTestId('history-notice')).toHaveCount(0);
});

test('@smoke quick clicks on Rotate and Flip all count, and Original turns with the image', async ({
    page,
}) => {
    const dark = [32, 32, 32, 255];
    const light = [216, 216, 216, 255];
    await page.getByTestId('turn-image-menu').click();
    await page.getByTestId('turn-image-rotateRight').dblclick();
    await page.getByTestId('turn-image-rotateRight').click();
    // Three quarter turns: the dark left side is at the bottom.
    await page.keyboard.press('Escape');
    await expect(canvasSize(page)).toHaveText('40 × 60 px');
    await page.getByTestId('history-menu').click();
    await expect(rows(page)).toHaveText([
        'Opened view.png',
        'Rotated right',
        'Rotated right',
        'Rotated rightnow',
    ]);
    await page.keyboard.press('Escape');
    // The menu gives the focus back to its button once it has closed.
    await expect(page.getByTestId('history-menu')).toBeFocused();
    await expect.poll(() => shownPixel(page, [40, 60], 5, 55)).toEqual(dark);
    await expect.poll(() => shownPixel(page, [40, 60], 5, 5)).toEqual(light);
    await compare(page).focus();
    await page.keyboard.down('Enter');
    await expect(compare(page)).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => shownPixel(page, [40, 60], 5, 55)).toEqual(dark);
    await expect.poll(() => shownPixel(page, [40, 60], 5, 5)).toEqual(light);
    await page.keyboard.up('Enter');
});

test('@smoke text is placed in the chosen font, even when that is still loading', async ({
    page,
}) => {
    await page.route('**/fonts/source-serif-4*', async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        await route.continue();
    });
    const preview = page.getByTestId('canvas-preview');
    const shown = () => preview.evaluate((el) => el.querySelector('canvas')!.toDataURL());
    const place = async () => {
        const box = (await preview.boundingBox())!;
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        await page.keyboard.type('Rg');
        await page.keyboard.press('ControlOrMeta+Enter');
        await expect(undoButton(page)).toHaveAttribute('title', 'Undo Text');
        await page.mouse.move(1, 1);
        return shown();
    };
    const undo = async () => {
        await undoButton(page).click();
        await expect(undoButton(page)).toBeDisabled();
    };
    await page.keyboard.press('t');
    const sans = await place();
    await undo();
    await page.getByTestId('touchup-text-font').click();
    await page.getByRole('option', { name: 'Serif' }).click();
    // The list takes the clicks until it has closed.
    await expect(page.getByTestId('touchup-text-font')).toBeFocused();
    const serif = await place();
    expect(serif).not.toBe(sans);
    await undo();
    // Loaded by now, so this is what the font looks like.
    expect(await place()).toBe(serif);
    await undo();
    await page.getByTestId('touchup-text-bold').click();
    expect(await place()).not.toBe(serif);
});

test('@smoke holding Original shows the opened image and leaves the edits alone', async ({
    page,
}) => {
    const decodes = () => page.evaluate(() => (window as unknown as { decodes: number }).decodes);
    await expect(compare(page)).toHaveCount(0);
    await nudgeAdjustment(page);
    // Live adjustments can be compared too, without decoding anything.
    await expect(compare(page)).toBeVisible();
    await page.getByRole('button', { name: 'Apply adjustments', exact: true }).click();
    await page.getByTestId('touchup-tool-fill').click();
    await page.getByTestId('canvas-preview').click({ position: { x: 300, y: 400 } });
    const edited = [0, 0, 0, 255];
    await expect.poll(() => shownPixel(page, [60, 40], 10, 20)).toEqual(edited);
    // The colors are counted again once the fill is saved.
    await expect.poll(async () => (await swatchTitles(page)).join()).toMatch(/#000000\s+alpha:255/);
    const before = await swatchTitles(page);
    const loaded = await decodes();

    for (let press = 0; press < 2; press++) {
        await compare(page).focus();
        await page.keyboard.down('Enter');
        await expect(compare(page)).toHaveAttribute('aria-pressed', 'true');
        await expect.poll(() => shownPixel(page, [60, 40], 10, 20)).toEqual([32, 32, 32, 255]);
        // Painting is paused, and a download still holds the edits.
        await page.getByTestId('canvas-preview').click({ position: { x: 300, y: 300 } });
        // Long enough to be a hold rather than a click.
        await page.waitForTimeout(350);
        await page.keyboard.up('Enter');
        await expect(page.getByTestId('compare-divider')).toHaveCount(0);
        await expect.poll(() => shownPixel(page, [60, 40], 10, 20)).toEqual(edited);
    }
    // The first press decoded the original once; the second reused it.
    expect(await decodes()).toBe(loaded + 1);
    expect(await swatchTitles(page)).toEqual(before);
});

test('@smoke clicking Original opens a divider between it and the edits', async ({ page }) => {
    const divider = page.getByTestId('compare-divider');
    const [original, edited] = [
        [32, 32, 32, 255],
        [0, 0, 0, 255],
    ];
    await page.keyboard.press('g');
    await page.getByTestId('canvas-preview').click({ position: { x: 300, y: 400 } });
    await expect.poll(() => shownPixel(page, [60, 40], 5, 20)).toEqual(edited);

    // The tool gives way: a click on the canvas could not paint both sides.
    await compare(page).click();
    await expect(divider).toHaveAttribute('aria-valuenow', '50');
    await expect(page.getByTestId('touchup-options')).toHaveCount(0);
    await expect.poll(() => shownPixel(page, [60, 40], 5, 20)).toEqual(original);
    await expect.poll(() => shownPixel(page, [60, 40], 33, 20)).toEqual(edited);

    // Dragged to the right, it uncovers more of the original.
    const box = (await divider.boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 150, y, { steps: 4 });
    await page.mouse.up();
    await expect.poll(() => shownPixel(page, [60, 40], 33, 20)).toEqual(original);
    await expect(undoButton(page)).toHaveAttribute('title', 'Undo Fill');

    await page.keyboard.press('Escape');
    await expect(divider).toHaveCount(0);
    await expect.poll(() => shownPixel(page, [60, 40], 5, 20)).toEqual(edited);
    // Picking a tool closes it too.
    await compare(page).click();
    await expect(divider).toBeVisible();
    await page.keyboard.press('b');
    await expect(divider).toHaveCount(0);
});

test('@smoke the size label names the color and position under the pointer', async ({ page }) => {
    const pixel = page.getByTestId('canvas-pixel');
    await expect(pixel).toBeHidden();
    const canvas = (await page.getByTestId('canvas-preview').boundingBox())!;
    const { scale, left, top } = await fittedImage(page, 60, 40);
    const point = (x: number, y: number) =>
        page.mouse.move(canvas.x + left + (x + 0.5) * scale, canvas.y + top + (y + 0.5) * scale);
    await point(35, 7);
    await expect(pixel).toHaveText('#20202035, 7');
    await point(36, 7);
    await expect(pixel).toHaveText('#d8d8d836, 7');
    // Painting changes the color under a pointer that stays where it is, and Undo brings it back.
    await page.keyboard.press('b');
    await page.mouse.down();
    await page.mouse.up();
    await expect(pixel).toHaveText('#00000036, 7');
    await page.keyboard.press('ControlOrMeta+z');
    await expect(pixel).toHaveText('#d8d8d836, 7');
    // Beside the image there is no pixel to name.
    await point(-3, 7);
    await expect(pixel).toBeHidden();
});

test('@smoke the overview shows while zoomed in and moves the view', async ({ page }) => {
    const map = page.getByTestId('canvas-mini-map');
    /** The color in the middle of the 2D view. */
    const middle = () =>
        page.getByTestId('canvas-preview').evaluate((el) => {
            const canvas = el.querySelector('canvas')!;
            const [x, y] = [canvas.width / 2, canvas.height / 2];
            return [...canvas.getContext('2d')!.getImageData(x, y, 1, 1).data];
        });
    await expect(map).toHaveCount(0);
    for (let step = 0; step < 6; step++)
        await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
    await expect(map).toBeVisible();
    expect(await middle()).toEqual([32, 32, 32, 255]);
    // The frame moves with the pointer, and stops at the image's edge.
    const box = (await map.boundingBox())!;
    const pixel = page.getByTestId('canvas-pixel');
    await page.mouse.move(box.x - 20, box.y);
    await expect(pixel).toBeVisible();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await expect(pixel).toBeHidden();
    await page.mouse.down();
    await page.mouse.move(box.x + box.width + 50, box.y + box.height / 2, { steps: 4 });
    await page.mouse.up();
    expect(await middle()).toEqual([216, 216, 216, 255]);
    for (let step = 0; step < 6; step++) await map.press('ArrowLeft');
    expect(await middle()).toEqual([32, 32, 32, 255]);
    await page.getByTestId('canvas-zoom-fit').click();
    await expect(map).toHaveCount(0);
});

test('@smoke crop shapes keep whole pixels while dragging', async ({ page }) => {
    await crop(page).click();
    const size = page.getByTestId('crop-size');
    await expect(size).toHaveText('60 × 40 px');
    await page.getByTestId('crop-shape-4:3').click();
    await expect(size).toHaveText('53 × 40 px');
    await page.getByTestId('crop-shape-1:1').click();
    await expect(size).toHaveText('40 × 40 px');
    const corner = (await page.locator('.crop-box [data-handle="nw"]').boundingBox())!;
    await page.mouse.move(corner.x + 9, corner.y + 9);
    await page.mouse.down();
    await page.mouse.move(corner.x + 180, corner.y + 90, { steps: 5 });
    await page.mouse.up();
    await expect(size).not.toHaveText('40 × 40 px');
    const [width, height] = (await size.innerText()).match(/\d+/g)!;
    expect(width).toBe(height);
    await page.getByRole('button', { name: 'Apply crop', exact: true }).click();
    await expect(canvasSize(page)).toHaveText(`${width} × ${height} px`);
    await expect(undoButton(page)).toHaveAttribute('title', 'Undo Crop');
});

test('@smoke Trim fits the crop to the visible pixels of a cutout', async ({ page }) => {
    await crop(page).click();
    await expect(page.getByTestId('crop-options')).toBeVisible();
    await expect(page.getByTestId('crop-trim')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await uploadRectsPng(page, 'cutout.png', 60, 40, [[10, 5, 30, 20, '#202020']]);
    await expect(undoButton(page)).toBeDisabled();
    await crop(page).click();
    // A fixed shape gives way, as it could cut into the visible pixels.
    await page.getByTestId('crop-shape-1:1').click();
    await page.getByTestId('crop-trim').click();
    await expect(page.getByTestId('crop-size')).toHaveText('30 × 20 px');
    await expect(page.getByTestId('crop-shape-free')).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Apply crop', exact: true }).click();
    await expect(canvasSize(page)).toHaveText('30 × 20 px');
    await expect.poll(() => shownPixel(page, [30, 20], 0, 0)).toEqual([32, 32, 32, 255]);
    await expect.poll(() => shownPixel(page, [30, 20], 29, 19)).toEqual([32, 32, 32, 255]);
});

test('@smoke the crop size can be typed, and arrow keys move the box', async ({ page }) => {
    await crop(page).click();
    const size = page.getByTestId('crop-size');
    await expect(size).toHaveText('60 × 40 px');
    await page.getByTestId('crop-width').fill('12');
    await page.getByTestId('crop-height').fill('10');
    await page.keyboard.press('Enter');
    await expect(size).toHaveText('12 × 10 px');
    // Centered at x 24 to 36, all dark; seven to the right it takes in seven light columns.
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Shift+ArrowRight');
    await page.getByTestId('crop-shape-1:1').click();
    await page.getByTestId('crop-width').fill('10');
    await expect(size).toHaveText('10 × 10 px');
    await page.getByRole('button', { name: 'Apply crop', exact: true }).click();
    await expect(canvasSize(page)).toHaveText('10 × 10 px');
    // Now from x 32, so four dark columns are left.
    await expect.poll(() => shownPixel(page, [10, 10], 3, 5)).toEqual([32, 32, 32, 255]);
    expect(await shownPixel(page, [10, 10], 4, 5)).toEqual([216, 216, 216, 255]);
});

test('@smoke jumping through the history keeps strokes that are still being saved', async ({
    page,
}) => {
    await resizeToHalf(page);
    await expect(canvasSize(page)).toHaveText('30 × 20 px');
    // Saving the stroke takes long enough to jump before it is a step.
    await page.evaluate(() => {
        const encode = HTMLCanvasElement.prototype.toBlob;
        HTMLCanvasElement.prototype.toBlob = function (...args) {
            setTimeout(() => encode.apply(this, args), 1500);
        };
    });
    await page.keyboard.press('b');
    const canvas = (await page.getByTestId('canvas-preview').boundingBox())!;
    await page.mouse.click(canvas.x + canvas.width / 2, canvas.y + canvas.height / 2);
    await page.getByTestId('history-menu').click();
    await expect(rows(page)).toHaveText(['Opened view.png', 'Resized to 30 × 20now']);
    await rows(page).first().click();
    // Another stroke while the jump waits for the first.
    await page.keyboard.press('Escape');
    await page.mouse.click(canvas.x + canvas.width / 2 + 60, canvas.y + canvas.height / 2);
    await expect(canvasSize(page)).toHaveText('60 × 40 px');
    await page.getByTestId('history-menu').click();
    await expect(rows(page)).toHaveText([
        'Opened view.pngnow',
        'Resized to 30 × 20',
        '2 brush strokes',
    ]);
});

test('@smoke image colors next to the tools are one-click picks', async ({ page }) => {
    const chips = page.getByTestId('touchup-image-color');
    await page.keyboard.press('b');
    // Most used first.
    await expect(chips).toHaveCount(2);
    await expect(chips.nth(0)).toHaveAttribute('title', '#202020');
    await chips.nth(1).click();
    await expect(chips.nth(1)).toHaveAttribute('aria-pressed', 'true');
    const canvas = (await page.getByTestId('canvas-preview').boundingBox())!;
    // The picks must not blink while the colors are counted again.
    await page.evaluate(() => {
        const row = document.querySelector('[data-testid="touchup-options"]')!;
        const counts = Object.assign(window, { emptied: false });
        new MutationObserver(() => {
            if (!row.querySelector('[data-testid="touchup-image-color"]')) counts.emptied = true;
        }).observe(row, { childList: true, subtree: true });
    });
    const [first] = await swatchTitles(page);
    await page.mouse.click(canvas.x + canvas.width / 2, canvas.y + canvas.height / 2);
    await expect(undoButton(page)).toHaveAttribute('title', 'Undo Brush stroke');
    expect(await shownPixel(page, [60, 40], 30, 20)).toEqual([216, 216, 216, 255]);
    await expect.poll(async () => (await swatchTitles(page))[0]).not.toBe(first);
    expect(await page.evaluate(() => (window as unknown as { emptied: boolean }).emptied)).toBe(
        false
    );
    for (const key of ['g', 't']) {
        await page.keyboard.press(key);
        await expect(chips).toHaveCount(2);
    }
    await page.keyboard.press('e');
    await expect(chips).toHaveCount(0);
});

test('@smoke single-key shortcuts pick tools, and stay quiet while typing and in 3D', async ({
    page,
}) => {
    const brush = page.getByTestId('touchup-tool-brush');
    const sizeField = page.getByTestId('touchup-size');
    for (const [key, tool] of [
        ['e', 'eraser'],
        ['g', 'fill'],
        ['i', 'picker'],
        ['r', 'measure'],
        ['b', 'brush'],
    ]) {
        await page.keyboard.press(key);
        await expect(page.getByTestId(`touchup-tool-${tool}`)).toHaveAttribute(
            'aria-pressed',
            'true'
        );
    }
    await page.keyboard.press(']');
    await page.keyboard.press(']');
    await page.keyboard.press('[');
    await expect(sizeField).toHaveValue('5');
    // Typing a size: above the largest, and keys that are shortcuts elsewhere.
    await sizeField.fill('900');
    await expect(sizeField).toHaveValue('64');
    await sizeField.press('e');
    await sizeField.press('[');
    await expect(brush).toHaveAttribute('aria-pressed', 'true');
    await sizeField.fill('12');
    await sizeField.blur();
    await expect(sizeField).toHaveValue('12');

    await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
    await page.keyboard.press('0');
    await expect(page.getByTestId('canvas-zoom-fit')).toBeDisabled();
    const zoomed = async () =>
        Number.parseFloat(await page.getByTestId('canvas-zoom-value').innerText());
    const fitted = await zoomed();
    await page.keyboard.press('+');
    await expect.poll(zoomed).toBeCloseTo(fitted * 1.25, -1);
    // The same key without Shift, on layouts that share it with =.
    await page.keyboard.press('=');
    await page.keyboard.press('-');
    await expect.poll(zoomed).toBeCloseTo(fitted * 1.25, -1);
    await page.keyboard.press('1');
    await expect.poll(zoomed).toBe(100);
    await page.keyboard.press('0');
    await expect.poll(zoomed).toBe(fitted);

    // The list opens with ?, and the keys in it do nothing behind it.
    await page.keyboard.press('?');
    const list = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
    await expect(list).toBeVisible();
    await page.keyboard.press('c');
    await expect(page.getByTestId('crop-options')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(list).toHaveCount(0);
    await page.keyboard.press('c');
    await expect(page.getByTestId('crop-options')).toBeVisible();
    await page.keyboard.press('b');
    await expect(page.getByTestId('crop-options')).toBeVisible();
    await page.keyboard.press('Escape');

    await openAutoPaintTab(page);
    await page.keyboard.press('b');
    await page.keyboard.press('c');
    await page.getByRole('button', { name: '2D image', exact: true }).click();
    await expect(page.getByTestId('crop-options')).toHaveCount(0);
    await expect(brush).toHaveAttribute('aria-pressed', 'false');
});

test('@smoke holding Space moves the image while a tool is active', async ({ page }) => {
    const preview = page.getByTestId('canvas-preview');
    const box = (await preview.boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    /** The color drawn in the middle of the preview, wherever the image is. */
    const middle = () =>
        preview.evaluate((el) => {
            const canvas = el.querySelector('canvas')!;
            const at = [canvas.width / 2, canvas.height / 2].map(Math.round);
            return canvas.getContext('2d')!.getImageData(at[0], at[1], 1, 1).data[0];
        });
    const drag = async (dx: number) => {
        await page.mouse.move(x, y);
        await page.keyboard.down('Space');
        await page.mouse.down();
        await page.mouse.move(x + dx, y, { steps: 4 });
        await page.mouse.up();
        await page.keyboard.up('Space');
    };
    await expect.poll(middle).toBe(0x20);
    // Clicked, so the button has the focus and would take Space itself.
    const brush = page.getByTestId('touchup-tool-brush');
    await brush.click();
    await drag(-150);
    await expect.poll(middle).toBe(0xd8);
    await expect(brush).toHaveAttribute('aria-pressed', 'true');
    await expect(undoButton(page)).toBeDisabled();
    // Released, the brush paints again.
    await page.mouse.click(x, y);
    await expect(undoButton(page)).toHaveAttribute('title', 'Undo Brush stroke');

    await page.keyboard.press('ControlOrMeta+z');
    await crop(page).click();
    await expect.poll(middle).toBe(0xd8);
    const size = await page.getByTestId('crop-size').textContent();
    await drag(150);
    await expect.poll(middle).toBe(0x20);
    await expect(page.getByTestId('crop-size')).toHaveText(size!);

    // A button reached with the keyboard keeps Space.
    await page.keyboard.press('Escape');
    await page.keyboard.press('b');
    await expect(brush).toHaveAttribute('aria-pressed', 'true');
    await page.mouse.move(x, y);
    await brush.focus();
    await page.keyboard.press('Space');
    await expect(brush).toHaveAttribute('aria-pressed', 'false');
});

test('@smoke the checker pattern follows transparency and the pixel grid is remembered', async ({
    page,
}) => {
    const background = (name: string) =>
        page.getByRole('button', { name: `Background: ${name}`, exact: true });
    await expect(background('Plain')).toBeVisible();
    await uploadRectsPng(page, 'cutout.png', 60, 40, [[10, 10, 20, 20, '#202020']]);
    // A chosen background stays through an edit, and through the reload below.
    await background('Checkerboard').click();
    await page.getByText('White', { exact: true }).click();
    await nudgeAdjustment(page);
    await page.getByRole('button', { name: 'Apply adjustments', exact: true }).click();
    await expect(undoButton(page)).toHaveAttribute('title', 'Undo Adjustments');
    await expect(background('White')).toBeVisible();

    // At 0.1 mm per pixel only the visible 20 × 20 pixels print.
    await expect(page.getByTestId('canvas-size')).toContainText('2 × 2 mm');

    const zoom = page.getByTestId('canvas-zoom-value');
    const grid = page.getByTestId('pixel-grid-switch');
    // Fitted, this small image is already past 800%. A grid line lies on the edge of pixel 15.
    const { scale, left, top } = await fittedImage(page, 60, 40);
    expect(scale).toBeGreaterThan(8);
    const linePixel = () =>
        page.getByTestId('canvas-preview').evaluate(
            (el, { x, y }) => {
                const canvas = el.querySelector('canvas')!;
                const dpr = canvas.width / canvas.clientWidth;
                const context = canvas.getContext('2d')!;
                return [...context.getImageData(Math.round(x * dpr), y * dpr, 1, 1).data];
            },
            { x: left + 15 * scale, y: top + 15.5 * scale }
        );
    const plain = await linePixel();
    await zoom.click();
    await expect(grid).toHaveAttribute('aria-checked', 'false');
    await grid.click();
    await expect.poll(linePixel).not.toEqual(plain);
    // At 400% it is gone, though still on.
    await page.getByRole('button', { name: '400%', exact: true }).click();
    await expect(zoom).toHaveText('400%');
    // The image comes back with the session, once that is saved.
    await expect.poll(async () => (await storedImageSession(page))?.record?.past.length).toBe(1);
    await page.reload();
    await expect(canvasSize(page)).toHaveText('60 × 40 px');
    await expect(background('White')).toBeVisible();
    await expect.poll(linePixel).not.toEqual(plain);
    await zoom.click();
    await expect(grid).toHaveAttribute('aria-checked', 'true');
});

test('@smoke strokes keep the live image on the graphics card and never copy it again', async ({
    page,
}) => {
    // Without an explicit `willReadFrequently: false`, Chrome moves the live canvas to the CPU after
    // its second readback, and every pointer move uploads the whole image again. Only real Chrome
    // with a graphics card does that, and getContextAttributes() reports false either way, so this
    // checks what the app asks for.
    await page.evaluate(() => {
        type Log = { options: unknown[]; reads: number; draws: number; puts: number[] };
        const logs = new Map<HTMLCanvasElement, Log>();
        const logOf = (canvas: HTMLCanvasElement) => {
            if (!logs.has(canvas)) logs.set(canvas, { options: [], reads: 0, draws: 0, puts: [] });
            return logs.get(canvas)!;
        };
        // The image-sized canvases strokes are painted on, not the small previews on screen.
        Object.assign(window, {
            strokeCanvases: () =>
                [...logs].flatMap(([{ width, height }, log]) =>
                    width === 80 && height === 60 && log.puts.length > 0 ? [log] : []
                ),
        });
        const getContext = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args) {
            logOf(this).options.push(args[1] ?? null);
            return getContext.apply(this, args as Parameters<typeof getContext>);
        } as typeof getContext;
        const context = CanvasRenderingContext2D.prototype;
        const { getImageData, drawImage, putImageData } = context;
        context.getImageData = function (...args) {
            logOf(this.canvas).reads++;
            return getImageData.apply(this, args);
        };
        context.drawImage = function (this: CanvasRenderingContext2D, ...args: unknown[]) {
            logOf(this.canvas).draws++;
            return drawImage.apply(this, args as Parameters<typeof drawImage>);
        } as typeof drawImage;
        context.putImageData = function (this: CanvasRenderingContext2D, ...args: unknown[]) {
            const image = args[0] as ImageData;
            const [width, height] = args.length > 3 ? args.slice(5) : [image.width, image.height];
            logOf(this.canvas).puts.push(Number(width) * Number(height));
            return putImageData.apply(this, args as Parameters<typeof putImageData>);
        } as typeof putImageData;
    });
    await uploadRectsPng(page, 'strokes.png', 80, 60, [[0, 0, 80, 60, '#404040']]);
    await expect(canvasSize(page)).toHaveText('80 × 60 px');
    const { scale, left, top } = await fittedImage(page, 80, 60);
    const box = (await page.getByTestId('canvas-preview').boundingBox())!;
    const at = (x: number, y: number) =>
        [box.x + left + (x + 0.5) * scale, box.y + top + (y + 0.5) * scale] as const;
    for (const [tool, y] of [
        ['brush', 10],
        ['eraser', 25],
        ['brush', 40],
    ] as const) {
        await page.getByTestId(`touchup-tool-${tool}`).click();
        await page.mouse.move(...at(10, y));
        await page.mouse.down();
        await page.mouse.move(...at(60, y), { steps: 10 });
        await page.mouse.up();
        await expect
            .poll(() => shownPixel(page, [80, 60], 50, y))
            .toEqual(tool === 'brush' ? [0, 0, 0, 255] : [0, 0, 0, 0]);
    }
    const canvases = await page.evaluate(() =>
        (
            window as unknown as {
                strokeCanvases: () => {
                    options: ({ willReadFrequently?: boolean } | null)[];
                    reads: number;
                    draws: number;
                    puts: number[];
                }[];
            }
        ).strokeCanvases()
    );
    // One canvas for all strokes, filled once, and read once per stroke.
    expect(canvases).toHaveLength(1);
    const [{ options, reads, draws, puts }] = canvases;
    expect(options[0]).toEqual({ willReadFrequently: false });
    expect({ reads, draws }).toEqual({ reads: 3, draws: 1 });
    // Moves copy only what they painted.
    expect(puts.length).toBeGreaterThan(3);
    expect(Math.max(...puts)).toBeLessThan((80 * 60) / 4);
});

test('@smoke Shift+click draws a straight line from the end of the last stroke', async ({
    page,
}) => {
    await page.getByTestId('touchup-tool-brush').click();
    for (let size = 4; size > 1; size--) await page.keyboard.press('[');
    const { scale, left, top } = await fittedImage(page, 60, 40);
    const box = (await page.getByTestId('canvas-preview').boundingBox())!;
    const at = (x: number, y: number) =>
        [box.x + left + (x + 0.5) * scale, box.y + top + (y + 0.5) * scale] as const;
    const guide = page.getByTestId('touchup-line-guide');

    // Nothing to start from yet, so Shift changes nothing.
    await page.keyboard.down('Shift');
    await page.mouse.click(...at(40, 10));
    await expect(undoButton(page)).toHaveAttribute('title', 'Undo Brush stroke');
    await page.keyboard.up('Shift');
    await page.mouse.move(...at(40, 30));
    await expect(guide).toBeHidden();
    await page.keyboard.down('Shift');
    await expect(guide).toBeVisible();
    await page.mouse.click(...at(40, 30));
    await page.mouse.click(...at(50, 30));
    await page.keyboard.up('Shift');
    await expect(guide).toBeHidden();
    for (const [x, y] of [
        [40, 10],
        [40, 20],
        [40, 30],
        [45, 30],
        [50, 30],
    ])
        // The canvas draws on the next frame.
        await expect
            .poll(() => shownPixel(page, [60, 40], x, y), `${x},${y}`)
            .toEqual([0, 0, 0, 255]);
    expect(await shownPixel(page, [60, 40], 41, 20)).toEqual([216, 216, 216, 255]);

    // A flipped image keeps its size, but the stroke no longer ends there.
    await page.getByTestId('turn-image-menu').click();
    await page.getByTestId('turn-image-flipHorizontal').click();
    await expect(undoButton(page)).toHaveAttribute('title', 'Undo Flip horizontally');
    await page.keyboard.press('Escape');
    await page.keyboard.down('Shift');
    await page.mouse.move(...at(50, 5));
    await expect(guide).toBeHidden();
    await page.keyboard.up('Shift');
});

test('@smoke the 2D image downloads as PNG and copies to the clipboard', async ({
    page,
    context,
}) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await uploadRectsPng(page, 'copy.png', 60, 40, [[0, 0, 60, 40, '#c03020']]);
    const button = page.getByRole('button', { name: 'Download image', exact: true });
    await button.click();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download PNG', exact: true }).click();
    expect((await download).suggestedFilename()).toMatch(/\.png$/);

    await button.click();
    await page.getByRole('button', { name: 'Copy image', exact: true }).click();
    await expect(page.getByText('Image copied', { exact: true })).toBeAttached();
    const copied = await page.evaluate(async () => {
        const [item] = await navigator.clipboard.read();
        const image = await createImageBitmap(await item.getType('image/png'));
        return [image.width, image.height];
    });
    expect(copied).toEqual([60, 40]);
});

test('@smoke Measure reads a distance at the print size, from edge to edge', async ({ page }) => {
    await uploadRectsPng(page, 'measure.png', 60, 40, [[0, 0, 60, 40, '#c03020']]);
    // Opening an image closes the tool. The one before it has the same size.
    await expect.poll(async () => (await swatchTitles(page)).join()).toMatch(/^#c03020/i);
    await page.keyboard.press('r');
    await expect(page.getByTestId('touchup-tool-measure')).toHaveAttribute('aria-pressed', 'true');
    const { scale, left, top } = await fittedImage(page, 60, 40);
    const box = (await page.getByTestId('canvas-preview').boundingBox())!;
    const at = (x: number, y: number) =>
        [box.x + left + x * scale, box.y + top + y * scale] as const;
    const length = page.getByTestId('canvas-measure-length');
    const drag = async (from: [number, number], to: [number, number]) => {
        await page.mouse.move(...at(...from));
        await page.mouse.down();
        await page.mouse.move(...at(...to), { steps: 4 });
        await page.mouse.up();
    };
    // Starting and ending beside the image measures its whole width: 60 pixels of 0.1 mm.
    await drag([-0.6, 10], [60.6, 10]);
    await expect(length).toHaveText('6 mm · 60 px');
    await drag([10, 10], [13, 14]);
    await expect(length).toHaveText('0.5 mm · 5 px');
    await page.keyboard.down('Shift');
    await drag([10, 10], [30, 12]);
    await page.keyboard.up('Shift');
    await expect(length).toHaveText('2 mm · 20 px');
    // Nothing was edited, and leaving the tool clears the line.
    await expect(undoButton(page)).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(length).toHaveCount(0);
});

test('@smoke tools and their menus also work from the More tools menu', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 720 });
    const more = page.getByTestId('more-tools');
    await more.click();
    await page.getByTestId('touchup-tool-measure').click();
    await expect(more).toHaveAttribute('aria-expanded', 'false');
    // Leaving the canvas clear, with the line drawn on it.
    const box = (await page.getByTestId('canvas-preview').boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.3, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.6, box.y + box.height / 2, { steps: 3 });
    await page.mouse.up();
    await expect(page.getByTestId('canvas-measure-length')).toBeVisible();

    await more.click();
    await page.getByTestId('canvas-background-trigger').click();
    await page.getByText('White', { exact: true }).click();
    await expect(page.getByTestId('canvas-preview')).toHaveCSS(
        'background-color',
        'rgb(255, 255, 255)'
    );
    // A choice leaves More open; saving the image is done, so it closes both.
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download image', exact: true }).click();
    await page.getByRole('button', { name: 'Download PNG', exact: true }).click();
    await download;
    await expect(more).toHaveAttribute('aria-expanded', 'false');
});
