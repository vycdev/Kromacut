import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

const { goldens } = JSON.parse(readFileSync('tests/assets/dedither-goldens.json', 'utf8')) as {
    goldens: Record<string, string>;
};
const currentSize = (page: Page) => page.getByText('Current', { exact: true }).locator('..');

interface EncodedDigests {
    encodedDigests: Promise<string>[];
}

/** SHA-256 of the RGBA pixels of every 1000x835 canvas encoded so far, oldest first. */
const encodedDigests = (page: Page) =>
    page.evaluate(() => Promise.all((window as unknown as EncodedDigests).encodedDigests));

test.beforeEach(async ({ page }) => {
    // Dedither encodes its 1000x835 input and then its result; record both.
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
});

test('@smoke dedither applies the pinned deterministic result in the browser worker', async ({
    page,
}) => {
    await page.goto('/app');
    await expect(currentSize(page)).toContainText('1024x1024');
    // Rocco has about 80,000 tied pixels at the default Weight 4, so a random tie-break
    // would not repeat, and would not match the golden.
    await page.getByTestId('image-file-input').setInputFiles('tests/assets/rocco__source.png');
    await expect(currentSize(page)).toContainText('1000x835');
    const apply = page.getByTestId('dedither-apply');
    await expect(apply).toBeEnabled();
    const golden = goldens['rocco w4 p1'];

    for (const attempt of [1, 2]) {
        const seen = (await encodedDigests(page)).length;
        await apply.click();
        await expect.poll(async () => (await encodedDigests(page)).length).toBe(seen + 2);
        await expect(apply).toBeEnabled();
        const [input, output] = (await encodedDigests(page)).slice(seen);
        // The browser decodes the same input pixels the golden was made from.
        expect(input, `input ${attempt}`).toBe(
            'ed195776ae54e7a2e50876471e1c69dd0cc77072ddcec3021b45e03307cb002f'
        );
        expect(output, `output ${attempt}`).toBe(golden);
        await page.getByRole('button', { name: 'Undo', exact: true }).click();
        await expect(apply).toBeEnabled();
    }
});
