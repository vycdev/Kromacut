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

test('@smoke a jump also reaches its card while another one is still opening', async ({ page }) => {
    await page.goto('/app');
    await uploadRectsPng(page, 'two.png', 40, 40, [
        [0, 0, 40, 40, '#2040C0'],
        [0, 0, 10, 10, '#E01010'],
    ]);
    const header = page.getByRole('button', { name: /^Dedither/ });
    await header.click();
    await expect(header).toHaveAttribute('aria-expanded', 'false');
    await page.getByTestId('sidebar-card-nav').evaluate(async (nav) => {
        const jump = (card: string) =>
            nav.querySelector<HTMLElement>(`[aria-label="Go to: ${card}"]`)!.click();
        jump('Dedither');
        await new Promise((resolve) => setTimeout(resolve, 30));
        jump('Tools');
    });
    await expect(header).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByRole('button', { name: /^Tools/ })).toBeInViewport();
});

test('@smoke a jump right after switching to 3D waits for its card', async ({ page }) => {
    await page.goto('/app');
    await uploadRectsPng(page, 'two.png', 40, 40, [
        [0, 0, 40, 40, '#2040C0'],
        [0, 0, 10, 10, '#E01010'],
    ]);
    const nav = page.getByTestId('sidebar-card-nav');
    await expect(nav.getByRole('button', { name: 'Go to: Tools', exact: true })).toBeEnabled();
    const tab = await page.getByRole('button', { name: '3D model', exact: true }).elementHandle();
    const missing = await nav.evaluate(async (nav, tab) => {
        (tab as HTMLElement).click();
        const icon = () =>
            nav.querySelector<HTMLElement>('[aria-label="Go to: Print instructions"]');
        while (!icon()) await new Promise((resolve) => setTimeout(resolve));
        const missing = !document.querySelector('[data-card="print-instructions"]');
        icon()!.click();
        return missing;
    }, tab);
    // Otherwise this checks nothing.
    expect(missing).toBe(true);
    await expect(page.getByRole('button', { name: /^Print instructions/ })).toBeInViewport();
});

test('@smoke on a phone the first card is marked once an image opens', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/app');
    await uploadRectsPng(page, 'one.png', 40, 40, [[0, 0, 40, 40, '#2040C0']]);
    const nav = page.getByTestId('sidebar-card-nav');
    await expect(nav.locator('[aria-current]')).toHaveCount(1);
    await expect(nav.getByRole('button').first()).toHaveAttribute('aria-current', 'true');
});
