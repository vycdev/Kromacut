import { expect, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';

/** The bundled sample, which the start screen's Try a sample loads (1024×1024). */
export const SAMPLE_IMAGE_PATH = fileURLToPath(
    new URL('../../../src/assets/logo.png', import.meta.url)
);

/**
 * Loads the sample from the start screen, as an older app version preloaded it.
 * It enters history like the old starter image did, so Undo can return to it.
 */
export async function trySample(page: Page) {
    await page.getByTestId('start-try-sample').click();
    await expect(page.getByText('Image: 1024×1024', { exact: true })).toBeVisible();
}

/** Opens the app on a fresh start and loads the sample. */
export async function openWithSample(page: Page) {
    await page.goto('/app');
    await trySample(page);
}
