import { expect, test, type Page } from '@playwright/test';
import type { StackMatrixCalibrationV1 } from '../../src/lib/appearanceProfile';
import { storedAutoPaint, storedProfiles } from './helpers/appStorage';
import {
    collectPageErrors,
    FOUR_COLOR_PROFILE_PATH,
    importFilamentProfile,
    openAutoPaintTab,
} from './helpers/workspace';

async function openCalibration(page: Page) {
    await page.addInitScript(() => localStorage.clear());
    await page.goto('/app');
    await expect(page.getByTestId('image-file-input')).toBeAttached();
    await openAutoPaintTab(page);
    await importFilamentProfile(page, FOUR_COLOR_PROFILE_PATH, { timeout: 30_000 });
    await page.getByRole('button', { name: 'Calibrate', exact: true }).click();
    return page.getByRole('alertdialog');
}

test('@smoke HD calibration refuses patches the wedge does not have and saves what it shows', async ({
    page,
}) => {
    const errors = collectPageErrors(page);
    const dialog = await openCalibration(page);
    await dialog
        .getByRole('button', { name: /HD [0-9.]+ mm/ })
        .first()
        .click();
    await dialog.getByRole('button', { name: 'Next: Base', exact: true }).click();
    await dialog.getByRole('button', { name: 'Next: Print', exact: true }).click();
    await dialog.getByRole('button', { name: 'Next: Enter results', exact: true }).click();
    const match = dialog.getByRole('spinbutton').nth(0);
    const merge = dialog.getByRole('spinbutton').nth(1);
    const save = dialog.getByRole('button', { name: 'Save calibration', exact: true });
    const outOfRange = dialog.getByText(
        'This wedge has patches 1 to 12. Enter one of those whole numbers.',
        { exact: true }
    );

    for (const impossible of ['120', '0', '6.5']) {
        await match.fill(impossible);
        await expect(outOfRange).toBeVisible();
        await expect(save).toBeDisabled();
    }
    await match.fill('6');
    await expect(outOfRange).toHaveCount(0);
    await expect(save).toBeEnabled();
    await expect(dialog.getByText('Excellent', { exact: true })).toBeVisible();

    // A merge step that contradicts the match lowers the confidence before saving, not after.
    await merge.fill('12');
    await expect(dialog.getByText('Low', { exact: true })).toBeVisible();
    await save.click();
    await expect(dialog).toHaveCount(0);
    const calibrated = (await storedAutoPaint(page)).filaments.filter((entry) => entry.calibration);
    expect(calibrated).toHaveLength(1);
    expect((calibrated[0].calibration as { confidence: number }).confidence).toBeLessThan(0.5);
    expect(errors).toEqual([]);
});

test('@smoke an Accurate calibration can be changed or closed while it is fitted', async ({
    page,
}) => {
    const errors = collectPageErrors(page);
    const dialog = await openCalibration(page);
    const enterReads = async () => {
        await dialog.getByRole('button', { name: /^Select all/ }).click();
        await dialog.getByRole('button', { name: 'Next: Base', exact: true }).click();
        await dialog.getByRole('button', { name: 'Accurate', exact: true }).click();
        await dialog.getByRole('button', { name: 'Next: Print', exact: true }).click();
        await dialog.getByRole('button', { name: 'Next: Enter results', exact: true }).click();
        const inputs = dialog.getByRole('spinbutton');
        // Each read has a Match and a Merge field.
        for (let index = 0; index < (await inputs.count()); index += 2) {
            await inputs.nth(index).fill(String(4 + ((index / 2) % 4)));
        }
        await expect(
            dialog.getByRole('button', { name: 'Fitting...', exact: true })
        ).toBeDisabled();
        return inputs.first();
    };

    // The fit is short, so look for it on every frame.
    const fitStarted = () =>
        page.waitForFunction(() =>
            document
                .querySelector('[role=alertdialog]')
                ?.textContent?.includes('Fitting session JND')
        );

    // Close it during the fit, then start over.
    await enterReads();
    await fitStarted();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await page.getByRole('button', { name: 'Calibrate', exact: true }).click();

    const first = await enterReads();
    await fitStarted();
    await first.fill('9');
    const save = dialog.getByRole('button', { name: 'Save calibration', exact: true });
    await expect(save).toBeEnabled();
    await save.click();
    await expect(dialog).toHaveCount(0);
    const calibrations = (await storedAutoPaint(page)).filaments.map(
        (entry) => entry.calibration as { reads: { opacityLayers: number }[]; jnd: number }
    );
    expect(calibrations).toHaveLength(4);
    expect(calibrations[0].reads[0].opacityLayers).toBe(9);
    // One session, so every filament is saved with the same JND.
    expect(new Set(calibrations.map(({ jnd }) => jnd)).size).toBe(1);
    expect(errors).toEqual([]);
});

/** Draws the board as its plan predicts it, turned clockwise by quarter turns. */
function boardPhoto(page: Page, record: StackMatrixCalibrationV1, quarterTurns: number) {
    return page.evaluate(
        ([record, quarterTurns]) => {
            const cell = 40;
            const { rows, columns } = record.grid;
            const canvas = document.createElement('canvas');
            canvas.width = canvas.height = 640;
            const context = canvas.getContext('2d')!;
            context.fillStyle = '#607860';
            context.fillRect(0, 0, canvas.width, canvas.height);
            context.translate(canvas.width / 2, canvas.height / 2);
            context.rotate((quarterTurns * Math.PI) / 2);
            context.translate((-(columns + 2) * cell) / 2, (-(rows + 2) * cell) / 2);
            const fill = (row: number, column: number, color: string) => {
                context.fillStyle = color;
                context.fillRect((column + 1) * cell, (row + 1) * cell, cell, cell);
            };
            for (let row = -1; row <= rows; row++) {
                for (let column = -1; column <= columns; column++) fill(row, column, '#f4f2ea');
            }
            for (const { row, column, predictedColor } of record.samples) {
                fill(row, column, predictedColor.hex);
            }
            const corners = [
                [-1, -1],
                [-1, columns],
                [rows, columns],
                [rows, -1],
            ];
            record.cornerStacks.forEach((stack, index) => {
                const sample = record.samples.find((entry) => entry.stack.join() === stack.join())!;
                fill(corners[index][0], corners[index][1], sample.predictedColor.hex);
            });
            return canvas.toDataURL('image/png').split(',')[1];
        },
        [record, quarterTurns] as const
    );
}

test('@smoke a sideways Stack Matrix photo needs a check before it can be saved', async ({
    page,
}) => {
    const errors = collectPageErrors(page);
    const dialog = await openCalibration(page);
    await dialog.getByRole('tab', { name: 'Stack Matrix', exact: true }).click();
    await dialog.getByLabel('Maximum cells', { exact: true }).click();
    await page.getByRole('option', { name: '64 (8 × 8)', exact: true }).click();
    const download = page.waitForEvent('download');
    await dialog.getByRole('button', { name: 'Create and download 3MF', exact: true }).click();
    await download;
    await expect(dialog.getByTestId('matrix-photo-input')).toBeAttached();

    const storedMatrix = async () => {
        const profiles = await storedProfiles<{
            appearance?: { stackMatrices?: StackMatrixCalibrationV1[] };
        }>(page);
        return profiles.flatMap((profile) => profile.appearance?.stackMatrices ?? [])[0];
    };
    await expect.poll(storedMatrix).toBeTruthy();
    const record = await storedMatrix();
    const upload = async (quarterTurns: number) =>
        dialog.getByTestId('matrix-photo-input').setInputFiles({
            name: `turned-${quarterTurns}.png`,
            mimeType: 'image/png',
            buffer: Buffer.from(await boardPhoto(page, record, quarterTurns), 'base64'),
        });
    const save = dialog.getByRole('button', { name: 'Save calibration', exact: true });

    await upload(1);
    await expect(dialog.getByText('Review alignment', { exact: true })).toBeVisible();
    await expect(save).toBeDisabled();
    await dialog.getByRole('button', { name: 'Rotate photo left 90 degrees' }).click();
    await expect(dialog.getByText('Auto-detected', { exact: true })).toBeVisible();
    await save.click();

    await expect.poll(async () => (await storedMatrix()).status).toBe('complete');
    for (const sample of (await storedMatrix()).samples) {
        expect(sample.measuredColor?.hex).toBe(sample.predictedColor.hex);
    }
    expect(errors).toEqual([]);
});
