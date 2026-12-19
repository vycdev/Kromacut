import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';
import { collectPageErrors, initAppStorage, openAutoPaintTab } from './helpers/workspace';
import { STORAGE_KEYS } from '../../src/lib/storageKeys';

const AUTO_PAINT_STATE = {
    schemaVersion: 2,
    paintMode: 'autopaint',
    filaments: [
        { id: 'black', name: 'Black', color: '#111111', td: 0.05 },
        { id: 'white', name: 'White', color: '#f4f4f4', td: 0.6 },
        { id: 'red', name: 'Red', color: '#dd3333', td: 0.3 },
        { id: 'blue', name: 'Blue', color: '#3366dd', td: 0.3 },
    ],
    optimizerAlgorithm: 'fast',
    multiHeadMode: true,
    multiHeadCount: 2,
    multiHeadSearchDepth: 'balanced',
    multiHeadColorMode: 'luminance',
};

test('@smoke multi-head calibration batches HD wedges and caps the Stack Matrix at the heads', async ({
    page,
}) => {
    const errors = collectPageErrors(page);
    await initAppStorage(page, { storage: { [STORAGE_KEYS.autoPaint]: AUTO_PAINT_STATE } });
    await page.goto('/app');
    await expect(page.getByTestId('image-file-input')).toBeAttached();
    await openAutoPaintTab(page);

    await page.getByRole('button', { name: 'Calibrate', exact: true }).click();
    const dialog = page.getByRole('alertdialog');
    await dialog.getByRole('button', { name: /^Select all/ }).click();
    await dialog.getByRole('button', { name: 'Next: Base', exact: true }).click();
    await dialog.getByRole('button', { name: 'Next: Print', exact: true }).click();

    // STL is unchanged: one Download button, no batches.
    await expect(dialog.getByTestId('hd-head-batches')).toHaveCount(0);
    await dialog.getByRole('button', { name: '3MF (multi-material)', exact: true }).click();

    // 3MF on a 2-head printer: four wedges split into batches that fit the heads.
    const batches = dialog.getByTestId('hd-head-batches');
    await expect(batches).toContainText('2-head printer (from Multi-head mode). Wedges: 4');
    const rows = dialog.getByTestId('hd-head-batch');
    const batchCount = await rows.count();
    expect(batchCount).toBeGreaterThanOrEqual(2);
    await expect(rows.first()).toContainText(`Batch 1 of ${batchCount}`);
    await expect(rows.first()).toContainText('Before printing');
    await expect(dialog.getByRole('button', { name: 'Download 3MF', exact: true })).toHaveCount(
        batchCount
    );
    // Same-named buttons are told apart by their batch title.
    await expect(rows.last().getByTestId('hd-head-batch-download')).toHaveAccessibleDescription(
        `Batch ${batchCount} of ${batchCount}`
    );

    const downloadPromise = page.waitForEvent('download');
    await rows.first().getByTestId('hd-head-batch-download').click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe(`kromacut-calibration-batch-1-of-${batchCount}.3mf`);
    const zip = await JSZip.loadAsync(await readFile((await download.path())!));
    const settings = JSON.parse(
        await zip.file('Metadata/project_settings.config')!.async('string')
    );
    expect(settings.nozzle_diameter).toEqual(['0.4', '0.4']);
    expect(settings.filament_colour).toHaveLength(2);
    expect(settings.filament_map_mode).toBe('Manual');
    const extruders = [
        ...(await zip.file('Metadata/model_settings.config')!.async('string')).matchAll(
            /key="extruder" value="(\d+)"/g
        ),
    ].map((match) => Number(match[1]));
    expect(extruders.length).toBeGreaterThan(0);
    expect(extruders.every((head) => head === 1 || head === 2)).toBe(true);
    await expect(rows.first().getByTestId('hd-head-batch-download')).toHaveText('Saved');

    // Stack Matrix: one head per filament, so only two filaments can be chosen.
    await dialog.getByRole('tab', { name: 'Stack Matrix', exact: true }).click();
    await expect(dialog.getByText('Choose 2–2 in profile order.', { exact: true })).toBeVisible();
    await expect(dialog.getByTestId('stack-matrix-head-cap')).toHaveText(
        '2-head printer (from Multi-head mode): every layer of the board can use any filament, so each filament needs its own head. That limits the board to 2 filaments, printed with no pauses.'
    );
    await expect(dialog.getByText('2 selected', { exact: true })).toBeVisible();
    // At the cap, unselected filaments are disabled. With 2 heads the cap equals the
    // 2-filament minimum, so deselecting down to one is how a filament gets swapped.
    const red = dialog.getByRole('button', { name: 'Red', exact: true });
    await expect(red).toBeDisabled();
    await dialog.getByRole('button', { name: 'White', exact: true }).click();
    await expect(dialog.getByText('1 selected', { exact: true })).toBeVisible();
    await expect(red).toBeEnabled();
    await red.click();
    await expect(dialog.getByText('2 selected', { exact: true })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'White', exact: true })).toBeDisabled();

    expect(errors).toEqual([]);
});
