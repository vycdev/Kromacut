import { expect, type Page } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

// Keep the complete contact address out of test source as well as public assets.
export const CONTACT_EMAIL = ['vycdev', ['gmail', 'com'].join('.')].join('@');

function builtJavaScriptFiles(directory: string): string[] {
    return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const filename = path.join(directory, entry.name);
        if (entry.isDirectory()) return builtJavaScriptFiles(filename);
        return entry.isFile() && entry.name.endsWith('.js') ? [filename] : [];
    });
}

export function expectNoContactEmailInDist(pageDirectory: string): void {
    const outputDirectory = path.resolve('dist');
    const html = readFileSync(path.join(outputDirectory, pageDirectory, 'index.html'), 'utf8');
    expect(html.toLowerCase()).not.toContain(CONTACT_EMAIL);
    const files = builtJavaScriptFiles(outputDirectory);
    expect(files.length).toBeGreaterThan(0);
    for (const filename of files) {
        expect(
            readFileSync(filename, 'utf8').toLowerCase(),
            path.relative(outputDirectory, filename)
        ).not.toContain(CONTACT_EMAIL);
    }
}

/** On phones the contents list starts closed behind its toggle; this opens it there. */
export async function openLegalContents(page: Page): Promise<void> {
    const contents = page.getByRole('navigation', { name: 'On this page' });
    const toggle = contents.getByRole('button', { name: 'On this page', exact: true });
    if (!(await toggle.isVisible())) return;
    const firstLink = contents.getByRole('link').first();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(firstLink).toBeHidden();
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(firstLink).toBeVisible();
}

export async function expectTocLinksMatchHeadings(
    page: Page,
    expectedCount: number,
    contactLinkName: string,
    contactHeadingSelector: string
): Promise<void> {
    const contents = page.getByRole('navigation', { name: 'On this page' });
    await expect(contents).toBeVisible();
    await openLegalContents(page);
    const links = contents.getByRole('link');
    await expect(links).toHaveCount(expectedCount);
    for (const link of await links.all()) {
        const href = await link.getAttribute('href');
        expect(href).toMatch(/^#/);
        await expect(page.locator(href!)).toHaveText(await link.innerText());
    }
    await contents.getByRole('link', { name: contactLinkName, exact: true }).click();
    await expect(page.locator(contactHeadingSelector)).toBeInViewport();
    await expect(page.getByRole('button', { name: 'Reveal email address', exact: true })).toBeInViewport();
}

export async function expectKeyboardEmailRevealAndCopy(
    page: Page,
    options?: { checkPromptRemoved?: boolean }
): Promise<void> {
    await expect(page.locator('body')).not.toContainText(CONTACT_EMAIL);
    await expect(page.locator('a[href^="mailto:"]')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Copy email address', exact: true })).toHaveCount(0);
    const reveal = page.getByRole('button', { name: 'Reveal email address', exact: true });
    await expect(reveal).toHaveAttribute('aria-expanded', 'false');
    await reveal.focus();
    await page.keyboard.press('Enter');
    await expect(reveal).toHaveCount(0);
    if (options?.checkPromptRemoved) {
        await expect(
            page.getByText('Reveal the email address, then open it in your email app or copy it.', {
                exact: true,
            })
        ).toHaveCount(0);
    }
    const email = page.getByRole('link', { name: CONTACT_EMAIL, exact: true });
    await expect(email).toHaveAttribute('href', `mailto:${CONTACT_EMAIL}`);
    await expect(email).toBeVisible();
    await expect(email).toBeFocused();
    const copy = page.getByRole('button', { name: 'Copy email address', exact: true });
    await page.keyboard.press('Tab');
    await expect(copy).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('status')).toContainText(/copied/i);
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(CONTACT_EMAIL);
}

/** Scrolls the landing page to the bottom and verifies all 8 footer links clear the sticky CTA. */
export async function scrollToLandingFooterAndCheckLinks(page: Page) {
    const landing = page.getByTestId('landing-page');
    await expect(landing).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await landing.evaluate((element) => {
        element.scrollTop = element.scrollHeight;
    });
    await expect
        .poll(() => landing.evaluate((element) => element.scrollHeight - element.scrollTop - element.clientHeight))
        .toBeLessThanOrEqual(1);
    const sticky = page.getByTestId('landing-sticky-cta');
    await expect(sticky).toBeVisible();
    const stickyBounds = await sticky.boundingBox();
    expect(stickyBounds).not.toBeNull();
    const footer = page.getByRole('navigation', { name: 'Footer navigation' });
    const footerLinks = footer.getByRole('link');
    await expect(footerLinks).toHaveCount(8);
    for (const link of await footerLinks.all()) {
        await expect(link).toBeInViewport({ ratio: 1 });
        const bounds = await link.boundingBox();
        expect(bounds).not.toBeNull();
        expect(bounds!.height).toBeGreaterThanOrEqual(44);
        expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(stickyBounds!.y);
        expect(
            await link.evaluate((element) => {
                const box = element.getBoundingClientRect();
                return element.contains(
                    document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
                );
            })
        ).toBe(true);
    }
    return { landing, footer };
}
