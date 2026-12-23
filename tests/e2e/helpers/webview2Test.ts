import { chromium, test as base, type Page } from '@playwright/test';
import { LANGUAGE_STORAGE_KEY } from '../../../src/lib/languagePreferences';
import { WEBVIEW2_ENDPOINT } from './webview2App';

/**
 * Opens the app like a first launch, as the browser tests do with a fresh context. The app keeps
 * the last image in IndexedDB as well as settings in localStorage, so this clears the origin's
 * storage with no page of it open.
 */
export async function openFreshApp(page: Page, origin = new URL(page.url()).origin) {
    await page.goto('about:blank');
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Storage.clearDataForOrigin', { origin, storageTypes: 'all' });
    await cdp.detach();
    await page.goto(`${origin}/`);
}

/**
 * Tests that drive the one window of the Windows desktop app over CDP. The WebView2 config starts
 * the app; `appPage` opens it like a first launch for every test.
 */
export const test = base.extend<{ appPage: Page }, { app: { page: Page; origin: string } }>({
    app: [
        // Playwright requires an object pattern for the fixtures argument.
        // eslint-disable-next-line no-empty-pattern
        async ({}, provide) => {
            const browser = await chromium.connectOverCDP(WEBVIEW2_ENDPOINT);
            const page = browser.contexts()[0]?.pages()[0];
            if (!page) throw new Error('The desktop app has no window to test.');
            console.log(
                `WebView2 ${browser.version()}: ${await page.evaluate(() => navigator.userAgent)}`
            );
            // Clearing storage would make the app follow Windows' language; the checks read English.
            await page.addInitScript((key) => {
                try {
                    localStorage.setItem(key, 'en');
                } catch {
                    // about:blank, used while clearing storage, has no localStorage.
                }
            }, LANGUAGE_STORAGE_KEY);
            // Every route of the desktop app opens the workspace.
            await provide({ page, origin: new URL(page.url()).origin });
        },
        { scope: 'worker' },
    ],
    appPage: async ({ app }, provide) => {
        await openFreshApp(app.page, app.origin);
        await provide(app.page);
    },
});
