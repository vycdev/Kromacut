import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { installDesktopSaveMock } from './helpers/fakeDesktop';
import { collectPageErrors, initAppStorage } from './helpers/workspace';

const palette = {
    version: 2,
    id: 'desktop-export-test',
    name: 'Named colors',
    colors: ['#123456', '#ffffff'],
    disabledColors: [0],
    colorNames: ['Blue', 'White'],
    createdAt: 1,
    updatedAt: 1,
};

test('@smoke palette export preserves browser downloads and uses desktop Save As', async ({
    page,
}) => {
    const errors = collectPageErrors(page);
    await page.clock.install({ time: new Date('2026-10-29T12:00:00Z') });
    await initAppStorage(page, {
        storage: {
            'kromacut.palettes': [palette],
            'kromacut.palettes.selected': palette.id,
        },
    });
    await page.goto('/app');
    const button = page.getByRole('button', { name: 'Export selected palette as .kpal file' });
    await expect(button).toBeVisible();
    const before = await page.evaluate(() => localStorage.getItem('kromacut.palettes'));
    const downloadPromise = page.waitForEvent('download');
    await button.click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/\.kpal$/);
    const browserPalette = JSON.parse(await readFile((await download.path())!, 'utf8'));
    expect(browserPalette).toEqual(palette);

    const nativeDownloads: string[] = [];
    page.on('download', (item) => nativeDownloads.push(item.suggestedFilename()));
    const desktopSave = await installDesktopSaveMock(page, {
        selectedPath: '/mock/palette.kpal',
    });
    // Keep the feedback dismissal timer paused so it cannot mask a failed recovery.
    await page.clock.pauseAt(new Date('2026-10-29T13:00:00Z'));
    for (const outcome of ['cancel', 'failure', 'success', 'cancel'] as const) {
        await desktopSave.reset(outcome);
        await button.click();
        await expect.poll(async () => (await desktopSave.state()).calls.length).toBeGreaterThan(0);
        if (outcome === 'failure') {
            await expect(
                page.getByText('Could not export the palette. Please try saving again.')
            ).toBeVisible();
        }
        if (outcome === 'success') {
            await expect
                .poll(async () => (await desktopSave.state()).calls.at(-1)?.command)
                .toBe('plugin:dialog|message');
            await expect(
                page.getByText('Could not export the palette. Please try saving again.')
            ).not.toBeVisible();
        }
        const state = await desktopSave.state();
        const commands = state.calls.map((call) => call.command);
        expect(state.calls[0]?.args).toEqual({
            options: {
                title: 'Save Color palette',
                defaultPath: download.suggestedFilename(),
                filters: [{ name: 'Color palette', extensions: ['kpal'] }],
            },
        });
        if (outcome === 'cancel') expect(commands).toEqual(['plugin:dialog|save']);
        else expect(commands).toContain('plugin:resources|close');
        if (outcome !== 'success') expect(commands).not.toContain('plugin:dialog|message');
        else
            expect(JSON.parse(Buffer.from(state.chunks.flat()).toString('utf8'))).toEqual(
                browserPalette
            );
        expect(await page.evaluate(() => localStorage.getItem('kromacut.palettes'))).toBe(before);
    }
    expect(nativeDownloads).toEqual([]);
    expect(errors).toEqual([]);
});
