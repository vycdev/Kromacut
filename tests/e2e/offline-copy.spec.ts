import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { startReleaseServer } from './helpers/releaseServer';
import {
    FOUR_COLOR_PROFILE_PATH,
    importFilamentProfile,
    openAutoPaintTab,
} from './helpers/workspace';

// The worker that keeps the app's files (docs/SERVICE_WORKER.md), against a server that can deploy
// a new release, slow down and disappear.
test.use({ serviceWorkers: 'allow' });

let site: Awaited<ReturnType<typeof startReleaseServer>>;
test.beforeEach(async () => {
    site = await startReleaseServer();
});
test.afterEach(() => site.close());

const started = (page: Page) => expect(page.getByTestId('start-try-sample')).toBeVisible();

async function open(page: Page, url = '/app') {
    await page.goto(site.origin + url);
    await started(page);
}

/** The release whose code runs in the page. */
const running = (page: Page) =>
    page.evaluate(() => {
        const entry = document.querySelector('script[type="module"]')!.getAttribute('src')!;
        return Number(/r(\d)\.js$/.exec(entry)?.[1] ?? 1);
    });

/** Releases of which every file and the page are kept. */
const complete = (page: Page) =>
    page.evaluate(async () => {
        const releases: number[] = [];
        for (const name of await caches.keys()) {
            if (await (await caches.open(name)).match('/app/')) {
                releases.push(Number(/r(\d)$/.exec(name)?.[1] ?? 1));
            }
        }
        return releases;
    });

const waitForCopy = (page: Page, release: number) =>
    expect
        .poll(
            async () =>
                (await complete(page)).includes(release) &&
                (await page.evaluate(() => Boolean(navigator.serviceWorker.controller))),
            { timeout: 60_000 }
        )
        .toBe(true);

/** Everything the page asks the site for while `work` runs. */
async function requestsDuring(work: () => Promise<unknown>) {
    const before = site.requests.length;
    await work();
    return site.requests.slice(before);
}

const files = (requests: string[]) => requests.filter((url) => /^\/(assets|fonts)\//.test(url));

test('@smoke Opening Kromacut again only asks the site for its page', async ({ page }) => {
    const first = await requestsDuring(() => open(page));
    // Nothing more than before until the app is on screen.
    expect(first).not.toContain('/sw.js');
    await waitForCopy(page, 1);
    const kept = await page.evaluate(async () => {
        const [name] = await caches.keys();
        const requests = await (await caches.open(name)).keys();
        return requests.map(({ url }) => new URL(url).pathname);
    });
    expect(kept.some((url) => /autoPaint\.worker/.test(url))).toBe(true);
    // Only the code, styles and fonts of this language: no pictures, guides or update feed.
    // The logo is the start screen's sample image.
    expect(kept.filter((url) => !/\.(js|css|wasm|woff2)$|\/logo-/.test(url))).toEqual(['/app/']);
    expect(kept.length).toBeLessThan(60);

    const again = await requestsDuring(() => open(page));
    expect(files(again)).toEqual([]);
    expect(again.filter((url) => url.startsWith('/app'))).not.toEqual([]);

    // Without a connection, and at every address.
    site.drops = () => true;
    for (const url of ['/app', '/app/', '/app?x=1', '/']) await open(page, url);
    await page.goto(`${site.origin}/docs/quick-start`);
    await expect(page.locator('article h1')).toHaveText('Quick start');
});

test('@smoke A new release opens at once when the site is quick, and never mixes files', async ({
    page,
}) => {
    await open(page);
    await waitForCopy(page, 1);
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    site.release = 2;
    await open(page);
    expect(await running(page)).toBe(2);
    // It may have written data by now, so the previous release must not open again.
    expect(await complete(page)).not.toContain(1);
    await waitForCopy(page, 2);
    site.drops = () => true;
    await open(page);
    expect(await running(page)).toBe(2);
    expect(errors).toEqual([]);
});

test('@smoke On a slow connection the previous release opens once more, then the new one', async ({
    page,
}) => {
    await open(page);
    await waitForCopy(page, 1);

    site.release = 2;
    // The page arrives soon, its files don't.
    site.delay = (url) => (files([url]).length ? 2500 : 100);
    await open(page);
    expect(await running(page)).toBe(1);
    site.delay = () => 0;
    await waitForCopy(page, 2);

    site.delay = () => 2500;
    const requests = await requestsDuring(() => open(page));
    expect(await running(page)).toBe(2);
    expect(files(requests)).toEqual([]);
});

test('@smoke The previous release opens only once, even when the new one never finishes', async ({
    page,
}) => {
    await open(page);
    await waitForCopy(page, 1);

    site.release = 2;
    const lateFile = (url: string) => /multiHead\.worker/.test(url);
    site.drops = lateFile;
    site.delay = (url) => (files([url]).length ? 1500 : 0);
    await open(page);
    expect(await running(page)).toBe(1);
    await expect.poll(() => site.requests.some(lateFile), { timeout: 60_000 }).toBe(true);
    expect(await complete(page)).toEqual([1]);

    // Half of release 2 is here. Release 1 still opens whole without a connection...
    site.drops = () => true;
    await open(page);
    expect(await running(page)).toBe(1);
    // ...but with one, however slow, the site's release opens.
    site.drops = lateFile;
    await open(page);
    expect(await running(page)).toBe(2);
    expect(await complete(page)).toEqual([]);

    // The part that did arrive is not asked for again.
    site.drops = () => false;
    site.delay = () => 0;
    const requests = await requestsDuring(async () => {
        await open(page);
        await waitForCopy(page, 2);
    });
    expect(files(requests).some(lateFile)).toBe(true);
    expect(files(requests).filter((url) => /\/(App|index)-/.test(url))).toEqual([]);
});

test('@smoke A download that stalls holds nothing back and is tried again', async ({ page }) => {
    await open(page);
    await waitForCopy(page, 1);

    site.release = 2;
    const worker = site.file('/sw.js')!.toString('utf8');
    expect(worker).toContain('STALLED_MS = 60_000');
    site.serves.set('/sw.js', worker.replace('STALLED_MS = 60_000', 'STALLED_MS = 15_000'));
    let stalled = 0;
    // The worker's own request for the page, the last one it makes.
    site.stalls = (url, opens) => url === '/app/' && !opens && ++stalled > 0;
    await open(page);
    await expect.poll(() => stalled, { timeout: 60_000 }).toBe(1);
    for (let visit = 0; visit < 3; visit++) {
        const start = Date.now();
        // The address of the stalled request. Browsers let requests for one address wait for each
        // other, up to 20 seconds in Chrome.
        await open(page, '/app/');
        expect(Date.now() - start).toBeLessThan(5000);
        expect(await running(page)).toBe(2);
    }
    expect(await complete(page)).toEqual([]);

    site.stalls = () => false;
    await expect
        .poll(
            async () => {
                await open(page);
                await page.waitForTimeout(3000);
                return complete(page);
            },
            { timeout: 60_000 }
        )
        .toEqual([2]);
});

test('@smoke A tab that was open during a deploy keeps working', async ({ page, context }) => {
    test.setTimeout(180_000);
    await open(page);
    await waitForCopy(page, 1);
    site.release = 2;
    // Another tab brings the new release and its worker.
    const other = await context.newPage();
    await open(other);
    await waitForCopy(other, 2);
    expect(await running(page)).toBe(1);

    await page.getByTestId('start-try-sample').click();
    await openAutoPaintTab(page);
    await importFilamentProfile(page, FOUR_COLOR_PROFILE_PATH);
    await page.getByRole('button', { name: 'Build 3D Model' }).click();
    await expect(page.getByRole('button', { name: 'Download 3MF' })).toBeEnabled({
        timeout: 90_000,
    });
    await page.getByTestId('header-guides').click();
    await expect(page.locator('article h1')).toBeVisible();
    expect(await running(page)).toBe(1);
});

test('@smoke Files follow the language, and Delete everything removes them', async ({ page }) => {
    await page.addInitScript(() => {
        if (!sessionStorage.getItem('seeded')) localStorage.setItem('kromacut.language.v1', 'de');
        sessionStorage.setItem('seeded', '1');
    });
    await open(page);
    await waitForCopy(page, 1);
    site.drops = () => true;
    await open(page);
    await expect(page.locator('html')).toHaveAttribute('lang', 'de');
    site.drops = () => false;

    await page.evaluate(() => localStorage.setItem('kromacut.language.v1', 'en'));
    await open(page);
    await page.getByRole('button', { name: 'Open settings' }).click();
    await page.getByTestId('delete-stored-data').click();
    const reloaded = page.waitForEvent('load');
    await page.getByTestId('confirm-delete-data').click();
    await reloaded;
    await started(page);
    expect(await page.evaluate(() => caches.keys())).toEqual([]);
    expect(
        await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)
    ).toBe(0);
    // The next start is like a first visit.
    await waitForCopy(page, 1);
});

test('@smoke One deploy turns the worker off in every browser', async ({ page }) => {
    await open(page);
    await waitForCopy(page, 1);
    const source = readFileSync(path.resolve('src/serviceWorker.js'), 'utf8');
    site.serves.set('/sw.js', source.replace('__RELEASE__', 'null'));
    // Even when the site is so slow that the kept page opens.
    site.delay = (url) => (url === '/app/' ? 2500 : 0);
    await open(page);
    await expect
        .poll(
            () =>
                page.evaluate(async () => [
                    (await caches.keys()).length,
                    (await navigator.serviceWorker.getRegistrations()).length,
                ]),
            { timeout: 60_000 }
        )
        .toEqual([0, 0]);
});
