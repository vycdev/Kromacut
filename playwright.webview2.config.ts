import { defineConfig } from '@playwright/test';
import base from './playwright.config';

// Image imports in the Windows desktop app's WebView2 (#188). Not part of test:e2e:all or CI; run
// it on Windows with `npm run test:e2e:webview2` when import code changes. It tests a built app,
// not the source: run `npx tauri build --debug --no-bundle` first, or set KROMACUT_WEBVIEW2_APP to
// another kromacut.exe. The app gets a fresh WebView2 profile and debugging port 9339
// (KROMACUT_E2E_WEBVIEW2_PORT). Close any running Kromacut first, because it takes over launches.
export default defineConfig({
    ...base,
    testMatch: 'image-import-webview2.spec.ts',
    globalSetup: './tests/e2e/helpers/webview2App.ts',
    webServer: undefined,
    projects: [{ name: 'webview2' }],
});
