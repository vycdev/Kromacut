import { expect, test, type Page } from '@playwright/test';
import commonRo from '../../src/locales/ro/common.json' with { type: 'json' };
import publicRo from '../../src/locales/ro/public.json' with { type: 'json' };
import { fakeDesktopBeforeLoad } from './helpers/fakeDesktop';
import { initAppStorage } from './helpers/workspace';

type LegalLinkTestWindow = Window & { legalLinkTest: { calls: string[]; fail: boolean } };

const openAbout = (page: Page) => page.getByTestId('settings-section-about').click();

async function prepare(page: Page, desktop = false) {
    await initAppStorage(page, {
        storage: {
            'kromacut.language.v1': 'en',
            'legal-link-workspace-sentinel': 'preserved',
        },
    });
    if (desktop) {
        await fakeDesktopBeforeLoad(page, (native) => {
            const host = window as unknown as LegalLinkTestWindow;
            host.legalLinkTest = { calls: [], fail: false };
            native.handle('open_legal_page', (args: { path: string }) => {
                if (host.legalLinkTest.fail) throw new Error('Browser unavailable');
                host.legalLinkTest.calls.push(args.path);
            });
        });
    }
    await page.goto('/app');
    await page.getByRole('button', { name: 'Open settings' }).click();
}

test('@smoke Settings legal links open localized web pages in a new tab', async ({ page }) => {
    await prepare(page);
    for (const [path, label] of [
        ['/privacy', 'Privacy & local data'],
        ['/terms', 'Terms & conditions'],
        ['/awards', 'Awards'],
    ]) {
        await openAbout(page);
        const link = page.getByRole('dialog').getByRole('link', { name: label, exact: true });
        await expect(link).toHaveAttribute('href', path);
        const popupEvent = page.waitForEvent('popup');
        await link.click();
        const popup = await popupEvent;
        await expect(popup.getByTestId(`${path.slice(1)}-page`)).toBeVisible();
        await popup.close();
        await expect(page).toHaveURL(/\/app$/);
        await page.getByRole('button', { name: 'Open settings' }).click();
    }
    await page.getByTestId('app-language').click();
    await page.getByRole('option', { name: 'Română', exact: true }).click();
    await openAbout(page);
    const privacy = page.getByRole('link', { name: publicRo.navigation.privacy, exact: true });
    await expect(privacy).toHaveAttribute('href', '/ro/privacy');
    await expect(
        page.getByRole('link', { name: publicRo.navigation.terms, exact: true })
    ).toHaveAttribute('href', '/ro/terms');
    await expect(
        page.getByRole('link', { name: publicRo.navigation.awards, exact: true })
    ).toHaveAttribute('href', '/ro/awards');
    const popupEvent = page.waitForEvent('popup');
    await privacy.click();
    const popup = await popupEvent;
    await expect(popup).toHaveURL(/\/ro\/privacy$/);
    await expect(popup.locator('html')).toHaveAttribute('lang', 'ro');
    await popup.close();
});

test('@smoke desktop Settings legal links use the native browser command and keep the workspace', async ({
    page,
}, testInfo) => {
    await prepare(page, true);
    await openAbout(page);
    await expect(
        page.getByRole('link', { name: 'Privacy & local data', exact: true })
    ).toHaveAttribute('href', 'https://kromacut.com/privacy');
    await page.getByRole('link', { name: 'Privacy & local data', exact: true }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
    await page.getByRole('button', { name: 'Open settings' }).click();
    await page.getByTestId('app-language').click();
    await page.getByRole('option', { name: 'Română', exact: true }).click();
    await openAbout(page);
    const terms = page.getByRole('link', { name: publicRo.navigation.terms, exact: true });
    await expect(terms).toHaveAttribute('href', 'https://kromacut.com/ro/terms');
    await expect(
        page.getByRole('link', { name: publicRo.navigation.awards, exact: true })
    ).toHaveAttribute('href', 'https://kromacut.com/ro/awards');
    await page.setViewportSize({ width: 360, height: 800 });
    await terms.scrollIntoViewIfNeeded();
    const dialog = page.getByRole('dialog');
    expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
        true
    );
    await page.screenshot({ path: testInfo.outputPath('settings-legal-links-mobile.png') });
    await terms.click();
    await expect(dialog).toBeHidden();
    expect(
        await page.evaluate(() => (window as unknown as LegalLinkTestWindow).legalLinkTest.calls)
    ).toEqual(['/privacy', '/ro/terms']);
    expect(await page.evaluate(() => localStorage.getItem('legal-link-workspace-sentinel'))).toBe(
        'preserved'
    );
    await expect(page).toHaveURL(/\/app$/);
    expect(page.context().pages()).toHaveLength(1);
    await expect(page.getByRole('button', { name: commonRo.settings.open })).toBeVisible();
});

test('@smoke desktop links to other websites open in the browser', async ({ page }) => {
    const opened: string[] = [];
    await page.exposeFunction('websiteOpened', (url: string) => void opened.push(url));
    await fakeDesktopBeforeLoad(page, (native) =>
        native.handle('open_announcement_link', ({ url }: { url: string }) =>
            (window as unknown as { websiteOpened: (url: string) => void }).websiteOpened(url)
        )
    );
    await prepare(page);
    const links = {
        Discord: 'https://discord.gg/nU63sFMcnX',
        'r/kromacut on Reddit': 'https://www.reddit.com/r/kromacut/',
        GitHub: 'https://github.com/vycdev/Kromacut',
        'Support me on Patreon': 'https://www.patreon.com/cw/vycdev',
    };
    for (const [name, url] of Object.entries(links)) {
        await openAbout(page);
        await page.getByRole('dialog').getByRole('link', { name, exact: true }).click();
        await expect.poll(() => opened.splice(0)).toEqual([url]);
        await page.getByRole('button', { name: 'Open settings' }).click();
    }
    // A link in a guide.
    await page.goto('/docs/community-profiles');
    const guide = page.getByRole('article').locator('a[target="_blank"][href^="https:"]').first();
    const url = await guide.getAttribute('href');
    await guide.click();
    await expect.poll(() => opened.splice(0)).toEqual([url]);
    expect(page.context().pages()).toHaveLength(1);
});

test('@smoke desktop browser-open failure leaves Settings available for retry', async ({
    page,
}) => {
    await prepare(page, true);
    await openAbout(page);
    await page.evaluate(() => {
        (window as unknown as LegalLinkTestWindow).legalLinkTest.fail = true;
    });
    const terms = page.getByRole('link', { name: 'Terms & conditions', exact: true });
    await terms.click();
    await expect(page.getByRole('alert')).toHaveText('Could not open this page. Try again.');
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.evaluate(() => {
        (window as unknown as LegalLinkTestWindow).legalLinkTest.fail = false;
    });
    await terms.click();
    await expect(page.getByRole('dialog')).toBeHidden();
    expect(
        await page.evaluate(() => (window as unknown as LegalLinkTestWindow).legalLinkTest.calls)
    ).toEqual(['/terms']);
    await expect(page).toHaveURL(/\/app$/);
});
