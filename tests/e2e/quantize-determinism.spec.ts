import { expect, test, type Page } from '@playwright/test';
import { ROCCO_INPUT, ROCCO_KMEANS_16 } from './helpers/quantizeGoldens';
import { openWithSample } from './helpers/sampleImage';
import { uploadRectsPng, type CanvasRect } from './helpers/testImages';
import {
    currentSize,
    setWasmEnabled,
    encodedCanvasDigests,
    installEncodedCanvasDigests,
} from './helpers/workspace';
import { downloadedPalette } from './helpers/community';

test.beforeEach(async ({ page }) => {
    await installEncodedCanvasDigests(page, 1000, 835);
    // The Bambu supplier palette, as if downloaded from Community palettes. After the digest
    // hook, which clears storage on every load.
    await page.addInitScript((palette) => {
        localStorage.setItem('kromacut.palettes', JSON.stringify([palette]));
    }, downloadedPalette('palettes/bambu-lab/pla-basic'));
    await openWithSample(page);
    await expect(currentSize(page)).toContainText('1024 × 1024');
    await page.getByTestId('image-file-input').setInputFiles('tests/assets/rocco__source.png');
    await expect(currentSize(page)).toContainText('1000 × 835');
});

test('@smoke K-means quantization repeats exactly and Algorithm Weight is automatic', async ({
    page,
}) => {
    // Weight is chosen automatically; the field is gone.
    await expect(page.locator('#weight')).toHaveCount(0);
    await expect(page.getByText('Algorithm Weight', { exact: true })).toHaveCount(0);
    await expect(page.locator('#final-colors')).toHaveValue('16');

    const apply = page.getByTestId('quantize-apply');
    for (const attempt of [1, 2]) {
        const seen = (await encodedCanvasDigests(page)).length;
        await apply.click();
        await expect.poll(async () => (await encodedCanvasDigests(page)).length).toBe(seen + 2);
        await expect(apply).toBeEnabled();
        const [input, output] = (await encodedCanvasDigests(page)).slice(seen);
        expect(input, `input ${attempt}`).toBe(ROCCO_INPUT);
        expect(output, `output ${attempt}`).toBe(ROCCO_KMEANS_16);
        await page.getByRole('button', { name: 'Undo', exact: true }).click();
        await expect(apply).toBeEnabled();
    }
});

/** Applies the default quantization once and returns the digest of its result. */
async function applyOnce(page: Page) {
    const apply = page.getByTestId('quantize-apply');
    const seen = (await encodedCanvasDigests(page)).length;
    await apply.click();
    await expect.poll(async () => (await encodedCanvasDigests(page)).length).toBe(seen + 2);
    await expect(apply).toBeEnabled();
    const [input, output] = (await encodedCanvasDigests(page)).slice(seen);
    expect(input).toBe(ROCCO_INPUT);
    return output;
}

test('@smoke WebAssembly, on by default, quantizes to the same pinned result as JavaScript', async ({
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
    const swatchTitles = () =>
        page
            .locator('button[title^="#"]')
            .evaluateAll((buttons) => buttons.map((button) => button.getAttribute('title')));
    // JavaScript first, for the swatches to compare with.
    await setWasmEnabled(page, false);
    expect(await applyOnce(page)).toBe(ROCCO_KMEANS_16);
    await expect.poll(async () => (await swatchTitles()).length).toBe(16);
    const jsSwatches = await swatchTitles();
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(page.getByTestId('quantize-apply')).toBeEnabled();

    await setWasmEnabled(page, true);
    // The kernels are only fetched once an Apply asks for them.
    expect(wasmRequests).toEqual([]);
    expect(await applyOnce(page)).toBe(ROCCO_KMEANS_16);
    expect(wasmRequests).toHaveLength(1);
    await expect.poll(swatchTitles).toEqual(jsSwatches);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(page.getByTestId('quantize-apply')).toBeEnabled();
    // A second Apply reuses the loaded kernels.
    expect(await applyOnce(page)).toBe(ROCCO_KMEANS_16);
    expect(wasmRequests).toHaveLength(1);
    expect(warnings.filter((text) => text.includes('WebAssembly'))).toEqual([]);
});

test('@smoke Median Cut gives the same image with and without WebAssembly', async ({ page }) => {
    const warnings: string[] = [];
    page.on('console', (message) => {
        if (message.type() === 'warning') warnings.push(message.text());
    });
    // Rocco has only 128 colors, no more than Median Cut keeps; 5,000 colors make it choose.
    const rects: CanvasRect[] = [];
    for (let x = 0; x < 1000; x++) {
        for (let band = 0; band < 5; band++) {
            const r = (x * 7 + band * 50) % 256;
            const g = (x >> 2) % 256;
            const b = (band * 61 + x * 3) % 256;
            rects.push([x, band * 167, 1, 167, `rgb(${r}, ${g}, ${b})`]);
        }
    }
    await uploadRectsPng(page, 'many-colors.png', 1000, 835, rects);
    await expect(currentSize(page)).toContainText('1000 × 835');
    await page.locator('#algorithm').click();
    await page.getByRole('option', { name: 'Median-cut' }).click();
    await expect(page.locator('#algorithm')).toContainText('Median-cut');
    const apply = page.getByTestId('quantize-apply');
    const applyDigests = async () => {
        const seen = (await encodedCanvasDigests(page)).length;
        await apply.click();
        await expect.poll(async () => (await encodedCanvasDigests(page)).length).toBe(seen + 2);
        await expect(apply).toBeEnabled();
        return (await encodedCanvasDigests(page)).slice(seen);
    };
    await setWasmEnabled(page, false);
    const [input, js] = await applyDigests();
    expect(js).not.toBe(input);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(apply).toBeEnabled();

    await setWasmEnabled(page, true);
    expect(await applyDigests()).toEqual([input, js]);
    expect(warnings.filter((text) => text.includes('WebAssembly'))).toEqual([]);
});

test('@smoke quantize falls back to JavaScript when WebAssembly fails to load', async ({
    page,
}) => {
    await page.route('**/*.wasm', (route) => route.fulfill({ status: 404, body: 'missing' }));
    const warning = page.waitForEvent(
        'console',
        (message) =>
            message.type() === 'warning' &&
            message.text().startsWith('Quantize used JavaScript instead of WebAssembly')
    );
    expect(await applyOnce(page)).toBe(ROCCO_KMEANS_16);
    expect((await warning).text()).toContain('404');
});

test('@smoke comparing the algorithms previews each one and applies the chosen one', async ({
    page,
}) => {
    const algorithm = page.getByRole('combobox', { name: 'Algorithm', exact: true });
    await page.getByRole('button', { name: 'Compare algorithms', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Compare algorithms' });
    const tiles = dialog.getByTestId('compare-algorithm');
    await expect(tiles).toHaveCount(6);
    await expect(dialog.getByRole('button', { name: 'K-means', exact: true })).toHaveAttribute(
        'aria-pressed',
        'true'
    );
    await expect(dialog.locator('canvas')).toHaveCount(6);
    const previews = await dialog
        .locator('canvas')
        .evaluateAll((all) => all.map((canvas) => (canvas as HTMLCanvasElement).toDataURL()));
    // Median-cut keeps this image's 128 colors, so it matches None.
    expect(new Set(previews).size).toBe(5);

    // Cancel changes nothing.
    await dialog.getByRole('button', { name: 'Octree', exact: true }).click();
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(algorithm).toContainText('K-means');
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();

    await page.getByRole('button', { name: 'Compare algorithms', exact: true }).click();
    await dialog.getByRole('button', { name: 'Octree', exact: true }).click();
    await dialog.getByRole('button', { name: 'Apply', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(algorithm).toContainText('Octree');
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeEnabled();
    await page.getByTestId('history-menu').click();
    await expect(page.getByRole('button', { name: /^Reduced to 16 colors/ })).toHaveCount(1);
});

test('@smoke comparing a photo shows None last', async ({ page }) => {
    // Every pixel its own color: None merges them one by one, which takes the longest.
    const png = await page.evaluate(() => {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 500;
        const ctx = canvas.getContext('2d')!;
        const pixels = ctx.createImageData(500, 500);
        for (let i = 0; i < 250_000; i++) {
            const color = i * 64;
            pixels.data.set([color >> 16, (color >> 8) & 255, color & 255, 255], i * 4);
        }
        ctx.putImageData(pixels, 0, 0);
        return canvas.toDataURL().split(',')[1];
    });
    await page.getByTestId('image-file-input').setInputFiles({
        name: 'photo.png',
        mimeType: 'image/png',
        buffer: Buffer.from(png, 'base64'),
    });
    await expect(currentSize(page)).toContainText('500 × 500');
    // The algorithms in the order their previews appear.
    const finished = await page.evaluateHandle(() => {
        const names: string[] = [];
        new MutationObserver(() => {
            const tiles = '[data-testid="compare-algorithm"][aria-busy="false"]';
            document.querySelectorAll(tiles).forEach((tile) => {
                const name = tile.textContent ?? '';
                if (!names.includes(name)) names.push(name);
            });
        }).observe(document.body, { subtree: true, childList: true, attributes: true });
        return names;
    });
    await page.getByRole('button', { name: 'Compare algorithms', exact: true }).click();
    await expect.poll(async () => (await finished.jsonValue()).length, { timeout: 60_000 }).toBe(6);
    expect((await finished.jsonValue()).at(-1)).toBe('None (postprocess only)');
    await expect(
        page.getByRole('dialog', { name: 'Compare algorithms' }).locator('canvas')
    ).toHaveCount(6);
});

test('@smoke the quantization reset arrow restores Auto, 16 colors and K-means', async ({
    page,
}) => {
    const palette = page.locator('#palette-select');
    const colors = page.locator('#final-colors');
    const algorithm = page.getByRole('combobox', { name: 'Algorithm', exact: true });
    await palette.click();
    await page.getByRole('option', { name: /Bambu Lab PLA Basic \(30\)/ }).click();
    await page.keyboard.press('Escape');
    await expect(palette).toContainText('Bambu Lab PLA Basic');
    await expect(colors).toBeHidden();
    await algorithm.click();
    await page.getByRole('option', { name: 'Octree', exact: true }).click();
    await expect(algorithm).toContainText('Octree');
    await page.getByRole('button', { name: 'Reset color reduction' }).click();
    await expect(palette).toContainText('Auto');
    await expect(colors).toBeEnabled();
    await expect(colors).toHaveValue('16');
    await expect(algorithm).toContainText('K-means');
});

test('@smoke a fixed palette without dark tones shows a gap note, and Keep detail keeps stripes apart', async ({
    page,
}) => {
    // A black block (40% of the image), a white column, and 2-pixel stripes of two dark grays.
    // The 4-gray palette starts at 20% lightness: black is more than ΔE 20 from all of it, and
    // both grays are nearest to its darkest color. The white column keeps the black block from
    // touching the stripes, so only the stripes' own boundary matters.
    const rects: CanvasRect[] = [
        [0, 0, 20, 20, '#000000'],
        [20, 0, 2, 20, '#ffffff'],
    ];
    for (let x = 22; x < 50; x += 2) {
        rects.push([x, 0, 2, 20, (x / 2) % 2 ? '#2e2e2e' : '#404040']);
    }
    await uploadRectsPng(page, 'gap.png', 50, 20, rects);
    await expect(currentSize(page)).toContainText('50 × 20');
    await page.evaluate(() => {
        const state = window as unknown as { stripes: string[][] };
        state.stripes = [];
        const toBlob = HTMLCanvasElement.prototype.toBlob;
        HTMLCanvasElement.prototype.toBlob = function (...args: Parameters<typeof toBlob>) {
            if (this.width === 50 && this.height === 20) {
                const { data } = this.getContext('2d')!.getImageData(0, 0, 50, 20);
                state.stripes.push(
                    [5, 22, 24].map(
                        (x) =>
                            '#' +
                            [0, 1, 2]
                                .map((c) =>
                                    data[(10 * 50 + x) * 4 + c].toString(16).padStart(2, '0')
                                )
                                .join('')
                    )
                );
            }
            return toBlob.apply(this, args);
        };
    });
    const lastStripes = async () => {
        const recorded = await page.evaluate(
            () => (window as unknown as { stripes: string[][] }).stripes
        );
        return recorded[recorded.length - 1];
    };

    const palette = page.locator('#palette-select');
    const keepDetail = page.getByRole('switch', { name: 'Keep detail' });
    // Keep detail is only offered for fixed palettes.
    await expect(keepDetail).toHaveCount(0);
    await palette.click();
    await page.getByRole('option', { name: /^Grays \(4\)/ }).click();
    await page.keyboard.press('Escape');
    await page.getByRole('combobox', { name: 'Algorithm', exact: true }).click();
    await page.getByRole('option', { name: 'None (postprocess only)', exact: true }).click();
    await expect(keepDetail).not.toBeChecked();

    const apply = page.getByTestId('quantize-apply');
    const note = page.getByTestId('palette-gap-note');
    await expect(note).toHaveCount(0);
    await apply.click();
    await expect(note).toHaveText(
        '40% of the image has no close color in this palette, mostly dark tones. Consider adding a dark filament.'
    );
    // Nearest mapping: black and both stripe grays all become the darkest gray.
    expect(await lastStripes()).toEqual(['#333333', '#333333', '#333333']);

    // Undo hides the note: it describes the image the last Apply made.
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(note).toHaveCount(0);

    await keepDetail.click();
    await expect(keepDetail).toBeChecked();
    await apply.click();
    await expect(note).toBeVisible();
    // Keep detail: the lighter stripe moves to the next gray, so the stripes survive.
    expect(await lastStripes()).toEqual(['#333333', '#333333', '#666666']);

    // Checking another palette as well hides the note; unchecking it shows the note again.
    await palette.click();
    await page.getByRole('option', { name: /^Primary \(4\)/ }).click();
    await page.keyboard.press('Escape');
    await expect(note).toHaveCount(0);
    await palette.click();
    await page.getByRole('option', { name: /^Primary \(4\)/ }).click();
    await page.keyboard.press('Escape');
    await expect(note).toBeVisible();

    // Reset turns Keep detail off with the other quantization settings.
    await page.getByRole('button', { name: 'Reset color reduction' }).click();
    await palette.click();
    await page.getByRole('option', { name: /^Grays \(4\)/ }).click();
    await page.keyboard.press('Escape');
    await expect(keepDetail).not.toBeChecked();

    // With a palette that has black checked as well, Apply maps to both palettes' colors:
    // the black block keeps its black, and nothing is far from the combined colors. Undo first
    // returns to the source image.
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await palette.click();
    await page.getByRole('option', { name: /Bambu Lab PLA Basic \(30\)/ }).click();
    await page.keyboard.press('Escape');
    await expect(palette).toContainText('2 palettes');
    await page.getByRole('combobox', { name: 'Algorithm', exact: true }).click();
    await page.getByRole('option', { name: 'None (postprocess only)', exact: true }).click();
    await apply.click();
    // Black takes Bambu's black; the stripe grays still take the gray palette's darkest gray
    // (Bambu alone would give #545454). The source capture has its own grays, so it never matches.
    await expect.poll(lastStripes).toEqual(['#000000', '#333333', '#333333']);
    await expect(note).toHaveCount(0);
});
