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

test('@smoke the quantization reset arrow restores Auto, 16 colors and K-means', async ({
    page,
}) => {
    const palette = page.locator('#palette-select');
    const colors = page.locator('#final-colors');
    const algorithm = page.getByRole('combobox', { name: 'Algorithm', exact: true });
    await palette.click();
    await page.getByRole('option', { name: /Bambu Lab PLA Basic \(30\)/ }).click();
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

test('@smoke deleting a swatch moves only its pixels, even with Posterize', async ({ page }) => {
    // Two close reds and a blue. Posterize used to snap both reds onto one grid level during
    // Delete, merging a swatch nobody deleted.
    const png = await page.evaluate(() => {
        const canvas = document.createElement('canvas');
        canvas.width = 30;
        canvas.height = 10;
        const ctx = canvas.getContext('2d')!;
        for (const [x, color] of [
            [0, '#f50000'],
            [10, '#ff0000'],
            [20, '#0000ff'],
        ] as const) {
            ctx.fillStyle = color;
            ctx.fillRect(x, 0, 10, 10);
        }
        return canvas.toDataURL().split(',')[1];
    });
    await page.getByTestId('image-file-input').setInputFiles({
        name: 'three.png',
        mimeType: 'image/png',
        buffer: Buffer.from(png, 'base64'),
    });
    await expect(currentSize(page)).toContainText('30x10');
    const algorithm = page.getByRole('combobox', { name: 'Algorithm', exact: true });
    await algorithm.click();
    await page.getByRole('option', { name: 'Posterize', exact: true }).click();

    // Record the stripe colors of every 30x10 image the app encodes from here on.
    await page.evaluate(() => {
        const state = window as unknown as { stripes: string[][] };
        state.stripes = [];
        const toBlob = HTMLCanvasElement.prototype.toBlob;
        HTMLCanvasElement.prototype.toBlob = function (...args: Parameters<typeof toBlob>) {
            if (this.width === 30 && this.height === 10) {
                const { data } = this.getContext('2d')!.getImageData(0, 0, 30, 10);
                state.stripes.push(
                    [5, 15, 25].map(
                        (x) =>
                            '#' +
                            [0, 1, 2]
                                .map((c) =>
                                    data[(5 * 30 + x) * 4 + c].toString(16).padStart(2, '0')
                                )
                                .join('')
                    )
                );
            }
            return toBlob.apply(this, args);
        };
    });
    const swatch = (hex: string) => page.locator(`button[title^="${hex} "]`);
    await expect(swatch('#0000ff')).toHaveCount(1);
    await swatch('#0000ff').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(swatch('#0000ff')).toHaveCount(0);
    const recorded = await page.evaluate(
        () => (window as unknown as { stripes: string[][] }).stripes
    );
    // Delete encodes its input and then its result.
    expect(recorded.length).toBeGreaterThanOrEqual(2);
    const stripes = recorded[recorded.length - 1];
    // Both reds keep their exact colors; only the blue stripe moves to a remaining swatch.
    expect(stripes.slice(0, 2)).toEqual(['#f50000', '#ff0000']);
    expect(['#f50000', '#ff0000']).toContain(stripes[2]);
    // The result was committed to history: Undo brings the blue swatch back.
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(swatch('#0000ff')).toHaveCount(1);
});
