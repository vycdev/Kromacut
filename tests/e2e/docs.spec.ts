import { test, expect } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { SUPPORTED_LANGUAGES } from '../../src/lib/languagePreferences';
import { requirePlaywrightConfig } from './helpers/playwrightConfig';

requirePlaywrightConfig('playwright.docs.config.ts', 'test:e2e:docs');

const docsDir = path.resolve('src/docs');
const pages = readdirSync(docsDir)
    .filter((file) => file.endsWith('.md'))
    .map((file) => {
        const raw = readFileSync(path.join(docsDir, file), 'utf8');
        return {
            slug: raw.match(/^slug: (.+)$/m)![1].trim(),
            title: raw.match(/^title: (.+)$/m)![1].trim(),
            images: [...raw.matchAll(/!\[([^\]]*)\]\(([^)]+)\)/g)].map((match) => match[1]),
        };
    });

test('@docs multi-head guide and illustrations load in every language', async ({ page }) => {
    for (const { code } of SUPPORTED_LANGUAGES) {
        const metadata = JSON.parse(
            readFileSync(path.resolve('src/locales', code, 'docsMeta.json'), 'utf8')
        )['multi-head-printing'];
        await page.goto(`/${code}/docs/multi-head-printing`);
        const article = page.getByRole('article', { name: metadata.title, exact: true });
        await expect(article).toBeVisible();
        const illustrations = article.locator('img');
        await expect(illustrations).toHaveCount(4);
        for (const illustration of await illustrations.all()) {
            await illustration.scrollIntoViewIfNeeded();
            await expect(illustration).toBeVisible();
            await expect
                .poll(() =>
                    illustration.evaluate(
                        (img: HTMLImageElement, translated) =>
                            img.complete &&
                            img.naturalWidth > 0 &&
                            (!translated || img.src.startsWith('blob:')),
                        code !== 'en'
                    )
                )
                .toBe(true);
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
            page.viewportSize()!.width
        );
        await article.locator('h1').scrollIntoViewIfNeeded();
        await page.screenshot({
            path: test.info().outputPath(`multi-head-${code}.png`),
        });
    }
});

for (const viewport of [
    { width: 1440, height: 1000 },
    { width: 390, height: 844 },
]) {
    test(`@docs all guides and illustrations render at ${viewport.width}px`, async ({ page }) => {
        await page.setViewportSize(viewport);
        for (const doc of pages) {
            await page.goto(`/docs/${doc.slug}`);
            const article = page.getByRole('article', { name: doc.title, exact: true });
            await expect(article).toBeVisible();
            const contents = page.getByRole('button', { name: 'Contents', exact: true });
            if (viewport.width === 390) await contents.click();
            await expect(
                page
                    .getByRole('navigation', { name: 'Documentation', exact: true })
                    .locator(`a[href="/docs/${doc.slug}"]`)
            ).toHaveAttribute('aria-current', 'page');
            if (viewport.width === 390) await contents.click();
            await expect(article.locator('img')).toHaveCount(doc.images.length);
            for (const alt of doc.images) {
                const illustration = article.getByRole('img', { name: alt, exact: true });
                await illustration.scrollIntoViewIfNeeded();
                await expect(illustration).toBeVisible();
                await expect
                    .poll(() =>
                        illustration.evaluate(
                            (img: HTMLImageElement) => img.complete && img.naturalWidth > 0
                        )
                    )
                    .toBe(true);
                // Illustrations open at full size; the Overview's picture steps open their guide.
                const link = illustration.locator('..');
                if (doc.slug === 'overview') {
                    await expect(link).toHaveAttribute('href', /^\/docs\/[\w-]+$/);
                } else {
                    await expect(link).toHaveAttribute('target', '_blank');
                }
                const bounds = await illustration.boundingBox();
                expect(bounds!.width).toBeLessThanOrEqual(viewport.width);
                expect(bounds!.x).toBeGreaterThanOrEqual(0);
                if (viewport.width === 1440) {
                    await illustration.screenshot({
                        path: test.info().outputPath(`${doc.slug}-${doc.images.indexOf(alt)}.png`),
                    });
                }
            }
            expect(
                await page.evaluate(() => document.documentElement.scrollWidth)
            ).toBeLessThanOrEqual(viewport.width);
            // Only the guide pane scrolls. A hidden table header mustn't stretch the page.
            expect(
                await page.evaluate(() => document.documentElement.scrollHeight)
            ).toBeLessThanOrEqual(viewport.height);
            await article.locator('h1').scrollIntoViewIfNeeded();
            await page.screenshot({ path: test.info().outputPath(`${doc.slug}-page.png`) });
        }
    });
}

test('@docs each next guide gets a full-width link, including multiple choices', async ({
    page,
}) => {
    await page.setViewportSize({ width: 375, height: 844 });
    await page.goto('/docs/overview');
    const article = page.getByRole('article');
    const next = article.getByRole('link', { name: 'Next Quick start', exact: true });
    await expect(next).toBeVisible();
    expect((await next.boundingBox())!.width).toBeCloseTo((await article.boundingBox())!.width, 0);
    await next.press('Enter');
    await expect(page).toHaveURL(/\/docs\/quick-start$/);
    const choices = article.getByRole('navigation', { name: 'Next' }).getByRole('link');
    await expect(choices).toHaveCount(3);
    const articleWidth = (await article.boundingBox())!.width;
    for (const link of await choices.all()) {
        expect((await link.boundingBox())!.width).toBeGreaterThan(articleWidth - 4);
    }
    await choices.last().click();
    await expect(page.locator('#before-you-export')).toBeInViewport();
    await page.goto('/ja/docs/overview');
    await expect(article.getByRole('link', { name: /^次へ/ })).toHaveAttribute(
        'href',
        '/ja/docs/quick-start'
    );
});

test('@docs direct anchor and keyboard navigation work', async ({ page }) => {
    await page.goto('/docs/generating-exporting-output#print-instructions');
    await expect(page.locator('#print-instructions')).toBeInViewport();
    const nav = page.getByRole('navigation', { name: 'Documentation', exact: true });
    const target = nav.locator('a[href="/docs/3d-mode"]');
    await target.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/docs\/3d-mode$/);
    await expect(page.getByRole('article', { name: '3D mode', exact: true })).toBeVisible();
});

test('@docs a heading copies a link to its section', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('/ro/docs/quick-start');
    const heading = page.locator('#reduce-colors');
    const link = heading.getByRole('link');
    await expect(link).toHaveCSS('opacity', '0');
    await heading.hover();
    await expect(link).toHaveCSS('opacity', '1');
    await link.click();
    await expect(heading.getByRole('status')).toHaveText('Link copiat');
    const address = new URL('/ro/docs/quick-start#reduce-colors', page.url()).href;
    await expect(page).toHaveURL(address);
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(address);
});

test('@docs mobile navigation leaves room to read and closes after selection', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/docs/3d-mode');
    const contents = page.getByRole('button', { name: 'Contents', exact: true });
    const headings = page.getByRole('button', { name: 'On this page', exact: true });
    await expect(contents).toHaveAttribute('aria-expanded', 'false');
    await expect(headings).toHaveAttribute('aria-expanded', 'false');
    const guide = (await page.getByRole('main').boundingBox())!;
    expect(guide.height).toBeGreaterThan(700);
    expect((await contents.boundingBox())!.y).toBe((await headings.boundingBox())!.y);
    expect((await headings.boundingBox())!.y).toBeLessThan(guide.y);
    await headings.click();
    await expect(headings).toHaveAttribute('aria-expanded', 'true');
    await contents.click();
    await expect(headings).toHaveAttribute('aria-expanded', 'false');
    await expect(contents).toHaveAttribute('aria-expanded', 'true');
    await page
        .getByRole('navigation', { name: 'Documentation', exact: true })
        .locator('a[href="/docs/flat-paint"]')
        .click();
    await expect(page).toHaveURL(/\/docs\/flat-paint$/);
    await expect(contents).toHaveAttribute('aria-expanded', 'false');

    await headings.click();
    await expect(headings).toHaveAttribute('aria-expanded', 'true');
    await page
        .getByRole('navigation', { name: 'Current document headings', exact: true })
        .locator('a[href="/docs/flat-paint#face-up-no-clear-layer"]')
        .click();
    await expect(headings).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#face-up-no-clear-layer')).toBeInViewport();

    // Both current links are below the first screenful of their short menus.
    await page.goto('/docs/auto-paint#height-dithering');
    await expect(page.locator('#height-dithering')).toBeInViewport();
    const current = page.locator('#docs-headings-panel [aria-current="location"]');
    await headings.click();
    await expect(current).toHaveAttribute('href', '/docs/auto-paint#height-dithering');
    await expect(current).toBeInViewport();
    await contents.click();
    await expect(page.locator('#docs-contents-panel [aria-current="page"]')).toBeInViewport();
    await expect(page.locator('#height-dithering')).toBeInViewport();

    // A long jump can skip every heading between the starting and ending paragraphs.
    await contents.click();
    await page.getByRole('main').evaluate((main) => main.scrollTo(0, main.scrollHeight));
    await headings.click();
    await expect(current).toHaveAttribute('href', '/docs/auto-paint#multi-head-printing');
    await expect(current).toBeInViewport();
});

test('@docs static pages keep every guide and illustration without JavaScript', async ({
    browser,
    baseURL,
}) => {
    const context = await browser.newContext({ baseURL, javaScriptEnabled: false });
    try {
        const page = await context.newPage();
        for (const doc of pages) {
            const response = await page.goto(`/docs/${doc.slug}`);
            expect(response?.ok()).toBe(true);
            const article = page.locator('.seo-doc-page article');
            await expect(
                article.getByRole('heading', { name: doc.title, exact: true, level: 1 })
            ).toBeVisible();
            await expect(article.locator('img')).toHaveCount(doc.images.length);
            for (const alt of doc.images) {
                const illustration = article.getByRole('img', { name: alt, exact: true });
                await illustration.scrollIntoViewIfNeeded();
                await expect
                    .poll(() =>
                        illustration.evaluate(
                            (img: HTMLImageElement) => img.complete && img.naturalWidth > 0
                        )
                    )
                    .toBe(true);
                const source = await illustration.getAttribute('src');
                await expect(illustration.locator('..')).toHaveAttribute('href', source!);
                await expect(illustration.locator('..')).toHaveAttribute('target', '_blank');
            }
        }
    } finally {
        await context.close();
    }
});

test('@docs search finds sections in the current language and opens them', async ({ page }) => {
    await page.goto('/docs/overview');
    const box = page.getByTestId('docs-search');
    await box.fill('nozzle');
    const results = page.getByTestId('docs-search-results').getByRole('link');
    await expect(results.first()).toContainText(/nozzle/i);
    // Results take the place of the contents until the search is cleared.
    await expect(page.getByRole('heading', { name: 'Contents', exact: true })).toBeHidden();
    const target = new URL((await results.first().getAttribute('href'))!, page.url());
    await box.press('Enter');
    await expect(page).toHaveURL(target.href);
    await expect(page.locator(target.hash)).toBeInViewport();

    await box.press('ArrowDown');
    await expect(results.first()).toBeFocused();
    await results.first().press('ArrowUp');
    await expect(box).toBeFocused();

    await box.fill('zzzz');
    await expect(page.getByText('No results.')).toBeVisible();
    await box.press('Escape');
    await expect(box).toHaveValue('');
    await expect(page.getByRole('heading', { name: 'Contents', exact: true })).toBeVisible();

    // The / key opens the search from anywhere in the guide, but types in a field.
    await page.goto('/docs/overview');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.keyboard.press('/');
    await expect(box).toBeFocused();
    await expect(box).toHaveValue('');
    await page.keyboard.type('a/b');
    await expect(box).toHaveValue('a/b');
    // While a dialog is open the key is not the guide's.
    await page.getByRole('button', { name: 'Open settings' }).click();
    await page.keyboard.press('/');
    await expect(box).not.toBeFocused();
    await page.keyboard.press('Escape');

    // On phones a button opens the search. Accents in the text need not be typed.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/de/docs/overview');
    await page.getByTestId('docs-search-open').click();
    await expect(box).toBeFocused();
    await expect(box).toBeInViewport({ ratio: 1 });
    await page.keyboard.type('duse');
    await expect(results.first()).toContainText(/Düse/i);
    await results.first().click();
    await expect(box).toBeHidden();
});

const DIAGRAM_FILE = /\/assets\/\d\d_[^/]+\.(svg|js)$/;

test('@docs searching translated guides downloads no diagram', async ({ page }) => {
    const diagrams: string[] = [];
    await page.goto('/ja/docs/overview');
    page.on('request', (request) => {
        if (DIAGRAM_FILE.test(request.url())) diagrams.push(request.url());
    });
    await page.getByTestId('docs-search').fill('フィラメント');
    await expect(page.getByTestId('docs-search-results').getByRole('link').first()).toContainText(
        'フィラメント'
    );
    await page.waitForLoadState('networkidle');
    expect(diagrams).toEqual([]);
});

test('@docs a translated guide shows its text first and keeps it in place as diagrams arrive', async ({
    page,
}) => {
    let release: (offline: boolean) => void = () => {};
    let diagrams = new Promise<boolean>((resolve) => (release = resolve));
    await page.route(DIAGRAM_FILE, async (route) =>
        (await diagrams) ? route.abort() : route.continue()
    );
    await page.goto('/ja/docs/3d-mode#preview-controls', { waitUntil: 'commit' });
    const article = page.locator('article.docs-markdown');
    const heading = article.locator('#preview-controls');
    await expect(heading).toBeInViewport();
    await page.evaluate(() => document.fonts.ready);
    const images = article.locator('img');
    await expect(images).toHaveCount(4);
    // An empty picture holds each place. The English one never shows.
    const sources = () =>
        images.evaluateAll((all) => all.map((img) => (img as HTMLImageElement).src.split(':')[0]));
    expect(await sources()).toEqual(['data', 'data', 'data', 'data']);
    const layout = () =>
        article.evaluate((root) => {
            const top = root.getBoundingClientRect().top;
            return Array.from(root.querySelectorAll('h1, h2, h3, p, li, img'), (element) => {
                const box = element.getBoundingClientRect();
                return [box.top - top, box.height];
            });
        });
    const before = await layout();

    // The connection drops: the guide stays readable, and one retry loads what is missing.
    release(true);
    const retry = article.getByRole('button', { name: '再試行', exact: true });
    await expect(retry).toHaveCount(4);
    await expect(heading).toBeInViewport();
    expect(await layout()).toEqual(before);
    diagrams = Promise.resolve(false);
    await retry.first().click();
    await expect.poll(sources).toEqual(['blob', 'blob', 'blob', 'blob']);
    await expect(retry).toHaveCount(0);
    for (const image of await images.all()) {
        await image.scrollIntoViewIfNeeded();
        await expect(image.locator('..')).toHaveAttribute('href', /^blob:/);
        await image.evaluate((img: HTMLImageElement) => img.decode());
    }
    expect(await layout()).toEqual(before);
});
