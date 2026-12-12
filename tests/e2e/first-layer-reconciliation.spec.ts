import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';
import { expect, test, type Page } from '@playwright/test';
import { waitForClicksAfterDrag } from './helpers/dragEnd';

async function openTwoColorImage(page: Page, edge: number) {
    await page.addInitScript(() => {
        localStorage.clear();
        localStorage.setItem(
            'kromacut.autopaint.v1',
            JSON.stringify({ schemaVersion: 2, filaments: [], paintMode: 'manual' })
        );
    });
    await page.goto('/app');
    const png = await page.evaluate((edge) => {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 16;
        const ctx = canvas.getContext('2d')!;
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, edge, 16);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(edge, 0, 16 - edge, 16);
        return canvas.toDataURL().split(',')[1];
    }, edge);
    await page.getByTestId('image-file-input').setInputFiles({
        name: 'two-colors.png',
        mimeType: 'image/png',
        buffer: Buffer.from(png, 'base64'),
    });
    const mode3d = page.getByRole('button', { name: '3D', exact: true });
    const mode2d = page.getByRole('button', { name: '2D', exact: true });
    await mode3d.click();
    await page.getByTestId('print-layer-height').fill('0.08');
    await page.getByTestId('print-layer-height').press('Tab');
    await page.getByTestId('print-first-layer-height').fill('0.20');
    await page.getByTestId('print-first-layer-height').press('Tab');
    const firstColor = page.locator('[aria-label^="Color swatch"]').first();
    const firstHeight = firstColor.locator('..').getByRole('slider');
    return { mode2d, mode3d, firstColor, firstHeight };
}

async function moveWhiteFirst(page: Page) {
    const whiteHandle = page
        .getByLabel('Color swatch: #ffffff', { exact: true })
        .locator('..')
        .getByRole('button')
        .first();
    await whiteHandle.scrollIntoViewIfNeeded();
    const source = (await whiteHandle.boundingBox())!;
    const target = (await page
        .getByLabel('Color swatch: #000000', { exact: true })
        .locator('..')
        .getByRole('button')
        .first()
        .boundingBox())!;
    await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
    await page.mouse.down();
    await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, {
        steps: 10,
    });
    await page.mouse.up();
    await expect(page.locator('[aria-label^="Color swatch"]').first()).toHaveAttribute(
        'aria-label',
        'Color swatch: #ffffff'
    );
    await waitForClicksAfterDrag(page);
}

async function applyResize(page: Page) {
    const resize = page.getByTestId('image-resize-percent-slider').locator('..').locator('..');
    await resize.getByRole('button', { name: 'Apply', exact: true }).click();
    await expect(page.getByText('Current', { exact: true }).locator('..')).toContainText('8x8');
}

for (const reordered of [false, true]) {
    test(`@smoke first color height survives resize and history (${reordered ? 'manual order and changing palette size' : 'default order'})`, async ({
        page,
    }) => {
        const { mode2d, mode3d, firstColor, firstHeight } = await openTwoColorImage(
            page,
            reordered ? 7 : 8
        );
        if (reordered) await moveWhiteFirst(page);
        const expectedColor = `Color swatch: ${reordered ? '#ffffff' : '#000000'}`;
        await expect(firstColor).toHaveAttribute('aria-label', expectedColor);
        await firstHeight.press('Home');
        await firstHeight.press('ArrowRight');
        await expect(firstHeight).toHaveAttribute('aria-valuenow', '0.28');
        await mode2d.click();
        await applyResize(page);
        await mode3d.click();
        await expect(firstColor).toHaveAttribute('aria-label', expectedColor);
        if (reordered)
            await expect
                .poll(() => page.locator('[aria-label^="Color swatch"]').count())
                .toBeGreaterThan(2);
        await expect(firstHeight).toHaveAttribute('aria-valuenow', '0.28');
        for (let i = 0; i < 2; i++) {
            for (const [action, size] of [
                ['Undo', '16x16'],
                ['Redo', '8x8'],
            ]) {
                await mode2d.click();
                await page.getByRole('button', { name: action, exact: true }).click();
                await expect(
                    page.getByText('Current', { exact: true }).locator('..')
                ).toContainText(size);
                await mode3d.click();
                await expect(firstColor).toHaveAttribute('aria-label', expectedColor);
                await expect(firstHeight).toHaveAttribute('aria-valuenow', '0.28');
            }
        }
    });
}

test('@smoke height reset order survives resize', async ({ page }) => {
    const { mode2d, mode3d, firstColor, firstHeight } = await openTwoColorImage(page, 8);
    await moveWhiteFirst(page);
    await expect(firstColor).toHaveAttribute('aria-label', 'Color swatch: #ffffff');
    await page.getByRole('button', { name: 'Reset all heights and sorting', exact: true }).click();
    await expect(firstColor).toHaveAttribute('aria-label', 'Color swatch: #000000');
    await firstHeight.press('Home');
    await firstHeight.press('ArrowRight');
    await expect(firstHeight).toHaveAttribute('aria-valuenow', '0.28');
    await mode2d.click();
    await applyResize(page);
    await mode3d.click();
    await expect(firstColor).toHaveAttribute('aria-label', 'Color swatch: #000000');
    await expect(firstHeight).toHaveAttribute('aria-valuenow', '0.28');
});

// 0.28 keeps the old 0.52 on the new grid; 0.25 does not, so stale heights would be re-snapped.
for (const firstLayer of ['0.28', '0.25']) {
    test(`@smoke first layer change to ${firstLayer} without an image resets the restored first color`, async ({
        page,
    }) => {
        const { mode2d, mode3d, firstColor, firstHeight } = await openTwoColorImage(page, 8);
        await firstHeight.press('Home');
        for (let i = 0; i < 4; i++) await firstHeight.press('ArrowRight');
        await expect(firstHeight).toHaveAttribute('aria-valuenow', '0.52');
        // Undo after removing the image restores the previous history entry: the 16x16 import.
        await mode2d.click();
        await applyResize(page);
        await page.getByRole('button', { name: 'Remove image', exact: true }).click();
        await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeEnabled();
        await mode3d.click();
        const swatches = page.locator('[aria-label^="Color swatch"]');
        await expect(swatches).toHaveCount(0);
        await page.getByTestId('print-first-layer-height').fill(firstLayer);
        await page.getByTestId('print-first-layer-height').press('Tab');
        await mode2d.click();
        await page.getByRole('button', { name: 'Undo', exact: true }).click();
        await expect(page.getByText('Current', { exact: true }).locator('..')).toContainText(
            '16x16'
        );
        await mode3d.click();
        await expect(swatches).toHaveCount(2);
        await expect(firstColor).toHaveAttribute('aria-label', 'Color swatch: #000000');
        await expect(firstHeight).toHaveAttribute('aria-valuenow', firstLayer);
    });
}

test('@smoke a first layer thinner than the layer height builds, plans and exports on one grid (#195)', async ({
    page,
}) => {
    await page.addInitScript(() => {
        Object.assign(window, { __KROMACUT_E2E: { buildHistory: [] } });
    });
    const { firstHeight } = await openTwoColorImage(page, 8);
    const firstLayer = page.getByTestId('print-first-layer-height');
    await page.getByTestId('print-layer-height').fill('0.3');
    await page.getByTestId('print-layer-height').press('Tab');
    await firstLayer.fill('0.1');
    await firstLayer.press('Tab');
    await expect(page.getByTestId('print-first-layer-raised')).toContainText('0.3 mm first layer');
    // The first color ends on the printable first layer, not between slicer layers.
    await expect(firstHeight).toHaveAttribute('aria-valuenow', '0.3');

    await page.getByTestId('build-3d-model').click();
    await page.waitForFunction(
        () =>
            (window as unknown as { __KROMACUT_E2E: { buildHistory: unknown[] } }).__KROMACUT_E2E
                .buildHistory.length > 0
    );
    // The second color starts at slicer layer 2, which begins at 0.3 mm.
    await expect(page.getByText(/at layer 2 \(~/)).toBeVisible();
    // The instructions name the first layer the model is built on.
    await expect(page.getByText(/First layer height: 0\.300 mm/)).toBeVisible();

    const item = page.getByTestId('download-3mf');
    if (!(await item.isVisible())) await page.getByTestId('download-3d-model').click();
    const [download] = await Promise.all([page.waitForEvent('download'), item.click()]);
    const zip = await JSZip.loadAsync(await readFile((await download.path())!));
    const project = JSON.parse(await zip.file('Metadata/project_settings.config')!.async('string'));
    expect(project.initial_layer_print_height).toBe('0.3');
    expect(project.layer_height).toBe('0.3');
    const model = await zip.file('3D/3dmodel.model')!.async('string');
    expect(model).toContain('<metadata name="slic3rpe:first_layer_height">0.3</metadata>');
    const zs = new Set([...model.matchAll(/<vertex [^>]*z="([^"]+)"/g)].map((m) => Number(m[1])));
    // Every material boundary is a slicer layer boundary: 0, 0.3, 0.6 mm.
    expect([...zs].sort((a, b) => a - b)).toEqual([0, 0.3, 0.6]);
    // Back at or above the layer height, the note goes away.
    await firstLayer.fill('0.3');
    await firstLayer.press('Tab');
    await expect(page.getByTestId('print-first-layer-raised')).toHaveCount(0);
});
