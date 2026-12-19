import { expect, test, type Page } from '@playwright/test';
import { openWithSample } from './helpers/sampleImage';
import { uploadRectsPng } from './helpers/testImages';
import { currentSize } from './helpers/workspace';
import { downloadedPalette } from './helpers/community';

/** Every supplier palette, as if downloaded from Community palettes: the matcher's catalog. */
const SUPPLIER_PALETTES = [
    'palettes/bambu-lab/pla-basic',
    'palettes/elegoo/pla-rfid',
    'palettes/polymaker/panchroma-basic-pla',
    'palettes/prusament/petg',
    'palettes/prusament/pla',
    'palettes/sunlu/pla-classic',
].map(downloadedPalette);

async function seedSupplierPalettes(page: Page) {
    await page.addInitScript((palettes) => {
        if (localStorage.getItem('kromacut.palettes') === null) {
            localStorage.setItem('kromacut.palettes', JSON.stringify(palettes));
        }
    }, SUPPLIER_PALETTES);
}

/** Each swatch's tooltip: hex, alpha, and pixel count, in display order. */
const swatchTitles = (page: Page) =>
    page
        .getByTestId('swatch-grid')
        .locator('button')
        .evaluateAll((buttons) => buttons.map((b) => b.getAttribute('title') ?? ''));

/** RGBA shown on the 2D canvas at image pixel (x, y) of the fitted, unzoomed 40×10 image. */
async function shownPixel(page: Page, x: number, y: number) {
    const preview = page.getByTestId('canvas-preview');
    const box = (await preview.boundingBox())!;
    const scale = Math.min(box.width / 40, box.height / 10);
    const px = box.x + (box.width - 40 * scale) / 2 + (x + 0.5) * scale;
    const py = box.y + (box.height - 10 * scale) / 2 + (y + 0.5) * scale;
    return preview.evaluate(
        (el, { px, py }) => {
            const canvas = el.querySelector('canvas')!;
            const rect = canvas.getBoundingClientRect();
            const dpr = canvas.width / rect.width;
            const data = canvas
                .getContext('2d')!
                .getImageData(
                    Math.floor((px - rect.left) * dpr),
                    Math.floor((py - rect.top) * dpr),
                    1,
                    1
                ).data;
            return [...data];
        },
        { px, py }
    );
}

const rgba = (hex: string) => {
    const value = parseInt(hex.slice(1, 7), 16);
    return [(value >> 16) & 255, (value >> 8) & 255, value & 255, 255];
};

async function chooseFilter(page: Page, testId: string, option: string) {
    await page.getByTestId(testId).click();
    await page.getByRole('option', { name: option, exact: true }).click();
}

test('@smoke Suggest the closest filaments, preview one live, apply it, undo, and save a palette', async ({
    page,
}) => {
    await seedSupplierPalettes(page);
    await openWithSample(page);
    // 40×10: a brick red 240 px and an off-white 160 px, neither an exact reference color.
    await uploadRectsPng(page, 'filaments.png', 40, 10, [
        [0, 0, 24, 10, 'rgb(200, 50, 40)'],
        [24, 0, 16, 10, 'rgb(240, 240, 240)'],
    ]);
    await expect(currentSize(page)).toContainText('40 × 10');
    const before = ['#c83228  alpha:255  count:240', '#f0f0f0  alpha:255  count:160'];
    await expect.poll(() => swatchTitles(page)).toEqual(before);
    await expect.poll(() => shownPixel(page, 5, 5)).toEqual([200, 50, 40, 255]);

    // A swatch's popover opens the closest reference filaments for that color.
    await page
        .getByTestId('swatch-grid')
        .getByTitle(/^#c83228 /)
        .click();
    // The button label fits whole instead of being cut to "Closest filame…".
    const label = page
        .getByTestId('swatch-merge-popover')
        .getByTestId('swatch-filaments')
        .locator('span');
    await expect(label).toHaveText('Closest filaments…');
    expect(await label.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.getByTestId('swatch-merge-popover').getByTestId('swatch-filaments').click();
    await expect(page.getByTestId('swatch-merge-popover')).toHaveCount(0);
    const panel = page.getByTestId('filament-match');
    await expect(panel).toBeFocused();
    await expect(panel).toContainText('Suggestions for #c83228');
    const note =
        'Reference colors are approximate sRGB swatches from brand color charts, not calibrated print predictions. A printed filament can look different.';
    await expect(panel).toHaveAccessibleDescription(note);
    const info = panel.getByRole('button', { name: 'Closest filaments', exact: true });
    await info.press('Enter');
    const tip = page.getByRole('dialog', { name: 'Closest filaments' });
    await expect(tip).toHaveText(note);
    await page.keyboard.press('Escape');
    await expect(tip).toBeHidden();
    await expect(panel).toBeVisible();
    // Choosing Closest filaments… again for the color already open still moves focus there.
    await page
        .getByTestId('swatch-grid')
        .getByTitle(/^#c83228 /)
        .click();
    await expect(page.getByTestId('swatch-merge-popover')).toBeVisible();
    await page.getByTestId('swatch-merge-popover').getByTestId('swatch-filaments').click();
    await expect(page.getByTestId('swatch-merge-popover')).toHaveCount(0);
    await expect(panel).toBeFocused();
    await expect(panel).toContainText('Suggestions for #c83228');

    // Ten suggestions, closest first by ΔE.
    const suggestions = panel.getByTestId('filament-suggestion');
    await expect(suggestions).toHaveCount(10);
    const deltas = await suggestions.evaluateAll((buttons) =>
        buttons.map((b) => Number(/ΔE ([\d.]+)/.exec(b.textContent ?? '')?.[1]))
    );
    expect(deltas.every((d) => Number.isFinite(d))).toBe(true);
    expect(deltas).toEqual([...deltas].sort((a, b) => a - b));
    const ids = () =>
        suggestions.evaluateAll((buttons) =>
            buttons.map((b) => b.getAttribute('data-filament-id') ?? '')
        );

    // Brand and material filters narrow the list; IDs are stable catalog IDs, not positions.
    await chooseFilter(page, 'filament-brand-filter', 'Prusament');
    await expect
        .poll(async () => (await ids()).every((id) => id.startsWith('prusament-')))
        .toBe(true);
    await chooseFilter(page, 'filament-material-filter', 'PETG');
    await expect
        .poll(async () => (await ids()).every((id) => id.startsWith('prusament-petg-solid/')))
        .toBe(true);
    await expect(suggestions).toHaveCount(10);
    await chooseFilter(page, 'filament-brand-filter', 'Bambu Lab');
    await expect(panel.getByText('No reference filaments match these filters.')).toBeVisible();
    await chooseFilter(page, 'filament-material-filter', 'All materials');
    await expect(suggestions).toHaveCount(10);
    expect((await ids()).every((id) => id.startsWith('bambu-pla-basic/'))).toBe(true);
    await chooseFilter(page, 'filament-brand-filter', 'All brands');
    await expect(suggestions).toHaveCount(10);

    // Choosing the closest one previews it live on the canvas without applying it.
    const closest = suggestions.first();
    const filamentId = (await closest.getAttribute('data-filament-id'))!;
    const filamentHex = (await closest.getAttribute('data-color'))!;
    expect(filamentHex).toMatch(/^#[0-9A-F]{6}$/);
    await closest.click();
    await expect(closest).toHaveAttribute('aria-pressed', 'true');
    const choice = panel.getByTestId('filament-choice');
    await expect(choice).toHaveCount(1);
    await expect(choice).toHaveAttribute('data-from', '#c83228');
    await expect(choice).toHaveAttribute('data-filament-id', filamentId);
    await expect(page.getByTestId('swatch-canvas-caption')).toHaveText(
        'Live preview with reference filament colors · not applied yet'
    );
    await expect.poll(() => shownPixel(page, 5, 5)).toEqual(rgba(filamentHex));
    expect(await shownPixel(page, 30, 5)).toEqual([240, 240, 240, 255]);
    expect(await swatchTitles(page)).toEqual(before);

    // Clicking it again clears the choice and the preview; choosing it again brings both back.
    await closest.click();
    await expect(choice).toHaveCount(0);
    await expect(page.getByTestId('swatch-canvas-caption')).toHaveCount(0);
    await expect.poll(() => shownPixel(page, 5, 5)).toEqual([200, 50, 40, 255]);
    await closest.click();
    await expect.poll(() => shownPixel(page, 5, 5)).toEqual(rgba(filamentHex));

    // Save as palette keeps the chosen filament color; the checked palettes stay as they are.
    const paletteBefore = await page.locator('#palette-select').textContent();
    await panel.getByTestId('filament-palette-name').fill('Brick picks');
    await panel.getByTestId('filament-save-palette').click();
    await expect(panel.getByTestId('filament-palette-feedback')).toHaveText(
        'Saved “Brick picks” as a custom palette. Check it in the Palette list to use it.'
    );
    await expect(page.locator('#palette-select')).toHaveText(paletteBefore ?? '');
    const saved = await page.evaluate(() => {
        for (let i = 0; i < localStorage.length; i++) {
            const value = localStorage.getItem(localStorage.key(i)!) ?? '';
            if (value.includes('Brick picks')) return value;
        }
        return null;
    });
    expect(saved).toContain(filamentHex);

    // Apply bakes the choice into the image at full resolution as one Undo step.
    await panel.getByTestId('filament-apply').click();
    const applied = [`${filamentHex.toLowerCase()}  alpha:255  count:240`, before[1]];
    await expect.poll(() => swatchTitles(page)).toEqual(applied);
    // The choices belonged to the previous image, so the matcher and its preview close, and
    // focus stays in the Image colors card instead of falling back to the page.
    await expect(panel).toHaveCount(0);
    await expect(page.getByTestId('swatch-panel')).toBeFocused();
    await expect(page.getByTestId('swatch-canvas-caption')).toHaveCount(0);
    await expect.poll(() => shownPixel(page, 5, 5)).toEqual(rgba(filamentHex));
    expect(await shownPixel(page, 30, 5)).toEqual([240, 240, 240, 255]);

    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect.poll(() => swatchTitles(page)).toEqual(before);
    await expect.poll(() => shownPixel(page, 5, 5)).toEqual([200, 50, 40, 255]);
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect.poll(() => swatchTitles(page)).toEqual(applied);
});

test('@smoke Escape closes the filament suggestions and returns focus to the swatch', async ({
    page,
}) => {
    await seedSupplierPalettes(page);
    await openWithSample(page);
    await uploadRectsPng(page, 'filaments-escape.png', 40, 10, [
        [0, 0, 24, 10, 'rgb(200, 50, 40)'],
        [24, 0, 16, 10, 'rgb(240, 240, 240)'],
    ]);
    await expect(currentSize(page)).toContainText('40 × 10');
    const swatch = page.getByTestId('swatch-grid').getByTitle(/^#f0f0f0 /);
    await swatch.click();
    await page.getByTestId('swatch-filaments').click();
    const panel = page.getByTestId('filament-match');
    await expect(panel).toBeFocused();
    await expect(panel.getByTestId('filament-suggestion')).toHaveCount(10);
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(swatch).toBeFocused();
});

test('@smoke Closest filaments recolors only opaque pixels and leaves semi-transparent ones', async ({
    page,
}) => {
    await seedSupplierPalettes(page);
    await openWithSample(page);
    // The same RGB fully opaque and at alpha 153 (0.6), which round-trips exactly.
    await uploadRectsPng(page, 'filaments-alpha.png', 40, 10, [
        [0, 0, 24, 10, 'rgb(200, 50, 40)'],
        [24, 0, 16, 10, 'rgba(200, 50, 40, 0.6)'],
    ]);
    await expect(currentSize(page)).toContainText('40 × 10');
    const before = ['#c83228  alpha:255  count:240', '#c83228  alpha:153  count:160'];
    await expect.poll(() => swatchTitles(page)).toEqual(before);

    // A semi-transparent color doesn't offer reference filaments.
    const grid = page.getByTestId('swatch-grid');
    await grid.getByTitle(/alpha:153 /).click();
    await expect(page.getByTestId('swatch-merge-popover')).toBeVisible();
    await expect(page.getByTestId('swatch-filaments')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('swatch-merge-popover')).toHaveCount(0);

    await grid.getByTitle(/alpha:255 /).click();
    await page.getByTestId('swatch-filaments').click();
    const panel = page.getByTestId('filament-match');
    await expect(panel).toBeFocused();
    const closest = panel.getByTestId('filament-suggestion').first();
    const filamentHex = (await closest.getAttribute('data-color'))!.toLowerCase();
    await closest.click();
    await expect(page.getByTestId('swatch-canvas-caption')).toBeVisible();
    await expect.poll(() => shownPixel(page, 5, 5)).toEqual(rgba(filamentHex));

    // Escape goes back to the opaque swatch, not the semi-transparent one of the same RGB.
    await page.keyboard.press('Escape');
    await expect(grid.getByTitle(/alpha:255 /)).toBeFocused();

    await panel.getByTestId('filament-apply').click();
    await expect
        .poll(() => swatchTitles(page))
        .toEqual([`${filamentHex}  alpha:255  count:240`, before[1]]);
    await expect(page.getByTestId('swatch-panel')).toBeFocused();
});

test('@smoke A palette save that fails says so and leaves the palettes unchanged', async ({
    page,
}) => {
    await seedSupplierPalettes(page);
    await openWithSample(page);
    await uploadRectsPng(page, 'filaments-save.png', 40, 10, [
        [0, 0, 24, 10, 'rgb(200, 50, 40)'],
        [24, 0, 16, 10, 'rgb(240, 240, 240)'],
    ]);
    await expect(currentSize(page)).toContainText('40 × 10');
    await page
        .getByTestId('swatch-grid')
        .getByTitle(/^#c83228 /)
        .click();
    await page.getByTestId('swatch-filaments').click();
    const panel = page.getByTestId('filament-match');
    await panel.getByTestId('filament-suggestion').first().click();
    await expect(panel.getByTestId('filament-choice')).toHaveCount(1);

    // Browser storage is full: saving the custom palettes throws.
    await page.evaluate(() => {
        const setItem = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key: string, value: string) {
            if (key === 'kromacut.palettes') {
                throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
            }
            return setItem.call(this, key, value);
        };
    });
    const paletteBefore = await page.locator('#palette-select').textContent();
    await panel.getByTestId('filament-palette-name').fill('Not saved');
    await panel.getByTestId('filament-save-palette').click();
    await expect(panel.getByTestId('filament-palette-feedback')).toHaveText(
        'The palette could not be saved. Free browser storage and try again.'
    );
    await expect(page.locator('#palette-select')).toHaveText(paletteBefore ?? '');
    expect(
        await page.evaluate(() => localStorage.getItem('kromacut.palettes') ?? '')
    ).not.toContain('Not saved');
    // The choice is still there to apply or save again.
    await expect(panel.getByTestId('filament-choice')).toHaveCount(1);
});

test('@smoke Closest filaments says how to get suggestions when no supplier palette is downloaded', async ({
    page,
}) => {
    await openWithSample(page);
    await uploadRectsPng(page, 'filaments-empty.png', 40, 10, [
        [0, 0, 24, 10, 'rgb(200, 50, 40)'],
        [24, 0, 16, 10, 'rgb(240, 240, 240)'],
    ]);
    await expect(currentSize(page)).toContainText('40 × 10');
    await page.getByTestId('swatch-grid').getByTitle(/^#c83228 /).click();
    await page.getByTestId('swatch-filaments').click();
    const panel = page.getByTestId('filament-match');
    await expect(panel.getByTestId('filament-suggestion')).toHaveCount(0);
    await expect(panel.getByTestId('filament-match-empty')).toHaveText(
        'No supplier palettes yet. Get them from Palette → Import → Community palettes…'
    );
});
