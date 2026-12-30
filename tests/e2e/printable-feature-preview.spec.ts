import { expect, test, type Locator } from '@playwright/test';
import { build3DModel, setSwitchState } from './helpers/model3d';
import { openWithSample } from './helpers/sampleImage';
import {
    importFilamentProfile,
    initAppStorage,
    openAutoPaintTab,
    TWO_COLOR_PROFILE_PATH,
} from './helpers/workspace';

async function expectPaintedCanvas(canvas: Locator) {
    await expect(canvas).toBeVisible();
    await expect
        .poll(
            () =>
                canvas.evaluate((element) => {
                    const preview = element as HTMLCanvasElement;
                    const context = preview.getContext('2d');
                    if (!context || preview.width <= 0 || preview.height <= 0) return false;
                    const pixels = context.getImageData(0, 0, preview.width, preview.height).data;
                    for (let alpha = 3; alpha < pixels.length; alpha += 4) {
                        if (pixels[alpha] > 0) return true;
                    }
                    return false;
                }),
            { timeout: 10_000 }
        )
        .toBe(true);
}

test('@smoke Printable detail paints the At-risk canvas on first open and reopen', async ({
    page,
}) => {
    await page.addInitScript(() => localStorage.clear());
    await openWithSample(page);

    await openAutoPaintTab(page);
    await importFilamentProfile(page, TWO_COLOR_PROFILE_PATH, { timeout: 30_000 });
    const openPreview = page.getByRole('button', { name: 'Preview', exact: true });
    await expect(openPreview).toBeVisible({ timeout: 60_000 });

    for (let attempt = 0; attempt < 2; attempt++) {
        await openPreview.click();
        const dialog = page.getByRole('alertdialog');
        await expect(dialog).toBeVisible();
        await expectPaintedCanvas(dialog.getByTestId('printable-detail-canvas'));
        await dialog.getByRole('button', { name: 'Close', exact: true }).first().click();
        await expect(dialog).toBeHidden();
    }
});

test('@smoke another print size keeps the plan and never shows the warnings of the old one', async ({
    page,
}) => {
    await initAppStorage(page, { e2eHook: true });
    // Counts Auto-paint searches, and can hold back the warnings of the analysis.
    await page.addInitScript(() => {
        const probe = { searches: 0, hold: false, held: [] as Array<() => void> };
        Object.assign(window, { printSizeProbe: probe });
        const NativeWorker = window.Worker;
        window.Worker = class extends NativeWorker {
            private kind: string;
            constructor(url: string | URL, options?: WorkerOptions) {
                super(url, options);
                this.kind = /autoPaint|printableFeature/.exec(String(url))?.[0] ?? '';
            }
            postMessage(message: unknown, options?: Transferable[] | StructuredSerializeOptions) {
                if (this.kind === 'autoPaint') probe.searches++;
                super.postMessage(message, options as StructuredSerializeOptions);
            }
            set onmessage(handler: ((event: MessageEvent) => void) | null) {
                super.onmessage = (event) => {
                    const deliver = () => handler?.(event);
                    if (this.kind === 'printableFeature' && probe.hold && event.data.warnings) {
                        probe.held.push(deliver);
                    } else deliver();
                };
            }
        };
    });
    type Probe = { searches: number; hold: boolean; held: Array<() => void> };
    const probe = <T>(read: (probe: Probe) => T) =>
        page.evaluate(`(${String(read)})(window.printSizeProbe)`) as Promise<T>;

    await openWithSample(page);
    await openAutoPaintTab(page);
    await importFilamentProfile(page, TWO_COLOR_PROFILE_PATH, { timeout: 30_000 });
    const build = page.getByTestId('build-3d-model');
    const summary = page.getByTestId('printable-detail-summary');
    const checking = page.getByText('Checking printable detail…');
    await expect(summary).toBeVisible({ timeout: 60_000 });
    await expect(build).toBeEnabled({ timeout: 60_000 });
    const searches = await probe((p) => p.searches);
    expect(searches).toBeGreaterThan(0);

    const setNumber = async (testId: string, value: string) => {
        await page.getByTestId(testId).fill(value);
        await page.getByTestId(testId).press('Enter');
    };
    await probe((p) => void (p.hold = true));
    for (const [testId, value] of [
        ['print-pixel-size', '0.04'],
        ['print-effective-line-width', '0.8'],
    ]) {
        const before = await probe((p) => p.held.length);
        await setNumber(testId, value);
        await expect(checking).toBeVisible();
        await expect(summary).toHaveCount(0);
        await expect(build).toBeEnabled();
        await expect.poll(() => probe((p) => p.held.length)).toBe(before + 1);
    }
    // A build does not wait for the warnings.
    await build3DModel(page, { timeout: 60_000 });
    await expect(checking).toBeVisible();
    // The reply for the first of the two sizes comes too late to show.
    await probe((p) => p.held[0]());
    await expect(checking).toBeVisible();
    await probe((p) => p.held[1]());
    await expect(summary).toBeVisible();
    await expect(checking).toHaveCount(0);
    expect(await probe((p) => p.searches)).toBe(searches);

    // Omitted specks change the picture itself, so nothing is reused for them.
    await setSwitchState(page, 'autopaint-omit-at-risk-pixels', true);
    await expect(build).toBeDisabled();
    await probe((p) => {
        p.hold = false;
        p.held.at(-1)!();
    });
    await expect(summary).toContainText('omitted');
    await expect(build).toBeEnabled();
});
