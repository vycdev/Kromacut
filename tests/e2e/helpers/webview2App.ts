import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// The Windows desktop app renders with WebView2. playwright.webview2.config.ts starts a built app
// with WebView2's remote debugging port open, and the spec connects to it over CDP.
export const WEBVIEW2_PORT = Number(process.env.KROMACUT_E2E_WEBVIEW2_PORT ?? 9339);
export const WEBVIEW2_ENDPOINT = `http://127.0.0.1:${WEBVIEW2_PORT}`;
const DEFAULT_APP = 'src-tauri/target/debug/kromacut.exe';

async function debuggerAnswers(): Promise<boolean> {
    try {
        return (await fetch(`${WEBVIEW2_ENDPOINT}/json/version`)).ok;
    } catch {
        return false;
    }
}

/** Playwright global setup: starts the app and returns a teardown that stops it. */
export default async function startWebView2App() {
    if (process.platform !== 'win32') {
        throw new Error('The WebView2 check runs only on Windows.');
    }
    const app = path.resolve(process.env.KROMACUT_WEBVIEW2_APP ?? DEFAULT_APP);
    if (!existsSync(app)) {
        throw new Error(
            `${app} does not exist. Build it with \`npx tauri build --debug --no-bundle\`, ` +
                'or set KROMACUT_WEBVIEW2_APP to a built kromacut.exe.'
        );
    }
    if (await debuggerAnswers()) {
        throw new Error(
            `Something already answers on port ${WEBVIEW2_PORT}. ` +
                'Close it or set KROMACUT_E2E_WEBVIEW2_PORT.'
        );
    }

    // A fresh WebView2 profile keeps the tests away from the installed app's saved settings,
    // because the tests clear localStorage.
    const profile = mkdtempSync(path.join(tmpdir(), 'kromacut-webview2-'));
    const child = spawn(app, [], {
        stdio: 'ignore',
        env: {
            ...process.env,
            WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${WEBVIEW2_PORT}`,
            WEBVIEW2_USER_DATA_FOLDER: profile,
        },
    });
    let exitCode: number | null = null;
    child.on('exit', (code) => {
        exitCode = code ?? -1;
    });
    const stop = async () => {
        if (exitCode === null) {
            const exited = new Promise((resolve) => child.once('exit', resolve));
            child.kill();
            await exited;
        }
        // WebView2's own processes hold the profile for a few seconds after the app exits.
        const cleanupDeadline = Date.now() + 30_000;
        for (;;) {
            try {
                rmSync(profile, { recursive: true, force: true });
                return;
            } catch (error) {
                if (Date.now() > cleanupDeadline) {
                    console.warn(`Could not remove the WebView2 test profile ${profile}: ${error}`);
                    return;
                }
                await new Promise((resolve) => setTimeout(resolve, 500));
            }
        }
    };

    const deadline = Date.now() + 60_000;
    while (!(await debuggerAnswers())) {
        if (exitCode !== null || Date.now() > deadline) {
            await stop();
            throw new Error(
                exitCode !== null
                    ? `${app} exited (code ${exitCode}) before WebView2 opened port ` +
                          `${WEBVIEW2_PORT}. A running Kromacut takes over new launches; close it first.`
                    : `WebView2 did not open port ${WEBVIEW2_PORT} within 60 seconds.`
            );
        }
        await new Promise((resolve) => setTimeout(resolve, 250));
    }
    return stop;
}
