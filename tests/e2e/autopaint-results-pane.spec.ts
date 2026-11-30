import { expect, test, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { chooseManualPaint } from './helpers/paintMode';

type ResultsTestWindow = Window & { __KROMACUT_E2E: { buildHistory: unknown[] } };

const twoColorProfile = fileURLToPath(
    new URL('../assets/filament-profiles/2_Colors.kapp', import.meta.url)
);

async function openApp(page: Page) {
    await page.addInitScript(() => {
        if (!sessionStorage.getItem('results-pane-test')) {
            localStorage.clear();
            localStorage.setItem('kromacut.language.v1', 'en');
            sessionStorage.setItem('results-pane-test', 'started');
        }
        Object.assign(window, { __KROMACUT_E2E: { buildHistory: [] } });
    });
    await page.goto('/app');
}

async function loadTwoColorImage(page: Page) {
    const png = await page.evaluate(() => {
        const canvas = document.createElement('canvas');
        canvas.width = 16;
        canvas.height = 8;
        const ctx = canvas.getContext('2d')!;
        ctx.fillStyle = '#202020';
        ctx.fillRect(0, 0, 10, 8);
        ctx.fillStyle = '#d8d8d8';
        ctx.fillRect(10, 0, 6, 8);
        return canvas.toDataURL().split(',')[1];
    });
    await page.getByTestId('image-file-input').setInputFiles({
        name: 'results-pane.png',
        mimeType: 'image/png',
        buffer: Buffer.from(png, 'base64'),
    });
}

const buildCount = (page: Page) =>
    page.evaluate(
        () => (window as unknown as ResultsTestWindow).__KROMACUT_E2E.buildHistory.length
    );

async function waitForBuild(page: Page, previous: number) {
    await expect.poll(() => buildCount(page), { timeout: 60_000 }).toBeGreaterThan(previous);
}

/** The model canvas is the topmost element at its own center: nothing covers or dims it. */
async function expectModelUnobstructed(page: Page) {
    const canvas = page.locator(`#preview-pane-model canvas`).first();
    await expect(canvas).toBeVisible();
    const result = await canvas.evaluate((element) => {
        const box = element.getBoundingClientRect();
        const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
        let opacity = 1;
        let filtered = false;
        for (let node: Element | null = element; node; node = node.parentElement) {
            const style = getComputedStyle(node);
            opacity *= Number(style.opacity);
            if (style.filter !== 'none') filtered = true;
        }
        return { onTop: top === element, opacity, filtered };
    });
    expect(result).toEqual({ onTop: true, opacity: 1, filtered: false });
}

test('@smoke Auto-paint results live in the right pane and an outdated model stays usable', async ({
    page,
}) => {
    await openApp(page);
    await loadTwoColorImage(page);
    await page.getByRole('button', { name: '3D', exact: true }).click();

    // A Manual build becomes the model that Auto-paint later makes outdated.
    await chooseManualPaint(page);
    await page.getByTestId('build-3d-model').click();
    await waitForBuild(page, 0);
    await expect(page.getByTestId('preview-view-switch')).toHaveCount(0);

    await page.getByRole('tab', { name: 'Auto-paint' }).click();
    await page.getByTestId('autopaint-profile-import-input').setInputFiles(twoColorProfile);

    // Results open by themselves the first time they appear, in the right pane.
    const results = page.getByTestId('autopaint-results');
    await expect(results).toBeVisible({ timeout: 90_000 });
    await expect(page.getByTestId('preview-view-results')).toHaveAttribute('data-state', 'active');
    await expect(page.getByTestId('autopaint-results-headline')).toHaveText(/^Result confidence: /);
    // Enhanced color matching is off by default: the print maps by brightness, and the report says so.
    await expect(results.getByTestId('autopaint-results-basis-note')).toHaveAttribute(
        'data-basis',
        'brightness'
    );
    await expect(results.getByTestId('autopaint-results-color')).toHaveCount(2);
    await expect(results.getByTestId('autopaint-results-next-step')).toBeVisible();
    await expect(results.getByTestId('autopaint-results-error-stats')).toContainText(
        '95th percentile'
    );

    // The sidebar keeps only settings; the readouts moved to the report.
    const sidebar = page.locator('aside');
    await expect(sidebar.getByText('Result Confidence')).toHaveCount(0);
    await expect(sidebar.getByText('Suggest next filament')).toHaveCount(0);
    await expect(sidebar.getByText('Optimizer Performance')).toHaveCount(0);

    // Every detail is still available on demand.
    const details = results.getByTestId('autopaint-results-details');
    await details.getByRole('button').first().click();
    await expect(details.getByText('Result Confidence', { exact: true })).toBeVisible();
    await expect(results.getByTestId('autopaint-results-appearance-model')).toBeVisible();

    // Results show no outdated banner; the 3D model tab carries the dot.
    await expect(page.getByTestId('model-outdated-dot')).toBeVisible();
    await expect(results.getByText(/outdated/i)).toHaveCount(0);

    // The model behind Results is out of reach of the keyboard and screen readers.
    const modelPanel = page.locator('#preview-pane-model');
    await expect(modelPanel).toHaveAttribute('inert', '');
    await expect(modelPanel).toHaveAttribute('aria-hidden', 'true');
    expect(
        await page.getByTestId('model-outdated-rebuild').evaluate((button) => {
            (button as HTMLButtonElement).focus();
            return document.activeElement === button;
        })
    ).toBe(false);
    await page.getByTestId('preview-view-results').focus();
    for (let i = 0; i < 12; i++) {
        await page.keyboard.press('Tab');
        expect(
            await page.evaluate(() => !!document.activeElement?.closest('#preview-pane-model'))
        ).toBe(false);
    }

    // The old model stays fully visible and inspectable, with a quiet chip.
    await page.getByTestId('preview-view-model').click();
    await expect(page.getByTestId('model-outdated-chip')).toBeVisible();
    await expect(modelPanel).not.toHaveAttribute('inert', '');
    await expect(results).toBeHidden();
    await expectModelUnobstructed(page);
    const before = await buildCount(page);
    await page.waitForTimeout(500);
    expect(await buildCount(page)).toBe(before);

    // Rebuild is optional and brings the model up to date without leaving the view.
    await page.getByTestId('model-outdated-rebuild').click();
    await waitForBuild(page, before);
    await expect(page.getByTestId('model-outdated-chip')).toHaveCount(0);
    await expect(page.getByTestId('model-outdated-dot')).toHaveCount(0);
    await expect(page.getByTestId('preview-view-model')).toHaveAttribute('data-state', 'active');

    // A new Auto-paint result does not pull the user away from the model.
    const maxHeight = page.getByTestId('autopaint-max-height');
    await maxHeight.fill('0.6');
    await maxHeight.blur();
    await expect(page.getByTestId('model-outdated-chip')).toBeVisible({ timeout: 90_000 });
    await expect(page.getByTestId('preview-view-model')).toHaveAttribute('data-state', 'active');
    await expectModelUnobstructed(page);
});

test('@smoke the Results next step opens the Palette Proof calibration tab', async ({ page }) => {
    await openApp(page);
    await loadTwoColorImage(page);
    await page.getByRole('button', { name: '3D', exact: true }).click();
    await page.getByRole('tab', { name: 'Auto-paint' }).click();
    await page.getByTestId('autopaint-profile-import-input').setInputFiles(twoColorProfile);

    const nextStep = page.getByTestId('autopaint-results-next-step');
    await expect(nextStep).toBeVisible({ timeout: 90_000 });
    await expect(nextStep).toHaveAttribute('data-kind', 'measure-colors');
    await nextStep.getByRole('button', { name: 'Open Palette Proof' }).click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog.getByRole('tab', { name: 'Palette Proof' })).toHaveAttribute(
        'aria-selected',
        'true'
    );
    await dialog.getByRole('button', { name: 'Close calibration dialog' }).click();

    // The sidebar's Calibrate button still opens on Hiding Distance.
    await page.getByRole('button', { name: 'Calibrate', exact: true }).click();
    await expect(dialog.getByRole('tab', { name: 'Hiding Distance' })).toHaveAttribute(
        'aria-selected',
        'true'
    );

    // Per-region stacks route their own recipes even with Enhanced color matching off.
    await page.keyboard.press('Escape');
    await page.getByTestId('autopaint-region-stacks').click();
    await expect(page.getByTestId('autopaint-results-basis-note')).toHaveAttribute(
        'data-basis',
        'routed',
        { timeout: 90_000 }
    );
});

test('@smoke the view switch and toolbar stay clickable in a narrow pane', async ({ page }) => {
    await page.setViewportSize({ width: 650, height: 900 });
    await openApp(page);
    await loadTwoColorImage(page);
    await page.getByRole('button', { name: '3D', exact: true }).click();
    await page.getByRole('tab', { name: 'Auto-paint' }).click();
    await page.getByTestId('autopaint-profile-import-input').setInputFiles(twoColorProfile);
    await expect(page.getByTestId('autopaint-results')).toBeVisible({ timeout: 90_000 });
    // The Simulated/Physical toggle recolors a built model, so it waits for one.
    await expect(page.getByTestId('preview-color-mode-toggle')).toHaveCount(0);

    // A built Auto-paint model shows the full toolbar; a new result adds the outdated dot.
    await page.getByTestId('build-3d-model').click();
    await waitForBuild(page, 0);
    await expect(page.getByTestId('preview-color-mode-toggle')).toBeVisible();
    const maxHeight = page.getByTestId('autopaint-max-height');
    await maxHeight.fill('0.6');
    await maxHeight.blur();
    await expect(page.getByTestId('model-outdated-dot')).toBeVisible({ timeout: 90_000 });

    const header = page.getByTestId('preview-view-switch');
    const targets = [
        header.getByTestId('preview-view-model'),
        header.getByTestId('preview-view-results'),
        header.getByTestId('download-3d-model'),
    ];
    // 650 px fits labelled tabs; at phone width the tabs turn icon-only and still fit.
    for (const width of [650, 375]) {
        await page.setViewportSize({ width, height: 900 });
        for (const target of targets) {
            const reachable = await target.evaluate((element) => {
                const box = element.getBoundingClientRect();
                const y = box.top + box.height / 2;
                return [box.left + 2, box.left + box.width / 2, box.right - 2].every((x) =>
                    element.contains(document.elementFromPoint(x, y))
                );
            });
            expect(reachable, `${width}px`).toBe(true);
        }
    }
});
