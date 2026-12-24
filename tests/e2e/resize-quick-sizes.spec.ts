import { expect, test } from '@playwright/test';
import { uploadRectsPng } from './helpers/testImages';
import { currentSize, resizeApply } from './helpers/workspace';

test('@smoke quick sizes set a percentage or one pixel per printed line', async ({ page }) => {
    await page.goto('/app');
    await uploadRectsPng(page, 'wide.png', 420, 210, [[0, 0, 420, 210, '#2040C0']]);
    await expect(currentSize(page)).toContainText('420 × 210 px');
    const width = page.getByTestId('image-resize-width');
    const quick = (size: string) => page.getByTestId(`image-resize-quick-${size}`);

    await quick('50').click();
    await expect(quick('50')).toHaveAttribute('aria-pressed', 'true');
    await expect(width).toHaveValue('210');

    // 420 px of 0.1 mm hold 100 lines of 0.42 mm.
    await quick('nozzle').click();
    await expect(quick('nozzle')).toHaveAttribute('aria-pressed', 'true');
    await expect(quick('50')).toHaveAttribute('aria-pressed', 'false');
    await expect(width).toHaveValue('100');
    const keepSize = page.getByTestId('image-resize-keep-size');
    await expect(keepSize).toHaveText(
        'To keep the print 42 mm wide, set Pixel size in 3D to 0.42 mm.'
    );
    await resizeApply(page).click();
    await expect(currentSize(page)).toContainText('100 × 50 px');
    // It does not offer to shrink the same image again.
    await expect(quick('nozzle')).toBeDisabled();
    await expect(keepSize).toBeVisible();
});
