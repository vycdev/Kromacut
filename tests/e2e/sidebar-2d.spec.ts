import { expect, test } from '@playwright/test';
import { uploadRectsPng } from './helpers/testImages';
import { fingers } from './helpers/touch';
import { currentSize, resizeApply, undoButton } from './helpers/workspace';

test('@smoke adjustment values can be typed, and Auto sets exposure and contrast', async ({
    page,
}) => {
    await page.goto('/app');
    // Tones from #202020 to #606060 leave room at both ends.
    await uploadRectsPng(page, 'dark.png', 40, 40, [
        [0, 0, 20, 40, '#202020'],
        [20, 0, 20, 40, '#606060'],
    ]);
    await expect(currentSize(page)).toContainText('40 × 40');
    const slider = (name: string) => page.getByRole('slider', { name, exact: true });
    const contrast = page.getByRole('spinbutton', { name: 'Contrast value', exact: true });
    const apply = page.getByRole('button', { name: 'Apply adjustments', exact: true });

    await contrast.fill('25');
    await expect(slider('Contrast')).toHaveAttribute('aria-valuenow', '25');
    await contrast.press('Escape');
    await expect(slider('Contrast')).toHaveAttribute('aria-valuenow', '0');
    await expect(apply).toBeDisabled();
    // Escape also drops a number that is not finished.
    await contrast.fill('-');
    await expect(contrast).toHaveValue('-');
    await contrast.press('Escape');
    await expect(contrast).toHaveValue('0');
    // Past the limit, Enter keeps the nearest value.
    await contrast.fill('250');
    await expect(contrast).toHaveAttribute('aria-invalid', 'true');
    await contrast.press('Enter');
    await expect(contrast).toHaveValue('100');
    await expect(apply).toBeEnabled();
    await page.getByText('Contrast', { exact: true }).dblclick();
    await expect(contrast).toHaveValue('0');
    await expect(apply).toBeDisabled();

    await slider('Saturation').focus();
    await slider('Saturation').press('ArrowRight');
    await page.getByTestId('adjustments-auto-light').click();
    await expect(slider('Saturation')).toHaveAttribute('aria-valuenow', '1');
    await expect(slider('Contrast')).toHaveAttribute('aria-valuenow', '50');
    expect(Number(await slider('Exposure').getAttribute('aria-valuenow'))).toBeGreaterThan(0.5);
    await page.getByRole('button', { name: 'Reset all adjustments', exact: true }).click();
    await expect(apply).toBeDisabled();
});

test('@smoke Resize image starts at 100% and shrinks to a typed width', async ({ page }) => {
    await page.goto('/app');
    await uploadRectsPng(page, 'wide.png', 100, 60, [[0, 0, 100, 60, '#2040C0']]);
    await expect(currentSize(page)).toHaveText('100 × 60 px');
    await expect(resizeApply(page)).toBeDisabled();

    // Another image starts fresh, even at the same size.
    await page.getByTestId('image-resize-width').fill('50');
    await expect(resizeApply(page)).toBeEnabled();
    await uploadRectsPng(page, 'other.png', 100, 60, [[0, 0, 100, 60, '#C04020']]);
    await expect(resizeApply(page)).toBeDisabled();
    await expect(page.getByTestId('image-resize-width')).toHaveValue('100');

    await page.getByTestId('image-resize-width').fill('33');
    await expect(page.getByTestId('image-resize-height')).toHaveValue('20');
    await expect(page.getByTestId('image-resize-summary')).toContainText('33 × 20 px');
    await expect(page.getByTestId('image-resize-print-size')).toHaveText('Prints 3.3 × 2 mm');
    await resizeApply(page).click();
    await expect(currentSize(page)).toHaveText('33 × 20 px');
    // The new size is the new 100%.
    await expect(resizeApply(page)).toBeDisabled();
    await undoButton(page).click();
    await expect(currentSize(page)).toHaveText('100 × 60 px');
});

test('@smoke a new palette can take the colors of the image', async ({ page }) => {
    await page.goto('/app');
    await uploadRectsPng(page, 'three.png', 40, 40, [
        [0, 0, 40, 40, '#2040C0'],
        [0, 0, 10, 10, '#E01010'],
        [20, 0, 20, 10, '#10C020'],
    ]);
    await expect(page.getByTestId('swatch-grid').getByRole('button')).toHaveCount(3);
    await page.getByTitle('Create new palette', { exact: true }).click();
    const dialog = page.getByRole('alertdialog', { name: 'Create new palette' });
    await dialog.getByTestId('palette-from-image').click();
    const hexes = dialog.getByPlaceholder('#RRGGBB');
    await expect(hexes).toHaveCount(3);
    expect(
        await hexes.evaluateAll((inputs) => inputs.map((i) => (i as HTMLInputElement).value))
    ).toEqual(['#2040c0', '#10c020', '#e01010']);
    await dialog.getByLabel('Palette name').fill('From picture');
    await dialog.getByRole('button', { name: 'Create palette', exact: true }).click();
    await expect(page.locator('#palette-select')).toContainText('From picture (3)');
});

test('@smoke a new palette can be pasted as a list or a coolors.co link', async ({ page }) => {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('/app');
    await uploadRectsPng(page, 'one.png', 10, 10, [[0, 0, 10, 10, '#2040C0']]);
    await page.getByTitle('Create new palette', { exact: true }).click();
    const dialog = page.getByRole('alertdialog', { name: 'Create new palette' });
    const colors = () =>
        dialog
            .getByPlaceholder('#RRGGBB')
            .evaluateAll((inputs) => inputs.map((i) => (i as HTMLInputElement).value));
    const copy = (text: string) => page.evaluate((t) => navigator.clipboard.writeText(t), text);

    // Nothing to use on the clipboard: say what to copy, and change nothing.
    await copy('hello');
    await dialog.getByTestId('palette-paste').click();
    await expect(dialog.getByTestId('palette-paste-note')).toContainText('coolors.co');
    expect(await colors()).toEqual(['#ff0000']);

    // The button takes the link's colors in place of the untouched first row.
    await copy('https://coolors.co/palette/264653-2a9d8f-e9c46a');
    await dialog.getByTestId('palette-paste').click();
    await expect.poll(colors).toEqual(['#264653', '#2a9d8f', '#e9c46a']);
    await expect(dialog.getByTestId('palette-paste-note')).toHaveCount(0);

    // Pasting with the keyboard works from any field, and skips colors already there.
    await copy('#2a9d8f\n#f4a261');
    await dialog.getByLabel('Palette name').press('ControlOrMeta+V');
    await expect.poll(colors).toEqual(['#264653', '#2a9d8f', '#e9c46a', '#f4a261']);
    await expect(dialog.getByLabel('Palette name')).toHaveValue('');
});

test('@smoke palette colors can be put in another order', async ({ page }) => {
    await page.goto('/app');
    await uploadRectsPng(page, 'three.png', 40, 40, [
        [0, 0, 40, 40, '#2040C0'],
        [0, 0, 10, 10, '#E01010'],
        [20, 0, 20, 10, '#10C020'],
    ]);
    await expect(page.getByTestId('swatch-grid').getByRole('button')).toHaveCount(3);
    await page.getByTitle('Create new palette', { exact: true }).click();
    const dialog = page.getByRole('alertdialog', { name: 'Create new palette' });
    await dialog.getByTestId('palette-from-image').click();
    const order = () =>
        dialog
            .getByPlaceholder('#RRGGBB')
            .evaluateAll((inputs) => inputs.map((i) => (i as HTMLInputElement).value));
    const handle = (n: number) => dialog.getByRole('button', { name: `Move color ${n}` });
    expect(await order()).toEqual(['#2040c0', '#10c020', '#e01010']);

    const from = (await handle(3).boundingBox())!;
    const to = (await handle(1).boundingBox())!;
    await page.mouse.move(from.x + 5, from.y + 10);
    await page.mouse.down();
    await page.mouse.move(to.x + 5, to.y + 10, { steps: 8 });
    await page.mouse.up();
    await expect.poll(order).toEqual(['#e01010', '#2040c0', '#10c020']);

    // Escape puts a picked-up color back and leaves the dialog open.
    const status = dialog.getByRole('status');
    const pickUp = async () => {
        await page.keyboard.press('Space');
        await expect(status).toContainText('to position 1 of 3');
        // The arrow keys start to work a moment after the color is picked up.
        await page.waitForTimeout(150);
    };
    await expect(status).toContainText('dropped at position 1');
    await handle(1).focus();
    await pickUp();
    await page.keyboard.press('ArrowDown');
    await expect(status).toContainText('position 2 of 3');
    await page.keyboard.press('Escape');
    await expect(status).toContainText('cancelled');
    expect(await order()).toEqual(['#e01010', '#2040c0', '#10c020']);

    await pickUp();
    await page.keyboard.press('ArrowDown');
    await expect(status).toContainText('position 2 of 3');
    await page.keyboard.press('Space');
    await expect.poll(order).toEqual(['#2040c0', '#e01010', '#10c020']);
});

test.describe('on a phone', () => {
    test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

    test('@smoke swiping over a slider scrolls the settings, and sliding it still works', async ({
        page,
    }) => {
        await page.goto('/app');
        await uploadRectsPng(page, 'red.png', 48, 24, [[0, 0, 48, 24, '#ff0000']]);
        const sidebar = page.getByTestId('workspace-sidebar');
        const exposure = page.getByRole('slider', { name: 'Exposure', exact: true });
        const touch = await fingers(page);
        const track = async () => {
            await exposure.evaluate((thumb) => thumb.scrollIntoView({ block: 'center' }));
            // A swipe glides on for a moment, and a touch then only stops it.
            let still = '';
            await expect
                .poll(async () => {
                    const last = still;
                    still = JSON.stringify(await exposure.boundingBox());
                    return still === last;
                })
                .toBe(true);
            return (await exposure.locator('xpath=../..').boundingBox())!;
        };
        let box = await track();
        const scrolled = await sidebar.evaluate((element) => element.scrollTop);
        let [x, y] = [box.x + box.width * 0.8, box.y + box.height / 2];
        await touch.down([x, y]);
        for (const by of [20, 40, 60, 80]) await touch.move([x + 2, y - by]);
        await touch.lift();
        await expect
            .poll(() => sidebar.evaluate((element) => element.scrollTop))
            .toBeGreaterThan(scrolled + 40);
        await expect(exposure).toHaveAttribute('aria-valuenow', '0');

        box = await track();
        [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
        await touch.down([x, y]);
        for (const by of [10, 20, 40]) await touch.move([x + by, y]);
        await touch.lift();
        const value = async () => Number(await exposure.getAttribute('aria-valuenow'));
        await expect.poll(value).toBeGreaterThan(0);
        // A tap sets it too.
        box = await track();
        await touch.down([box.x + box.width * 0.2, box.y + box.height / 2]);
        await touch.lift();
        await expect.poll(value).toBeLessThan(0);
    });
});
