import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import {
    PROFILES_KEY,
    storedLibrary,
    storedProfiles,
    storedProfilesText,
} from './helpers/appStorage';
import { filamentProfilePath, initAppStorage, openAutoPaintTab } from './helpers/workspace';

async function openAutoPaint(page: Page) {
    await page.goto('/app');
    await expect(page.getByTestId('image-file-input')).toBeAttached();
    await openAutoPaintTab(page);
}

const profileSelect = (page: Page) => page.getByRole('combobox', { name: /^Profiles\b/ });

const localProfiles = (page: Page) =>
    page.evaluate((key) => localStorage.getItem(key), PROFILES_KEY);

test('@smoke existing localStorage profiles move to IndexedDB once, unchanged', async ({
    page,
}) => {
    const profile = JSON.parse(
        await readFile(filamentProfilePath('8_Colors_Calibrated_New.kfil'), 'utf8')
    );
    const seeded = JSON.stringify([{ ...profile, id: 'kept-profile', name: 'Kept calibration' }]);
    await initAppStorage(page, {
        clearStorage: false,
        onceKey: 'seeded',
        storage: {
            [PROFILES_KEY]: seeded,
            'kromacut.autopaint.lastProfileId': 'kept-profile',
        },
    });
    await openAutoPaint(page);

    await expect(profileSelect(page)).toContainText('Kept calibration');
    await expect.poll(() => localProfiles(page)).toBeNull();
    // The migrated text is what localStorage held, byte for byte, with the library added after it.
    const migrated = `${seeded.slice(0, -1)},{"id":"library:filaments",`;
    await expect.poll(async () => (await storedLibrary(page)).length).toBe(8);
    expect((await storedProfilesText(page))?.slice(0, migrated.length)).toBe(migrated);
    expect(
        await page.evaluate(() => localStorage.getItem('kromacut.autopaint.lastProfileId'))
    ).toBe('kept-profile');

    await page.reload();
    await openAutoPaintTab(page);
    await expect(profileSelect(page)).toContainText('Kept calibration');
    expect(await localProfiles(page)).toBeNull();
    expect((await storedProfilesText(page))?.slice(0, migrated.length)).toBe(migrated);
});

test('@smoke profiles larger than localStorage can hold are saved and survive a reload', async ({
    page,
}) => {
    await openAutoPaint(page);
    // About 12 MB of text, past every browser's localStorage cap for a site.
    const large = {
        ...JSON.parse(await readFile(filamentProfilePath('2_Colors.kapp'), 'utf8')),
        id: 'large-profile',
        name: 'Large profile',
    };
    large.filaments[0].brand = 'x'.repeat(6 * 1024 * 1024);
    await page.getByTestId('autopaint-profile-import-input').setInputFiles({
        name: 'large.kfil',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(large)),
    });
    await expect(page.getByText(/1 imported/)).toBeVisible();
    await expect
        .poll(async () => (await storedProfiles<{ id: string }>(page)).map((p) => p.id))
        .toEqual(['large-profile']);
    expect(await localProfiles(page)).toBeNull();
    // The same text does not fit in localStorage, where profiles used to live.
    const fitsLocalStorage = await page.evaluate(async (key) => {
        const raw = (await new Promise<string>((resolve) => {
            const request = indexedDB.open('kromacut');
            request.onsuccess = () => {
                const get = request.result.transaction('kv').objectStore('kv').get(key);
                get.onsuccess = () => {
                    request.result.close();
                    resolve(get.result);
                };
            };
        })) as string;
        try {
            localStorage.setItem(`${key}.probe`, raw);
            localStorage.removeItem(`${key}.probe`);
            return true;
        } catch {
            return false;
        }
    }, PROFILES_KEY);
    expect(fitsLocalStorage).toBe(false);

    await page.reload();
    await openAutoPaintTab(page);
    await expect(profileSelect(page)).toContainText('Large profile');
});

test('@smoke without IndexedDB profiles keep saving to localStorage', async ({ page }) => {
    await page.addInitScript(() => {
        Object.defineProperty(window, 'indexedDB', { configurable: true, value: undefined });
    });
    await openAutoPaint(page);
    await page
        .getByTestId('autopaint-profile-import-input')
        .setInputFiles(filamentProfilePath('2_Colors.kapp'));
    await expect(page.getByText(/1 imported/)).toBeVisible();
    await expect.poll(async () => (await storedLibrary(page)).length).toBe(2);
    const saved = JSON.parse((await localProfiles(page))!);
    expect((await storedProfiles(page)).map((profile) => profile.name)).toEqual(['B&W']);

    await page.reload();
    await openAutoPaintTab(page);
    await expect(profileSelect(page)).toContainText('B&W');
    expect(JSON.parse((await localProfiles(page))!)).toEqual(saved);
});

test('@smoke a session that cannot open IndexedDB warns and leaves moved profiles intact', async ({
    page,
}) => {
    await openAutoPaint(page);
    await page
        .getByTestId('autopaint-profile-import-input')
        .setInputFiles(filamentProfilePath('2_Colors.kapp'));
    await expect(page.getByText(/1 imported/)).toBeVisible();
    await expect.poll(() => storedProfilesText(page)).not.toBeNull();
    const saved = await storedProfilesText(page);
    expect(await localProfiles(page)).toBeNull();

    // Next start, IndexedDB is unavailable: the list looks empty, and the panel says why.
    await page.addInitScript(() => {
        if (sessionStorage.getItem('idb-blocked-once')) return;
        sessionStorage.setItem('idb-blocked-once', '1');
        Object.defineProperty(window, 'indexedDB', { configurable: true, value: undefined });
    });
    await page.reload();
    await openAutoPaintTab(page);
    const warning = page.getByText(/Your saved profiles could not be loaded this time/);
    await expect(warning).toBeVisible();
    await page.waitForTimeout(4500);
    await expect(warning).toBeVisible();
    // Importing the same profile again is kept beside the saved one, not over it.
    await page
        .getByTestId('autopaint-profile-import-input')
        .setInputFiles(filamentProfilePath('2_Colors.kapp'));
    await expect(page.getByText(/1 imported/)).toBeVisible();

    await page.reload();
    await expect.poll(() => localProfiles(page)).toBeNull();
    const after = await storedProfiles<{ id: string; name: string }>(page);
    expect(after[0]).toEqual(JSON.parse(saved!)[0]);
    expect(after.map((profile) => profile.name)).toEqual(['B&W', 'B&W (recovered)']);
});
