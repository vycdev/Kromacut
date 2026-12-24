import { expect, test } from '@playwright/test';
import { storedImageSession } from './helpers/appStorage';
import { uploadRectsPng } from './helpers/testImages';

test('@smoke the histogram opens from the toolbar, follows the sliders and stays on', async ({
    page,
}) => {
    await page.goto('/app');
    await uploadRectsPng(page, 'two.png', 60, 40, [
        [0, 0, 60, 40, '#404040'],
        [0, 0, 30, 40, '#A08060'],
    ]);
    const toggle = page.getByRole('button', { name: 'Histogram', exact: true });
    const histogram = page.getByTestId('canvas-histogram');
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await expect(histogram).toHaveCount(0);
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect(histogram).toBeVisible();

    // Red, green, blue and the brightness line.
    const paths = histogram.locator('path');
    await expect(paths).toHaveCount(4);
    const red = () => paths.first().getAttribute('d');
    const start = await red();
    // A held drag is not committed yet, but already counts.
    const slider = page.getByRole('slider', { name: 'Exposure', exact: true });
    const box = (await slider.locator('..').boundingBox())!;
    const thumb = (await slider.boundingBox())!;
    await page.mouse.move(thumb.x + thumb.width / 2, thumb.y + thumb.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + thumb.width / 2 + 50, thumb.y + thumb.height / 2, { steps: 5 });
    await expect.poll(red).not.toBe(start);
    await page.mouse.up();
    await page.getByRole('button', { name: 'Reset all adjustments', exact: true }).click();
    await expect.poll(red).toBe(start);

    // It is clear of the toolbar, and presses on it reach the canvas below.
    const toolbar = (await page.getByTestId('preview-toolbar').boundingBox())!;
    const shown = (await histogram.boundingBox())!;
    expect(shown.x + shown.width <= toolbar.x || shown.y >= toolbar.y + toolbar.height).toBe(true);
    await expect(histogram).toHaveCSS('pointer-events', 'none');

    // The image is stored a moment after it opens, and has to be there to come back.
    await expect.poll(async () => !!(await storedImageSession(page))?.record).toBe(true);
    await page.reload();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect(histogram).toBeVisible();
    await toggle.click();
    await expect(histogram).toHaveCount(0);
});
