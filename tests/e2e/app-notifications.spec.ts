import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { NOTIFICATIONS_URL } from '../../src/lib/notifications';
import { fakeDesktopBeforeLoad } from './helpers/fakeDesktop';

const first = {
    id: '60fc2795-a156-45bb-aec3-7ae4ee40982b',
    title: 'First announcement',
    message: 'A new version is available.',
    startsAt: '2026-01-01T00:00:00Z',
    endsAt: '2030-01-01T00:00:00Z',
};
const second = {
    ...first,
    id: '7a77397f-8909-4ad9-a437-919879fecd04',
    title: 'Second announcement',
    startsAt: '2026-01-02T00:00:00Z',
};
const third = {
    ...first,
    id: '9e629edf-9598-4184-9450-61a065b0d203',
    title: 'Third announcement',
    startsAt: '2026-01-03T00:00:00Z',
};
const card = (page: Page) => page.getByTestId('app-notification');
const openSettings = (page: Page) => page.getByRole('button', { name: 'Open settings' });
const dismiss = (page: Page) => card(page).getByRole('button', { name: 'Dismiss announcement' });

test.beforeEach(async ({ context }) => {
    await context.clock.install({ time: new Date('2026-01-03T11:59:00Z') });
});

test('@smoke announcements appear one at a time and stay seen even across reloads without dismissal', async ({
    page,
}) => {
    let notifications = [first, second];
    await page.route(NOTIFICATIONS_URL, (route) => route.fulfill({ json: { notifications } }));
    await page.goto('/app');
    await expect(card(page)).toHaveCount(1);
    await expect(card(page)).toContainText(second.title);
    notifications = [
        { ...second, id: second.id.toUpperCase(), title: 'Already shown' },
        { ...third, endsAt: '2026-01-03T11:59:00Z' },
        first,
    ];
    await page.reload();
    await expect(card(page)).toContainText(first.title);
    await dismiss(page).click();
    await expect(card(page)).toHaveCount(0);
    notifications = [first, second, { ...third, startsAt: first.startsAt }];
    await page.reload();
    await expect(card(page)).toContainText(third.title);
});

test('@smoke a scheduled announcement opens and expires between polls, then new ones arrive', async ({
    page,
}) => {
    let requests = 0;
    await page.route(NOTIFICATIONS_URL, (route) => {
        requests++;
        const notifications =
            requests === 1
                ? [
                      { ...first, endsAt: '2026-01-03T12:00:02Z' },
                      {
                          ...second,
                          startsAt: '2026-01-03T12:00:05Z',
                          endsAt: '2026-01-03T12:00:08Z',
                      },
                  ]
                : [third];
        return route.fulfill({ json: { notifications } });
    });
    await page.goto('/app');
    await expect(card(page)).toContainText(first.title);
    await page.clock.pauseAt(new Date('2026-01-03T12:00:00Z'));
    await page.clock.fastForward(2_000);
    await expect(card(page)).toHaveCount(0);
    await page.clock.fastForward(2_999);
    await expect(card(page)).toHaveCount(0);
    await page.clock.fastForward(1);
    await expect(card(page)).toContainText(second.title);
    await page.clock.fastForward(3_000);
    await expect(card(page)).toHaveCount(0);
    expect(requests).toBe(1);
    await page.clock.fastForward(15 * 60_000 - 8_000);
    await expect(card(page)).toContainText(third.title);
    expect(requests).toBe(2);
});

test('@smoke open tabs cannot both claim the same UUID', async ({ context, page }) => {
    const other = await context.newPage();
    await context.route(NOTIFICATIONS_URL, (route) =>
        route.fulfill({ json: { notifications: [first, second] } })
    );
    await Promise.all([page.goto('/app'), other.goto('/app')]);
    await Promise.all([expect(card(page)).toBeVisible(), expect(card(other)).toBeVisible()]);
    const titles = await Promise.all(
        [page, other].map((tab) => card(tab).getByRole('heading').innerText())
    );
    expect(titles.sort()).toEqual([first.title, second.title]);
});

test('@smoke Settings stops feed requests across reloads and defers new notices until closed', async ({
    page,
}) => {
    let requests = 0;
    await page.route(NOTIFICATIONS_URL, (route) => {
        requests++;
        return route.fulfill({ json: { notifications: [first, second] } });
    });
    await page.goto('/app');
    await expect(card(page)).toContainText(second.title);
    await openSettings(page).click();
    const toggle = page.getByRole('switch', { name: 'In-app announcements' });
    await toggle.click();
    await expect(toggle).not.toBeChecked();
    await expect(card(page)).toHaveCount(0);
    await page.reload();
    await openSettings(page).click();
    await expect(toggle).not.toBeChecked();
    await page.clock.pauseAt(new Date('2026-01-03T12:00:00Z'));
    await page.clock.fastForward(16 * 60_000);
    expect(requests).toBe(1);
    const loaded = page.waitForResponse(NOTIFICATIONS_URL);
    await toggle.click();
    await loaded;
    await page.clock.fastForward(2_000);
    await expect(card(page)).toHaveCount(0);
    await page.getByRole('button', { name: 'Close settings' }).click();
    await page.clock.fastForward(1_000);
    await expect(card(page)).toContainText(first.title);
});

test('@smoke notification Markdown preserves lines, lists, and a linked image on the web', async ({
    page,
    context,
}) => {
    const target = 'https://example.com/guide?printer=U1&layers=4#setup';
    const src = new URL('images/print.png', NOTIFICATIONS_URL).href;
    const message = [
        '**First line**',
        '*Second line*',
        '',
        '- Try `Auto-paint`',
        '- ~~Old~~ ***New***',
        '',
        '[![Example print](images/print.png)](' + target + ')',
    ].join('\n');
    await page.route(NOTIFICATIONS_URL, (route) =>
        route.fulfill({ json: { notifications: [{ ...first, message }] } })
    );
    await page.route(src, (route) => route.fulfill({ path: 'public/Logo.png' }));
    await context.route('https://example.com/**', (route) =>
        route.fulfill({ contentType: 'text/html', body: '<title>Print guide</title>' })
    );
    await page.setViewportSize({ width: 360, height: 480 });
    const requested = page.waitForRequest(src);
    await page.goto('/app');
    const notice = card(page);
    const bold = notice.locator('p strong').first();
    const italic = notice.locator('p em').first();
    await expect(bold).toHaveText('First line');
    await expect(italic).toHaveText('Second line');
    expect((await italic.boundingBox())!.y).toBeGreaterThan((await bold.boundingBox())!.y);
    await expect(notice.getByRole('listitem')).toHaveCount(2);
    await expect(notice.locator('code')).toHaveText('Auto-paint');
    await expect(notice.locator('del')).toHaveText('Old');
    await expect(notice.locator('strong em')).toHaveText('New');
    const image = notice.getByRole('img', { name: 'Example print' });
    await expect(image).toHaveAttribute('src', src);
    expect(await (await requested).headerValue('referer')).toBeNull();
    await expect
        .poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth))
        .toBeGreaterThan(0);
    await expect(dismiss(page)).toBeInViewport({ ratio: 1 });
    const link = notice.getByRole('link');
    await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    const popup = page.waitForEvent('popup');
    await link.click();
    const tab = await popup;
    await expect(tab).toHaveURL(target);
    await tab.close();
    await expect(page).toHaveURL(/\/app$/);
    await dismiss(page).click();
    await expect(notice).toHaveCount(0);
});

test('@smoke broken images fall back to alt text and unsafe links or HTML stay inert', async ({
    page,
}) => {
    const message = [
        '![Missing preview](https://example.com/missing.png)',
        '![Malformed image](< //>)',
        '![Local file](file:///tmp/test)',
        '[Unsafe](javascript:alert(1))',
        '[Insecure](http://example.com/)',
        '<img src="bad"> <script>bad()</script>',
        '[Valid link](https://example.com/)',
    ].join('\n');
    await page.route(NOTIFICATIONS_URL, (route) =>
        route.fulfill({ json: { notifications: [{ ...first, message }] } })
    );
    await page.route('https://example.com/missing.png', (route) => route.fulfill({ status: 404 }));
    await page.goto('/app');
    const notice = card(page);
    await expect(notice).toContainText('Missing preview');
    await expect(notice).toContainText('Malformed image');
    await expect(notice).toContainText('Local file');
    await expect(notice).toContainText('Unsafe');
    await expect(notice).toContainText('<img src="bad"> <script>bad()</script>');
    await expect(notice.locator('img, script')).toHaveCount(0);
    await expect(notice.getByRole('link')).toHaveText('Valid link');
});

test('@smoke desktop CSP permits translated Markdown images and opens links in the system browser', async ({
    page,
}) => {
    await fakeDesktopBeforeLoad(page, (native) => {
        native.handle('open_announcement_link', ({ url }: { url: string }) => {
            document.body.dataset.openedLink = url;
        });
    });
    const { app } = JSON.parse(await readFile('src-tauri/tauri.conf.json', 'utf8'));
    await page.route('**/app', async (route) => {
        const response = await route.fetch();
        await route.fulfill({
            response,
            headers: { ...response.headers(), 'content-security-policy': app.security.csp },
        });
    });
    await page.addInitScript(() => localStorage.setItem('kromacut.language.v1', 'ro'));
    const target = 'https://example.com/guide?printer=U1&layers=4#setup';
    const src = 'https://example.com/preview.png';
    await page.route(src, (route) => route.fulfill({ path: 'public/favicon-32x32.png' }));
    const ro = {
        title: 'Noutăți',
        message: '**Salut**\n[Detalii](' + target + ')\n![Exemplu](' + src + ')',
    };
    await page.route(NOTIFICATIONS_URL, (route) =>
        route.fulfill({ json: { notifications: [{ ...first, translations: { ro } }] } })
    );
    await page.goto('/app');
    await expect(card(page)).toContainText(ro.title);
    await expect(card(page).locator('strong')).toHaveText('Salut');
    await expect(card(page).getByRole('img', { name: 'Exemplu' })).toHaveJSProperty(
        'naturalWidth',
        32
    );
    await card(page).getByRole('link', { name: 'Detalii' }).click();
    await expect(page.locator('body')).toHaveAttribute('data-opened-link', target);
    await expect(page).toHaveURL(/\/app$/);
    await expect(card(page)).toBeVisible();
});

test('@smoke an unavailable feed leaves the editor usable and recovers when back online', async ({
    page,
}) => {
    let requests = 0;
    await page.route(NOTIFICATIONS_URL, (route) => {
        requests++;
        if (requests === 1) return route.abort('internetdisconnected');
        return route.fulfill({ json: { notifications: [first] } });
    });
    const failed = page.waitForEvent(
        'requestfailed',
        (request) => request.url() === NOTIFICATIONS_URL
    );
    await page.goto('/app');
    await failed;
    await expect(openSettings(page)).toBeEnabled();
    await expect(card(page)).toHaveCount(0);
    // The live region must already be in the accessibility tree before the first message.
    const region = page.getByRole('status').and(page.locator('div[aria-live="polite"]'));
    await expect(region).toBeEmpty();
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(region.getByTestId('app-notification')).toContainText(first.title);
});

test('@smoke a hidden editor pauses polling and replaces a withdrawn notice on return', async ({
    page,
}) => {
    let requests = 0;
    await page.route(NOTIFICATIONS_URL, (route) => {
        requests++;
        return route.fulfill({ json: { notifications: requests === 1 ? [first] : [third] } });
    });
    await page.goto('/app');
    await expect(card(page)).toContainText(first.title);
    await page.clock.pauseAt(new Date('2026-01-03T12:00:00Z'));
    const visible = (shown: boolean) =>
        page.evaluate((hidden) => {
            Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
            document.dispatchEvent(new Event('visibilitychange'));
        }, !shown);
    await visible(false);
    await page.clock.fastForward(20 * 60_000);
    expect(requests).toBe(1);
    await visible(true);
    await expect(card(page)).toContainText(third.title);
    expect(requests).toBe(2);
});
