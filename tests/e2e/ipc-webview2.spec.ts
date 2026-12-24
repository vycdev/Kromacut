import { chromium, expect, test } from '@playwright/test';
import { requirePlaywrightConfig } from './helpers/playwrightConfig';
import { WEBVIEW2_ENDPOINT } from './helpers/webview2App';

requirePlaywrightConfig('playwright.webview2.config.ts', 'test:e2e:webview2');

type TauriWindow = Window & {
    __TAURI_INTERNALS__: {
        invoke(command: string, args?: unknown, options?: unknown): Promise<unknown>;
    };
};

// When the app's CSP refuses Tauri's IPC protocol, Tauri sends JSON instead, and commands that take
// or return raw bytes get number arrays. The model below is refused before a file is written or an
// app opens, so this leaves the installed app's data alone.
test('the app talks to its native side over the IPC protocol', async () => {
    const browser = await chromium.connectOverCDP(WEBVIEW2_ENDPOINT);
    const page = browser.contexts()[0]?.pages()[0];
    if (!page) throw new Error('The desktop app has no window to test.');
    const problems: string[] = [];
    page.on('console', (message) => {
        if (/ipc\.localhost|IPC custom protocol/.test(message.text()))
            problems.push(message.text());
    });

    const startup = page.waitForResponse('http://ipc.localhost/get_app_version', {
        timeout: 10_000,
    });
    await page.reload();
    expect((await startup).status()).toBe(200);

    const sent = await page.evaluate(() =>
        (window as unknown as TauriWindow).__TAURI_INTERNALS__
            .invoke('open_model_in_slicer', new Uint8Array([1, 2, 3]), {
                headers: { 'X-Kromacut-File-Name': 'model.3mf' },
            })
            .catch((error: unknown) => error)
    );
    expect(sent, 'the bytes arrive').toBe('The model data is not a 3MF archive');

    expect(problems).toEqual([]);
});
