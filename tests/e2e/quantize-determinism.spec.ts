import { expect, test, type Page } from '@playwright/test';

const currentSize = (page: Page) => page.getByText('Current', { exact: true }).locator('..');

interface EncodedDigests {
    encodedDigests: Promise<string>[];
}

/** SHA-256 of the RGBA pixels of every 1000x835 canvas encoded so far, oldest first. */
const encodedDigests = (page: Page) =>
    page.evaluate(() => Promise.all((window as unknown as EncodedDigests).encodedDigests));

// Rocco's RGBA pixels as decoded in Node and in the browser (see dedither.spec.ts).
const ROCCO_INPUT = 'ed195776ae54e7a2e50876471e1c69dd0cc77072ddcec3021b45e03307cb002f';
// K-means to 16 colors with the fixed seed and automatic Weight 16, computed in Node with
// kmeansImageData + enforcePaletteSizeAsync. The browser must produce the same pixels.
const ROCCO_KMEANS_16 = 'b3397b8b545315f018ef7fac6d27f608883be861722b96827634d590744a8e1e';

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
    await page.goto('/app');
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
    const colors = page.locator('#final-colors');
    const algorithm = page.getByRole('combobox', { name: 'Algorithm', exact: true });
    await colors.fill('8');
    await colors.blur();
    await expect(colors).toHaveValue('8');
    await algorithm.click();
    await page.getByRole('option', { name: 'Octree', exact: true }).click();
    await expect(algorithm).toContainText('Octree');
    await page.getByRole('button', { name: 'Reset quantization settings' }).click();
    await expect(colors).toHaveValue('16');
    await expect(algorithm).toContainText('K-means');
});
