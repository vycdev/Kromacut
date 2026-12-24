import { expect, test, type Page } from '@playwright/test';
import { buildHistoryCount, waitForBuildAfter } from './helpers/model3d';
import { chooseManualPaint } from './helpers/paintMode';
import { uploadRectsPng } from './helpers/testImages';
import { initAppStorage, TWO_COLOR_PROFILE_PATH } from './helpers/workspace';

async function openApp(page: Page) {
    await initAppStorage(page, {
        onceKey: 'results-pane-test',
        storage: { 'kromacut.language.v1': 'en' },
        e2eHook: true,
    });
    await page.goto('/app');
}

async function loadTwoColorImage(page: Page) {
    await uploadRectsPng(page, 'results-pane.png', 16, 8, [
        [0, 0, 10, 8, '#202020'],
        [10, 0, 6, 8, '#d8d8d8'],
    ]);
}

const waitForBuild = (page: Page, previous: number) =>
    waitForBuildAfter(page, previous, { timeout: 60_000 });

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
    await page.getByRole('button', { name: '3D model', exact: true }).click();

    // A Manual build becomes the model that Auto-paint later makes outdated.
    await chooseManualPaint(page);
    await page.getByTestId('build-3d-model').click();
    await waitForBuild(page, 0);
    await expect(page.getByTestId('preview-view-switch')).toHaveCount(0);

    await page.getByRole('tab', { name: 'Auto-paint' }).click();
    await page.getByTestId('autopaint-profile-import-input').setInputFiles(TWO_COLOR_PROFILE_PATH);

    // Results open by themselves the first time they appear, in the right pane.
    const results = page.getByTestId('autopaint-results');
    await expect(results).toBeVisible({ timeout: 90_000 });
    await expect(page.getByTestId('preview-view-results')).toHaveAttribute('data-state', 'active');
    await expect(page.getByTestId('autopaint-results-headline')).toHaveText(
        / match · not calibrated yet$/
    );
    // With Enhanced color matching, on by default, the print uses the listed colors as they are.
    await expect(results.getByTestId('autopaint-results-basis-note')).toHaveCount(0);
    // Without it the print maps by brightness, and the report says so.
    await page.getByTestId('autopaint-enhanced-color-match').click();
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
    await expect(sidebar.getByText('Result confidence')).toHaveCount(0);
    await expect(sidebar.getByText('Suggest next filament')).toHaveCount(0);
    await expect(sidebar.getByText('Optimizer performance')).toHaveCount(0);

    // Every detail is still available on demand.
    const details = results.getByTestId('autopaint-results-details');
    await details.getByRole('button').first().click();
    await expect(details.getByText('Result confidence', { exact: true })).toBeVisible();
    // Without measurements there are no rows of zeros.
    const appearance = results.getByTestId('autopaint-results-appearance-model');
    await expect(appearance).toContainText('No measurements yet');
    await expect(appearance).not.toContainText(/\b0 /);

    // Opening Details makes even this two-color report long enough to scroll.
    const pane = page.getByTestId('autopaint-results-pane');
    const current = results.locator('nav [aria-current="location"]');
    await expect(current).toHaveText('Summary');
    await pane.evaluate((node) => node.scrollTo(0, node.scrollHeight));
    await expect(current).toHaveText('Details');
    await results.getByRole('button', { name: 'Summary', exact: true }).click();
    await expect(results.getByTestId('autopaint-results-headline')).toBeInViewport({ ratio: 1 });
    await expect(current).toHaveText('Summary');

    // With Details closed on a low pane, the end of the report still shows Colors.
    await details.getByRole('button').first().click();
    await page.setViewportSize({ width: 1440, height: 500 });
    await pane.evaluate((node) => node.scrollTo(0, node.scrollHeight));
    await expect(current).toHaveText('Colors');
    await page.setViewportSize({ width: 1440, height: 1000 });
    await pane.evaluate((node) => node.scrollTo(0, 0));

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
    const before = await buildHistoryCount(page);
    await page.waitForTimeout(500);
    expect(await buildHistoryCount(page)).toBe(before);

    // Rebuild is optional and brings the model up to date without leaving the view.
    await page.getByTestId('model-outdated-rebuild').click();
    await waitForBuild(page, before);
    await expect(page.getByTestId('model-outdated-chip')).toHaveCount(0);
    await expect(page.getByTestId('model-outdated-dot')).toHaveCount(0);
    await expect(page.getByTestId('preview-view-model')).toHaveAttribute('data-state', 'active');

    // A new Auto-paint result does not pull the user away from the model. Typed key by key,
    // the decimal point survives the "0." step.
    const maxHeight = page.getByTestId('autopaint-max-height');
    await maxHeight.fill('');
    await maxHeight.pressSequentially('0.6');
    await expect(maxHeight).toHaveValue('0.6');
    await maxHeight.blur();
    await expect(page.getByTestId('model-outdated-chip')).toBeVisible({ timeout: 90_000 });
    await expect(page.getByTestId('model-outdated-changes')).toHaveText('Max height');
    await expect(page.getByTestId('preview-view-model')).toHaveAttribute('data-state', 'active');
    await expectModelUnobstructed(page);
});

test('@smoke the Results next step opens the Palette Proof calibration tab', async ({ page }) => {
    await openApp(page);
    await loadTwoColorImage(page);
    await page.getByRole('button', { name: '3D model', exact: true }).click();
    await page.getByRole('tab', { name: 'Auto-paint' }).click();
    await page.getByTestId('autopaint-profile-import-input').setInputFiles(TWO_COLOR_PROFILE_PATH);

    const nextStep = page.getByTestId('autopaint-results-next-step');
    await expect(nextStep).toBeVisible({ timeout: 90_000 });
    await expect(nextStep).toHaveAttribute('data-kind', 'measure-colors');
    const proof = nextStep.getByRole('button', { name: 'Open Palette Proof' });
    await page.setViewportSize({ width: 375, height: 844 });
    const card = (await nextStep.boundingBox())!;
    const action = (await proof.boundingBox())!;
    expect(action.width).toBeGreaterThan(card.width * 0.85);
    await proof.click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog.getByRole('tab', { name: 'Palette Proof' })).toHaveAttribute(
        'aria-selected',
        'true'
    );
    await dialog.getByRole('button', { name: 'Close calibration dialog' }).click();
    await page.setViewportSize({ width: 1280, height: 900 });

    // The sidebar's Calibrate button still opens on Hiding Distance.
    await page.getByRole('button', { name: 'Calibrate', exact: true }).click();
    await expect(dialog.getByRole('tab', { name: 'Hiding distance' })).toHaveAttribute(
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
    await page.getByRole('button', { name: '3D model', exact: true }).click();
    await page.getByRole('tab', { name: 'Auto-paint' }).click();
    await page.getByTestId('autopaint-profile-import-input').setInputFiles(TWO_COLOR_PROFILE_PATH);
    await expect(page.getByTestId('autopaint-results')).toBeVisible({ timeout: 90_000 });
    // The Preview colors menu recolors a built model, so it waits for one.
    await page.getByTestId('preview-view-model').click();
    await expect(page.getByTestId('preview-color-mode-trigger')).toHaveCount(0);

    // A built Auto-paint model shows the full toolbar; a new result adds the outdated dot.
    await page.getByTestId('build-3d-model').click();
    await waitForBuild(page, 0);
    await expect(page.getByTestId('preview-color-mode-trigger')).toBeVisible();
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
    // At 650 px the sidebar leaves a narrow pane. Phones use the full width for one row.
    for (const width of [650, 375, 360, 320]) {
        await page.setViewportSize({ width, height: 900 });
        if (width < 640) {
            await expect(
                page.getByRole('banner').getByRole('button', { name: '3D model', exact: true })
            ).toHaveAttribute('aria-pressed', 'true');
            // One row, once the toolbar has dropped the scroll arrows it needed at 650 px.
            await expect
                .poll(async () => {
                    const tab = (await targets[0].boundingBox())!;
                    const download = (await targets[2].boundingBox())!;
                    return Math.abs(tab.y + tab.height / 2 - download.y - download.height / 2);
                })
                .toBeLessThan(0.5);
            await targets[0].click();
            await expect(
                page.getByTestId('model-outdated-chip').getByText('Outdated', { exact: true })
            ).toBeInViewport({ ratio: 1 });
        }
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
