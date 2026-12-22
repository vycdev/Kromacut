import { expect, test } from '@playwright/test';
import { uploadRectsPng } from './helpers/testImages';

test('@smoke the icons above the sidebar jump to a card and open it', async ({ page }) => {
    await page.goto('/app');
    const nav = page.getByTestId('sidebar-card-nav');
    const jump = (card: string) => nav.getByRole('button', { name: `Go to: ${card}`, exact: true });
    await expect(jump('Tools')).toBeDisabled();
    await uploadRectsPng(page, 'two.png', 40, 40, [
        [0, 0, 40, 40, '#2040C0'],
        [0, 0, 10, 10, '#E01010'],
    ]);
    await expect(jump('Adjustments')).toHaveAttribute('aria-current', 'true');

    const header = page.getByRole('button', { name: /^Dedither/ });
    await header.click();
    await expect(header).toHaveAttribute('aria-expanded', 'false');
    await jump('Dedither').click();
    await expect(header).toHaveAttribute('aria-expanded', 'true');
    await expect(header).toBeInViewport();
    await expect(header).toBeFocused();
    await expect(jump('Dedither')).toHaveAttribute('aria-current', 'true');

    await jump('Tools').click();
    await expect(page.getByRole('button', { name: /^Tools/ })).toBeInViewport();
    await expect(jump('Tools')).toHaveAttribute('aria-current', 'true');

    await page.getByRole('button', { name: '3D model', exact: true }).click();
    await expect(nav.getByRole('button')).toHaveCount(3);
    await jump('Print instructions').click();
    await expect(page.getByRole('button', { name: /^Print instructions/ })).toBeInViewport();
});
