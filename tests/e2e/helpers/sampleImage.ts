import { expect, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { canvasSize } from './workspace';

/** The bundled sample, which the start screen's Try a sample loads (1024×1024). */
export const SAMPLE_IMAGE_PATH = fileURLToPath(
    new URL('../../../src/assets/logo.png', import.meta.url)
);

/**
 * Loads the sample from the start screen, as an older app version preloaded it.
 * Like any new image, it starts a fresh history, and a later image replaces it.
 */
export async function trySample(page: Page) {
    await page.getByTestId('start-try-sample').click();
    await expect(canvasSize(page, '1024 × 1024 px')).toBeVisible();
}

/** Opens the app on a fresh start and loads the sample. */
export async function openWithSample(page: Page) {
    await page.goto('/app');
    await trySample(page);
}
