import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { storedProfilesText } from './helpers/appStorage';
import { installDesktopSaveMock } from './helpers/fakeDesktop';
import {
    chooseProfileAction,
    collectPageErrors,
    importFilamentProfile,
    openAutoPaintTab,
    TWO_COLOR_PROFILE_PATH,
} from './helpers/workspace';

test('@smoke filament profile export preserves browser downloads and uses desktop Save As', async ({
    page,
}) => {
    const errors = collectPageErrors(page);
    await page.addInitScript(() => localStorage.clear());
    await page.goto('/app');
    await expect(page.getByTestId('image-file-input')).toBeAttached();
    await openAutoPaintTab(page);
    await importFilamentProfile(page, TWO_COLOR_PROFILE_PATH);
    const before = await storedProfilesText(page);

    const downloadPromise = page.waitForEvent('download');
    await chooseProfileAction(page, 'Export as .kfil file');
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/\.kfil$/);
    const browserProfile = JSON.parse(await readFile((await download.path())!, 'utf8'));
    expect(browserProfile).toEqual({ ...JSON.parse(before!)[0], updatedAt: expect.any(Number) });

    const nativeDownloads: string[] = [];
    page.on('download', (item) => nativeDownloads.push(item.suggestedFilename()));
    const desktopSave = await installDesktopSaveMock(page, {
        selectedPath: 'C:\\mock\\profile.kfil',
    });

    for (const outcome of ['cancel', 'failure', 'success'] as const) {
        await desktopSave.reset(outcome);
        await chooseProfileAction(page, 'Export as .kfil file');
        await expect.poll(async () => (await desktopSave.state()).calls.length).toBeGreaterThan(0);
        if (outcome === 'failure') {
            await expect(
                page.getByText('Could not export the filament profile. Please try saving again.')
            ).toBeVisible();
        }
        if (outcome === 'success') {
            await expect
                .poll(async () => (await desktopSave.state()).calls.at(-1)?.command)
                .toBe('plugin:dialog|message');
            await expect(
                page.getByText('Could not export the filament profile. Please try saving again.')
            ).not.toBeVisible();
        }
        const state = await desktopSave.state();
        const commands = state.calls.map((call) => call.command);
        expect(state.calls[0]?.args).toEqual({
            options: {
                title: 'Save Filament profile',
                defaultPath: download.suggestedFilename(),
                filters: [{ name: 'Filament profile', extensions: ['kfil'] }],
            },
        });
        if (outcome === 'cancel') expect(commands).toEqual(['plugin:dialog|save']);
        else expect(commands).toContain('plugin:resources|close');
        if (outcome !== 'success') expect(commands).not.toContain('plugin:dialog|message');
        else
            expect(JSON.parse(Buffer.from(state.chunks.flat()).toString('utf8'))).toEqual({
                ...browserProfile,
                updatedAt: expect.any(Number),
            });
        expect(await storedProfilesText(page)).toBe(before);
    }
    expect(nativeDownloads).toEqual([]);
    expect(errors).toEqual([]);
});
