import { chromium, test as base, type Page } from '@playwright/test';
import { LANGUAGE_STORAGE_KEY } from '../../src/lib/languagePreferences';
import { IMPORT_CASES, importAndCheck } from './helpers/imageImportCases';
import { requirePlaywrightConfig } from './helpers/playwrightConfig';
import { trySample } from './helpers/sampleImage';
import { WEBVIEW2_ENDPOINT } from './helpers/webview2App';

requirePlaywrightConfig('playwright.webview2.config.ts', 'test:e2e:webview2');

// The image import cases from image-import-browsers.spec.ts, in the Windows desktop app's WebView2
// (#188). The config starts the app; each test drives its one window over CDP.
const test = base.extend<{ appPage: Page }, { app: { page: Page; origin: string } }>({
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
        // Start every test like a first launch, as the browser tests do with a fresh context. The
        // app keeps the last image in IndexedDB as well as settings in localStorage, so clear the
        // origin's storage with no page of it open.
        await app.page.goto('about:blank');
        const cdp = await app.page.context().newCDPSession(app.page);
        await cdp.send('Storage.clearDataForOrigin', { origin: app.origin, storageTypes: 'all' });
        await cdp.detach();
        await app.page.goto(`${app.origin}/`);
        await provide(app.page);
    },
});

for (const importCase of IMPORT_CASES) {
    test(importCase.title, async ({ appPage }) => {
        await trySample(appPage);
        await importAndCheck(appPage, importCase);
    });
}
