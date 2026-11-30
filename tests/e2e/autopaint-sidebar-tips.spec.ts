import { expect, test } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { openWithSample } from './helpers/sampleImage';

const twoColorProfile = fileURLToPath(
    new URL('../assets/filament-profiles/2_Colors.kapp', import.meta.url)
);

test('@smoke Auto-paint help sits behind ⓘ and conflict notes appear only when a mode turns off', async ({
    page,
}) => {
    await page.addInitScript(() => localStorage.clear());
    await openWithSample(page);
    await page.getByRole('button', { name: '3D', exact: true }).click();
    await page.getByRole('tab', { name: 'Auto-paint', exact: true }).click();
    await page.getByTestId('autopaint-profile-import-input').setInputFiles(twoColorProfile);
    await expect(page.getByText(/1 imported|1 overwritten/)).toBeVisible({ timeout: 30_000 });

    // Help and conflict text is not shown until asked for.
    const multiHeadHelp = 'Turns Flat Paint and Per-region stacks off.';
    await expect(page.getByText(multiHeadHelp)).toHaveCount(0);
    await expect(page.getByText(/Not compatible with/)).toHaveCount(0);

    // A click (or tap) opens the tip and keeps it open; Escape closes it.
    const multiHeadTip = page.getByRole('button', { name: 'About Multi-head mode', exact: true });
    await multiHeadTip.click();
    await expect(page.getByRole('dialog').getByText(multiHeadHelp, { exact: false })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByText(multiHeadHelp)).toHaveCount(0);

    // So does the keyboard, from a closed tip.
    await multiHeadTip.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog').getByText(multiHeadHelp, { exact: false })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByText(multiHeadHelp)).toHaveCount(0);

    // Hovering opens it too.
    await page
        .getByRole('button', { name: 'About Omit isolated color specks', exact: true })
        .hover();
    await expect(
        page.getByRole('dialog').getByText(/tiny, enclosed specks/, { exact: false })
    ).toBeVisible();
    await page.mouse.move(0, 0);
    await expect(page.getByText(/tiny, enclosed specks/)).toHaveCount(0);

    // Turning Multi-head on turns Per-region stacks off, and a short note says so.
    const regionStacks = page.getByTestId('autopaint-region-stacks');
    const multiHead = page.getByTestId('autopaint-multi-head-mode');
    await regionStacks.click();
    await expect(regionStacks).toBeChecked();
    await expect(page.getByTestId('autopaint-conflict-note')).toHaveCount(0);
    await multiHead.click();
    await expect(multiHead).toBeChecked();
    await expect(regionStacks).not.toBeChecked();
    const note = page.getByTestId('autopaint-conflict-note');
    await expect(note).toHaveText('Per-region stacks turned off');
    await expect(note).toBeHidden({ timeout: 10_000 });

    // Turning the switch back off withdraws its note at once.
    await regionStacks.click();
    await expect(note).toHaveText('Multi-head turned off');
    await regionStacks.click();
    // Well before the note would expire on its own.
    await expect(note).toHaveCount(0, { timeout: 1_000 });

    // The one-line separation result links to the full breakdown in Results.
    const enhanced = page.getByTestId('autopaint-enhanced-color-match');
    if (!(await enhanced.isChecked())) await enhanced.click();
    const separation = page.getByTestId('autopaint-preserve-separation');
    if (!(await separation.isChecked())) await separation.click();
    // Two filaments cannot match the sample closely: allow a loose, partial palette.
    const requireEvery = page.getByTestId('autopaint-fail-on-separation-error');
    if (await requireEvery.isChecked()) await requireEvery.click();
    await page.getByTestId('autopaint-separation-max-delta-e').fill('100');
    await page.getByTestId('autopaint-separation-max-delta-e').press('Enter');
    await expect(page.getByTestId('autopaint-color-separation-status')).toHaveText(
        /^\d+\/\d+ colors kept( · worst ΔE \d+\.\d)?$/,
        { timeout: 120_000 }
    );
    await page.getByTestId('preview-view-model').click();
    await page.getByTestId('autopaint-color-separation-details').click();
    await expect(page.getByTestId('preview-view-results')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('autopaint-results-color-separation')).toBeVisible();
    await expect(page.getByTestId('autopaint-results-color-separation')).toBeFocused();
    await expect(page.getByTestId('autopaint-results-color-separation')).toContainText(
        /colors preserved within ΔE/
    );
});
