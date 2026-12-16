import { test } from '@playwright/test';
import { IMPORT_CASES, importAndCheck } from './helpers/imageImportCases';
import { requirePlaywrightConfig } from './helpers/playwrightConfig';
import { trySample } from './helpers/sampleImage';

requirePlaywrightConfig('playwright.firefox.config.ts', 'test:e2e:firefox');

// The cases and their expected results are in helpers/imageImportCases.ts, shared with the
// Windows desktop check in image-import-webview2.spec.ts.
for (const importCase of IMPORT_CASES) {
    test(importCase.title, async ({ page, browserName }) => {
        await page.addInitScript(() => localStorage.clear());
        await page.goto('/app');
        await trySample(page);
        await importAndCheck(page, importCase, browserName);
    });
}
