import { expect, test, type Page } from '@playwright/test';
import { openWithSample } from './helpers/sampleImage';

const currentSize = (page: Page) => page.getByText('Current', { exact: true }).locator('..');

/** Hex codes of the swatches in display order. */
const order = (page: Page, testId: 'swatch-grid' | 'swatch-list') =>
    page
        .getByTestId(testId)
        .locator('button')
        .evaluateAll((buttons) =>
            buttons.map((b) => (b.getAttribute('title') ?? '').split(' ')[0])
        );

test('@smoke Image colors sort by share or hue, switch to a list, and remember both', async ({
    page,
}) => {
    await openWithSample(page);
    // 40x10: red 200 px, blue 120, green 60, white 20.
    const png = await fourColors(page);
    await page.getByTestId('image-file-input').setInputFiles({
        name: 'shares.png',
        mimeType: 'image/png',
        buffer: Buffer.from(png, 'base64'),
    });
    await expect(currentSize(page)).toContainText('40x10');

    const mostUsed = page.getByRole('button', { name: 'Most used', exact: true });
    const hue = page.getByRole('button', { name: 'Hue', exact: true });
    await expect(mostUsed).toHaveAttribute('aria-pressed', 'true');
    await expect
        .poll(() => order(page, 'swatch-grid'))
        .toEqual(['#ff0000', '#0000ff', '#00ff00', '#ffffff']);

    // Hovering a swatch shows its hex, share and pixel count.
    await page
        .getByTestId('swatch-grid')
        .getByTitle(/^#0000ff /)
        .hover();
    await expect(page.getByTestId('swatch-readout')).toHaveText(
        '#0000ff · 30% of nontransparent pixels · 120 px'
    );

    await hue.click();
    await expect(hue).toHaveAttribute('aria-pressed', 'true');
    await expect
        .poll(() => order(page, 'swatch-grid'))
        .toEqual(['#0000ff', '#00ff00', '#ffffff', '#ff0000']);

    await page.getByRole('button', { name: 'List view', exact: true }).click();
    const list = page.getByTestId('swatch-list');
    await expect(list).toBeVisible();
    await expect(page.getByTestId('swatch-grid')).toHaveCount(0);
    await expect
        .poll(() => order(page, 'swatch-list'))
        .toEqual(['#0000ff', '#00ff00', '#ffffff', '#ff0000']);
    await expect(list.getByRole('button').first()).toContainText('30%');
    await expect(list.getByRole('button').last()).toContainText('50%');

    // Both choices survive a reload, for the next image too.
    await page.reload();
    await page.getByTestId('image-file-input').setInputFiles({
        name: 'shares.png',
        mimeType: 'image/png',
        buffer: Buffer.from(png, 'base64'),
    });
    await expect(currentSize(page)).toContainText('40x10');
    await expect(page.getByRole('button', { name: 'Hue', exact: true })).toHaveAttribute(
        'aria-pressed',
        'true'
    );
    await expect(page.getByRole('button', { name: 'List view', exact: true })).toHaveAttribute(
        'aria-pressed',
        'true'
    );
    await expect(page.getByTestId('swatch-list')).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('kromacut.ui.imageColors.v1'))).toBe(
        JSON.stringify({ sort: 'hue', layout: 'list' })
    );
});

test('@smoke sorting the panel leaves 3D color order and heights alone', async ({ page }) => {
    // The panel sorts a copy; the shared swatches array and its indices are untouched, so 3D
    // mode sees the same colors in the same order with the same heights whatever is shown.
    await page.addInitScript(() => {
        localStorage.setItem(
            'kromacut.autopaint.v1',
            JSON.stringify({ schemaVersion: 2, filaments: [], paintMode: 'manual' })
        );
    });
    await openWithSample(page);
    await page.getByTestId('image-file-input').setInputFiles({
        name: 'shares.png',
        mimeType: 'image/png',
        buffer: Buffer.from(await fourColors(page), 'base64'),
    });
    await expect(currentSize(page)).toContainText('40x10');
    // Switch the panel before 3D mounts for the first time.
    await page.getByRole('button', { name: 'Hue', exact: true }).click();
    await page.getByRole('button', { name: 'List view', exact: true }).click();

    const mode3d = page.getByRole('button', { name: '3D', exact: true });
    const mode2d = page.getByRole('button', { name: '2D', exact: true });
    const rows = () =>
        page.locator('[aria-label^="Color swatch"]').evaluateAll((swatches) =>
            swatches.map((swatch) => {
                const slider = swatch.parentElement?.querySelector('[role="slider"]');
                return `${swatch.getAttribute('aria-label')} @ ${slider?.getAttribute('aria-valuenow')}`;
            })
        );
    const colors = async () => (await rows()).map((row) => row.split(' @ ')[0]);
    await mode3d.click();
    // New colors enter 3D dark to light, independent of the panel's order.
    await expect
        .poll(colors)
        .toEqual([
            'Color swatch: #0000ff',
            'Color swatch: #ff0000',
            'Color swatch: #00ff00',
            'Color swatch: #ffffff',
        ]);
    // Give green its own height so a mix-up between colors and heights would show.
    const green = page
        .getByLabel('Color swatch: #00ff00', { exact: true })
        .locator('..')
        .getByRole('slider');
    const greenBefore = await green.getAttribute('aria-valuenow');
    await green.focus();
    for (let i = 0; i < 5; i++) await green.press('ArrowRight');
    await expect(green).not.toHaveAttribute('aria-valuenow', greenBefore ?? '');
    const before = await rows();

    await mode2d.click();
    await page.getByRole('button', { name: 'Most used', exact: true }).click();
    await page.getByRole('button', { name: 'Grid view', exact: true }).click();
    await mode3d.click();
    await expect.poll(rows).toEqual(before);
});

async function fourColors(page: Page) {
    return page.evaluate(() => {
        const canvas = document.createElement('canvas');
        canvas.width = 40;
        canvas.height = 10;
        const ctx = canvas.getContext('2d')!;
        for (const [x, w, color] of [
            [0, 20, '#ff0000'],
            [20, 12, '#0000ff'],
            [32, 6, '#00ff00'],
            [38, 2, '#ffffff'],
        ] as const) {
            ctx.fillStyle = color;
            ctx.fillRect(x, 0, w, 10);
        }
        return canvas.toDataURL().split(',')[1];
    });
}
