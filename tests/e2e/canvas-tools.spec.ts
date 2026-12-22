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
    const before = await swatchTitles(page);
    const loaded = await decodes();

    for (let press = 0; press < 2; press++) {
        await compare(page).focus();
        await page.keyboard.down('Enter');
        await expect(compare(page)).toHaveAttribute('aria-pressed', 'true');
        await expect.poll(() => shownPixel(page, [60, 40], 10, 20)).toEqual([32, 32, 32, 255]);
        // Painting is paused, and a download still holds the edits.
        await page.getByTestId('canvas-preview').click({ position: { x: 300, y: 300 } });
        await page.keyboard.up('Enter');
        await expect.poll(() => shownPixel(page, [60, 40], 10, 20)).toEqual(edited);
    }
    // The first press decoded the original once; the second reused it.
    expect(await decodes()).toBe(loaded + 1);
    expect(await swatchTitles(page)).toEqual(before);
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

test('@smoke single-key shortcuts pick tools, and stay quiet while typing and in 3D', async ({
    page,
}) => {
    const brush = page.getByTestId('touchup-tool-brush');
    const sizeField = page.getByTestId('touchup-size');
    for (const [key, tool] of [
        ['e', 'eraser'],
        ['g', 'fill'],
        ['i', 'picker'],
        ['m', 'measure'],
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
    await page.keyboard.press('m');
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
