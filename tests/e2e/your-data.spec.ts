import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { STORAGE_KEYS } from '../../src/lib/storageKeys';
import { FOUR_COLOR_PROFILE_PATH, initAppStorage } from './helpers/workspace';

/** Every record in a database, as "store: count". */
const databaseCounts = (page: Page, database = 'kromacut') =>
    page.evaluate(
        (database) =>
            new Promise<Record<string, number>>((resolve, reject) => {
                const request = indexedDB.open(database);
                request.onerror = () => reject(request.error);
                request.onsuccess = () => {
                    const db = request.result;
                    const names = Array.from(db.objectStoreNames);
                    const counts: Record<string, number> = {};
                    const transaction = db.transaction(names);
                    for (const name of names) {
                        const count = transaction.objectStore(name).count();
                        count.onsuccess = () => (counts[name] = count.result);
                    }
                    transaction.oncomplete = () => {
                        db.close();
                        resolve(counts);
                    };
                };
            }),
        database
    );

const databaseNames = (page: Page) =>
    page.evaluate(async () => (await indexedDB.databases()).map((db) => db.name).sort());

const kromacutStorage = (page: Page) =>
    page.evaluate(
        (keys) =>
            Object.keys(localStorage).filter((key) => keys.includes(key) || /kromacut/.test(key)),
        Object.values(STORAGE_KEYS) as string[]
    );

test('@smoke Your data saves what it can and deletes everything Kromacut stored, and only that', async ({
    page,
}) => {
    const palette = {
        id: 'my-palette',
        name: 'Mine',
        colors: ['#112233', '#445566'],
        version: 2,
        createdAt: 1,
        updatedAt: 1,
    };
    await initAppStorage(page, {
        onceKey: 'your-data-ready',
        storage: {
            [STORAGE_KEYS.language]: 'en',
            [STORAGE_KEYS.theme]: 'light',
            [STORAGE_KEYS.palettes]: [palette],
            [STORAGE_KEYS.printProfiles]: {
                version: 1,
                profiles: [{ id: 'my-print', name: 'Fine', settings: { walls: 3 } }],
            },
            'other-app.setting': 'kept',
        },
    });
    await page.goto('/app');
    await page.evaluate(
        () =>
            new Promise<void>((resolve) => {
                const request = indexedDB.open('other-app', 1);
                request.onupgradeneeded = () => request.result.createObjectStore('notes');
                request.onsuccess = () => {
                    request.result.close();
                    resolve();
                };
            })
    );
    await page.getByTestId('start-try-sample').click();
    await page.getByRole('button', { name: '3D model', exact: true }).click();
    // From a newer Kromacut, whose own fields this one keeps without knowing them.
    const newerProfile = {
        ...JSON.parse(await readFile(FOUR_COLOR_PROFILE_PATH, 'utf8')),
        version: 99,
        later: { note: 'kept' },
    };
    await page.getByTestId('autopaint-profile-import-input').setInputFiles({
        name: 'newer.kfil',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(newerProfile)),
    });
    await expect.poll(async () => (await databaseCounts(page)).kv).toBe(1);
    // An edit, so there is an image to recover.
    await page.getByRole('button', { name: '2D image', exact: true }).click();
    await page.getByTestId('quantize-apply').click();
    await expect.poll(async () => (await databaseCounts(page)).imageBlobs).toBeGreaterThan(0);

    const openDialog = async () => {
        await page.getByRole('button', { name: 'Open settings' }).click();
        await expect(page.getByTestId('stored-data-size')).toHaveText(/^[\d.,]+ [kM]B on/);
        await page.getByTestId('delete-stored-data').click();
    };
    await openDialog();
    const dialog = page.getByTestId('delete-data-dialog');
    await expect(dialog).toContainText('Filament profiles (1)');
    await expect(dialog).toContainText('Print profiles (1)');
    await expect(dialog).toContainText('Custom palettes (1)');
    await expect(dialog).not.toContainText('Browser copies');
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();

    const save = async (id: string) => {
        const download = page.waitForEvent('download');
        await dialog.getByTestId(`save-${id}-first`).click();
        return download;
    };
    expect((await save('project')).suggestedFilename()).toMatch(/\.kproj$/);
    await expect(dialog).toContainText('Browser copies of saved projects (1)');
    const profiles = await (await save('profiles')).path();
    expect(JSON.parse(await readFile(profiles, 'utf8'))).toMatchObject([
        { version: 99, later: { note: 'kept' } },
    ]);
    await expect(dialog).toContainText(/Filament library \([1-9]\d*\)/);
    const library = await save('library');
    expect(library.suggestedFilename()).toBe('kromacut-filament-library.kfil');
    expect(JSON.parse(await readFile(await library.path(), 'utf8')).filaments).not.toEqual([]);
    const palettes = await (await save('palettes')).path();
    expect(JSON.parse(await readFile(palettes, 'utf8'))).toMatchObject([{ name: 'Mine' }]);
    const printProfiles = await save('print-profiles');
    expect(printProfiles.suggestedFilename()).toBe('kromacut-print-profiles.kprint');
    expect(JSON.parse(await readFile(await printProfiles.path(), 'utf8'))).toMatchObject({
        profiles: [{ name: 'Fine', settings: { walls: 3 } }],
    });

    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toHaveCount(0);
    expect((await databaseCounts(page)).kv).toBe(1);

    await openDialog();
    await expect(dialog).toContainText('Browser copies of saved projects (1)');
    const reloaded = page.waitForEvent('load');
    await dialog.getByTestId('confirm-delete-data').click();
    await reloaded;
    await expect(page.getByTestId('start-try-sample')).toBeVisible();
    expect(await databaseCounts(page)).toEqual({ imageBlobs: 0, imageSession: 0, kv: 0 });
    expect(await databaseCounts(page, 'kromacut-projects')).toEqual({ entries: 0, files: 0 });
    // Dark is the default theme. What the fresh start writes itself is all that is left.
    await expect(page.locator('html')).toHaveClass(/dark/);
    const left = await kromacutStorage(page);
    expect(left).not.toContain(STORAGE_KEYS.palettes);
    expect(left).not.toContain(STORAGE_KEYS.printProfiles);
    expect(left).not.toContain(STORAGE_KEYS.theme);
    expect(left).not.toContain(STORAGE_KEYS.language);
    expect(await page.evaluate(() => localStorage.getItem('other-app.setting'))).toBe('kept');
    expect(await databaseNames(page)).toEqual(['kromacut', 'kromacut-projects', 'other-app']);

    // The saved profiles come back as they were.
    await page.getByTestId('start-try-sample').click();
    await page.getByRole('button', { name: '3D model', exact: true }).click();
    await page.getByTestId('autopaint-profile-import-input').setInputFiles({
        name: 'kromacut-profiles.kfil',
        mimeType: 'application/json',
        buffer: await readFile(profiles),
    });
    await expect.poll(async () => (await databaseCounts(page)).kv).toBe(1);
});
