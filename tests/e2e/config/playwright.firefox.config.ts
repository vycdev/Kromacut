import { defineConfig, devices } from '@playwright/test';
import base, { buildCommand, repoRoot } from './playwright.config';

// Image imports in Chromium, Firefox (#188) and WebKit, which the macOS and Linux desktop apps use
// (#289), image recovery after a restart in WebKit, and a 3MF written by several workers. Not part of
// test:e2e:all or CI; run it with `npm run test:e2e:firefox` after
// `npx playwright install firefox webkit` when import, recovery or 3MF export code changes. Set KROMACUT_E2E_FIREFOX_CHANNEL=moz-firefox to test an installed Firefox instead
// of Playwright's build.
const port = Number(process.env.KROMACUT_E2E_PORT ?? 5194);
const baseURL = `http://127.0.0.1:${port}`;
const viewport = { width: 1440, height: 1000 };

// Firefox started from a macOS app's terminal (such as an agent's) inherits that app's identity
// and hangs or cannot find its profile, so drop it from Firefox's environment.
const firefoxEnv = Object.fromEntries(
    Object.entries(process.env).filter(
        (entry): entry is [string, string] =>
            entry[1] !== undefined &&
            entry[0] !== '__CFBundleIdentifier' &&
            entry[0] !== 'XPC_SERVICE_NAME'
    )
);

export default defineConfig({
    ...base,
    testMatch: [
        'image-import-browsers.spec.ts',
        'image-recovery-webkit.spec.ts',
        'export-3mf-writers.spec.ts',
    ],
    use: { ...base.use, baseURL },
    webServer: {
        command: `${buildCommand} && npm run preview -- --host 127.0.0.1 --port ${port} --strictPort`,
        cwd: repoRoot,
        url: baseURL,
        reuseExistingServer: false,
        timeout: 180_000,
    },
    projects: [
        { name: 'chromium', use: { ...devices['Desktop Chrome'], viewport } },
        { name: 'webkit', use: { ...devices['Desktop Safari'], viewport } },
        {
            name: 'firefox',
            use: {
                ...devices['Desktop Firefox'],
                viewport,
                channel: process.env.KROMACUT_E2E_FIREFOX_CHANNEL || undefined,
                launchOptions: { env: firefoxEnv },
            },
        },
    ],
});
