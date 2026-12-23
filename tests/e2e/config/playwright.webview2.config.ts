import { defineConfig } from '@playwright/test';
import path from 'node:path';
import base, { repoRoot } from './playwright.config';

// Image imports (#188) and the WebAssembly kernels (#68) in the Windows desktop app's WebView2. Not
// part of test:e2e:all or CI; run it on Windows with `npm run test:e2e:webview2` when import or
// kernel code changes. It tests a built app, not the source: run
// `npx tauri build --debug --no-bundle` first, or set KROMACUT_WEBVIEW2_APP to another kromacut.exe.
// The app gets a fresh WebView2 profile and debugging port 9339 (KROMACUT_E2E_WEBVIEW2_PORT). Close
// any running Kromacut first, because it takes over launches.
export default defineConfig({
    ...base,
    testMatch: ['image-import-webview2.spec.ts', 'wasm-webview2.spec.ts'],
    globalSetup: path.join(repoRoot, 'tests/e2e/helpers/webview2App.ts'),
    webServer: undefined,
    projects: [{ name: 'webview2' }],
});
