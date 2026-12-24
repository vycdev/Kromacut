import { IMPORT_CASES, importAndCheck } from './helpers/imageImportCases';
import { requirePlaywrightConfig } from './helpers/playwrightConfig';
import { trySample } from './helpers/sampleImage';
import { test } from './helpers/webview2Test';

requirePlaywrightConfig('playwright.webview2.config.ts', 'test:e2e:webview2');

// The image import cases from image-import-browsers.spec.ts, in the Windows desktop app's WebView2
// (#188). The config starts the app; each test drives its one window over CDP.
for (const importCase of IMPORT_CASES) {
    test(importCase.title, async ({ appPage }) => {
        await trySample(appPage);
        await importAndCheck(appPage, importCase);
    });
}
