import { expect, test, type Locator, type Page } from '@playwright/test';
import JSZip from 'jszip';
import type { StackMatrixCalibrationV1 } from '../../src/lib/appearanceProfile';
import { storedProfilesText } from './helpers/appStorage';
import { installDesktopSaveMock, type DesktopSaveState } from './helpers/fakeDesktop';
import {
    importFilamentProfile,
    openAutoPaintTab,
    TWO_COLOR_PROFILE_PATH,
} from './helpers/workspace';

const chosenPath = 'C:\\mock-save-dialog\\white-backed-matrix.3mf';

function expectSaveDialog(state: DesktopSaveState) {
    expect(state.calls.filter((call) => call.command === 'plugin:dialog|save')).toEqual([
        {
            command: 'plugin:dialog|save',
            args: {
                options: {
                    title: 'Save Stack Matrix 3MF',
                    defaultPath: expect.stringMatching(/^kromacut-stack-matrix-\d+\.3mf$/),
                    filters: [{ name: 'Stack Matrix 3MF', extensions: ['3mf'] }],
                },
            },
        },
    ]);
}

function expectClosedNativeFile(state: DesktopSaveState) {
    expect(state.calls.filter((call) => call.command === 'plugin:fs|open')).toEqual([
        {
            command: 'plugin:fs|open',
            args: {
                path: 'C:\\mock-save-dialog\\.white-backed-matrix.3mf.kromacut-tmp',
                options: { read: false, write: true, create: true, truncate: true },
            },
        },
    ]);
    expect(state.calls.some((call) => call.command === 'plugin:fs|write')).toBe(true);
    expect(state.closed).toBe(true);
    expect(state.calls.filter((call) => call.command === 'plugin:resources|close')).toEqual([
        { command: 'plugin:resources|close', args: { rid: 91 } },
    ]);
}

async function readNativeMatrix(state: DesktopSaveState) {
    expectSaveDialog(state);
    expectClosedNativeFile(state);
    expect(state.calls.at(-1)).toEqual({
        command: 'plugin:dialog|message',
        args: { message: `Saved to:\n${chosenPath}`, title: 'Kromacut', kind: 'info' },
    });
    const zip = await JSZip.loadAsync(Uint8Array.from(state.chunks.flat()));
    const record = JSON.parse(
        await zip.file('Metadata/kromacut-stack-matrix.json')!.async('string')
    ) as StackMatrixCalibrationV1;
    const model = await zip.file('3D/3dmodel.model')!.async('string');
    return { record, model: model.replace(/ p:UUID="[^"]*"/g, '') };
}

async function expectAbortedSaves(
    page: Page,
    dialog: Locator,
    button: Locator,
    desktopSave: Awaited<ReturnType<typeof installDesktopSaveMock>>,
    expectedProfiles: string | null,
    expectNewMatrixHeading: boolean
) {
    for (const outcome of ['cancel', 'failure'] as const) {
        await desktopSave.reset(outcome);
        await button.click();
        await expect.poll(async () => (await desktopSave.state()).calls.length).toBeGreaterThan(0);
        await expect(button).toBeEnabled();
        const state = await desktopSave.state();
        expectSaveDialog(state);
        if (outcome === 'cancel') {
            expect(state.calls).toHaveLength(1);
        } else {
            expectClosedNativeFile(state);
            await expect(
                dialog.getByText('Mock native disk write failed', { exact: true })
            ).toBeVisible();
        }
        expect(state.calls.some((call) => call.command === 'plugin:dialog|message')).toBe(false);
        expect(await storedProfilesText(page)).toBe(expectedProfiles);
        if (expectNewMatrixHeading) {
            await expect(
                dialog.getByRole('heading', { name: 'New Stack Matrix', exact: true })
            ).toBeVisible();
        }
    }
}

test('@smoke @matrix Stack Matrix desktop saves use native Save As and preserve records on cancel or write failure', async ({
    page,
}, testInfo) => {
    testInfo.setTimeout(3 * 60 * 1000);
    const browserDownloads: string[] = [];
    page.on('download', (download) => browserDownloads.push(download.suggestedFilename()));
    await page.addInitScript(() => localStorage.clear());
    await page.goto('/app');
    await expect(page.getByTestId('image-file-input')).toBeAttached();
    await openAutoPaintTab(page);
    await importFilamentProfile(page, TWO_COLOR_PROFILE_PATH);
    await page.getByRole('button', { name: 'Calibrate', exact: true }).click();
    const dialog = page.getByRole('alertdialog');
    await dialog.getByRole('tab', { name: 'Stack Matrix', exact: true }).click();
    // Exercise the production save helper and plugin serialization without
    // crossing into a real native dialog or filesystem.
    const desktopSave = await installDesktopSaveMock(page, {
        selectedPath: chosenPath,
        failureMessage: 'Mock native disk write failed',
    });
    const initialProfiles = await storedProfilesText(page);
    const createButton = dialog.getByRole('button', {
        name: 'Create and download 3MF',
        exact: true,
    });

    await expectAbortedSaves(page, dialog, createButton, desktopSave, initialProfiles, true);

    await desktopSave.reset('success');
    await createButton.click();
    const downloadAgain = dialog.getByRole('button', { name: 'Download 3MF', exact: true });
    await expect(downloadAgain).toBeEnabled();
    const first = await readNativeMatrix(await desktopSave.state());
    const frozenProfiles = await storedProfilesText(page);
    expect(frozenProfiles).not.toBe(initialProfiles);

    await expectAbortedSaves(page, dialog, downloadAgain, desktopSave, frozenProfiles, false);

    await desktopSave.reset('success');
    await downloadAgain.click();
    await expect
        .poll(async () => (await desktopSave.state()).calls.at(-1)?.command)
        .toBe('plugin:dialog|message');
    await expect(downloadAgain).toBeEnabled();
    const repeated = await readNativeMatrix(await desktopSave.state());
    expect(repeated.record.id).toBe(first.record.id);
    expect(repeated.record.process).toEqual(first.record.process);
    expect(repeated.record.samples).toEqual(first.record.samples);
    expect(repeated.model === first.model).toBe(true);
    expect(browserDownloads).toEqual([]);
});
