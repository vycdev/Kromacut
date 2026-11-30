import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { openWithSample } from './helpers/sampleImage';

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
    await openWithSample(page);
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

test('@smoke a dedither started in 2D still commits after switching to 3D', async ({ page }) => {
    await openWithSample(page);
    await expect(currentSize(page)).toContainText('1024x1024');
    await page.getByTestId('image-file-input').setInputFiles('tests/assets/rocco__source.png');
    await expect(currentSize(page)).toContainText('1000x835');
    const passes = page.getByTestId('dedither-passes-slider').locator('[role="slider"]');
    await passes.focus();
    await passes.press('ArrowRight');
    await passes.press('ArrowRight');
    await expect(passes).toHaveAttribute('aria-valuenow', '3');

    // 3D unmounts the 2D panels; switch once the worker has reported row progress.
    await page.getByTestId('dedither-apply').click();
    await page.evaluate(
        () =>
            new Promise<void>((resolve) => {
                const check = () => {
                    const overall = document.querySelector('[role="progressbar"]');
                    if (Number(overall?.getAttribute('aria-valuenow')) >= 30) {
                        const tab = Array.from(document.querySelectorAll('button')).find(
                            (button) => button.textContent === '3D'
                        )!;
                        tab.click();
                        resolve();
                    } else {
                        requestAnimationFrame(check);
                    }
                };
                check();
            })
    );
    await expect.poll(async () => (await encodedDigests(page)).length).toBe(2);
    await page.getByRole('button', { name: '2D', exact: true }).click();
    await expect(page.getByTestId('dedither-apply')).toBeEnabled();
    expect((await encodedDigests(page))[1]).toBe(goldens['rocco w4 p3']);
    await expect(currentSize(page)).toContainText('1000x835');
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeEnabled();
});

/** Turns on experimental WebAssembly in Settings and loads Rocco. */
async function roccoWithWasm(page: Page) {
    await openWithSample(page);
    await expect(currentSize(page)).toContainText('1024x1024');
    await page.getByRole('button', { name: 'Open settings' }).click();
    const wasmSwitch = page.getByTestId('settings-wasm-switch');
    await expect(wasmSwitch).toHaveAttribute('aria-checked', 'false');
    await wasmSwitch.click();
    await expect(wasmSwitch).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
    await page.getByTestId('image-file-input').setInputFiles('tests/assets/rocco__source.png');
    await expect(currentSize(page)).toContainText('1000x835');
}

async function dedither(page: Page) {
    await page.getByTestId('dedither-apply').click();
    await expect.poll(async () => (await encodedDigests(page)).length).toBe(2);
    await expect(page.getByTestId('dedither-apply')).toBeEnabled();
    return (await encodedDigests(page))[1];
}

test('@smoke experimental WebAssembly dedithers to the same pinned result', async ({ page }) => {
    const wasmRequests: string[] = [];
    const warnings: string[] = [];
    page.on('request', (request) => {
        if (request.url().endsWith('.wasm')) wasmRequests.push(request.url());
    });
    page.on('console', (message) => {
        if (message.type() === 'warning') warnings.push(message.text());
    });
    await roccoWithWasm(page);
    // The kernels are only fetched once a dedither asks for them.
    expect(wasmRequests).toEqual([]);
    expect(await dedither(page)).toBe(goldens['rocco w4 p1']);
    expect(wasmRequests).toHaveLength(1);
    expect(warnings.filter((text) => text.includes('Dedither'))).toEqual([]);
});

test('@smoke dedither falls back to JavaScript when WebAssembly fails to load', async ({
    page,
}) => {
    await page.route('**/*.wasm', (route) => route.fulfill({ status: 404, body: 'missing' }));
    const warning = page.waitForEvent(
        'console',
        (message) =>
            message.type() === 'warning' &&
            message.text().startsWith('Dedither used JavaScript instead of WebAssembly')
    );
    await roccoWithWasm(page);
    expect(await dedither(page)).toBe(goldens['rocco w4 p1']);
    expect((await warning).text()).toContain('404');
});

test('@smoke dedither falls back to JavaScript when the WebAssembly download stalls', async ({
    page,
}) => {
    // Never answer: the loader gives up after 10 s and the job runs in JavaScript.
    await page.route('**/*.wasm', () => {});
    const warning = page.waitForEvent('console', {
        predicate: (message) =>
            message.type() === 'warning' &&
            message.text().startsWith('Dedither used JavaScript instead of WebAssembly'),
        timeout: 60_000,
    });
    await roccoWithWasm(page);
    await page.getByTestId('dedither-apply').click();
    await expect.poll(async () => (await encodedDigests(page)).length, { timeout: 60_000 }).toBe(2);
    expect((await encodedDigests(page))[1]).toBe(goldens['rocco w4 p1']);
    expect((await warning).text()).toContain('timed out');
});
