import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';
import { chooseManualPaint } from './helpers/paintMode';
import { build3DModel, downloadModelFile } from './helpers/model3d';
import { trySample } from './helpers/sampleImage';
import { initAppStorage } from './helpers/workspace';

/** What Snapmaker Orca saves in a project printed with a user's own process preset. */
const slicerSettings = {
    printer_settings_id: 'Snapmaker U1 (0.4 nozzle)',
    print_settings_id: 'My U1 fine',
    filament_settings_id: ['Generic PLA @U1 0.4 nozzle'],
    inherits_group: ['0.08mm Standard @Snapmaker U1 (0.4 nozzle)', '', ''],
    different_settings_to_system: ['seam_position', '', ''],
    nozzle_diameter: ['0.4', '0.4', '0.4', '0.4'],
    layer_height: '0.08',
    initial_layer_print_height: '0.24',
    seam_position: 'back',
    printable_area: ['0.5x1', '270.5x1', '270.5x271', '0.5x271'],
};

async function slicerProject() {
    const zip = new JSZip();
    zip.file('Metadata/project_settings.config', JSON.stringify(slicerSettings));
    return {
        name: 'mine.3mf',
        mimeType: 'model/3mf',
        buffer: await zip.generateAsync({ type: 'nodebuffer' }),
    };
}

async function openPrintSettings(page: Page) {
    await initAppStorage(page, {
        onceKey: 'print-profiles-test',
        e2eHook: true,
        storage: { 'kromacut.language.v1': 'en' },
    });
    await page.goto('/app');
    await trySample(page);
    await page.getByRole('button', { name: '3D model', exact: true }).click();
    await expect(page.getByTestId('print-profile-select')).toHaveText('No print profile');
}

test('@smoke a print profile read from a slicer project goes into the 3MF', async ({ page }) => {
    await openPrintSettings(page);
    await page.getByTestId('print-profile-save').click();
    const dialog = page.getByTestId('print-profile-dialog');
    await expect(dialog.getByTestId('print-profile-walls')).toHaveValue('1');
    await expect(dialog.getByTestId('print-profile-infill')).toHaveValue('100');

    // A file from anywhere else says so and changes nothing.
    await dialog.getByTestId('print-profile-read-input').setInputFiles({
        name: 'other.3mf',
        mimeType: 'model/3mf',
        buffer: Buffer.from('no zip'),
    });
    await expect(dialog.getByRole('alert')).toHaveText('This is not a 3MF saved by a slicer.');
    await dialog.getByTestId('print-profile-read-input').setInputFiles(await slicerProject());
    await expect(dialog.getByTestId('print-profile-printer')).toHaveText(
        'Snapmaker U1 (0.4 nozzle)'
    );
    await expect(dialog.getByTestId('print-profile-process')).toHaveText('My U1 fine');
    await expect(dialog.getByTestId('print-profile-layerHeight')).toHaveValue('0.08');
    await expect(dialog.getByTestId('print-profile-name')).toHaveValue('My U1 fine');
    await dialog.getByTestId('print-profile-name').fill('U1');

    // A value out of range keeps the dialog open.
    await dialog.getByTestId('print-profile-brimWidth').fill('500');
    await dialog.getByTestId('print-profile-save-dialog').click();
    await expect(dialog.getByText('Maximum value is 100')).toBeVisible();
    await dialog.getByTestId('print-profile-brimWidth').fill('5');
    // Cleared settings go back to the slicer.
    await dialog.getByRole('button', { name: 'Clear Wall loops' }).click();
    await expect(dialog.getByTestId('print-profile-walls')).toHaveValue('');
    await dialog.getByTestId('print-profile-save-dialog').click();
    await expect(dialog).toHaveCount(0);

    // The panel follows the profile, and an edit there can be saved into it.
    await expect(page.getByTestId('print-profile-select')).toHaveText('U1');
    await expect(page.getByTestId('print-layer-height')).toHaveValue('0.08');
    await expect(page.getByTestId('print-first-layer-height')).toHaveValue('0.24');
    const save = page.getByTestId('print-profile-save');
    await expect(save).toBeDisabled();
    await page.getByTestId('print-layer-height').fill('0.1');
    await expect(save).toBeEnabled();
    await save.click();
    await expect(save).toBeDisabled();

    // A new session keeps the profile and its choice.
    await page.reload();
    await trySample(page);
    await page.getByRole('button', { name: '3D model', exact: true }).click();
    await expect(page.getByTestId('print-profile-select')).toHaveText('U1');
    await expect(page.getByTestId('print-layer-height')).toHaveValue('0.1');
    await expect(save).toBeDisabled();

    await chooseManualPaint(page);
    await build3DModel(page);
    const { bytes } = await downloadModelFile(page, '3mf');
    const zip = await JSZip.loadAsync(bytes);
    const settings = JSON.parse(
        await zip.file('Metadata/project_settings.config')!.async('string')
    ) as Record<string, unknown>;
    expect(settings).toMatchObject({
        printer_settings_id: 'Snapmaker U1 (0.4 nozzle)',
        print_settings_id: 'My U1 fine',
        layer_height: '0.1',
        initial_layer_print_height: '0.24',
        sparse_infill_density: '100%',
        brim_width: '5',
        seam_position: 'back',
    });
    expect(settings).not.toHaveProperty('wall_loops');
    expect((settings.different_settings_to_system as string[])[0].split(';')).toEqual([
        'brim_width',
        'initial_layer_print_height',
        'layer_height',
        'seam_position',
        'sparse_infill_density',
        'sparse_infill_pattern',
    ]);
});

test('@smoke a print profile’s bed says when the print is too big for it', async ({ page }) => {
    await openPrintSettings(page);
    await page.getByTestId('print-profile-save').click();
    const dialog = page.getByTestId('print-profile-dialog');
    const width = dialog.getByTestId('print-profile-bed-width');
    const depth = dialog.getByTestId('print-profile-bed-depth');
    await dialog.getByTestId('print-profile-read-input').setInputFiles(await slicerProject());
    await expect(width).toHaveValue('270');
    await expect(depth).toHaveValue('270');
    await dialog.getByTestId('print-profile-save-dialog').click();
    await chooseManualPaint(page);
    await build3DModel(page);
    const tooBig = page.getByTestId('too-big-for-bed');
    await expect(page.getByTestId('model-size')).toBeVisible();
    await expect(tooBig).toHaveCount(0);

    // A bed takes both sides from one, and changes the preview without a new build.
    await page.getByTestId('print-profile-menu').click();
    await page.getByTestId('print-profile-edit').click();
    await dialog.getByRole('button', { name: 'Clear Print bed' }).click();
    await width.fill('5');
    await dialog.getByTestId('print-profile-save-dialog').click();
    await expect(dialog.getByText('Minimum value is 50')).toBeVisible();
    await expect(width).toBeFocused();
    await width.fill('60');
    await dialog.getByTestId('print-profile-save-dialog').click();
    await expect(tooBig).toHaveText('Too big for the print bed (60 × 60 mm)');
    await expect(page.getByTestId('model-size')).toBeVisible();
});

test('@smoke print profiles can be shared as files and deleted', async ({ page }) => {
    await openPrintSettings(page);
    await page.getByTestId('print-profile-import-input').setInputFiles({
        name: 'broken.kprint',
        mimeType: 'application/json',
        buffer: Buffer.from('{}'),
    });
    await expect(page.getByText('This is not a print profile file.')).toBeVisible();
    await page.getByTestId('print-profile-import-input').setInputFiles({
        name: 'fast.kprint',
        mimeType: 'application/json',
        buffer: Buffer.from(
            JSON.stringify({
                format: 'kromacut-print-profile',
                version: 1,
                profiles: [{ name: 'Fast', settings: { layerHeight: 0.24, walls: 3 } }],
            })
        ),
    });
    await expect(page.getByTestId('print-profile-select')).toHaveText('Fast');
    await expect(page.getByTestId('print-layer-height')).toHaveValue('0.24');

    const downloading = page.waitForEvent('download');
    await page.getByTestId('print-profile-menu').click();
    await page.getByTestId('print-profile-export').click();
    const download = await downloading;
    expect(download.suggestedFilename()).toBe('Fast.kprint');
    const file = JSON.parse(await readFile(await download.path(), 'utf8')) as {
        profiles: unknown[];
    };
    expect(file.profiles).toEqual([{ name: 'Fast', settings: { layerHeight: 0.24, walls: 3 } }]);

    await page.getByTestId('print-profile-menu').click();
    await page.getByTestId('print-profile-delete').click();
    await expect(page.getByTestId('print-profile-select')).toHaveText('No print profile');
    // The panel keeps the heights it had.
    await expect(page.getByTestId('print-layer-height')).toHaveValue('0.24');
    // The row's three controls share one height.
    const heights = await Promise.all(
        ['print-profile-select', 'print-profile-save', 'print-profile-menu'].map((id) =>
            page
                .getByTestId(id)
                .boundingBox()
                .then((box) => [box!.y, box!.height])
        )
    );
    expect(new Set(heights.map(String)).size).toBe(1);
});
