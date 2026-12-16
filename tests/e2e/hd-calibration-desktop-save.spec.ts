import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';
import { storedProfilesText } from './helpers/appStorage';
import { installDesktopSaveMock } from './helpers/fakeDesktop';
import { expectValidBinaryStl } from './helpers/model3d';
import {
    collectPageErrors,
    importFilamentProfile,
    openAutoPaintTab,
    TWO_COLOR_PROFILE_PATH,
} from './helpers/workspace';

type Format = 'stl' | '3mf';

async function openWedge(page: Page, format: Format) {
    await page.addInitScript(() => localStorage.clear());
    await page.goto('/app');
    await expect(page.getByTestId('image-file-input')).toBeAttached();
    await openAutoPaintTab(page);
    await importFilamentProfile(page, TWO_COLOR_PROFILE_PATH);
    await page.getByRole('button', { name: 'Calibrate', exact: true }).click();
    const dialog = page.getByRole('alertdialog');
    await dialog.getByRole('button', { name: /^Select all/ }).click();
    await dialog.getByRole('button', { name: 'Next: Base', exact: true }).click();
    await dialog.getByRole('button', { name: 'Next: Print', exact: true }).click();
    if (format === '3mf') {
        await dialog.getByRole('button', { name: '3MF (multi-material)', exact: true }).click();
    }
    await dialog.getByRole('spinbutton').nth(0).fill('0.12');
    await dialog.getByRole('spinbutton').nth(0).press('Tab');
    return dialog;
}

async function expectMeasurePlan(dialog: Locator, maxLayers: number) {
    await dialog.getByRole('button', { name: 'Next: Enter results', exact: true }).click();
    await expect(dialog.getByRole('heading', { name: 'Enter opacity layers' })).toBeVisible();
    for (const input of await dialog.getByRole('spinbutton').all()) {
        await expect(input).toHaveAttribute('aria-valuemax', String(maxLayers));
    }
    await dialog.getByRole('button', { name: 'Back', exact: true }).click();
}

async function inspectExport(bytes: Buffer, format: Format) {
    if (format === 'stl') {
        expectValidBinaryStl(bytes);
    } else {
        const zip = await JSZip.loadAsync(bytes);
        const settings = JSON.parse(
            await zip.file('Metadata/project_settings.config')!.async('string')
        );
        expect(settings.layer_height).toBe('0.12');
        expect(settings.filament_colour).toEqual(['#FFFFFF', '#000000']);
        expect(await zip.file('3D/3dmodel.model')!.async('string')).toContain('<mesh>');
    }
}

for (const format of ['stl', '3mf'] as const) {
    test(`@smoke HD calibration ${format.toUpperCase()} uses desktop Save As and preserves browser downloads`, async ({
        page,
    }) => {
        const errors = collectPageErrors(page);
        const dialog = await openWedge(page, format);
        const downloadButton = dialog.getByRole('button', {
            name: `Download ${format.toUpperCase()}`,
            exact: true,
        });
        const maxLayersInput = dialog.getByRole('spinbutton').nth(1);
        await maxLayersInput.fill('8');
        await maxLayersInput.press('Tab');

        const downloadPromise = page.waitForEvent('download');
        await downloadButton.click();
        const download = await downloadPromise;
        expect(download.suggestedFilename()).toBe(
            format === 'stl'
                ? 'kromacut-calibration-8layers.stl'
                : 'kromacut-calibration-2reads.3mf'
        );
        await inspectExport(await readFile((await download.path())!), format);
        await expect(downloadButton).toBeEnabled();

        await maxLayersInput.fill('12');
        await maxLayersInput.press('Tab');
        const path = `C:\\mock-save-dialog\\calibration.${format}`;
        // Keep the dialog pending so busy-state behavior is observable.
        const desktopSave = await installDesktopSaveMock(page, {
            selectedPath: path,
            failureMessage: 'Mock disk write failure',
            holdSaveDialog: true,
        });
        const browserDownloads: string[] = [];
        page.on('download', (item) => browserDownloads.push(item.suggestedFilename()));
        const profilesBefore = await storedProfilesText(page);

        for (const outcome of ['cancel', 'failure', 'success'] as const) {
            await desktopSave.reset(outcome);
            await downloadButton.click();
            await expect
                .poll(async () => (await desktopSave.state()).calls.length, { timeout: 5000 })
                .toBe(1);
            await expect(
                dialog.getByRole('button', { name: 'Saving…', exact: true })
            ).toBeDisabled();
            await expect(maxLayersInput).toBeDisabled();
            await expect(
                dialog.getByRole('button', { name: 'Next: Enter results', exact: true })
            ).toBeDisabled();
            await expect(dialog.getByRole('button', { name: 'Back', exact: true })).toBeDisabled();
            await expect(
                dialog.getByRole('button', { name: 'Close calibration dialog', exact: true })
            ).toBeDisabled();
            await expect(
                dialog.getByRole('tab', { name: 'Palette Proof', exact: true })
            ).toBeDisabled();

            await desktopSave.finishDialog();
            await expect(downloadButton).toBeEnabled();
            const state = await desktopSave.state();
            expect(state.calls[0]).toEqual({
                command: 'plugin:dialog|save',
                args: {
                    options: {
                        title: `Save HD calibration ${format.toUpperCase()}`,
                        defaultPath:
                            format === 'stl'
                                ? 'kromacut-calibration-12layers.stl'
                                : 'kromacut-calibration-2reads.3mf',
                        filters: [
                            {
                                name: `HD calibration ${format.toUpperCase()}`,
                                extensions: [format],
                            },
                        ],
                    },
                },
            });
            const exportError = dialog.getByRole('alert');
            if (outcome === 'cancel') {
                expect(state.calls).toHaveLength(1);
                await expect(exportError).toHaveCount(0);
            } else {
                expect(state.calls).toContainEqual({
                    command: 'plugin:fs|open',
                    args: {
                        path: `C:\\mock-save-dialog\\.calibration.${format}.kromacut-tmp`,
                        options: { read: false, write: true, create: true, truncate: true },
                    },
                });
                expect(state.calls).toContainEqual({
                    command: 'plugin:resources|close',
                    args: { rid: 91 },
                });
                if (outcome === 'failure') {
                    await expect(exportError).toHaveText(
                        'Could not export the calibration print. Please try saving again.'
                    );
                    expect(
                        state.calls.some((call) => call.command === 'plugin:dialog|message')
                    ).toBe(false);
                } else {
                    await expect(exportError).toHaveCount(0);
                    expect(state.calls.at(-1)).toEqual({
                        command: 'plugin:dialog|message',
                        args: { message: `Saved to:\n${path}`, title: 'Kromacut', kind: 'info' },
                    });
                    await inspectExport(Buffer.from(state.chunks.flat()), format);
                }
            }
            // Cancel/failure must not replace the previously downloaded 8-layer plan.
            await expectMeasurePlan(dialog, outcome === 'success' ? 12 : 8);
            expect(await storedProfilesText(page)).toBe(profilesBefore);
        }
        expect(browserDownloads).toEqual([]);
        expect(errors).toEqual([]);
    });
}
