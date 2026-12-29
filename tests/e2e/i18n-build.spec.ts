import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { SUPPORTED_LANGUAGES } from '../../src/lib/languagePreferences';
import { STORAGE_KEYS } from '../../src/lib/storageKeys';
import { requirePlaywrightConfig } from './helpers/playwrightConfig';

requirePlaywrightConfig('playwright.i18n-build.config.ts', 'test:e2e:i18n:build');

const catalog = async (language: string, name: string) =>
    JSON.parse(
        await readFile(
            language === 'en' && ['privacy', 'terms'].includes(name)
                ? `src/data/${name}Notice.json`
                : `src/locales/${language}/${name}.json`,
            'utf8'
        )
    );
const route = (language: string, path: string) =>
    language === 'en' ? path : `/${language}${path}`;

test('every public language has a translated landing page and metadata', async ({ page }) => {
    for (const { code } of SUPPORTED_LANGUAGES) {
        const messages = await catalog(code, 'public');
        await page.goto(`${route(code, '/')}?landing=1`);
        await expect(page.locator('html')).toHaveAttribute('lang', code);
        await expect(page.getByRole('heading', { level: 1 })).not.toBeEmpty();
        await expect(page).toHaveTitle(messages.seo.homeTitle);
        await expect(page.locator('meta[name="description"]')).toHaveAttribute(
            'content',
            messages.seo.homeDescription
        );
        await expect(page.getByTestId('app-language')).toBeVisible();
        await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
            'href',
            `https://kromacut.com${route(code, '/')}`
        );
        await expect(page.locator('link[rel="alternate"][hreflang]')).toHaveCount(13);
        const manifestPath = code === 'en' ? '/site.webmanifest' : `/${code}/site.webmanifest`;
        await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', manifestPath);
        const manifest = await (await page.request.get(manifestPath)).json();
        expect(manifest).toMatchObject({ lang: code, start_url: '/app', id: '/', scope: '/' });
        if (code !== 'en') expect(manifest.description).toBe(messages.seo.appDescription);
    }
});

test('translated guides and legal pages are complete without JavaScript', async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    try {
        for (const { code } of SUPPORTED_LANGUAGES) {
            for (const kind of ['privacy', 'terms']) {
                const notice = await catalog(code, kind);
                await page.goto(`http://127.0.0.1:5193${route(code, `/${kind}`)}`);
                await expect(page.locator('html')).toHaveAttribute('lang', code);
                await expect(page.getByRole('heading', { level: 1 })).toHaveText(notice.title);
                await expect(page).toHaveTitle(notice.seoTitle);
                expect(await page.content()).not.toContain('vycdev@gmail.com');
                for (const section of notice.sections) {
                    await expect(page.locator(`#${section.id}`)).toHaveText(section.title);
                }
            }
            const messages = await catalog(code, 'public');
            await page.goto(`http://127.0.0.1:5193${route(code, '/awards')}`);
            await expect(page.locator('html')).toHaveAttribute('lang', code);
            await expect(page.getByRole('heading', { level: 1 })).toHaveText(messages.awards.title);
            await expect(page).toHaveTitle(messages.awards.seoTitle);
            await expect(page.locator('#award-snapmaker-innovation-fund')).toHaveText(
                messages.landing.snapmakerInnovationFundWinner
            );
            await expect(page.locator('.awards-entry img')).toHaveJSProperty('naturalWidth', 960);
            const metadata = await catalog(code, 'docsMeta');
            await page.goto(
                `http://127.0.0.1:5193${route(code, '/docs/image-adjustments')}#preview-versus-apply`
            );
            await expect(page.locator('html')).toHaveAttribute('lang', code);
            await expect(page.getByRole('heading', { level: 1 })).toHaveText(
                metadata['image-adjustments'].title
            );
            await expect(page.locator('#preview-versus-apply')).toBeVisible();
            for (const image of await page.locator('article img').all()) {
                await expect(image).toBeVisible();
                expect(
                    await image.evaluate(
                        (element: HTMLImageElement) => element.complete && element.naturalWidth > 0
                    )
                ).toBe(true);
            }
        }
    } finally {
        await context.close();
    }
});

test('translated guides draw their diagrams with fonts the page loads once', async ({
    browser,
}) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    let requests: string[] = [];
    page.on('request', (request) => requests.push(new URL(request.url()).pathname));
    try {
        for (const { code } of SUPPORTED_LANGUAGES) {
            if (code === 'en') continue;
            requests = [];
            await page.goto(`http://127.0.0.1:5193${route(code, '/docs/calibration-workflows')}`);
            const diagrams = page.locator('article a[href^="/localized/"]');
            await expect(diagrams).toHaveCount(6);
            for (const diagram of await diagrams.all()) {
                await expect(diagram.locator('svg')).toBeVisible();
            }
            const fonts = () =>
                page.evaluate(
                    () =>
                        // With scripts off, the browser never calls a forEach callback.
                        Array.from(document.fonts as unknown as Iterable<FontFace>).filter(
                            ({ family, status }) =>
                                family.includes('Kromacut Diagram') && status === 'loaded'
                        ).length
                );
            await expect.poll(fonts).toBeGreaterThan(0);
            // As pictures, each diagram would bring its own copy of every font it uses.
            expect(requests.filter((path) => path.startsWith('/localized/'))).toEqual([]);
            const files = requests.filter((path) => path.endsWith('.woff2'));
            expect(files).toEqual([...new Set(files)]);
        }
    } finally {
        await context.close();
    }
});

test('localized documentation assets work under the desktop content security policy', async ({
    page,
}, testInfo) => {
    const { app } = JSON.parse(await readFile('src-tauri/tauri.conf.json', 'utf8'));
    await page.route('**/*', async (request) => {
        if (request.request().resourceType() !== 'document') return request.continue();
        const response = await request.fetch();
        await request.fulfill({
            response,
            headers: { ...response.headers(), 'content-security-policy': app.security.csp },
        });
    });
    await page.addInitScript(() => {
        const state = window as Window & { cspViolations?: string[] };
        state.cspViolations = [];
        document.addEventListener('securitypolicyviolation', (event) =>
            state.cspViolations!.push(`${event.violatedDirective}: ${event.blockedURI}`)
        );
    });
    await page.goto('/fr/docs/image-adjustments');
    const image = page.locator('article img[src^="blob:"]').first();
    await expect(image).toBeVisible();
    expect(
        await image.evaluate(
            (element: HTMLImageElement) => element.complete && element.naturalWidth > 0
        )
    ).toBe(true);
    await page.screenshot({ path: testInfo.outputPath('localized-doc-desktop-csp.png') });
    expect(
        await page.evaluate(() => (window as Window & { cspViolations?: string[] }).cspViolations)
    ).toEqual([]);
});

test('the static 404 recovers a stored language without booting the workspace', async ({
    page,
}) => {
    const scripts: string[] = [];
    page.on('request', (request) => {
        if (request.resourceType() === 'script') scripts.push(request.url());
    });
    await page.addInitScript((keys) => {
        localStorage.setItem(keys.language, 'pt-PT');
        localStorage.setItem(keys.autoPaint, 'preserve-this-profile');
    }, STORAGE_KEYS);
    const messages = await catalog('pt-PT', 'public');
    const response = await page.goto('/this-missing-localized-page');
    expect(response?.status()).toBe(404);
    await expect(page.locator('html')).toHaveAttribute('lang', 'pt-PT');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(messages.notFound.heading);
    expect(scripts).toEqual([]);
    expect(await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEYS.autoPaint)).toBe(
        'preserve-this-profile'
    );
    await expect(page).toHaveURL(/\/this-missing-localized-page$/);
});
