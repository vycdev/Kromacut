import { defineConfig, devices } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The configs live in tests/e2e/config, but their servers run from the repository root.
export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
export const testDir = path.join(repoRoot, 'tests/e2e');

const port = Number(process.env.KROMACUT_E2E_PORT ?? 5173);
const baseURL = `http://127.0.0.1:${port}`;

// CI's checks job runs the full npm run build, so the e2e jobs there skip its type and translation
// checks and build only what the web servers serve.
const buildCommand = process.env.KROMACUT_E2E_BUNDLE_ONLY
    ? 'npm run build:bundle'
    : 'npm run build';

/** Builds the app, then starts `server`. scripts/run-e2e-suites.mjs builds once for all suites. */
export const buildAndServe = (server: string) =>
    process.env.KROMACUT_E2E_PREBUILT ? server : `${buildCommand} && ${server}`;

export default defineConfig({
    testDir,
    fullyParallel: false,
    workers: 1,
    timeout: 20 * 60 * 1000,
    expect: {
        timeout: 30 * 1000,
    },
    reporter: [['list'], ['html', { open: 'never' }]],
    use: {
        baseURL,
        acceptDownloads: true,
        actionTimeout: 30 * 1000,
        navigationTimeout: 60 * 1000,
        screenshot: 'only-on-failure',
        trace: 'retain-on-failure',
        video: 'off',
    },
    webServer: {
        command: buildAndServe(`npm run preview -- --host 127.0.0.1 --port ${port} --strictPort`),
        cwd: repoRoot,
        url: baseURL,
        // test:e2e:all never reuses a server, which may be serving another checkout.
        reuseExistingServer: !process.env.CI && !process.env.KROMACUT_E2E_FRESH_SERVERS,
        timeout: 180 * 1000,
    },
    projects: [
        {
            name: 'chromium',
            use: {
                ...devices['Desktop Chrome'],
                viewport: { width: 1440, height: 1000 },
                launchOptions: {
                    args: [
                        '--enable-precise-memory-info',
                        '--js-flags=--expose-gc',
                        // Keep live announcements out of the editor tests. Feed tests route the URL.
                        '--host-resolver-rules=MAP raw.githubusercontent.com ~NOTFOUND',
                    ],
                },
            },
        },
    ],
});
