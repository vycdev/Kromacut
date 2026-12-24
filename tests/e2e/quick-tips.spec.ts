import { expect, test, type Page } from '@playwright/test';
import { uploadRectsPng } from './helpers/testImages';
import { canvasSize, initAppStorage, resizeToHalf } from './helpers/workspace';

const tip = (page: Page) => page.getByTestId('quick-tip');

test.beforeEach(async ({ page }) => {
    await initAppStorage(page, {
        onceKey: 'quick-tips-test',
        storage: { 'kromacut.language.v1': 'en' },
    });
    await page.goto('/app');
    await uploadRectsPng(page, 'tips.png', 60, 40, [[0, 0, 36, 40, '#202020']]);
    await expect(canvasSize(page)).toHaveText('60 × 40 px');
});

test('@smoke a tip names the control under the pointer and its shortcut, in place of the browser one', async ({
    page,
}) => {
    const brush = page.getByTestId('touchup-tool-brush');
    const fill = page.getByTestId('touchup-tool-fill');
    await brush.hover();
    await expect(tip(page)).toHaveText('BrushB');
    await expect(brush).toHaveAttribute('title', '');
    await expect(page.getByRole('button', { name: 'Brush', exact: true })).toBeVisible();
    const box = (await tip(page).boundingBox())!;
    const button = (await brush.boundingBox())!;
    expect(box.y).toBeGreaterThan(button.y + button.height);

    // The title comes back once the pointer leaves.
    await fill.hover();
    await expect(tip(page)).toHaveText('FillG');
    await expect(brush).toHaveAttribute('title', 'Brush');
    // A click hides it, and it stays away until the pointer comes back.
    await fill.click();
    await expect(tip(page)).toHaveCount(0);
    await page.waitForTimeout(600);
    await expect(tip(page)).toHaveCount(0);

    // Scrolling only delays it.
    await page.locator('button[title*="count:"]').first().hover();
    await expect(tip(page)).toContainText('count:');

    // It stays inside the window at the edges.
    await page.getByRole('button', { name: 'Open settings' }).hover();
    await expect(tip(page)).toBeVisible();
    const edge = (await tip(page).boundingBox())!;
    expect(edge.x + edge.width).toBeLessThanOrEqual(page.viewportSize()!.width);
});

test('@smoke a tip follows a title that changes under the pointer, and shows for Tab', async ({
    page,
}) => {
    await resizeToHalf(page);
    await expect(canvasSize(page)).toHaveText('30 × 20 px');
    const undo = page.getByRole('button', { name: 'Undo', exact: true });
    await undo.hover();
    await expect(tip(page)).toContainText('Undo Resize');
    await expect(undo).toHaveAccessibleDescription('Undo Resize');
    await page.keyboard.press('ControlOrMeta+z');
    await expect(canvasSize(page)).toHaveText('60 × 40 px');
    await page.mouse.move(0, 0);
    await expect(undo).toHaveAttribute('title', 'Undo');

    const eraser = page.getByTestId('touchup-tool-eraser');
    await page.getByTestId('touchup-tool-brush').focus();
    await expect(tip(page)).toHaveCount(0);
    await page.keyboard.press('Tab');
    await expect(eraser).toBeFocused();
    await expect(tip(page)).toHaveText('EraserE');
    await page.keyboard.press('Escape');
    await expect(tip(page)).toHaveCount(0);

    // The control under the pointer doesn't take over from the one the keyboard moved to.
    await page.getByTestId('touchup-tool-fill').hover();
    await page.keyboard.press('Tab');
    await page.waitForTimeout(600);
    await expect(tip(page)).toHaveText('FillG');
    await page.keyboard.press('Tab');
    await page.waitForTimeout(600);
    await expect(tip(page)).toHaveText('TextT');
    // Moving the mouse ends the keyboard's tip for good.
    await page.getByTestId('touchup-tool-brush').hover();
    await expect(tip(page)).toHaveText('BrushB');
    await page.mouse.move(700, 600);
    await expect(tip(page)).toHaveCount(0);
    await page.waitForTimeout(600);
    await expect(tip(page)).toHaveCount(0);
});

test('@smoke a tip keeps the name of a picture and names a control that only has a title', async ({
    page,
}) => {
    await page.evaluate(() => {
        const row = document.createElement('div');
        row.style.cssText = 'position:fixed;left:400px;top:400px;z-index:999;background:#fff';
        row.innerHTML =
            '<img alt="Two layers" title="Open at full size" width="60" height="60" data-testid="picture">' +
            '<button title="Only a title" data-testid="untitled" style="width:60px;height:60px"></button>';
        document.body.append(row);
    });
    const picture = page.getByTestId('picture');
    const button = page.getByTestId('untitled');
    await picture.hover();
    await expect(tip(page)).toHaveText('Open at full size');
    await expect(picture).toHaveAccessibleName('Two layers');
    await expect(picture).toHaveAccessibleDescription('Open at full size');
    await button.hover();
    await expect(tip(page)).toHaveText('Only a title');
    await expect(button).toHaveAccessibleName('Only a title');
    await page.mouse.move(700, 700);
    await expect(button).not.toHaveAttribute('aria-label');
    await expect(picture).not.toHaveAttribute('aria-description');
});
