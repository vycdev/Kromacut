import { expect, type Page } from '@playwright/test';

/** Switches 3D to the Manual paint mode; 3D opens on Auto-paint on a fresh start. */
export async function chooseManualPaint(page: Page) {
    const manual = page.getByRole('tab', { name: 'Manual', exact: true });
    await manual.click();
    await expect(manual).toHaveAttribute('aria-selected', 'true');
}
