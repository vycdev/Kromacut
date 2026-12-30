import { expect, test, type Page } from '@playwright/test';
import { build3DModel, chooseDetail, detailPicker } from './helpers/model3d';
import { chooseManualPaint } from './helpers/paintMode';
import {
    currentSize,
    FOUR_COLOR_PROFILE_PATH,
    importFilamentProfile,
    openAutoPaintTab,
    setPrintSetting,
} from './helpers/workspace';

/** `answers`: let searches finish. */
async function setup(page: Page, colors: number, answers = false) {
    // Hold only optimizer work so cancellation races are reproducible on fast CI
    // machines. Image analysis still uses its real worker.
    await page.addInitScript((answers) => {
        localStorage.clear();
        Object.assign(window, { __KROMACUT_E2E: { buildHistory: [] } });
        const probe = { starts: 0, terminations: 0, lateProgress: () => {} };
        Object.assign(window, { autoPaintProbe: probe });
        const NativeWorker = window.Worker;
        window.Worker = class extends NativeWorker {
            private autoPaint: boolean;
            private enhanced = false;
            constructor(url: string | URL, options?: WorkerOptions) {
                super(url, options);
                this.autoPaint = String(url).includes('autoPaint.worker');
            }
            postMessage(message: unknown, options?: Transferable[] | StructuredSerializeOptions) {
                if (!this.autoPaint) {
                    if (Array.isArray(options)) return super.postMessage(message, options);
                    return super.postMessage(message, options);
                }
                this.enhanced = (message as { enhancedColorMatch: boolean }).enhancedColorMatch;
                if (this.enhanced) probe.starts++;
                if (answers) return super.postMessage(message, options as Transferable[]);
                const id = (message as { id: number }).id;
                const handler = this.onmessage;
                probe.lateProgress = () =>
                    handler?.call(
                        this,
                        new MessageEvent('message', {
                            data: {
                                type: 'progress',
                                id,
                                progress: 0.75,
                                iteration: 75,
                                total: 100,
                                bestScore: 1,
                            },
                        })
                    );
            }
            terminate() {
                if (this.enhanced) probe.terminations++;
                super.terminate();
            }
        };
    }, answers);
    await page.goto('/app');
    const png = await page.evaluate((count) => {
        const canvas = document.createElement('canvas');
        canvas.width = 64;
        canvas.height = Math.ceil(count / 64);
        const ctx = canvas.getContext('2d')!;
        const data = ctx.createImageData(canvas.width, canvas.height);
        for (let i = 0; i < canvas.width * canvas.height; i++) {
            const color = i % count;
            data.data.set([color & 255, color >> 8, 80, 255], i * 4);
        }
        ctx.putImageData(data, 0, 0);
        return canvas.toDataURL('image/png').split(',')[1];
    }, colors);
    await page.getByTestId('image-file-input').setInputFiles({
        name: 'targets.png',
        mimeType: 'image/png',
        buffer: Buffer.from(png, 'base64'),
    });
    await expect(currentSize(page)).toContainText(`64 × ${Math.ceil(colors / 64)}`);
    await openAutoPaintTab(page);
    await importFilamentProfile(page, FOUR_COLOR_PROFILE_PATH);
    await expect(page.getByTestId('autopaint-enhanced-color-match')).toBeChecked();
}

async function starts(page: Page) {
    return page.evaluate(
        () => (window as unknown as { autoPaintProbe: { starts: number } }).autoPaintProbe.starts
    );
}

test('@smoke high-target search waits for guidance, supports a cheaper preset, and stays cancelled', async ({
    page,
}) => {
    await page.clock.install({ time: new Date('2026-11-15T12:00:00Z') });
    await setup(page, 1024);
    await chooseDetail(page, 'Closest colors');
    const guidance = page.getByTestId('auto-paint-search-guidance');
    await expect(guidance).toContainText('1,024 distinct target colors');
    const run = page.getByRole('button', { name: 'Run Auto-paint', exact: true });
    await expect(run).toBeEnabled();
    // Keep shading may have started its own search before the choice.
    await page.evaluate(() =>
        Object.assign((window as unknown as { autoPaintProbe: object }).autoPaintProbe, {
            starts: 0,
            terminations: 0,
        })
    );
    await guidance.getByRole('button', { name: 'Use Fast / Compact, repeats off' }).click();
    await expect(page.locator('#optimizer-algorithm')).toHaveText('Fast');
    await expect(page.locator('#transition-opacity')).toContainText('Compact');
    await expect(run).toBeEnabled();
    expect(await starts(page)).toBe(0);
    await run.click();
    await expect.poll(() => starts(page)).toBe(1);
    await page.getByTestId('cancel-auto-paint').click();
    await expect(
        page.getByText('Auto-paint cancelled. Run Auto-paint to restart, or change settings.')
    ).toBeVisible();
    await expect(run).toBeEnabled();
    await page.evaluate(() =>
        (
            window as unknown as { autoPaintProbe: { lateProgress: () => void } }
        ).autoPaintProbe.lateProgress()
    );
    await expect(run).toBeEnabled();
    expect(await starts(page)).toBe(1);
    expect(
        await page.evaluate(
            () =>
                (window as unknown as { autoPaintProbe: { terminations: number } }).autoPaintProbe
                    .terminations
        )
    ).toBe(1);
    await run.click();
    await expect.poll(() => starts(page)).toBe(2);
    await page.clock.pauseAt(new Date('2026-11-15T13:00:00Z'));
    // An earlier approval must not return when settings are changed and reverted.
    await page.locator('#optimizer-algorithm').click();
    await page.getByRole('option', { name: 'Balanced', exact: true }).click();
    await expect(run).toBeEnabled();
    await page.locator('#optimizer-algorithm').click();
    await page.getByRole('option', { name: 'Fast', exact: true }).click();
    await page.clock.runFor(300);
    await expect(run).toBeEnabled();
    expect(await starts(page)).toBe(2);
    await run.click();
    await page.clock.runFor(250);
    await expect.poll(() => starts(page)).toBe(3);
    await page.getByRole('button', { name: '2D image', exact: true }).click();
    await expect
        .poll(() =>
            page.evaluate(
                () =>
                    (window as unknown as { autoPaintProbe: { terminations: number } })
                        .autoPaintProbe.terminations
            )
        )
        .toBe(3);
});

test('@smoke a first start keeps shading and searches thousands of colors without asking', async ({
    page,
}) => {
    await setup(page, 4096);
    await expect(detailPicker(page)).toHaveText('Keep shading');
    await expect.poll(() => starts(page)).toBeGreaterThan(0);
    await expect(page.getByTestId('auto-paint-search-guidance')).toHaveCount(0);
    await expect(page.getByTestId('cancel-auto-paint')).toBeVisible();
});

test('@smoke quantized inputs start automatically and cancel during the debounce without restarting', async ({
    page,
}) => {
    await page.clock.install({ time: new Date('2026-11-15T12:00:00Z') });
    await setup(page, 16);
    await expect(page.getByTestId('auto-paint-search-guidance')).toHaveCount(0);
    await expect.poll(() => starts(page)).toBeGreaterThan(0);
    await page.getByTestId('cancel-auto-paint').click();
    const before = await starts(page);
    const run = page.getByRole('button', { name: 'Run Auto-paint', exact: true });
    await expect(run).toBeEnabled();
    await page.clock.pauseAt(new Date('2026-11-15T13:00:00Z'));
    // Cancel a fresh request before its 250 ms debounce can post to a worker.
    await run.click();
    await page.getByTestId('cancel-auto-paint').click();
    await expect(run).toBeEnabled();
    await page.clock.runFor(350);
    expect(await starts(page)).toBe(before);
    // A setting change should start a fresh low-target request normally.
    await page.locator('#optimizer-algorithm').click();
    await page.getByRole('option', { name: 'Fast', exact: true }).click();
    await page.clock.runFor(250);
    await expect.poll(() => starts(page)).toBe(before + 1);
    // Returning to the cancelled configuration is another new request, not a
    // restoration of the old cancel decision.
    await page.locator('#optimizer-algorithm').click();
    await page.getByRole('option', { name: 'Balanced', exact: true }).click();
    await page.clock.runFor(250);
    await expect.poll(() => starts(page)).toBe(before + 2);
    await expect(
        page.getByText('Auto-paint cancelled. Run Auto-paint to restart, or change settings.')
    ).toHaveCount(0);
});

test('@smoke settings that are put back show their finished plan without another search', async ({
    page,
}) => {
    const timeout = { timeout: 90_000 };
    await setup(page, 16, true);
    await build3DModel(page, timeout);
    const button = page.getByTestId('build-3d-model');
    const outdated = page.getByTestId('model-outdated-chip');
    await expect(button).toHaveText('Rebuild', timeout);
    const searches = await starts(page);
    /** The model is up to date only when the plan it was built from is back. */
    const planIsBack = async (count: number) => {
        await expect(button).toHaveText('Rebuild', timeout);
        await expect(outdated).toHaveCount(0);
        expect(await starts(page)).toBe(count);
    };

    // The image is analyzed again for another pixel size, but its colors are the same.
    const pixelSize = await page.getByTestId('print-pixel-size').inputValue();
    await setPrintSetting(page, 'print-pixel-size', '0.7');
    await expect(outdated).toBeVisible(timeout);
    await expect(button).toBeEnabled(timeout);
    await setPrintSetting(page, 'print-pixel-size', pixelSize);
    await planIsBack(searches);

    await chooseManualPaint(page);
    await page.getByRole('tab', { name: 'Auto-paint', exact: true }).click();
    await planIsBack(searches);

    // Another plan is searched for once, and shown for its own settings only.
    const layerHeight = await page.getByTestId('print-layer-height').inputValue();
    for (let round = 0; round < 2; round++) {
        await setPrintSetting(page, 'print-layer-height', '0.24');
        await expect(outdated).toBeVisible(timeout);
        await expect(button).toHaveText('Build 3D model', timeout);
        await setPrintSetting(page, 'print-layer-height', layerHeight);
        await planIsBack(searches + 1);
    }
});

test('@smoke a finished high-target plan still asks first, but is not searched for again', async ({
    page,
}) => {
    const timeout = { timeout: 90_000 };
    await setup(page, 1024, true);
    await chooseDetail(page, 'Closest colors');
    await page.getByTestId('auto-paint-search-guidance').getByRole('button').click();
    const button = page.getByTestId('build-3d-model');
    await expect(button).toHaveText('Run Auto-paint', timeout);
    await button.click();
    await expect(button).toHaveText('Build 3D model', timeout);
    const searches = await starts(page);

    await page.locator('#optimizer-algorithm').click();
    await page.getByRole('option', { name: 'Balanced', exact: true }).click();
    await expect(button).toHaveText('Run Auto-paint', timeout);
    await page.locator('#optimizer-algorithm').click();
    await page.getByRole('option', { name: 'Fast', exact: true }).click();
    await expect(button).toHaveText('Run Auto-paint', timeout);
    await button.click();
    await expect(button).toHaveText('Build 3D model', timeout);
    expect(await starts(page)).toBe(searches);
});
