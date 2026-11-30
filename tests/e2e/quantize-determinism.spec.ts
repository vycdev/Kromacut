import { expect, test, type Page } from '@playwright/test';
import { ROCCO_INPUT, ROCCO_KMEANS_16 } from './helpers/quantizeGoldens';
import { openWithSample } from './helpers/sampleImage';

const currentSize = (page: Page) => page.getByText('Current', { exact: true }).locator('..');

interface EncodedDigests {
    encodedDigests: Promise<string>[];
}

/** SHA-256 of the RGBA pixels of every 1000x835 canvas encoded so far, oldest first. */
const encodedDigests = (page: Page) =>
    page.evaluate(() => Promise.all((window as unknown as EncodedDigests).encodedDigests));

test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
        localStorage.clear();
        const state = window as unknown as EncodedDigests;
        state.encodedDigests = [];
        const toBlob = HTMLCanvasElement.prototype.toBlob;
        HTMLCanvasElement.prototype.toBlob = function (...args: Parameters<typeof toBlob>) {
            if (this.width === 1000 && this.height === 835) {
                const { data } = this.getContext('2d')!.getImageData(0, 0, 1000, 835);
                state.encodedDigests.push(
                    crypto.subtle
                        .digest('SHA-256', data)
                        .then((digest) =>
                            [...new Uint8Array(digest)]
                                .map((byte) => byte.toString(16).padStart(2, '0'))
                                .join('')
                        )
                );
            }
            return toBlob.apply(this, args);
        };
    });
    await openWithSample(page);
    await expect(currentSize(page)).toContainText('1024x1024');
    await page.getByTestId('image-file-input').setInputFiles('tests/assets/rocco__source.png');
    await expect(currentSize(page)).toContainText('1000x835');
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
        const seen = (await encodedDigests(page)).length;
        await apply.click();
        await expect.poll(async () => (await encodedDigests(page)).length).toBe(seen + 2);
        await expect(apply).toBeEnabled();
        const [input, output] = (await encodedDigests(page)).slice(seen);
        expect(input, `input ${attempt}`).toBe(ROCCO_INPUT);
        expect(output, `output ${attempt}`).toBe(ROCCO_KMEANS_16);
        await page.getByRole('button', { name: 'Undo', exact: true }).click();
        await expect(apply).toBeEnabled();
    }
});

/** Turns on experimental WebAssembly in Settings. */
async function enableWasm(page: Page) {
    await page.getByRole('button', { name: 'Open settings' }).click();
    const wasmSwitch = page.getByTestId('settings-wasm-switch');
    await expect(wasmSwitch).toHaveAttribute('aria-checked', 'false');
    await wasmSwitch.click();
    await expect(wasmSwitch).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
}

/** Applies the default quantization once and returns the digest of its result. */
async function applyOnce(page: Page) {
    const apply = page.getByTestId('quantize-apply');
    const seen = (await encodedDigests(page)).length;
    await apply.click();
    await expect.poll(async () => (await encodedDigests(page)).length).toBe(seen + 2);
    await expect(apply).toBeEnabled();
    const [input, output] = (await encodedDigests(page)).slice(seen);
    expect(input).toBe(ROCCO_INPUT);
    return output;
}

test('@smoke experimental WebAssembly quantizes to the same pinned result', async ({ page }) => {
    const wasmRequests: string[] = [];
    const warnings: string[] = [];
    page.on('request', (request) => {
        if (request.url().endsWith('.wasm')) wasmRequests.push(request.url());
    });
    page.on('console', (message) => {
        if (message.type() === 'warning') warnings.push(message.text());
    });
    const swatchTitles = () =>
        page.locator('button[title^="#"]').evaluateAll((buttons) =>
            buttons.map((button) => button.getAttribute('title'))
        );
    // JavaScript first, for the swatches to compare with.
    expect(await applyOnce(page)).toBe(ROCCO_KMEANS_16);
    await expect.poll(async () => (await swatchTitles()).length).toBe(16);
    const jsSwatches = await swatchTitles();
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(page.getByTestId('quantize-apply')).toBeEnabled();

    await enableWasm(page);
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
    await enableWasm(page);
    expect(await applyOnce(page)).toBe(ROCCO_KMEANS_16);
    expect((await warning).text()).toContain('404');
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
    await expect(colors).toBeDisabled();
    await algorithm.click();
    await page.getByRole('option', { name: 'Octree', exact: true }).click();
    await expect(algorithm).toContainText('Octree');
    await page.getByRole('button', { name: 'Reset quantization settings' }).click();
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
    const png = await page.evaluate(() => {
        const canvas = document.createElement('canvas');
        canvas.width = 50;
        canvas.height = 20;
        const ctx = canvas.getContext('2d')!;
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, 20, 20);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(20, 0, 2, 20);
        for (let x = 22; x < 50; x += 2) {
            ctx.fillStyle = (x / 2) % 2 ? '#2e2e2e' : '#404040';
            ctx.fillRect(x, 0, 2, 20);
        }
        return canvas.toDataURL().split(',')[1];
    });
    await page.getByTestId('image-file-input').setInputFiles({
        name: 'gap.png',
        mimeType: 'image/png',
        buffer: Buffer.from(png, 'base64'),
    });
    await expect(currentSize(page)).toContainText('50x20');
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
    // Built-in order: 4 colors (primary), 4 colors (pastel), 4 colors (grays).
    await page
        .getByRole('option', { name: /^4 colors/ })
        .nth(2)
        .click();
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
    await page
        .getByRole('option', { name: /^4 colors/ })
        .first()
        .click();
    await page.keyboard.press('Escape');
    await expect(note).toHaveCount(0);
    await palette.click();
    await page
        .getByRole('option', { name: /^4 colors/ })
        .first()
        .click();
    await page.keyboard.press('Escape');
    await expect(note).toBeVisible();

    // Reset turns Keep detail off with the other quantization settings.
    await page.getByRole('button', { name: 'Reset quantization settings' }).click();
    await palette.click();
    await page
        .getByRole('option', { name: /^4 colors/ })
        .nth(2)
        .click();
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
    const applied = (
        await page.evaluate(() => (window as unknown as { stripes: string[][] }).stripes)
    ).length;
    await apply.click();
    await expect
        .poll(
            async () =>
                (await page.evaluate(() => (window as unknown as { stripes: string[][] }).stripes))
                    .length
        )
        .toBeGreaterThan(applied);
    expect((await lastStripes())[0]).toBe('#000000');
    await expect(note).toHaveCount(0);
});
