import { expect, test, type Page } from '@playwright/test';
import { uploadRectsPng } from './helpers/testImages';
import { swatchTitles, undoButton } from './helpers/workspace';

type WorkerProbe = { workers: number; nozzleRequests: number; cancelled: number };

/** Hash of the 2D preview canvas, to show the working image is never touched. */
const canvasHash = (page: Page) =>
    page
        .getByTestId('image-dropzone')
        .locator('canvas')
        .first()
        .evaluate((canvas: HTMLCanvasElement) => {
            const data = canvas
                .getContext('2d')!
                .getImageData(0, 0, canvas.width, canvas.height).data;
            let hash = 0x811c9dc5;
            for (let i = 0; i < data.length; i++)
                hash = Math.imul(hash ^ data[i], 0x01000193) >>> 0;
            return `${canvas.width}x${canvas.height}:${hash}`;
        });

test('@smoke nozzle preview compares line widths without changing the image', async ({ page }) => {
    await page.addInitScript(() => {
        localStorage.clear();
        const probe: WorkerProbe = { workers: 0, nozzleRequests: 0, cancelled: 0 };
        (window as unknown as { workerProbe: WorkerProbe }).workerProbe = probe;
        const NativeWorker = Worker;
        window.Worker = class extends NativeWorker {
            constructor(url: URL | string, options?: WorkerOptions) {
                super(url, options);
                if (!String(url).includes('imageEditing.worker')) return;
                probe.workers++;
                const post = this.postMessage.bind(this);
                this.postMessage = (
                    data,
                    options?: Transferable[] | StructuredSerializeOptions
                ) => {
                    if (data?.kind === 'nozzle-preview') probe.nozzleRequests++;
                    if (data?.kind === 'cancel') probe.cancelled++;
                    if (Array.isArray(options)) post(data, options);
                    else post(data, options);
                };
            }
        };
    });
    await page.goto('/app');
    // A blue field inside transparent margins, with a red bar 3 px (0.3 mm) wide.
    await uploadRectsPng(page, 'nozzle-bar.png', 220, 120, [
        [10, 10, 200, 100, '#2040C0'],
        [100, 20, 3, 80, '#E01010'],
    ]);
    await expect(page.getByText('Image: 220×120', { exact: true })).toBeVisible();
    await expect(undoButton(page)).toBeDisabled();
    const swatchesBefore = await swatchTitles(page);
    const hashBefore = await canvasHash(page);

    await page.getByTestId('nozzle-preview-open').click();
    const dialog = page.getByTestId('nozzle-preview-dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('not a sliced toolpath');
    // Transparent margins are excluded from the exact visible size.
    await expect(dialog.getByTestId('nozzle-source-info')).toContainText('200 × 100 px');

    const columns = dialog.getByTestId('nozzle-preview-column');
    await expect(columns).toHaveCount(2);
    const coarse = columns.nth(0);
    const fine = columns.nth(1);
    await expect(coarse.getByTestId('nozzle-line-width')).toHaveValue('0.42');
    await expect(fine.getByTestId('nozzle-line-width')).toHaveValue('0.21');
    // 200 px at the default 0.1 mm/pixel.
    await expect(coarse.getByTestId('nozzle-print-width')).toHaveValue('20');
    await expect(fine.getByTestId('nozzle-print-width')).toHaveValue('20');
    await expect(coarse.getByTestId('nozzle-print-height')).toHaveValue('10');

    const status = (column: typeof coarse) => column.getByTestId('nozzle-preview-status');
    await expect(status(coarse)).toHaveAttribute('data-state', 'ready');
    await expect(status(fine)).toHaveAttribute('data-state', 'ready');
    // The 0.42 mm line loses the bar; the 0.21 mm line keeps it.
    const changed = async (column: typeof coarse) =>
        Number(await status(column).getAttribute('data-changed'));
    expect(await changed(coarse)).toBeGreaterThan(0);
    expect(await changed(fine)).toBeLessThan(await changed(coarse));
    await expect(status(coarse)).toContainText('Estimated change');

    // Views: too narrow (with a legend), original, and back to the estimate.
    await coarse.getByTestId('nozzle-view-narrow').click();
    await expect(coarse.getByTestId('nozzle-view-narrow')).toHaveAttribute('aria-pressed', 'true');
    await expect(coarse.getByTestId('nozzle-preview-canvas')).toHaveAttribute(
        'data-view',
        'narrow'
    );
    const legend = coarse.getByTestId('nozzle-legend');
    await expect(legend).toBeVisible();
    await expect(legend).toContainText('next to a wider color');
    await expect(legend).toContainText('no wider color');
    expect(Number(await status(coarse).getAttribute('data-narrow'))).toBeGreaterThan(0);
    expect(Number(await status(fine).getAttribute('data-narrow'))).toBe(0);
    await expect(fine.getByTestId('nozzle-legend')).toHaveCount(0);
    await coarse.getByTestId('nozzle-view-original').click();
    await expect(legend).toHaveCount(0);
    await expect(status(coarse)).toContainText('cropped to its visible area');
    await coarse.getByTestId('nozzle-view-estimate').click();

    // Linked sizes follow each other.
    await coarse.getByTestId('nozzle-print-width').fill('40');
    await expect(fine.getByTestId('nozzle-print-width')).toHaveValue('40');
    await expect(fine.getByTestId('nozzle-print-height')).toHaveValue('20');
    await expect(status(fine)).toHaveAttribute('data-print-width', '40');
    await expect(status(fine)).toHaveAttribute('data-state', 'ready');
    // At twice the size even the 0.42 mm line has room for the bar.
    await expect(status(coarse)).toHaveAttribute('data-print-width', '40');
    await expect(status(coarse)).toHaveAttribute('data-state', 'ready');
    expect(await changed(coarse)).toBeLessThan(10);

    // Independent sizes once unlinked; height edits keep the aspect ratio.
    await dialog.getByTestId('nozzle-link-sizes').click();
    await expect(dialog.getByTestId('nozzle-link-sizes')).toHaveAttribute('aria-checked', 'false');
    await fine.getByTestId('nozzle-print-height').fill('5');
    await expect(status(fine)).toHaveAttribute('data-print-width', '10');
    await expect(coarse.getByTestId('nozzle-print-width')).toHaveValue('40');

    // Each preview has its own line width.
    await fine.getByTestId('nozzle-line-width').fill('0.3');
    await expect(fine.getByRole('heading')).toHaveText('Preview 2: 0.3 mm line');
    await expect(status(fine)).toHaveAttribute('data-line-width', '0.3');
    await expect(status(fine)).toHaveAttribute('data-state', 'ready');
    await expect(coarse.getByTestId('nozzle-line-width')).toHaveValue('0.42');

    await dialog.getByTestId('nozzle-use-3d-size').click();
    await expect(coarse.getByTestId('nozzle-print-width')).toHaveValue('20');
    await expect(fine.getByTestId('nozzle-print-width')).toHaveValue('20');

    // All of it ran in the one shared image worker.
    const probe = await page.evaluate(
        () => (window as unknown as { workerProbe: WorkerProbe }).workerProbe
    );
    expect(probe.workers).toBe(1);
    expect(probe.nozzleRequests).toBeGreaterThanOrEqual(5);

    await dialog.getByTestId('nozzle-preview-close').click();
    await expect(dialog).toHaveCount(0);
    // Read-only: no history step, same colors, same pixels.
    await expect(undoButton(page)).toBeDisabled();
    expect(await swatchTitles(page)).toEqual(swatchesBefore);
    expect(await canvasHash(page)).toBe(hashBefore);
    await expect(page.getByText('Image: 220×120', { exact: true })).toBeVisible();
});

test('@smoke Escape and the backdrop close the nozzle preview, not the active tool', async ({
    page,
}) => {
    await page.addInitScript(() => localStorage.clear());
    await page.goto('/app');
    await uploadRectsPng(page, 'nozzle-escape.png', 40, 40, [[0, 0, 40, 40, '#2040C0']]);
    await expect(page.getByText('Image: 40×40', { exact: true })).toBeVisible();
    await page.getByTestId('touchup-tool-brush').click();
    const toolOptions = page.getByTestId('touchup-options');
    await expect(toolOptions).toBeVisible();

    const open = page.getByTestId('nozzle-preview-open');
    await open.click();
    // A plain modal dialog, not an alert dialog.
    const dialog = page.getByRole('dialog');
    await expect(dialog).toHaveAttribute('data-testid', 'nozzle-preview-dialog');
    const lineWidth = dialog.getByTestId('nozzle-line-width').first();
    await lineWidth.fill('5');
    await expect(lineWidth).toHaveAttribute('aria-invalid', 'true');
    await lineWidth.fill('0.42');
    await expect(lineWidth).not.toHaveAttribute('aria-invalid');

    await page.keyboard.press('Escape');
    await expect(page.getByTestId('nozzle-preview-dialog')).toHaveCount(0);
    await expect(toolOptions).toBeVisible();
    await expect(open).toBeFocused();

    await open.click();
    await expect(dialog).toBeVisible();
    await page.mouse.click(4, 4);
    await expect(page.getByTestId('nozzle-preview-dialog')).toHaveCount(0);
    await expect(toolOptions).toBeVisible();

    // Outside the dialog, Escape still leaves the tool.
    await page.keyboard.press('Escape');
    await expect(toolOptions).toHaveCount(0);
});
