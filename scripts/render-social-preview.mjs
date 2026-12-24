#!/usr/bin/env node
// Renders the GitHub Social Preview banner (1280×640) from its HTML source with Playwright.
//
// Usage:
//   node scripts/render-social-preview.mjs [source.html] [out.png] [--small out-small.png]
//
// Defaults render assets/brand/social-preview/social-preview.html to
// assets/brand/social-preview/social-preview.png. `--small` also writes a 400×200 copy that shows
// how the banner reads in link previews. The page may set `window.__socialPreviewReady = true`
// when it finishes drawing; the script waits for that flag when the page defines
// `window.__socialPreviewPending`.

import { chromium } from '@playwright/test';
import { readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const WIDTH = 1280;
const HEIGHT = 640;
const MAX_BYTES = 1024 * 1024; // GitHub rejects social previews over 1 MB.

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
let smallOut = null;
const smallIndex = args.indexOf('--small');
if (smallIndex !== -1) {
    smallOut = resolve(args[smallIndex + 1] ?? '');
    args.splice(smallIndex, 2);
}
const source = resolve(args[0] ?? `${root}/assets/brand/social-preview/social-preview.html`);
const out = resolve(args[1] ?? source.replace(/\.html$/, '.png'));

// File access lets the page read its own images into a canvas when it draws from them.
const browser = await chromium.launch({ args: ['--allow-file-access-from-files'] });
try {
    const page = await browser.newPage({
        viewport: { width: WIDTH, height: HEIGHT },
        deviceScaleFactor: 1,
    });
    page.on('pageerror', (error) => console.error(`Page error: ${error.message}`));
    const failed = [];
    page.on('requestfailed', (request) => failed.push(request.url()));
    await page.goto(pathToFileURL(source).href, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    if (failed.length) throw new Error(`Failed to load:\n${failed.join('\n')}`);
    await page.waitForFunction(
        () => !window.__socialPreviewPending || window.__socialPreviewReady === true,
        null,
        { timeout: 15_000 }
    );
    await page.screenshot({ path: out, clip: { x: 0, y: 0, width: WIDTH, height: HEIGHT } });

    const bytes = statSync(out).size;
    console.log(`Wrote ${out} (${WIDTH}×${HEIGHT}, ${(bytes / 1024).toFixed(0)} KB)`);
    if (bytes > MAX_BYTES) {
        throw new Error(`${out} is ${bytes} bytes; GitHub allows at most ${MAX_BYTES}.`);
    }

    if (smallOut) {
        const small = await browser.newPage({ viewport: { width: 400, height: 200 } });
        const dataUrl = `data:image/png;base64,${readFileSync(out).toString('base64')}`;
        await small.setContent(
            `<body style="margin:0"><img src="${dataUrl}" width="400" height="200"></body>`
        );
        await small.locator('img').evaluate((img) => img.decode());
        await small.screenshot({ path: smallOut });
        console.log(`Wrote ${smallOut} (400×200)`);
    }
} finally {
    await browser.close();
}
