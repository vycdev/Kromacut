import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { openWithSample } from './helpers/sampleImage';
import {
    currentSize,
    setWasmEnabled,
    encodedCanvasDigests,
    imageToolsApply,
    installEncodedCanvasDigests,
    undoButton,
} from './helpers/workspace';
import { makeRectsPngFile } from './helpers/testImages';

const { goldens } = JSON.parse(readFileSync('tests/assets/dedither-goldens.json', 'utf8')) as {
    goldens: Record<string, string>;
};

test.beforeEach(async ({ page }) => {
    // Dedither's input is captured and encoded in the image-editing worker, so the
    // page encodes only the 1000x835 result; record it.
    await installEncodedCanvasDigests(page, 1000, 835);
});

test('@smoke dedither applies the pinned deterministic result in the browser worker', async ({
    page,
}) => {
    await openWithSample(page);
    await expect(currentSize(page)).toContainText('1024 × 1024');
    // Rocco has about 80,000 tied pixels at the default Weight 4, so a random tie-break
    // would not repeat, and would not match the golden.
    await page.getByTestId('image-file-input').setInputFiles('tests/assets/rocco__source.png');
    await expect(currentSize(page)).toContainText('1000 × 835');
    const apply = page.getByTestId('dedither-apply');
    await expect(apply).toBeEnabled();
    const golden = goldens['rocco w4 p1'];

    for (const attempt of [1, 2]) {
        const seen = (await encodedCanvasDigests(page)).length;
        await apply.click();
        await expect.poll(async () => (await encodedCanvasDigests(page)).length).toBe(seen + 1);
        await expect(apply).toBeEnabled();
        const [output] = (await encodedCanvasDigests(page)).slice(seen);
        expect(output, `output ${attempt}`).toBe(golden);
        await page.getByRole('button', { name: 'Undo', exact: true }).click();
        await expect(apply).toBeEnabled();
    }
});

test('@smoke a dedither started in 2D still commits after switching to 3D', async ({ page }) => {
    await openWithSample(page);
    await expect(currentSize(page)).toContainText('1024 × 1024');
    await page.getByTestId('image-file-input').setInputFiles('tests/assets/rocco__source.png');
    await expect(currentSize(page)).toContainText('1000 × 835');
    const passes = page.getByTestId('dedither-passes-slider').locator('[role="slider"]');
    const reset = page.getByRole('button', { name: 'Reset passes', exact: true });
    await expect(reset).toBeHidden();
    await passes.focus();
    await passes.press('ArrowRight');
    await expect(reset).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reset weight', exact: true })).toBeHidden();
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
                            (button) => button.getAttribute('aria-label') === '3D model'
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
    await expect.poll(async () => (await encodedCanvasDigests(page)).length).toBe(1);
    await page.getByRole('button', { name: '2D image', exact: true }).click();
    await expect(page.getByTestId('dedither-apply')).toBeEnabled();
    expect((await encodedCanvasDigests(page))[0]).toBe(goldens['rocco w4 p3']);
    await expect(currentSize(page)).toContainText('1000 × 835');
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeEnabled();
});

test('@smoke dedither bakes the live adjustments in once and resets their sliders', async ({
    page,
}) => {
    await openWithSample(page);
    await expect(currentSize(page)).toContainText('1024 × 1024');
    // One flat gray, which Dedither itself leaves alone.
    await page
        .getByTestId('image-file-input')
        .setInputFiles(
            await makeRectsPngFile(page, 'gray.png', 48, 48, [[0, 0, 48, 48, '#505050']])
        );
    await expect(currentSize(page)).toContainText('48 × 48');
    await expect(imageToolsApply(page)).toBeEnabled();
    const center = () =>
        page
            .getByTestId('image-dropzone')
            .locator('canvas')
            .first()
            .evaluate((canvas: HTMLCanvasElement) => [
                ...canvas
                    .getContext('2d')!
                    .getImageData(canvas.width >> 1, canvas.height >> 1, 1, 1).data,
            ]);
    await expect.poll(center).toEqual([80, 80, 80, 255]);
    const exposure = page.getByRole('slider', { name: 'Exposure', exact: true });
    await exposure.focus();
    for (let i = 0; i < 5; i++) await exposure.press('PageUp');
    await exposure.press('Tab');
    await expect.poll(async () => (await center())[0]).toBeGreaterThan(80);
    const adjusted = await center();

    await page.getByTestId('dedither-apply').click();
    await expect(undoButton(page)).toBeEnabled();
    await expect(imageToolsApply(page)).toBeEnabled();
    // The image looks as it did in the preview: not brightened a second time.
    await expect(exposure).toHaveAttribute('aria-valuenow', '0');
    await expect.poll(center).toEqual(adjusted);
    await undoButton(page).click();
    await expect.poll(center).toEqual([80, 80, 80, 255]);
});

async function openRocco(page: Page) {
    await openWithSample(page);
    await expect(currentSize(page)).toContainText('1024 × 1024');
    await page.getByTestId('image-file-input').setInputFiles('tests/assets/rocco__source.png');
    await expect(currentSize(page)).toContainText('1000 × 835');
}

async function dedither(page: Page) {
    await page.getByTestId('dedither-apply').click();
    await expect.poll(async () => (await encodedCanvasDigests(page)).length).toBe(1);
    await expect(page.getByTestId('dedither-apply')).toBeEnabled();
    return (await encodedCanvasDigests(page))[0];
}

test('@smoke dedither uses WebAssembly unless it is turned off, with the same pinned result', async ({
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
    await openRocco(page);
    // The kernels are only fetched once a dedither asks for them.
    expect(wasmRequests).toEqual([]);
    expect(await dedither(page)).toBe(goldens['rocco w4 p1']);
    expect(wasmRequests).toHaveLength(1);
    expect(warnings.filter((text) => text.includes('Dedither'))).toEqual([]);

    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await setWasmEnabled(page, false);
    await expect(page.getByTestId('dedither-apply')).toBeEnabled();
    await page.getByTestId('dedither-apply').click();
    await expect.poll(async () => (await encodedCanvasDigests(page)).length).toBe(2);
    expect((await encodedCanvasDigests(page))[1]).toBe(goldens['rocco w4 p1']);
    expect(wasmRequests).toHaveLength(1);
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
    await openRocco(page);
    expect(await dedither(page)).toBe(goldens['rocco w4 p1']);
    expect((await warning).text()).toContain('404');
});

test('@smoke dedither falls back to JavaScript when the WebAssembly download stalls', async ({
    page,
}) => {
    // Never answer: the loader gives up after 3 s and the job runs in JavaScript.
    await page.route('**/*.wasm', () => {});
    const warning = page.waitForEvent('console', {
        predicate: (message) =>
            message.type() === 'warning' &&
            message.text().startsWith('Dedither used JavaScript instead of WebAssembly'),
        timeout: 60_000,
    });
    await openRocco(page);
    await page.getByTestId('dedither-apply').click();
    await expect
        .poll(async () => (await encodedCanvasDigests(page)).length, { timeout: 60_000 })
        .toBe(1);
    expect((await encodedCanvasDigests(page))[0]).toBe(goldens['rocco w4 p1']);
    expect((await warning).text()).toContain('timed out');
});
