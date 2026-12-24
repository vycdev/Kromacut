import { expect, test, type Locator, type Page } from '@playwright/test';
import { uploadRectsPng } from './helpers/testImages';
import { canvasSize, swatchTitles, undoButton } from './helpers/workspace';

type WorkerProbe = {
    workers: number;
    nozzleRequests: number;
    mergeRequests: number;
    cancelled: number;
    /** Keeps the next merge request back until `sendMerge` is called. */
    holdMerge?: boolean;
    sendMerge?: () => void;
};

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

/**
 * Waits until a dialog has finished opening: its open animation is done and one more task has run.
 * Radix starts listening for outside pointer-downs one task after the dialog mounts, so the click
 * that opened it can't close it again. Chromium handles queued input before that timer, so a
 * backdrop click sent the moment the dialog is visible can arrive first and be ignored (#297).
 */
const finishedOpening = (dialog: Locator) =>
    dialog.evaluate(async (element) => {
        await Promise.all(element.getAnimations().map((animation) => animation.finished));
        await new Promise((resolve) => setTimeout(resolve));
    });

/** Counts image-worker requests by kind, to show the work stays in the shared worker. */
async function probeImageWorker(page: Page) {
    await page.addInitScript(() => {
        localStorage.clear();
        const probe: WorkerProbe = {
            workers: 0,
            nozzleRequests: 0,
            mergeRequests: 0,
            cancelled: 0,
        };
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
                    if (data?.kind === 'narrow-merge') probe.mergeRequests++;
                    if (data?.kind === 'cancel') probe.cancelled++;
                    const send = () =>
                        Array.isArray(options) ? post(data, options) : post(data, options);
                    if (data?.kind === 'narrow-merge' && probe.holdMerge) probe.sendMerge = send;
                    else send();
                };
            }
        };
    });
}

const workerProbe = (page: Page) =>
    page.evaluate(() => {
        const { sendMerge, ...probe } = (window as unknown as { workerProbe: WorkerProbe })
            .workerProbe;
        return { ...probe, mergeHeld: !!sendMerge };
    });

test('@smoke narrow nozzle previews fit both sizes and all four translated views', async ({
    page,
}) => {
    await page.setViewportSize({ width: 320, height: 768 });
    await page.addInitScript(() => localStorage.setItem('kromacut.language.v1', 'de'));
    await page.goto('/app');
    await page.getByTestId('start-try-sample').click();
    await page.getByTestId('nozzle-preview-open').click();
    const dialog = page.getByTestId('nozzle-preview-dialog');
    await expect(dialog).toBeVisible();
    await finishedOpening(dialog);
    await page.evaluate(() => document.fonts.ready);
    const useSize = (await dialog.getByTestId('nozzle-use-3d-size').boundingBox())!;
    for (const id of ['nozzle-print-width', 'nozzle-print-height']) {
        const field = (await dialog.getByTestId(id).boundingBox())!;
        expect(field.width).toBeGreaterThan(100);
        expect(field.y + field.height).toBeLessThan(useSize.y);
    }
    const views = dialog.getByTestId(/^nozzle-view-/);
    await expect(views).toHaveCount(4);
    const rows = await views.evaluateAll((buttons) =>
        buttons.map((button) => button.getBoundingClientRect().top)
    );
    expect(rows[0]).toBe(rows[1]);
    expect(rows[2]).toBe(rows[3]);
    expect(rows[0]).toBeLessThan(rows[2]);
    expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);

    const columns = dialog.getByTestId('nozzle-preview-column');
    await expect(columns).toHaveCount(2);
    for (const column of await columns.all()) {
        const heading = (await column.getByRole('heading').boundingBox())!;
        const width = (await column.getByTestId('nozzle-line-width').boundingBox())!;
        expect(heading.y + heading.height / 2).toBeCloseTo(width.y + width.height / 2, 0);
    }

    await dialog.evaluate((el) => el.scrollTo(0, el.scrollHeight));
    await expect(dialog.getByRole('heading', { level: 2 })).toBeInViewport({ ratio: 0.99 });
    await expect(dialog.getByTestId('dialog-corner-close')).toBeInViewport({ ratio: 0.99 });
});

test('@smoke nozzle preview compares line widths without changing the image', async ({ page }) => {
    await probeImageWorker(page);
    await page.goto('/app');
    // A blue field inside transparent margins, with a red bar 3 px (0.3 mm) wide.
    await uploadRectsPng(page, 'nozzle-bar.png', 220, 120, [
        [10, 10, 200, 100, '#2040C0'],
        [100, 20, 3, 80, '#E01010'],
    ]);
    await expect(canvasSize(page, '220 × 120 px')).toBeVisible();
    await expect(undoButton(page)).toBeDisabled();
    const swatchesBefore = await swatchTitles(page);
    const hashBefore = await canvasHash(page);

    await page.getByTestId('nozzle-preview-open').click();
    const dialog = page.getByTestId('nozzle-preview-dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('not a sliced toolpath');
    // Transparent margins are excluded from the exact visible size, listed behind the ⓘ.
    await dialog.getByRole('button', { name: 'About Nozzle size preview' }).click();
    await expect(page.getByTestId('nozzle-source-info')).toContainText('200 × 100 px');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('nozzle-source-info')).toHaveCount(0);
    await expect(dialog).toBeVisible();

    const columns = dialog.getByTestId('nozzle-preview-column');
    await expect(columns).toHaveCount(2);
    const coarse = columns.nth(0);
    const fine = columns.nth(1);
    await expect(coarse.getByTestId('nozzle-line-width')).toHaveValue('0.42');
    await expect(fine.getByTestId('nozzle-line-width')).toHaveValue('0.21');
    // One print size for both previews: 200 px at the default 0.1 mm/pixel.
    const printWidth = dialog.getByTestId('nozzle-print-width');
    await expect(printWidth).toHaveCount(1);
    await expect(printWidth).toHaveValue('20');
    await expect(dialog.getByTestId('nozzle-print-height')).toHaveValue('10');

    const status = (column: typeof coarse) => column.getByTestId('nozzle-preview-status');
    await expect(status(coarse)).toHaveAttribute('data-state', 'ready');
    await expect(status(fine)).toHaveAttribute('data-state', 'ready');
    // The 0.42 mm line loses the bar; the 0.21 mm line keeps it.
    const changed = async (column: typeof coarse) =>
        Number(await status(column).getAttribute('data-changed'));
    expect(await changed(coarse)).toBeGreaterThan(0);
    expect(await changed(fine)).toBeLessThan(await changed(coarse));
    await expect(status(coarse)).toContainText('Estimated change');

    // Views are shared: too narrow (with a legend), original, and back to the estimate.
    await dialog.getByTestId('nozzle-view-narrow').click();
    await expect(dialog.getByTestId('nozzle-view-narrow')).toHaveAttribute('aria-pressed', 'true');
    await expect(coarse.getByTestId('nozzle-preview-canvas')).toHaveAttribute(
        'data-view',
        'narrow'
    );
    await expect(fine.getByTestId('nozzle-preview-canvas')).toHaveAttribute('data-view', 'narrow');
    const legend = coarse.getByTestId('nozzle-legend');
    await expect(legend).toBeVisible();
    await expect(legend).toContainText('next to a wider color');
    await expect(legend).toContainText('no wider color');
    expect(Number(await status(coarse).getAttribute('data-narrow'))).toBeGreaterThan(0);
    expect(Number(await status(fine).getAttribute('data-narrow'))).toBe(0);
    await dialog.getByTestId('nozzle-view-original').click();
    await expect(legend).toHaveCount(0);
    await expect(status(coarse)).toContainText('cropped to its visible area');
    await dialog.getByTestId('nozzle-view-estimate').click();

    // A new print size applies to both previews.
    await printWidth.fill('40');
    await expect(dialog.getByTestId('nozzle-print-height')).toHaveValue('20');
    await expect(status(fine)).toHaveAttribute('data-print-width', '40');
    await expect(status(fine)).toHaveAttribute('data-state', 'ready');
    // At twice the size even the 0.42 mm line has room for the bar.
    await expect(status(coarse)).toHaveAttribute('data-print-width', '40');
    await expect(status(coarse)).toHaveAttribute('data-state', 'ready');
    expect(await changed(coarse)).toBeLessThan(10);
    // Height edits keep the aspect ratio.
    await dialog.getByTestId('nozzle-print-height').fill('5');
    await expect(status(fine)).toHaveAttribute('data-print-width', '10');
    await expect(printWidth).toHaveValue('10');

    // Each preview has its own line width.
    await fine.getByTestId('nozzle-line-width').fill('0.3');
    const heading = fine.getByRole('heading');
    // Read the rendered desktop title without the hidden short phone label.
    await expect(heading).toHaveText('Preview 2: 0.3 mm line', { useInnerText: true });
    await expect(heading).toHaveAccessibleName('Preview 2: 0.3 mm line');
    await expect(status(fine)).toHaveAttribute('data-line-width', '0.3');
    await expect(status(fine)).toHaveAttribute('data-state', 'ready');
    await expect(coarse.getByTestId('nozzle-line-width')).toHaveValue('0.42');

    await dialog.getByTestId('nozzle-use-3d-size').click();
    await expect(printWidth).toHaveValue('20');
    await expect(status(fine)).toHaveAttribute('data-print-width', '20');

    // All of it ran in the one shared image worker.
    const probe = await workerProbe(page);
    expect(probe.workers).toBe(1);
    expect(probe.nozzleRequests).toBeGreaterThanOrEqual(5);
    expect(probe.mergeRequests).toBe(0);

    await dialog.getByTestId('nozzle-preview-close').click();
    await expect(dialog).toHaveCount(0);
    // Previewing alone is read-only: no history step, same colors, same pixels.
    await expect(undoButton(page)).toBeDisabled();
    expect(await swatchTitles(page)).toEqual(swatchesBefore);
    expect(await canvasHash(page)).toBe(hashBefore);
    await expect(canvasSize(page, '220 × 120 px')).toBeVisible();
});

test('@smoke the estimate never takes a color across a transparent gap (#310)', async ({
    page,
}) => {
    await page.addInitScript(() => localStorage.clear());
    await page.goto('/app');
    // A wide red block, a 1 px transparent gap, a 3 px blue line and green. Green also runs below
    // the gap, so both sides join up. The 0.42 mm line takes the blue line over: the red across
    // the gap is nearer in a straight line, but only green is reachable without crossing it.
    await uploadRectsPng(page, 'nozzle-gap.png', 24, 16, [
        [0, 0, 8, 10, '#FF0A0A'],
        [9, 0, 3, 10, '#1428C8'],
        [12, 0, 12, 10, '#14B428'],
        [0, 10, 24, 6, '#14B428'],
    ]);
    await expect(canvasSize(page, '24 × 16 px')).toBeVisible();
    await page.getByTestId('nozzle-preview-open').click();
    const dialog = page.getByTestId('nozzle-preview-dialog');
    const coarse = dialog.getByTestId('nozzle-preview-column').nth(0);
    await expect(coarse.getByTestId('nozzle-line-width')).toHaveValue('0.42');
    await expect(coarse.getByTestId('nozzle-preview-status')).toHaveAttribute(
        'data-state',
        'ready'
    );
    const canvas = coarse.getByTestId('nozzle-preview-canvas');
    // The blue line's column next to the gap, as RGBA from the preview canvas.
    const besideGap = () =>
        canvas.evaluate((element: HTMLCanvasElement) =>
            [...element.getContext('2d')!.getImageData(9, 2, 1, 1).data].join(',')
        );
    const green = '20,180,40,255';
    await expect(canvas).toHaveAttribute('data-view', 'estimate');
    await expect.poll(besideGap).toBe(green);
    await dialog.getByTestId('nozzle-view-merged').click();
    await expect(canvas).toHaveAttribute('data-view', 'merged');
    await expect.poll(besideGap).toBe(green);
});

test('@smoke Escape and the backdrop close the nozzle preview, not the active tool', async ({
    page,
}) => {
    await page.addInitScript(() => localStorage.clear());
    await page.goto('/app');
    await uploadRectsPng(page, 'nozzle-escape.png', 40, 40, [[0, 0, 40, 40, '#2040C0']]);
    await expect(canvasSize(page, '40 × 40 px')).toBeVisible();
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
    await finishedOpening(dialog);
    await page.mouse.click(4, 4);
    await expect(page.getByTestId('nozzle-preview-dialog')).toHaveCount(0);
    await expect(toolOptions).toBeVisible();

    // Outside the dialog, Escape still leaves the tool.
    await page.keyboard.press('Escape');
    await expect(toolOptions).toHaveCount(0);
});

test('@smoke merging narrow regions previews, applies as one step and undoes', async ({ page }) => {
    await probeImageWorker(page);
    await page.goto('/app');
    // A blue field inside transparent margins, with a red bar 3 px (0.3 mm) wide.
    await uploadRectsPng(page, 'nozzle-merge.png', 220, 120, [
        [10, 10, 200, 100, '#2040C0'],
        [100, 20, 3, 80, '#E01010'],
    ]);
    await expect(canvasSize(page, '220 × 120 px')).toBeVisible();
    await expect(undoButton(page)).toBeDisabled();
    const swatchesBefore = await swatchTitles(page);
    expect(swatchesBefore.some((title) => /e01010/i.test(title ?? ''))).toBe(true);
    const hashBefore = await canvasHash(page);

    await page.getByTestId('nozzle-preview-open').click();
    const dialog = page.getByTestId('nozzle-preview-dialog');
    const columns = dialog.getByTestId('nozzle-preview-column');
    const coarse = columns.nth(0);
    const fine = columns.nth(1);
    const status = (column: typeof coarse) => column.getByTestId('nozzle-preview-status');
    const apply = dialog.getByTestId('nozzle-merge-apply');

    // The Merged view shows the merge: the 0.42 mm line merges the bar, 0.21 mm has nothing to do.
    await dialog.getByTestId('nozzle-view-merged').click();
    await expect(coarse.getByTestId('nozzle-preview-canvas')).toHaveAttribute(
        'data-view',
        'merged'
    );
    await expect(status(coarse)).toHaveAttribute('data-state', 'ready');
    await expect(status(fine)).toHaveAttribute('data-state', 'ready');
    expect(Number(await status(coarse).getAttribute('data-merged'))).toBeGreaterThan(0);
    await expect(status(coarse)).toContainText('Merging changes');
    await expect(status(fine)).toHaveAttribute('data-merged', '0');
    await expect(status(fine)).toContainText('Nothing too narrow');
    // The footer note only appears for an image too large to merge.
    await expect(dialog.getByTestId('nozzle-merge-note')).toHaveCount(0);

    // Apply follows the selected preview.
    await expect(coarse).toHaveAttribute('data-selected', 'true');
    await expect(apply).toHaveText('Merge narrow regions (0.42 mm)');
    await expect(apply).toBeEnabled();
    await fine.getByTestId('nozzle-preview-select').check();
    await expect(fine).toHaveAttribute('data-selected', 'true');
    await expect(apply).toHaveText('Merge narrow regions (0.21 mm)');
    await expect(apply).toBeDisabled();
    await coarse.getByRole('heading').click();
    await expect(coarse).toHaveAttribute('data-selected', 'true');
    await expect(apply).toBeEnabled();

    // Both rules preview; the bar merges into the blue around it either way.
    await dialog.getByTestId('nozzle-merge-rule-similar').click();
    await expect(dialog.getByTestId('nozzle-merge-rule-similar')).toHaveAttribute(
        'aria-pressed',
        'true'
    );
    await expect(status(coarse)).toHaveAttribute('data-state', 'ready');
    expect(Number(await status(coarse).getAttribute('data-merged'))).toBeGreaterThan(0);
    expect((await workerProbe(page)).mergeRequests).toBe(0);

    await apply.click();
    await expect(dialog).toHaveCount(0);
    // One history step; the red bar is gone at full resolution.
    await expect(undoButton(page)).toBeEnabled();
    await expect
        .poll(async () => (await swatchTitles(page)).some((t) => /e01010/i.test(t ?? '')))
        .toBe(false);
    expect(await canvasHash(page)).not.toBe(hashBefore);
    const probe = await workerProbe(page);
    expect(probe.mergeRequests).toBe(1);
    expect(probe.workers).toBe(1);

    await undoButton(page).click();
    await expect(undoButton(page)).toBeDisabled();
    await expect.poll(() => swatchTitles(page)).toEqual(swatchesBefore);
    await expect.poll(() => canvasHash(page)).toBe(hashBefore);
});

test('@smoke a merge of narrow regions still commits after switching to 3D', async ({ page }) => {
    const alerts: string[] = [];
    page.on('dialog', (dialog) => {
        alerts.push(dialog.message());
        void dialog.dismiss();
    });
    await probeImageWorker(page);
    await page.goto('/app');
    await uploadRectsPng(page, 'nozzle-merge.png', 220, 120, [
        [10, 10, 200, 100, '#2040C0'],
        [100, 20, 3, 80, '#E01010'],
    ]);
    await expect(canvasSize(page, '220 × 120 px')).toBeVisible();
    await page.getByTestId('nozzle-preview-open').click();
    const apply = page.getByTestId('nozzle-merge-apply');
    await expect(apply).toBeEnabled();
    await page.evaluate(() => {
        (window as unknown as { workerProbe: WorkerProbe }).workerProbe.holdMerge = true;
    });
    await apply.click();
    await expect.poll(async () => (await workerProbe(page)).mergeHeld).toBe(true);

    // 3D unmounts the preview that owns the worker.
    const tab3d = page.getByRole('button', { name: '3D model', exact: true });
    await tab3d.click();
    await expect(tab3d).toHaveAttribute('aria-pressed', 'true');
    await page.evaluate(() =>
        (window as unknown as { workerProbe: WorkerProbe }).workerProbe.sendMerge?.()
    );
    await page.getByRole('button', { name: '2D image', exact: true }).click();
    await expect(undoButton(page)).toBeEnabled();
    await expect
        .poll(async () => (await swatchTitles(page)).map((t) => /#\w{6}/.exec(t ?? '')?.[0]))
        .toEqual(['#000000', '#2040c0']); // Black is the transparent margin.
    expect(alerts).toEqual([]);
});

test('@smoke a sampled preview leaves the merge decision to full resolution', async ({ page }) => {
    await page.addInitScript(() => localStorage.clear());
    await page.goto('/app');
    // 1200 × 1200 is sampled for the preview; a 1 px stripe falls between the samples.
    await uploadRectsPng(page, 'nozzle-sampled.png', 1200, 1200, [
        [0, 0, 1200, 1200, '#2040C0'],
        [601, 0, 1, 1200, '#E01010'],
    ]);
    await expect(canvasSize(page, '1200 × 1200 px')).toBeVisible();
    await page.getByTestId('nozzle-preview-open').click();
    const dialog = page.getByTestId('nozzle-preview-dialog');
    await dialog.getByRole('button', { name: 'About Nozzle size preview' }).click();
    await expect(page.getByTestId('nozzle-source-info')).toContainText('Previewed at');
    await page.keyboard.press('Escape');
    await dialog.getByTestId('nozzle-print-width').fill('240');
    const fine = dialog.getByTestId('nozzle-preview-column').nth(1);
    await fine.getByTestId('nozzle-preview-select').check();
    const status = fine.getByTestId('nozzle-preview-status');
    await expect(status).toHaveAttribute('data-print-width', '240');
    await expect(status).toHaveAttribute('data-state', 'ready');
    // The preview misses the stripe, but Apply still runs on every pixel.
    await expect(status).toHaveAttribute('data-merged', '0');
    await dialog.getByTestId('nozzle-view-merged').click();
    await expect(status).toContainText('merging still checks every pixel');
    const apply = dialog.getByTestId('nozzle-merge-apply');
    await expect(apply).toHaveText('Merge narrow regions (0.21 mm)');
    await expect(apply).toBeEnabled();
    await apply.click();
    await expect(dialog).toHaveCount(0);
    await expect(undoButton(page)).toBeEnabled();
    await expect
        .poll(async () => (await swatchTitles(page)).some((t) => /e01010/i.test(t ?? '')))
        .toBe(false);
});
