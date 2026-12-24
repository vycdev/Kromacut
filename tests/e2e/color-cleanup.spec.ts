import { expect, test, type Page } from '@playwright/test';
import { openWithSample } from './helpers/sampleImage';
import {
    currentSize,
    setWasmEnabled,
    encodedCanvasDigests,
    installEncodedCanvasDigests,
    swatchTitles,
    undoButton,
} from './helpers/workspace';

const swatchCount = (page: Page) =>
    page.getByTitle('Number of opaque color swatches (transparent excluded)');

test.beforeEach(async ({ page }) => {
    // Clears localStorage too.
    await installEncodedCanvasDigests(page, 1000, 835);
    await openWithSample(page);
    await expect(currentSize(page)).toContainText('1024 × 1024');
    await page.getByTestId('image-file-input').setInputFiles('tests/assets/rocco__source.png');
    await expect(currentSize(page)).toContainText('1000 × 835');
    // A reduced image to clean up: K-means, 64 colors.
    await page.locator('#final-colors').fill('64');
    await page.locator('#final-colors').press('Tab');
    await page.getByTestId('quantize-apply').click();
    await expect(swatchCount(page)).toHaveText('64');
    await expect(page.getByTestId('color-cleanup-clean-edges')).toBeEnabled();
});

test('@smoke Clean edges reduces the colors in one Undo step', async ({ page }) => {
    const before = await swatchTitles(page);
    expect(before).toHaveLength(64);
    await page.getByTestId('color-cleanup-clean-edges').click();
    const note = page.getByTestId('color-cleanup').getByText(/^Clean edges: 64 → \d+ colors/);
    await expect(note).toBeVisible();
    const after = Number((await note.textContent())!.match(/→ (\d+)/)![1]);
    expect(after).toBeLessThan(64);
    await expect(swatchCount(page)).toHaveText(String(after));
    await expect(page.getByTestId('color-cleanup-clean-edges')).toBeEnabled();

    await undoButton(page).click();
    await expect(swatchCount(page)).toHaveText('64');
    expect(await swatchTitles(page)).toEqual(before);
    await expect(note).toHaveCount(0);
});

test('@smoke Merge small colors previews its count and merges in one Undo step', async ({
    page,
}) => {
    const before = await swatchTitles(page);
    expect(before).toHaveLength(64);
    await page.getByTestId('color-cleanup-merge-toggle').click();
    const helper = page.getByTestId('color-cleanup-merge');
    await expect(helper.getByTestId('merge-keep-thin-lines')).toHaveAttribute(
        'aria-checked',
        'true'
    );
    await expect(helper.getByTestId('merge-threshold')).toHaveValue('0.5');
    const result = helper.getByTestId('merge-result-count');
    await expect(result).toHaveText(/^→ \d+ colors?$/);
    const withLines = Number((await result.textContent())!.match(/(\d+)/)![1]);
    expect(withLines).toBeLessThan(64);

    // Turning Keep thin lines off can only merge more.
    await helper.getByTestId('merge-keep-thin-lines').click();
    await expect(helper.getByTestId('merge-keep-thin-lines')).toHaveAttribute(
        'aria-checked',
        'false'
    );
    await expect
        .poll(async () => Number((await result.textContent())!.match(/(\d+)/)![1]))
        .toBeLessThanOrEqual(withLines);
    await helper.getByTestId('merge-keep-thin-lines').click();
    await expect(result).toHaveText(`→ ${withLines} colors`);

    // Typing a value that starts with 0 keeps the draft as typed.
    const threshold = helper.getByTestId('merge-threshold');
    await threshold.fill('');
    await threshold.pressSequentially('0.05');
    await expect(threshold).toHaveValue('0.05');
    await threshold.fill('');
    await threshold.pressSequentially('0.5');
    await threshold.press('Tab');
    await expect(threshold).toHaveValue('0.5');
    await expect(result).toHaveText(`→ ${withLines} colors`);

    const apply = helper.getByTestId('merge-apply');
    await expect(apply).toHaveText(`Merge ${64 - withLines} colors`);
    await apply.click();
    await expect(swatchCount(page)).toHaveText(String(withLines));
    // The helper stays open and counts again on the merged image.
    await expect(helper.getByTestId('merge-result-count')).toHaveText(/→ \d+ colors?/);

    await undoButton(page).click();
    await expect(swatchCount(page)).toHaveText('64');
    expect(await swatchTitles(page)).toEqual(before);
});

test('@smoke Clean edges says so when its result cannot be saved, and keeps the image', async ({
    page,
}) => {
    const before = await swatchTitles(page);
    const alerts: string[] = [];
    page.on('dialog', (dialog) => {
        alerts.push(dialog.message());
        void dialog.accept();
    });
    // The browser gives no PNG when it runs out of memory.
    await page.evaluate(() => {
        HTMLCanvasElement.prototype.toBlob = (callback) => queueMicrotask(() => callback(null));
    });
    await page.getByTestId('color-cleanup-clean-edges').click();
    await expect.poll(() => alerts).toEqual(['Could not process the image. Try a smaller image.']);
    await expect(page.getByTestId('color-cleanup-clean-edges')).toBeEnabled();
    expect(await swatchTitles(page)).toEqual(before);
});

test('@smoke Clean edges and Merge small colors give the same image with WebAssembly', async ({
    page,
}) => {
    const wasmRequests: string[] = [];
    const warnings: string[] = [];
    page.on('request', (request) => {
        if (request.url().endsWith('.wasm')) wasmRequests.push(request.url());
    });
    page.on('console', (message) => {
        if (message.type() === 'warning') warnings.push(message.text());
    });
    const helper = page.getByTestId('color-cleanup-merge');
    const count = helper.getByTestId('merge-result-count');
    /** The encoded result of both actions and the merge preview, each from the same 64 colors. */
    const results = async () => {
        const digestOf = async (apply: () => Promise<void>) => {
            const seen = (await encodedCanvasDigests(page)).length;
            await apply();
            await expect
                .poll(async () => (await encodedCanvasDigests(page)).length)
                .toBeGreaterThan(seen);
            const digest = (await encodedCanvasDigests(page))[seen];
            await expect(undoButton(page)).toBeEnabled();
            await expect(swatchCount(page)).not.toHaveText('64');
            await undoButton(page).click();
            await expect(swatchCount(page)).toHaveText('64');
            await expect(page.getByTestId('color-cleanup-clean-edges')).toBeEnabled();
            return digest;
        };
        const cleaned = await digestOf(() => page.getByTestId('color-cleanup-clean-edges').click());
        await page.getByTestId('color-cleanup-merge-toggle').click();
        await expect(count).toHaveText(/^→ \d+ colors?$/);
        const preview = await count.textContent();
        const merged = await digestOf(() => helper.getByTestId('merge-apply').click());
        await page.getByTestId('color-cleanup-merge-toggle').click();
        await expect(helper).toBeHidden();
        return { cleaned, preview, merged };
    };
    await setWasmEnabled(page, false);
    const js = await results();
    expect(js.cleaned).not.toBe(js.merged);
    expect(wasmRequests).toEqual([]);

    await setWasmEnabled(page, true);
    expect(await results()).toEqual(js);
    // Each job loads the kernels in its own worker.
    expect(wasmRequests.length).toBeGreaterThan(0);
    expect(warnings.filter((text) => text.includes('WebAssembly'))).toEqual([]);
});
